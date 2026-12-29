'use client';

import { useRef, useState } from 'react';
import type { MediaAsset } from '@dmtx/api-client';
import type { CoverCrop } from '@dmtx/schemas';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';

/** The two shapes the app shows covers in. */
export type CoverAspect = '16:9' | '9:16';
export const COVER_RATIO: Record<CoverAspect, number> = { '16:9': 16 / 9, '9:16': 9 / 16 };

/** Whether an image already has the shape (within 2%, so a 1920×1081 passes). */
export function fitsAspect(asset: Pick<MediaAsset, 'width' | 'height'>, aspect: CoverAspect) {
  if (!asset.width || !asset.height) return true;
  return Math.abs(asset.width / asset.height / COVER_RATIO[aspect] - 1) <= 0.02;
}

/** A shape to frame an image in: a cover's, or one of the welcome screen's pictures. */
export type FrameShape = CoverAspect | '1:1' | '3:4';
const FRAME: Record<FrameShape, { ratio: number; label: string }> = {
  '16:9': { ratio: 16 / 9, label: 'horizontal · 16:9' },
  '9:16': { ratio: 9 / 16, label: 'vertical · 9:16' },
  '1:1': { ratio: 1, label: 'cuadrada' },
  '3:4': { ratio: 3 / 4, label: 'vertical · 3:4' },
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const ZOOM_MAX = 4;

/**
 * Frames an image: the frame keeps the shape it is shown in (16:9 or 9:16 for a cover) and the
 * admin drags the image behind it and zooms (slider or wheel) to choose the
 * part the app shows. Nothing is cropped or copied: the part is kept on the
 * piece as fractions of the original (`CoverCrop`) and Cloudflare trims it on
 * delivery. The same image can be framed differently in each piece.
 */
export function CoverFrameDialog({
  asset,
  aspect,
  crop,
  open,
  onClose,
  onSave,
}: {
  asset: MediaAsset;
  aspect: FrameShape;
  crop: CoverCrop | null;
  open: boolean;
  onClose: () => void;
  onSave: (crop: CoverCrop | null) => void;
}) {
  const R = FRAME[aspect].ratio;
  const [natural, setNatural] = useState<number | null>(asset.width && asset.height ? asset.width / asset.height : null);
  const A = natural ?? R;
  // At zoom 1 the image just covers the frame: the part shown is as wide (or as tall) as the image.
  const base = A > R ? { w: R / A, h: 1 } : { w: 1, h: A / R };
  const fromCrop = (c: CoverCrop | null) =>
    c ? { z: clamp(base.w / c.w, 1, ZOOM_MAX), cx: c.x + c.w / 2, cy: c.y + c.h / 2 } : { z: 1, cx: 0.5, cy: 0.5 };
  const [view, setView] = useState(() => fromCrop(crop));
  // Reopened (or the image's shape learnt): start from the saved framing.
  const [opened, setOpened] = useState(false);
  if (open !== opened) {
    setOpened(open);
    if (open) setView(fromCrop(crop));
  }
  const w = base.w / view.z;
  const h = base.h / view.z;
  const cx = clamp(view.cx, w / 2, 1 - w / 2);
  const cy = clamp(view.cy, h / 2, 1 - h / 2);

  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, cx, cy };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const r = frame.current?.getBoundingClientRect();
    if (!d || !r) return;
    setView((v) => ({ ...v, cx: d.cx - ((e.clientX - d.x) / r.width) * w, cy: d.cy - ((e.clientY - d.y) / r.height) * h }));
  };
  const onWheel = (e: React.WheelEvent) => setView((v) => ({ ...v, z: clamp(v.z * (e.deltaY < 0 ? 1.08 : 1 / 1.08), 1, ZOOM_MAX) }));

  const save = () => {
    const r4 = (n: number) => Math.round(n * 10000) / 10000;
    const centred = view.z === 1 && Math.abs(cx - 0.5) < 0.001 && Math.abs(cy - 0.5) < 0.001;
    onSave(centred ? null : { x: r4(cx - w / 2), y: r4(cy - h / 2), w: r4(w), h: r4(h) });
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title={`Encuadrar la imagen ${FRAME[aspect].label}`} className="max-w-4xl">
      <div className="flex flex-col gap-4 px-5 pb-5 pt-4">
        <p className="text-[13px] text-ink-3">
          Arrastra la imagen para elegir qué parte se ve y acércala con el control (o la rueda del mouse). La imagen original no cambia.
        </p>
        {/* The whole image shows around the frame, dimmed, so the part left out is seen; the frame shows the part kept. */}
        <div
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => (drag.current = null)}
          onWheel={onWheel}
          className="relative flex cursor-grab touch-none select-none items-center justify-center overflow-hidden rounded-lg bg-[#1c1c21] px-4 py-6 active:cursor-grabbing"
        >
          <div ref={frame} className={cn('relative', aspect === '16:9' ? 'w-full max-w-[600px]' : 'h-[min(52vh,480px)]')} style={{ aspectRatio: R }}>
            {asset.viewUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={asset.viewUrl}
                alt=""
                draggable={false}
                onLoad={(e) => setNatural(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
                className="pointer-events-none absolute max-w-none opacity-35"
                style={{ width: `${100 / w}%`, height: `${100 / h}%`, left: `${(-(cx - w / 2) / w) * 100}%`, top: `${(-(cy - h / 2) / h) * 100}%` }}
              />
            )}
            <div className="absolute inset-0 overflow-hidden rounded-[3px] ring-2 ring-white shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]">
              {asset.viewUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={asset.viewUrl} alt="" draggable={false} className="pointer-events-none absolute max-w-none" style={{ width: `${100 / w}%`, height: `${100 / h}%`, left: `${(-(cx - w / 2) / w) * 100}%`, top: `${(-(cy - h / 2) / h) * 100}%` }} />
              )}
              {/* Thirds, to place the subject. */}
              <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                {Array.from({ length: 9 }, (_, i) => (
                  <div key={i} className="border-[0.5px] border-white/25" />
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[12px] font-semibold text-ink-3">Zoom</span>
          <input
            type="range"
            min={1}
            max={ZOOM_MAX}
            step={0.01}
            value={view.z}
            onChange={(e) => setView((v) => ({ ...v, z: Number(e.target.value) }))}
            className="flex-1 accent-[var(--color-accent)]"
            aria-label="Zoom"
          />
          <span className="w-12 text-right font-mono text-[12px] text-ink-3">{view.z.toFixed(1)}×</span>
          <div className="flex gap-1">
            {[1, 1.5, 2, 3].map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setView((v) => ({ ...v, z }))}
                className={cn(
                  'h-7 rounded-md border px-2 font-mono text-[11.5px]',
                  Math.abs(view.z - z) < 0.01 ? 'border-ink bg-ink text-white' : 'border-line-2 text-ink-2 hover:bg-surface-2',
                )}
              >
                {z}×
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setView({ z: 1, cx: 0.5, cy: 0.5 })}>
            Centrar
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="button" size="sm" onClick={save}>
              Listo
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/** A cover drawn as it is framed (the part of the image the app shows), filling its box. */
export function FramedImage({ src, crop }: { src: string; crop: CoverCrop }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      className="absolute max-w-none"
      style={{ width: `${100 / crop.w}%`, height: `${100 / crop.h}%`, left: `${(-crop.x / crop.w) * 100}%`, top: `${(-crop.y / crop.h) * 100}%` }}
    />
  );
}
