'use client';

// A video's subtitles in the library viewer. None until the admin asks: a video
// may have them burnt in already. «Generar subtítulos» has Stream write them
// from the speech (Spanish) and turns them on; «Mostrar en la app» turns them
// off or on again. The admin reads them against the video and corrects what it
// misheard: each line has its time (a click plays the video from there) and the
// line playing now is marked. Saving replaces Stream's file with the corrected
// one; «Volver a generar» starts over.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CaptionCue, MediaAsset, MediaCaptions } from '@dmtx/api-client';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import { addCaptionJob } from '@/lib/caption-jobs';
import { MediaPreview } from '@/components/media-preview';

const stamp = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Stream's player SDK drives the embedded player: read its time, seek, play.
interface StreamPlayer {
  currentTime: number;
  play(): Promise<void>;
  addEventListener(event: 'timeupdate', fn: () => void): void;
  removeEventListener(event: 'timeupdate', fn: () => void): void;
}
declare global {
  interface Window {
    Stream?: (iframe: HTMLIFrameElement) => StreamPlayer;
  }
}
const SDK = 'https://embed.cloudflarestream.com/embed/sdk.latest.js';
let sdk: Promise<void> | null = null;
function loadSdk(): Promise<void> {
  if (window.Stream) return Promise.resolve();
  sdk ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SDK;
    s.onload = () => resolve();
    s.onerror = () => {
      sdk = null;
      reject(new Error('No se pudo cargar el reproductor'));
    };
    document.head.appendChild(s);
  });
  return sdk;
}

/** The embedded player's time, and a way to play it from a moment. */
function useStreamPlayer(iframe: RefObject<HTMLIFrameElement | null>, active: boolean) {
  const player = useRef<StreamPlayer | null>(null);
  const [time, setTime] = useState(0);
  useEffect(() => {
    const el = iframe.current;
    if (!active || !el) return;
    let off = () => {};
    void loadSdk()
      .then(() => {
        const p = window.Stream!(el);
        player.current = p;
        const tick = () => setTime(p.currentTime);
        p.addEventListener('timeupdate', tick);
        off = () => p.removeEventListener('timeupdate', tick);
      })
      .catch(() => undefined);
    return () => off();
  }, [iframe, active]);
  const playFrom = (s: number) => {
    const p = player.current;
    if (!p) return;
    p.currentTime = s;
    void p.play().catch(() => undefined);
  };
  return { time, playFrom };
}

/**
 * `fill`: the section fills the box it is given and only the list of lines scrolls
 * (a dialog); otherwise the list has its own height inside a column that scrolls (the library).
 */
