'use client';

// One file of the library, the way Shopify opens a file: the image or the
// video big on the left, and on the right its information (name and alt text
// editable), the details, where it is used, a video's poster frame (any second
// of it) and its subtitles (to correct), with Eliminar at the top. The library
// page shows it full width; a media field's «Vista previa» shows the same in a
// dialog (`onClose`).
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MediaAsset } from '@dmtx/api-client';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { cn } from '@/lib/utils';
import { ActionsMenu } from '@/components/ui/actions-menu';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { SplitButton } from '@/components/ui/split-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/toast';
import { fileType } from '@/components/media-library';
import { useImageEditor } from '@/components/image-editor';
import { useCaptionsEditor } from '@/components/captions-editor';
import { USAGE_LABEL, USAGE_PATH, usageFieldLabel } from '@/lib/media-usage';
import { formatBytes, isUploadDeclined, startUpload, uploadPct, useUploads } from '@/lib/uploads';
import { Loader } from '@/components/ui/gorilla-loader';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function MediaViewer({ id, onClose }: { id: string; onClose?: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const asset = useQuery({
    queryKey: ['media-view', id],
    queryFn: () => api.media.view(id),
    refetchInterval: (q) => (q.state.data?.status === 'processing' ? 5000 : false),
  });
  const usage = useQuery({ queryKey: ['media-usage', id], queryFn: () => api.media.usage(id) });
  const [name, setName] = useState('');
  const [altText, setAltText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  // «Reemplazar»: the chosen file takes this asset's place (same id, references untouched).
  const replaceRef = useRef<HTMLInputElement>(null);
  const [replaceError, setReplaceError] = useState<string | null>(null);
  const replacing = useUploads().find(
    (u) => u.replaceOf === id && (u.status === 'uploading' || u.status === 'processing'),
  );
  async function replaceWith(file: File) {
    if (!a) return;
    if (!file.type.startsWith(`${a.kind}/`)) {
      setReplaceError(
        a.kind === 'video'
          ? 'Un video solo se puede reemplazar por otro video.'
          : 'Una imagen solo se puede reemplazar por otra imagen.',
      );
      return;
    }
    setReplaceError(null);
    try {
      await startUpload(file, a.kind, { replaceOf: id });
    } catch (e) {
      if (!isUploadDeclined(e)) setReplaceError(e instanceof Error ? e.message : es.app.error);
    } finally {
      if (replaceRef.current) replaceRef.current.value = '';
    }
  }
  // The form follows the asset until the admin edits it (set while rendering, so it never shows empty first).
  const a = asset.data;
  const [seeded, setSeeded] = useState<MediaAsset>();
  // A video's poster frame: the second it is taken from, as the admin moves it before choosing.
  const [posterSec, setPosterSec] = useState(1);
  const [frameSec, setFrameSec] = useState(1);
  if (a && a !== seeded) {
    setSeeded(a);
    setName(a.name);
    setAltText(a.altText ?? '');
    setPosterSec(a.posterSeconds ?? 1);
    setFrameSec(a.posterSeconds ?? 1);
  }
  // The still follows the slider a moment after it stops (Stream renders each frame on request); the previous
  // frame stays up meanwhile, so the box is never black.
  useEffect(() => {
    const t = window.setTimeout(() => setFrameSec(posterSec), 120);
    return () => window.clearTimeout(t);
  }, [posterSec]);
  const frameAt = (sec: number) => (a?.thumbnailUrl && a.kind === 'video' ? a.thumbnailUrl.replace(/([?&])time=\d+s/, `$1time=${sec}s`).replace(/width=\d+/, 'width=640') : null);
  const frameUrl = frameAt(frameSec);
  const [shownFrame, setShownFrame] = useState<string | null>(null);
  const frameLoading = !!frameUrl && shownFrame !== frameUrl;
  const setPoster = useMutation({
    mutationFn: (seconds: number | null) => api.media.update(id, { posterSeconds: seconds }),
    onSuccess: (updated: MediaAsset) => {
      qc.setQueryData(['media-view', id], updated);
      qc.invalidateQueries({ queryKey: ['media'] });
      toast('Portada del video actualizada');
    },
    onError: () => toast(es.app.error, 'error'),
  });
  /** Back to the frame that is saved. */
  const cancelPoster = () => {
    setPosterSec(a?.posterSeconds ?? 1);
    setFrameSec(a?.posterSeconds ?? 1);
  };
  const dirty = !!a && (name.trim() !== a.name || (altText.trim() || null) !== (a.altText ?? null));

  const save = useMutation({
    mutationFn: () => api.media.update(id, { name: name.trim(), altText: altText.trim() || null }),
    onSuccess: (updated: MediaAsset) => {
      qc.setQueryData(['media-view', id], updated);
      qc.invalidateQueries({ queryKey: ['media'] });
      toast('Guardado');
    },
    onError: () => toast(es.app.error, 'error'),
  });
  const remove = useMutation({
    mutationFn: () => api.media.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['media'] });
      if (onClose) onClose();
      else router.push('/biblioteca');
    },
    onError: (e) => {
      // Someone attached it since the page loaded: show where.
      qc.invalidateQueries({ queryKey: ['media-usage', id] });
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    },
  });

  // Images are edited in place (crop, flip, rotate, resize); saving replaces the file, same id.
  const editor = useImageEditor({
    asset: a && a.kind === 'image' && a.status === 'ready' ? a : null,
    onSaved: () => {
      qc.invalidateQueries({ queryKey: ['media-view', id] });
      qc.invalidateQueries({ queryKey: ['media'] });
      toast('Imagen guardada');
    },
  });

  // A video's subtitles, corrected in the side column against the player.
  const iframe = useRef<HTMLIFrameElement>(null);
  const captions = useCaptionsEditor({ asset: a ?? null, iframe, open: editor.section === 'subtitles' });
  // Some sixty frames spread over the video are asked for as soon as the section opens, so landing on one of them
  // shows it at once; any other second renders on request.
  const posterStep = Math.max(1, Math.ceil((a?.durationSeconds ?? 1) / 60));
  const posterOpen = editor.section === 'poster' && a?.kind === 'video' && a.status === 'ready';
  useEffect(() => {
    if (!posterOpen || !a?.durationSeconds) return;
    const imgs: HTMLImageElement[] = [];
    for (let sec = 0; sec < a.durationSeconds; sec += posterStep) {
      const url = frameAt(sec);
      if (!url) continue;
      const img = new Image();
      img.src = url;
      imgs.push(img);
    }
    return () => imgs.forEach((img) => (img.src = ''));
  }, [posterOpen, a?.id, a?.thumbnailUrl, posterStep]);

  const anyDirty = dirty || editor.dirty || captions.dirty;
  const savingAll = save.isPending || editor.savingLabel !== null || captions.saving;
  // Guardar takes everything that changed: the image first (a replace), the subtitles, then the name / alt text.
  async function saveAll() {
    try {
      if (editor.dirty) await editor.save();
      if (captions.dirty) await captions.save();
    } catch {
      return;
    }
    if (dirty) save.mutate();
  }
  // A new file beside this one, with the edits and the name / alt text as typed; the original keeps what it had.
  async function saveAsNew() {
    if (!a) return;
    const typed = name.trim();
    const dot = a.name.lastIndexOf('.');
    const suggested = dot > 0 ? `${a.name.slice(0, dot)} (editada)${a.name.slice(dot)}` : `${a.name} (editada)`;
    const newName = typed && typed !== a.name ? typed : suggested;
    try {
      const newId = await editor.saveAsNew(newName, altText.trim() || null);
      qc.invalidateQueries({ queryKey: ['media'] });
      toast('Imagen guardada como nueva');
      setName(a.name);
      setAltText(a.altText ?? '');
      if (!onClose) router.push(`/biblioteca/${newId}`);
    } catch {
      // Already shown by the editor (or the admin declined a duplicate name).
    }
  }
  function discardAll() {
    if (editor.dirty) editor.discard();
    captions.discard();
    if (a) {
      setName(a.name);
      setAltText(a.altText ?? '');
    }
  }

  // One loader until the file, where it's used and (a video's) subtitles are all in.
  if (asset.isLoading || usage.isLoading || captions.loading) return <Loader className="flex-1" />;
  if (!a) return <p className="p-8 text-sm text-muted">{es.app.error}</p>;

  const used = usage.data?.items ?? [];
  const details = [
    fileType(a),
    a.width && a.height ? `${a.width} × ${a.height}` : null,
    a.sizeBytes ? formatBytes(a.sizeBytes) : null,
    a.durationSeconds ? mmss(a.durationSeconds) : null,
  ].filter(Boolean);
  const added = new Date(a.createdAt).toLocaleDateString('es', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-none items-center gap-3 border-b border-line bg-surface px-6 py-3">
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-ink"
            aria-label="Cerrar"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="h-4.5 w-4.5" aria-hidden="true">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        ) : (
          <Link
            href="/biblioteca"
            className="flex h-8 w-8 items-center justify-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-ink"
            aria-label="Volver a la biblioteca"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4.5 w-4.5"
              aria-hidden="true"
            >
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
          </Link>
        )}
        <h1 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink" title={a.name}>
          {a.name}
        </h1>
        {a.kind === 'image' && a.status === 'ready' && editor.undoRedo}
        <input
          ref={replaceRef}
          type="file"
          accept={`${a.kind}/*`}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void replaceWith(f);
          }}
        />
        {replaceError && <span className="text-[12px] text-accent-dark">{replaceError}</span>}
        {replacing && !anyDirty && (
          <span className="font-mono text-[11.5px] text-muted">
            {replacing.status === 'uploading' ? `Reemplazando ${uploadPct(replacing)}%` : 'Reemplazando…'}
          </span>
        )}
        {/* Any change — name, alt text or an image edit — puts Descartar / Guardar here (Shopify); otherwise the actions menu. */}
        {anyDirty ? (
          <>
            <Button type="button" variant="outline" size="sm" onClick={discardAll} disabled={savingAll}>
              Descartar
            </Button>
            {a.kind === 'image' && a.status === 'ready' ? (
              <SplitButton
                label={editor.savingLabel ?? (savingAll ? es.app.saving : es.app.save)}
                onClick={() => void saveAll()}
                disabled={savingAll || !name.trim()}
                menuLabel="Más opciones para guardar"
                items={[{ label: 'Guardar como nueva imagen', onSelect: () => void saveAsNew() }]}
              />
            ) : (
              <Button type="button" size="sm" onClick={() => void saveAll()} disabled={savingAll || !name.trim()}>
                {savingAll ? es.app.saving : es.app.save}
              </Button>
            )}
          </>
        ) : (
          <ActionsMenu
            size="sm"
            items={[
              {
                label: 'Copiar enlace',
                disabled: a.status !== 'ready',
                onSelect: () => {
                  void navigator.clipboard.writeText(api.media.publicUrl(id)).then(() => toast('Enlace copiado'));
                },
              },
              {
                label: 'Abrir en una pestaña',
                disabled: a.status !== 'ready',
                onSelect: () => window.open(api.media.publicUrl(id), '_blank', 'noopener'),
              },
              {
                label: a.kind === 'video' ? 'Reemplazar video' : 'Reemplazar imagen',
                disabled: !!replacing || a.status !== 'ready',
                onSelect: () => replaceRef.current?.click(),
              },
              { label: es.app.delete, danger: true, disabled: remove.isPending, onSelect: () => setConfirmDelete(true) },
            ]}
          />
        )}
      </header>

      <div className="flex min-h-0 flex-1 gap-5 overflow-hidden bg-surface-3 p-6">
        {a.status === 'ready' && a.kind === 'image' ? (
          editor.stage
        ) : (
          <div className="flex min-h-[420px] min-w-0 flex-1 items-center justify-center rounded-xl bg-[#1c1c21] p-4">
            {a.status === 'ready' && a.embedUrl ? (
              <iframe
                ref={iframe}
                src={a.embedUrl}
                title={a.name}
                allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;"
                allowFullScreen
                className="aspect-video w-full max-w-[1100px] rounded-md border-0"
              />
            ) : (
              <p className="px-6 text-center text-sm text-ink-3">
                {a.status === 'processing'
                  ? 'Cloudflare está procesando el video… estará listo en unos minutos.'
                  : a.status === 'failed'
                    ? 'Cloudflare no pudo procesar este video.'
                    : 'La subida no terminó.'}
              </p>
            )}
          </div>
        )}

        <aside
          className={cn(
            'flex min-h-0 w-[380px] flex-none flex-col gap-4',
            // One width whatever is open; with the subtitles open the column stays put and only their list scrolls.
            editor.section === 'subtitles' ? 'overflow-hidden' : 'overflow-y-auto',
          )}
        >
          <section className="rounded-xl border border-line-2 bg-surface shadow-card">
            {editor.sectionBtn(
              'info',
              'Información',
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.75}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4 text-ink-3"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 16v-4" />
                <path d="M12 8h.01" />
              </svg>,
            )}
            <div className={cn('flex flex-col gap-3 p-4', editor.section !== 'info' && 'hidden')}>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="media-name">Nombre</Label>
                <Input id="media-name" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              {a.kind === 'image' && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="media-alt">Texto alternativo</Label>
                  <Input
                    id="media-alt"
                    value={altText}
                    onChange={(e) => setAltText(e.target.value)}
                    placeholder="Describe la imagen"
                  />
                </div>
              )}
              <div>
                <p className="text-[12px] font-semibold text-ink-2">Detalles</p>
                <p className="mt-0.5 font-mono text-[12px] text-muted">{details.join(' · ')}</p>
                <p className="font-mono text-[12px] text-muted">Añadido el {added}</p>
              </div>
            </div>
          </section>
          {a.kind === 'video' && a.status === 'ready' && (
            <section className="rounded-xl border border-line-2 bg-surface shadow-card">
              {editor.sectionBtn(
                'poster',
                'Portada',
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-ink-3" aria-hidden="true">
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <circle cx="9" cy="9" r="2" />
                  <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
                </svg>,
                <span className="ml-auto font-mono text-[11px] text-muted">{mmss(a.posterSeconds ?? 1)}</span>,
              )}
              <div className={cn('flex flex-col gap-3 p-4', editor.section !== 'poster' && 'hidden')}>
                <div className="relative aspect-video overflow-hidden rounded-lg bg-black">
                  {/* The last frame that arrived stays up while the next one renders. */}
                  {shownFrame && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={shownFrame} alt="" className="absolute inset-0 h-full w-full object-cover" />
                  )}
                  {frameUrl && frameLoading && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={frameUrl} alt="" onLoad={() => setShownFrame(frameUrl)} className="absolute inset-0 h-full w-full object-cover opacity-0" />
                  )}
                  {frameLoading && (
                    <span className="absolute bottom-2 right-2 flex items-center gap-1.5 rounded-full bg-black/60 px-2 py-1 font-mono text-[10px] text-white/80">
                      <span className="h-2.5 w-2.5 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden />
                      {mmss(frameSec)}
                    </span>
                  )}
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, (a.durationSeconds ?? 1) - 1)}
                  step={1}
                  value={posterSec}
                  onChange={(e) => setPosterSec(Number(e.target.value))}
                  className="w-full accent-ink"
                  aria-label="Segundo del video para la portada"
                />
                <div className="flex items-center justify-between font-mono text-[12.5px]">
                  <span className="text-ink">{mmss(posterSec)}</span>
                  <span className="text-muted">de {mmss(a.durationSeconds ?? 0)}</span>
                </div>
                <p className="text-[12px] leading-4 text-ink-3">
                  Es la imagen del video donde no hay una portada propia: los días de un programa, la cabecera de la rutina y sus tarjetas. Por defecto, el segundo 1.
                </p>
                {posterSec !== (a.posterSeconds ?? 1) && (
                  <div className="flex gap-2">
                    <Button type="button" size="sm" disabled={setPoster.isPending} onClick={() => setPoster.mutate(posterSec)}>
                      {setPoster.isPending ? es.app.saving : 'Usar como portada'}
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={setPoster.isPending} onClick={cancelPoster}>
                      {es.app.cancel}
                    </Button>
                  </div>
                )}
              </div>
            </section>
          )}
          <section className="rounded-xl border border-line-2 bg-surface shadow-card">
            {editor.sectionBtn(
              'usage',
              'Usado en',
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.75}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4 text-ink-3"
                aria-hidden="true"
              >
                <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
                <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
              </svg>,
              usage.data && (
                <span className="ml-auto rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[11px] font-medium text-ink-3">
                  {used.length}
                </span>
              ),
            )}
            <div className={cn('p-2', editor.section !== 'usage' && 'hidden')}>
              {usage.isLoading ? (
                <p className="px-2 py-1.5 text-[12.5px] text-muted">{es.app.loading}</p>
              ) : !used.length ? (
                <p className="px-2 py-1.5 text-[12.5px] text-muted">Ningún contenido lo usa todavía.</p>
              ) : (
                <ul className="flex flex-col">
                  {used.map((u) => (
                    <li key={`${u.type}-${u.id}-${u.field}`}>
                      <Link
                        href={`${USAGE_PATH[u.type]}/${u.id}`}
                        className="group/use flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-surface-2"
                      >
                        <span className="flex h-8 w-8 flex-none items-center justify-center rounded-md border border-line-2 bg-surface-3 text-ink-3">
                          <UsageIcon field={u.field} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold text-ink" title={u.name}>
                            {u.name}
                          </span>
                          <span className="block text-[11.5px] text-muted">
                            {USAGE_LABEL[u.type]} · como {usageFieldLabel(u.field)}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
          {captions.enabled && (
            <section className={cn('rounded-xl border border-line-2 bg-surface shadow-card', editor.section === 'subtitles' && 'flex min-h-0 flex-1 flex-col')}>
              {editor.sectionBtn(
                'subtitles',
                'Subtítulos',
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-4 w-4 text-ink-3"
                  aria-hidden="true"
                >
                  <rect x="3" y="5" width="18" height="14" rx="2.5" />
                  <path d="M7 12h3M12 12h5M7 15.5h6M15 15.5h2" />
                </svg>,
                captions.count !== null && (
                  <span className="ml-auto rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[11px] font-medium text-ink-3">
                    {captions.count}
                  </span>
                ),
              )}
              <div className={cn('flex min-h-0 flex-1 flex-col', editor.section !== 'subtitles' && 'hidden')}>{captions.section}</div>
            </section>
          )}
          {a.kind === 'image' && a.status === 'ready' && editor.tools}
        </aside>
      </div>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={used.length ? 'No se puede eliminar' : 'Eliminar archivo'}
        className="max-w-sm"
      >
        <div className="flex flex-col gap-4 p-5">
          {used.length ? (
            <>
              <p className="text-[14px] leading-relaxed text-ink-2">
                <strong className="font-semibold text-ink">{a.name}</strong> se usa en{' '}
                {used.length === 1 ? 'este contenido' : `estos ${used.length} contenidos`}. Quítalo
                de ahí (o cámbialo por otro archivo) y vuelve a intentarlo.
              </p>
              <ul className="flex flex-col gap-1">
                {used.map((u) => (
                  <li key={`${u.type}-${u.id}-${u.field}`} className="text-[13px]">
                    <Link
                      href={`${USAGE_PATH[u.type]}/${u.id}`}
                      className="font-medium text-accent hover:text-accent-dark"
                    >
                      {u.name}
                    </Link>
                    <span className="text-muted">
                      {' '}
                      · {USAGE_LABEL[u.type]} · {usageFieldLabel(u.field)}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-end">
                <Button type="button" variant="outline" onClick={() => setConfirmDelete(false)}>
                  Entendido
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-[14px] leading-relaxed text-ink-2">
                ¿Eliminar <strong className="font-semibold text-ink">{a.name}</strong>? Ningún
                contenido lo usa. El archivo se borra también de Cloudflare.
              </p>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setConfirmDelete(false)}>
                  {es.app.cancel}
                </Button>
                <Button
                  type="button"
                  disabled={remove.isPending || usage.isLoading}
                  onClick={() => remove.mutate()}
                >
                  {remove.isPending ? es.app.saving : es.app.delete}
                </Button>
              </div>
            </>
          )}
        </div>
      </Dialog>
    </div>
  );
}

/** A use as a video or as a cover image. */
function UsageIcon({ field }: { field: 'video' | 'thumbnail' }) {
  return field === 'video' ? (
    <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
    </svg>
  );
}
