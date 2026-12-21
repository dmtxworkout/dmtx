'use client';

import Link from 'next/link';
import { useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Popover } from '@/components/ui/popover';
import type { WorkoutUsage } from '@dmtx/schemas';

export interface UsageGroup {
  title: string;
  items: { id: string; name: string; href: string; note?: string }[];
}

/** Where a rutina is used, as the cell's groups: the programs and the skills that link it. */
export const workoutUsageGroups = (u: WorkoutUsage): UsageGroup[] => [
  { title: 'Programas', items: u.programs.map((p) => ({ id: p.id, name: p.name, href: `/programas/${p.id}` })) },
  { title: 'Skills', items: u.skills.map((sk) => ({ id: sk.id, name: sk.name, href: `/skills/${sk.id}` })) },
];

/**
 * «N usos ▾» in a table cell, with where the thing is used in a popover (like the library's): grouped by kind of
 * content, each row opening it. «—» when it is used nowhere. Its clicks never open the row.
 */
export function UsageCell({ groups, align = 'start', empty = <span className="text-faint-2">—</span> }: { groups: UsageGroup[]; /** Which edge of the button the popover hangs from. */ align?: 'start' | 'end'; /** What shows when it is used nowhere («—» in a table; nothing in a top bar). */ empty?: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const shown = groups.filter((g) => g.items.length);
  const n = shown.reduce((sum, g) => sum + g.items.length, 0);
  if (!n) return empty;
  return (
    <span onClick={(e) => e.stopPropagation()}>
      <button
        ref={ref}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cn(
          'inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[12px] font-medium text-ink transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30',
          open ? 'border-line-2 bg-surface-2' : 'border-transparent hover:border-line-2 hover:bg-surface',
        )}
      >
        {n} {n === 1 ? 'uso' : 'usos'}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3 text-ink-3" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} width="auto" align={align}>
          {/* As wide as its longest row, within reason: a name is cut before the popover gets wide. */}
          <div className="flex min-w-[11rem] max-w-[20rem] flex-col">
            {shown.map((g) => (
              <div key={g.title} className="py-1">
                <div className="px-2 pb-1 pt-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-2">{g.title}</div>
                {g.items.map((it) => (
                  <Link key={it.id} href={it.href} className="flex items-center justify-between gap-3 rounded-md px-2 py-1.5 text-[13px] text-ink hover:bg-surface-2">
                    <span className="truncate whitespace-nowrap font-medium">{it.name}</span>
                    {it.note && <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-muted">{it.note}</span>}
                  </Link>
                ))}
              </div>
            ))}
          </div>
        </Popover>
      )}
    </span>
  );
}