export function useCaptionsEditor({
  asset,
  iframe,
  open,
  fill = false,
}: {
  asset: MediaAsset | null;
  iframe: RefObject<HTMLIFrameElement | null>;
  open: boolean;
  fill?: boolean;
}) {
  const qc = useQueryClient();
  const id = asset?.id ?? '';
  const enabled = !!asset && asset.kind === 'video' && asset.status === 'ready';
  const q = useQuery({
    queryKey: ['media-captions', id],
    queryFn: () => api.media.captions(id),
    enabled,
    refetchInterval: (query) => (query.state.data?.status === 'inprogress' ? 5000 : false),
  });
  // The corrected lines, until saved (null: nothing touched).
  const [draft, setDraft] = useState<CaptionCue[] | null>(null);
  const [filter, setFilter] = useState('');
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const { time, playFrom } = useStreamPlayer(iframe, enabled && open);
  const cues = draft ?? q.data?.cues ?? [];
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(q.data?.cues ?? []);

  const done = (data: MediaCaptions, message: string) => {
    qc.setQueryData(['media-captions', id], data);
    setDraft(null);
    toast(message);
  };
  const save = useMutation({
    mutationFn: () => api.media.saveCaptions(id, cues),
    onSuccess: (data) => done(data, 'Subtítulos guardados'),
    onError: () => toast('No se pudieron guardar los subtítulos', 'error'),
  });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => api.media.setCaptionsEnabled(id, enabled),
    onSuccess: (data) => {
      qc.setQueryData(['media-captions', id], { ...data, cues: q.data?.cues ?? data.cues });
      toast(data.enabled ? 'Subtítulos activados en la app' : 'Subtítulos desactivados en la app');
    },
    onError: () => toast(es.app.error, 'error'),
  });
  const regenerate = useMutation({
    mutationFn: () => api.media.generateCaptions(id),
    onSuccess: (data) => {
      // Followed from the uploads tray, so the admin can carry on elsewhere.
      addCaptionJob(id, asset?.name ?? 'Video');
      done(data, 'Generando subtítulos… te avisamos cuando estén listos');
    },
    onError: () => toast(es.app.error, 'error'),
  });

  const edit = (i: number, text: string) => setDraft(cues.map((c, j) => (j === i ? { ...c, text } : c)));
  const now = cues.findIndex((c) => time >= c.start && time < c.end);

  // The line playing now comes into view, unless the admin is typing in one.
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (now < 0 || !list.current || list.current.contains(document.activeElement)) return;
    list.current.querySelector(`[data-cue="${now}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [now]);

  const needle = filter.trim().toLowerCase();
  const shown = cues.map((c, i) => ({ c, i })).filter(({ c }) => !needle || c.text.toLowerCase().includes(needle));
  const data = q.data;
  const summary = !data
    ? es.app.loading
    : data.status === 'inprogress'
      ? 'Stream está escribiendo los subtítulos… tarda unos minutos.'
      : data.status === 'error'
        ? 'Stream no pudo escribir los subtítulos.'
        : data.status === 'none'
          ? 'Este video no tiene subtítulos. Si ya los trae grabados en la imagen, no hace falta generarlos.'
          : `${cues.length} frases · ${data.generated ? 'generados por IA' : 'corregidos'}`;

  const section = (
    <div className={cn('flex flex-col gap-3 p-4', fill && 'h-full min-h-0')}>
      <p className="text-[12.5px] leading-5 text-ink-3">{summary}</p>
      {data && data.status !== 'none' && (
        <div className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line-2 bg-surface px-3 py-2.5">
          <Checkbox
            checked={data.enabled}
            onChange={(v) => toggle.mutate(v)}
            label="Mostrar en la app"
            className="mt-0.5"
          />
          <span className="flex flex-col gap-0.5" onClick={() => !toggle.isPending && toggle.mutate(!data.enabled)}>
            <span className="text-[13px] font-semibold text-ink">Mostrar en la app</span>
            <span className="text-[11.5px] leading-4 text-muted">
              {data.enabled ? 'El reproductor ofrece los subtítulos (activados al empezar).' : 'El reproductor no ofrece subtítulos para este video.'}
            </span>
          </span>
        </div>
      )}
      {data?.status === 'ready' && cues.length > 0 && (
        <>
          <p className="text-[11.5px] leading-4 text-muted">
            Corrige lo que la IA escuchó mal. Toca el tiempo de una frase para oírla. Una frase vacía se quita al guardar.
          </p>
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Buscar en los subtítulos" />
          <ol ref={list} className={cn('-mx-1 flex flex-col gap-1 overflow-y-auto px-1', fill ? 'min-h-0 flex-1' : 'max-h-[58vh]')}>
            {shown.map(({ c, i }) => (
              <li
                key={i}
                data-cue={i}
                className={cn('flex gap-2 rounded-lg border p-1.5', i === now ? 'border-accent/60 bg-accent/5' : 'border-transparent')}
              >
                <button
                  type="button"
                  onClick={() => playFrom(c.start)}
                  className="h-7 flex-none rounded-md px-1.5 font-mono text-[11.5px] text-ink-3 hover:bg-surface-2 hover:text-ink"
                  title="Reproducir desde aquí"
                >
                  {stamp(c.start)}
                </button>
                <textarea
                  value={c.text}
                  onChange={(e) => edit(i, e.target.value)}
                  rows={Math.max(1, Math.ceil(c.text.length / 34))}
                  className="min-w-0 flex-1 resize-none rounded-md border border-line-2 bg-surface px-2 py-1 text-[13px] leading-5 text-ink focus:border-accent focus:outline-none"
                />
              </li>
            ))}
            {!shown.length && <li className="px-1 py-2 text-[12.5px] text-muted">Ninguna frase dice «{filter.trim()}».</li>}
          </ol>
        </>
      )}
      {data && data.status !== 'inprogress' && (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={regenerate.isPending}
            onClick={() => (data.status === 'ready' ? setConfirmRegenerate(true) : regenerate.mutate())}
          >
            {data.status === 'ready' ? 'Volver a generar' : 'Generar subtítulos'}
          </Button>
        </div>
      )}
      <Dialog open={confirmRegenerate} onClose={() => setConfirmRegenerate(false)} title="Volver a generar" className="max-w-sm">
        <div className="flex flex-col gap-4 p-5">
          <p className="text-[14px] leading-relaxed text-ink-2">
            Stream vuelve a escribir los subtítulos desde cero a partir de lo que se dice. Las correcciones que hiciste se pierden.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmRegenerate(false)}>
              {es.app.cancel}
            </Button>
            <Button
              type="button"
              onClick={() => {
                setConfirmRegenerate(false);
                regenerate.mutate();
              }}
            >
              Volver a generar
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );

  return {
    enabled,
    section,
    count: data?.status === 'ready' ? cues.length : null,
    dirty,
    saving: save.isPending,
    save: () => save.mutateAsync(),
    discard: () => setDraft(null),
  };
}

/**
 * A video seen big with its subtitles beside it — the media field's «Vista
 * previa». The subtitles belong to the video, so generating, showing or
 * correcting them here holds everywhere the video is used.
 */
export function VideoPreviewWithCaptions({ asset, onClose }: { asset: MediaAsset; onClose: () => void }) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const captions = useCaptionsEditor({ asset, iframe, open: true, fill: true });
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 px-5 pb-5 pt-4 md:flex-row">
      <MediaPreview asset={asset} iframeRef={iframe} className="min-h-[260px] min-w-0 flex-1" />
      {captions.enabled && (
        <div className="flex min-h-0 w-full flex-col overflow-hidden rounded-lg border border-line-2 md:w-[380px] md:flex-none">
          <p className="border-b border-line-3 px-4 py-2.5 text-[13.5px] font-semibold text-ink">Subtítulos</p>
          <div className="min-h-0 flex-1">{captions.section}</div>
          {captions.dirty && (
            <div className="flex items-center justify-end gap-2 border-t border-line-3 px-4 py-2.5">
              <Button type="button" variant="outline" size="sm" onClick={captions.discard} disabled={captions.saving}>
                Descartar
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={captions.saving}
                onClick={() => void captions.save().then(onClose, () => undefined)}
              >
                {captions.saving ? es.app.saving : 'Guardar subtítulos'}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
