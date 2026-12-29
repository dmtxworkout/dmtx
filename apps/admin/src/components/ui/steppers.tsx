'use client';

// What every number of the portal shares: a tap selects it, so what is typed
// takes its place, and two small arrows take it up or down by one.
import { useEffect, useRef, type FocusEvent, type MouseEvent } from 'react';
import { cn } from '@/lib/utils';

/** For the input: the first tap selects it all; a second one puts the cursor where it lands. */
export const selectOnTap = {
  onFocus: (e: FocusEvent<HTMLInputElement>) => e.currentTarget.select(),
  // Left to itself, letting go of the button would put the cursor there and undo the selection.
  onMouseDown: (e: MouseEvent<HTMLInputElement>) => {
    if (e.button !== 0 || document.activeElement === e.currentTarget) return;
    e.preventDefault();
    e.currentTarget.focus();
  },
};

const decimals = (n: number) => String(n).split('.')[1]?.length ?? 0;
/** `by` more (or less), within the limits and without 0.1 + 0.2 tails. */
export const stepped = (n: number, by: number, min = -Infinity, max = Infinity) => Math.min(max, Math.max(min, Number((n + by).toFixed(Math.max(decimals(n), decimals(by))))));

const HOLD_MS = 400;
const REPEAT_MS = 70;

/** The arrows. Held, they go on. The keyboard has its own (↑ ↓ in the input), so they are out of its way. */
export function Steppers({ onStep, className }: { onStep: (dir: 1 | -1) => void; className?: string }) {
  const latest = useRef(onStep);
  useEffect(() => {
    latest.current = onStep;
  });
  const timer = useRef<number>(undefined);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);
  const start = (dir: 1 | -1) => {
    const again = () => {
      latest.current(dir);
      timer.current = window.setTimeout(again, REPEAT_MS);
    };
    stop();
    latest.current(dir);
    timer.current = window.setTimeout(again, HOLD_MS);
  };
  const arrow = (dir: 1 | -1) => (
    <button
      type="button"
      tabIndex={-1}
      // What is being typed keeps the focus.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => e.button === 0 && start(dir)}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      className="flex h-3.5 w-4 cursor-pointer items-center justify-center rounded-[4px] text-ink-3 hover:bg-line-3 hover:text-ink active:bg-line-2"
    >
      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
        <path d={dir === 1 ? 'm5 15 7-7 7 7' : 'm5 9 7 7 7-7'} />
      </svg>
    </button>
  );
  return (
    <span aria-hidden className={cn('flex shrink-0 select-none flex-col', className)}>
      {arrow(1)}
      {arrow(-1)}
    </span>
  );
}
