'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

/**
 * A small panel anchored under an element, rendered at the document root so
 * a scrolling table cannot clip it. Closes on outside click, Escape or scroll.
 */
export function Popover({
  anchor,
  onClose,
  children,
  width = 288,
  align = 'start',
  bare = false,
}: {
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
  /** A fixed width, or 'auto' to fit the content (nudged back inside the viewport after it measures). */
  width?: number | 'auto';
  /** Which edge lines up with the anchor's when it opens above or below: its left ('start') or its right ('end'). */
  align?: 'start' | 'end';
  /** No padding of its own: the content reaches the frame (a plain menu). */
  bare?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  // Smart placement: it renders once unseen to learn its size, then goes where it
  // fits — below the anchor first, else above, else to its right, else to its left;
  // with no side roomy enough, the one with most room, nudged inside the viewport.
  useLayoutEffect(() => {
    const r = anchor.current?.getBoundingClientRect();
    const el = ref.current;
    if (!r || !el) return;
    const M = 8;
    const GAP = 4;
    const w = width === 'auto' ? el.offsetWidth : width;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const room = { below: vh - r.bottom - GAP - M, above: r.top - GAP - M, right: vw - r.right - GAP - M, left: r.left - GAP - M };
    const side = room.below >= h ? 'below' : room.above >= h ? 'above' : room.right >= w ? 'right' : room.left >= w ? 'left' : (Object.keys(room) as (keyof typeof room)[]).reduce((a, b) => (room[b] > room[a] ? b : a));
    const clamp = (v: number, max: number) => Math.max(M, Math.min(v, max - M));
    let top: number;
    let left: number;
    if (side === 'below' || side === 'above') {
      top = side === 'below' ? r.bottom + GAP : r.top - GAP - h;
      left = clamp(align === 'end' ? r.right - w : r.left, vw - w);
    } else {
      left = side === 'right' ? r.right + GAP : r.left - GAP - w;
      top = clamp(r.top, vh - h);
    }
    setPos({ top: clamp(top, vh - h), left: clamp(left, vw - w) });
  }, [anchor, width, align]);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node) && !anchor.current?.contains(e.target as Node))
        onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [anchor, onClose]);
  return createPortal(
    <div
      ref={ref}
      style={{ position: 'fixed', top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? 'visible' : 'hidden', width: width === 'auto' ? 'max-content' : width, maxWidth: 'calc(100vw - 16px)' }}
      className={cn('z-[80] overflow-hidden rounded-xl border border-line-2 bg-surface shadow-[0_12px_32px_-10px_rgba(0,0,0,0.25)]', !bare && 'p-2')}
    >
      {children}
    </div>,
    document.body,
  );
}
