import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** A part of a settings column, from side to side with a line under it: its title, what goes at the end of its row, and its fields. */
export function Section({ title, aside, children, className }: { title?: ReactNode; aside?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col gap-3.5 border-b border-line px-5 py-4', className)}>
      {(title || aside) && (
        <div className="flex min-h-7 items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

/** At the end of a section's row: adds what it is about (+), or takes it off (×). */
export function SectionToggle({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={cn('flex h-7 w-7 items-center justify-center rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30', on ? 'text-ink-3 hover:bg-line-4 hover:text-accent-dark' : 'text-accent hover:bg-accent-tint/50')}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d={on ? 'M18 6 6 18M6 6l12 12' : 'M12 5v14M5 12h14'} />
      </svg>
    </button>
  );
}
