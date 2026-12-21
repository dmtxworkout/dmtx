'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export interface ActionItem {
  label: ReactNode;
  onSelect: () => void;
  /** Red text: a destructive action. */
  danger?: boolean;
  disabled?: boolean;
}

/** "Acciones ▾": a small menu of secondary actions for a record's page (or a "···" in a bulk bar). */
export function ActionsMenu({
  label = 'Acciones',
  items,
  chevron = true,
  align = 'right',
  size,
  ariaLabel,
  className,
  menuClassName,
}: {
  label?: ReactNode;
  items: ActionItem[];
  chevron?: boolean;
  align?: 'left' | 'right';
  size?: 'sm' | 'default';
  ariaLabel?: string;
  /** Extra classes for the button (e.g. the accent pill of a selection count). */
  className?: string;
  /** Extra classes for the dropped menu (e.g. a wider one). */
  menuClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  // The menu lives at the document root (a table or card with overflow hidden
  // would clip it), placed under the button.
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) return setPos(null);
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos(align === 'right' ? { top: r.bottom + 4, right: window.innerWidth - r.right } : { top: r.bottom + 4, left: r.left });
  }, [open, align]);
  // Without room below (near the bottom of the window), the menu opens above the button instead.
  useLayoutEffect(() => {
    if (!pos || !menu.current || !ref.current) return;
    const m = menu.current.getBoundingClientRect();
    const r = ref.current.getBoundingClientRect();
    if (m.bottom > window.innerHeight - 8 && r.top - m.height - 4 > 8 && pos.top > r.top) setPos({ ...pos, top: r.top - m.height - 4 });
  }, [pos]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node) && !menu.current?.contains(e.target as Node)) setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (!menu.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <Button type="button" variant="outline" size={size} className={className} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label={ariaLabel}>
        {label}
        {chevron && (
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cn('ml-1.5 opacity-60 transition-transform', open && 'rotate-180')}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
        )}
      </Button>
      {open && pos && createPortal(
        <div
          ref={menu}
          role="menu"
          style={{ position: 'fixed', ...pos }}
          className={cn('z-[80] w-52 rounded-xl border border-line-2 bg-surface p-1 shadow-[0_12px_32px_-10px_rgba(0,0,0,0.25)]', menuClassName)}
        >
          {items.map((it, i) => (
            <button
              key={i}
              type="button"
              role="menuitem"
              disabled={it.disabled}
              onClick={() => {
                setOpen(false);
                it.onSelect();
              }}
              className={cn('whitespace-nowrap', 
                'flex w-full items-center whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left text-[13px] font-semibold disabled:opacity-50',
                it.danger ? 'text-accent-dark hover:bg-red-50' : 'text-ink-2 hover:bg-surface-2',
              )}
            >
              {it.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
