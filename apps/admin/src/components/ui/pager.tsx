'use client';

import { cn } from '@/lib/utils';

/**
 * The page control of a list: a small pill with previous / next and «1–25 de 312». `sticky` keeps it
 * in view at the bottom of the scrolling area it sits in (leave room under the rows so it never
 * covers the last one); otherwise it sits in the flow.
 */
export function Pager({
  page,
  pageSize,
  total,
  onPage,
  sticky = false,
  className,
}: {
  /** 1-based. */
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  sticky?: boolean;
  className?: string;
}) {
  if (total <= 0) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  const chevron = (d: 'left' | 'right') => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d === 'left' ? <path d="m15 18-6-6 6-6" /> : <path d="m9 18 6-6-6-6" />}
    </svg>
  );
  return (
    <nav
      aria-label="Páginas"
      className={cn(
        'flex w-fit items-center gap-1 rounded-full border border-line-2 bg-surface p-1 text-[13px] text-ink shadow-[0_8px_24px_-8px_rgba(0,0,0,0.25)]',
        sticky && 'sticky bottom-4 z-20',
        className,
      )}
    >
      <button
        type="button"
        aria-label="Página anterior"
        onClick={() => onPage(page - 1)}
        disabled={start <= 1}
        className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-surface-2 disabled:opacity-30 disabled:hover:bg-transparent"
      >
        {chevron('left')}
      </button>
      <span className="px-2 font-semibold tabular-nums" aria-live="polite">
        {start.toLocaleString('es')}–{end.toLocaleString('es')} <span className="font-normal text-muted">de {total.toLocaleString('es')}</span>
      </span>
      <button
        type="button"
        aria-label="Página siguiente"
        onClick={() => onPage(page + 1)}
        disabled={end >= total}
        className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-surface-2 disabled:opacity-30 disabled:hover:bg-transparent"
      >
        {chevron('right')}
      </button>
    </nav>
  );
}
