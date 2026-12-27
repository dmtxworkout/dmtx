'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MediaAsset } from '@dmtx/api-client';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { MediaBrowser } from '@/components/media-library';
import { VideoFrame } from '@/components/video-frame';
import { toast } from '@/components/ui/toast';

/**
 * "Elegir de la biblioteca": the library in a fixed-height dialog, one pick,
 * Listo. An image may also come out of any video: marking one leads to a second
 * step, «Elige un fotograma», whose frame is kept as a new image and picked.
 */
export function MediaPicker({
  kind,
  open,
  onClose,
  onPick,
  current = null,
}: {
  kind: 'image' | 'video';
  open: boolean;
  onClose: () => void;
  onPick: (assetId: string) => void;
  /** The field's file: marked when the picker opens. */
  current?: string | null;
}) {
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  // For an image: what the grid shows, and whether what is marked is a video (then a frame of it is still to pick).
  const [shown, setShown] = useState<'all' | 'image' | 'video'>('all');
  const [markedVideo, setMarkedVideo] = useState(false);
  const [frameOf, setFrameOf] = useState<MediaAsset | null>(null);
  const [second, setSecond] = useState(1);
  const [exact, setExact] = useState(false);
  // The folders, walked like the library's; it opens where the field's file is (or at the top).
  const folders = useQuery({ queryKey: ['media-folders'], queryFn: () => api.media.folders(), enabled: open });
  const [folderId, setFolderId] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setSelected(current ? [current] : []);
    setMarkedVideo(false);
    setFrameOf(null);
    setShown('all');
    setFolderId(current ? (qc.getQueryData<MediaAsset>(['media-view', current])?.folderId ?? null) : null);
  }, [open, current, qc]);
  const pickingFrame = kind === 'image' && markedVideo && !!selected[0];
  // The marked video as it is now: one just uploaded here has no frames until Stream is done with it.
  const video = useQuery({
    queryKey: ['media-view', selected[0]],
    queryFn: () => api.media.view(selected[0]!),
    enabled: open && pickingFrame,
    refetchInterval: (q) => (q.state.data && q.state.data.status !== 'ready' ? 4000 : false),
  });
  const readyVideo = pickingFrame && video.data?.status === 'ready' ? video.data : null;
  const close = () => {
    setSelected([]);
    onClose();
  };
  const keepFrame = useMutation({
    mutationFn: () => api.media.frame(frameOf!.id, second),
    onSuccess: (image) => {
      qc.setQueryData(['media-view', image.id], image);
      void qc.invalidateQueries({ queryKey: ['media'] });
      onPick(image.id);
      close();
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });

  if (frameOf) {
    return (
      <Dialog open={open} onClose={close} title="Elige un fotograma" className="max-w-5xl md:h-[min(85vh,40rem)]">
        <div className="flex min-h-0 flex-1 flex-col gap-3 px-5 pb-3 pt-4">
          <VideoFrame asset={frameOf} second={second} onChange={setSecond} onExact={setExact} large className="min-h-[220px] flex-1" />
        </div>
        <div className="flex flex-none items-center justify-between gap-3 border-t border-line-3 px-5 py-3">
          <span className="min-w-0 truncate text-xs text-muted">Se guarda en la biblioteca como una imagen nueva.</span>
          <div className="flex flex-none gap-2">
            <Button type="button" variant="outline" disabled={keepFrame.isPending} onClick={() => setFrameOf(null)}>
              Volver
            </Button>
            <Button type="button" disabled={keepFrame.isPending || !exact} onClick={() => keepFrame.mutate()}>
              {keepFrame.isPending ? es.app.saving : 'Usar este fotograma'}
            </Button>
          </div>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog open={open} onClose={close} title={es.media.pickTitle} className="max-w-5xl md:h-[min(85vh,40rem)]">
      <MediaBrowser
        kind={kind === 'image' ? shown : kind}
        onKindChange={kind === 'image' ? setShown : undefined}
        selectable="single"
        selected={selected}
        onSelectedChange={(ids, picked) => {
          setSelected(ids);
          setMarkedVideo(picked === 'video');
        }}
        folder={{
          id: folderId,
          all: folders.data?.items ?? [],
          onOpen: (id) => setFolderId(id || null),
          onRename: () => undefined,
          onDelete: () => undefined,
          selected: [],
          onSelectedChange: () => undefined,
        }}
        className="min-h-0 flex-1 px-5 pt-4"
      />
      <div className="flex flex-none items-center justify-between gap-2 border-t border-line-3 px-5 py-3">
        <span className="text-xs text-muted">{pickingFrame && video.data && !readyVideo ? 'El video todavía se está procesando.' : selected.length ? '1 marcado' : ''}</span>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={close}>
            {es.app.cancel}
          </Button>
          {pickingFrame ? (
            <Button
              type="button"
              disabled={!readyVideo}
              onClick={() => {
                if (!readyVideo) return;
                setSecond(readyVideo.posterSeconds ?? 1);
                setFrameOf(readyVideo);
              }}
            >
              Elegir fotograma
            </Button>
          ) : (
            <Button
              type="button"
              disabled={!selected.length}
              onClick={() => {
                if (selected[0]) onPick(selected[0]);
                close();
              }}
            >
              Listo
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
