'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

/**
 * A dark tooltip centred above whatever it wraps, on hover or focus: its name
 * and, when given, a line more. Rendered at the document root from the
 * wrapper's rect, so a scrolling table neither clips it nor grows to fit it.
 */
export function Tooltip({ label, description, children, className }: { label: string; description?: ReactNode; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setTip({ x: r.left + r.width / 2, y: r.top });
  };
  const hide = () => setTip(null);
  // Native listeners, not React's: a menu the wrapped button opens is portaled to the body, so in React's tree it is
  // still "inside" and hovering its items would keep the tip up; in the DOM the pointer has left. A click hides it too.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.addEventListener('mouseenter', show);
    el.addEventListener('mouseleave', hide);
    el.addEventListener('mousedown', hide);
    el.addEventListener('focusin', show);
    el.addEventListener('focusout', hide);
    return () => {
      el.removeEventListener('mouseenter', show);
      el.removeEventListener('mouseleave', hide);
      el.removeEventListener('mousedown', hide);
      el.removeEventListener('focusin', show);
      el.removeEventListener('focusout', hide);
    };
  }, []);
  // Centred, but kept inside the viewport (the last column's tooltip would run off the right edge).
  const tipRef = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    if (!tip || !tipRef.current) {
      setShift(0);
      return;
    }
    const half = tipRef.current.offsetWidth / 2;
    const margin = 8;
    setShift(Math.min(0, window.innerWidth - margin - (tip.x + half)) + Math.max(0, margin - (tip.x - half)));
  }, [tip]);
  return (
    <>
      <span ref={ref} className={cn('inline-flex', className)}>
        {children}
      </span>
      {tip &&
        createPortal(
          <span
            ref={tipRef}
            role="tooltip"
            style={{ position: 'fixed', left: tip.x + shift, top: tip.y - 6 }}
            className={cn('pointer-events-none z-[90] -translate-x-1/2 -translate-y-full rounded-md bg-ink px-2 py-1 text-[11.5px] font-medium text-white shadow', description ? 'w-max max-w-[260px] whitespace-normal' : 'whitespace-nowrap')}
          >
            {label}
            {description && <span className="mt-0.5 block font-normal leading-snug text-white/70">{description}</span>}
          </span>,
          document.body,
        )}
    </>
  );
}

/**
 * A small icon-only button with its name in a dark tooltip centred above it
 * on hover or focus (Shopify's row actions). `label` is also the accessible
 * name.
 */
export function IconButton({
  label,
  children,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  children: ReactNode;
}) {
  return (
    <Tooltip label={label}>
      <button
        type="button"
        aria-label={label}
        className={cn(
          'inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-ink-3 transition-colors hover:border-line-2 hover:bg-surface hover:text-ink hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-40 disabled:hover:border-transparent disabled:hover:bg-transparent disabled:hover:shadow-none',
          className,
        )}
        {...props}
      >
        {children}
      </button>
    </Tooltip>
  );
}
