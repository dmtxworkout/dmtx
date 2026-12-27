'use client';

import { useEffect, useMemo, useState } from 'react';
import type { MediaAsset } from '@dmtx/api-client';
import { cn } from '@/lib/utils';

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** How many small frames are spread over a video: enough to scrub it, few enough to come in at once. */
const SPREAD = 120;
/** Half the width of the range input's thumb: the marker lines up with where a click lands. */
const THUMB = 8;

/**
 * A second of a video, picked by its frame: the still over a strip of the
 * whole video that is dragged or clicked. Stream takes a second or two to
 * render each new frame, so small ones spread over the video are asked for all
 * together at the start: moving shows the nearest one straight away, and the
 * exact second replaces it, sharp, once it is in. The viewer's «Portada» picks
 * the video's own poster with it; the picker of a cover, the frame that becomes
 * the cover.
 */
export function VideoFrame({ asset, second, onChange, onExact, className, large = false }: { asset: MediaAsset; second: number; onChange: (second: number) => void; /** Whether the still is that very second, or a near one while it comes: what is picked must be what was seen. */ onExact?: (exact: boolean) => void; /** The still's box. */ className?: string; /** In a dialog: the whole frame, sharper, over a longer strip. */ large?: boolean }) {
  // The link is signed anew every time the record is read: the first one is kept, or every frame would load again.
  const [base] = useState(asset.thumbnailUrl);
  const frameAt = (sec: number, width: number) => base?.replace(/([?&])time=\d+s/, `$1time=${sec}s`).replace(/width=\d+/, `width=${width}`) ?? '';
  const last = Math.max(0, (asset.durationSeconds ?? 1) - 1);
  const cells = large ? 12 : 6;

  const spread = useMemo(() => {
    const step = Math.max(1, Math.ceil((last + 1) / SPREAD));
    const all = Array.from({ length: Math.floor(last / step) + 1 }, (_, i) => i * step);
    // One of every eight first: the whole video is covered at once, then filled in.
    return [...all.filter((_, i) => i % 8 === 0), ...all.filter((_, i) => i % 8 !== 0)];
  }, [last]);
  const [small, setSmall] = useState<number[]>([]);
  useEffect(() => {
    if (!base) return;
    const imgs = spread.map((sec) => {
      const img = new Image();
      img.onload = () => setSmall((had) => (had.includes(sec) ? had : [...had, sec]));
      img.src = frameAt(sec, 320);
      return img;
    });
    return () =>
      imgs.forEach((img) => {
        img.onload = null;
        img.src = '';
      });
  }, [base, spread]);
  const nearest = (sec: number) => small.reduce<number | null>((best, x) => (best === null || Math.abs(x - sec) < Math.abs(best - sec) ? x : best), null);

  // The exact second, asked for a moment after the strip is let go of.
  const [settled, setSettled] = useState(second);
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(second), 150);
    return () => window.clearTimeout(t);
  }, [second]);
  const [exact, setExact] = useState<number | null>(null);
  // A frame that failed is asked for again: without it, it can't be used.
  const [attempt, setAttempt] = useState(0);
  const isExact = exact === second;
  useEffect(() => onExact?.(isExact), [isExact, onExact]);
  const width = large ? 1280 : 640;
  const near = nearest(second);
  const shown = isExact ? frameAt(second, width) : near !== null ? frameAt(near, 320) : exact !== null ? frameAt(exact, width) : null;
  const at = last ? second / last : 0;

  return (
    <>
      <div className={cn('relative overflow-hidden rounded-lg bg-black', className)}>
        {shown && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shown} alt="" className={cn('absolute inset-0 h-full w-full', large ? 'object-contain' : 'object-cover')} />
        )}
        {base && exact !== settled && (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={`${settled}-${attempt}`} src={frameAt(settled, width)} alt="" onLoad={() => setExact(settled)} onError={() => window.setTimeout(() => setAttempt((n) => n + 1), 2000)} className="absolute h-px w-px opacity-0" />
        )}
        {!isExact && (
          <span className="absolute bottom-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/60">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden />
          </span>
        )}
      </div>
      <div className={cn('relative flex-none', large ? 'h-14' : 'h-9')}>
        <input
          type="range"
          min={0}
          max={last}
          step={1}
          value={second}
          onChange={(e) => onChange(Number(e.target.value))}
          className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-ew-resize opacity-0"
          aria-label="Segundo del video para la portada"
          aria-valuetext={mmss(second)}
        />
        <div className="flex h-full overflow-hidden rounded-md bg-surface-2 peer-focus-visible:ring-2 peer-focus-visible:ring-accent/40" aria-hidden>
          {Array.from({ length: cells }, (_, i) => {
            const sec = nearest(Math.round((last * (i + 0.5)) / cells));
            return (
              <span key={i} className="relative h-full min-w-0 flex-1 overflow-hidden">
                {sec !== null && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={frameAt(sec, 320)} alt="" className="absolute inset-0 h-full w-full object-cover" />
                )}
              </span>
            );
          })}
        </div>
        <span
          className="pointer-events-none absolute -inset-y-1 w-1 -translate-x-1/2 rounded-full bg-accent shadow-[0_0_0_2px_#fff]"
          style={{ left: `calc(${THUMB}px + (100% - ${THUMB * 2}px) * ${at})` }}
          aria-hidden
        />
      </div>
      <div className="flex flex-none items-center justify-between font-mono text-[12.5px]">
        <span className="text-ink">{mmss(second)}</span>
        <span className="text-muted">de {mmss(asset.durationSeconds ?? 0)}</span>
      </div>
    </>
  );
}
