'use client';

import { useCallback, useRef, useState } from 'react';
import { PRESETS, earliestDay, rangeLabel, todayInEcuador, type Period } from '@/lib/period';
import { cn } from '@/lib/utils';
import { Popover } from '@/components/ui/popover';

const pad = (n: number) => String(n).padStart(2, '0');
const Icon = ({ paths, className }: { paths: string[]; className?: string }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
    {paths.map((d) => (
      <path key={d} d={d} />
    ))}
  </svg>
);

/** The period of the whole page (as in YouSendIt): quick choices beside a calendar where a day, or a first and a last one, is picked. */
export function PeriodFilter({ period, onChange, all }: { period: Period | null; onChange: (query: string) => void; /** Offers no period at all, called this (`period` null, and an empty query). */ all?: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const pick = (query: string) => {
    onChange(query);
    close();
    button.current?.focus();
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          'inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border bg-surface px-3 text-[13px] font-semibold text-ink outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent/30',
          open ? 'border-accent' : 'border-line-2',
        )}
      >
        {/* calendar-days and chevron-down */}
        <Icon paths={['M8 2v4', 'M16 2v4', 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M3 10h18', 'M8 14h.01', 'M12 14h.01', 'M16 14h.01', 'M8 18h.01', 'M12 18h.01', 'M16 18h.01']} className="text-ink-3" />
        {period ? (PRESETS.find((p) => p.key === period.preset)?.label ?? rangeLabel(period.from, period.to)) : all}
        <Icon paths={['m6 9 6 6 6-6']} className={cn('text-ink-3 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <Popover anchor={button} onClose={close} width={500} align="end" bare>
          <div role="dialog" aria-label="Fechas" className="flex">
            <ul className="flex w-[176px] shrink-0 flex-col gap-0.5 border-r border-line p-2">
              {[...(all ? [{ key: null, label: all }] : []), ...PRESETS].map((p) => {
                const on = p.key ? period?.preset === p.key : !period;
                return (
                <li key={p.key ?? 'all'}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => pick(p.key ? `periodo=${p.key}` : '')}
                    className={cn(
                      'w-full rounded-lg px-3 py-1.5 text-left text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                      on ? 'bg-accent-tint font-semibold text-accent-dark' : 'font-medium text-ink hover:bg-surface-2',
                    )}
                  >
                    {p.label}
                  </button>
                </li>
                );
              })}
            </ul>
            <Calendar chosen={period?.preset ? null : period} month={period?.to ?? todayInEcuador()} onPick={(from, to) => pick(`desde=${from}&hasta=${to}`)} />
          </div>
        </Popover>
      )}
    </>
  );
}

function Calendar({ chosen, month: opened, onPick }: { chosen: { from: string; to: string } | null; month: string; onPick: (from: string, to: string) => void }) {
  const today = todayInEcuador();
  const earliest = earliestDay();
  const [{ y, m }, setMonth] = useState({ y: Number(opened.slice(0, 4)), m: Number(opened.slice(5, 7)) - 1 });
  // A range being picked: the first day clicked, until the second.
  const [anchor, setAnchor] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const key = (day: number) => `${y}-${pad(m + 1)}-${pad(day)}`;
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  // Weeks start on Monday.
  const lead = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7;
  const span = anchor ? [anchor, over ?? anchor].sort() : chosen ? [chosen.from, chosen.to] : null;
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m + n, 1));
    setMonth({ y: d.getUTCFullYear(), m: d.getUTCMonth() });
  };
  const pick = (day: string) => {
    if (!anchor) {
      setAnchor(day);
      return;
    }
    onPick(...((anchor <= day ? [anchor, day] : [day, anchor]) as [string, string]));
  };
  const name = new Intl.DateTimeFormat('es', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m, 1)));
  const arrow = 'flex h-8 w-8 items-center justify-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink disabled:pointer-events-none disabled:opacity-30';
  return (
    <div className="flex flex-1 flex-col gap-2 p-3">
      <div className="flex items-center justify-between">
        <button type="button" aria-label="Mes anterior" disabled={key(1) <= earliest} onClick={() => shift(-1)} className={arrow}>
          <Icon paths={['m15 18-6-6 6-6']} />
        </button>
        <span aria-live="polite" className="text-[13px] font-semibold first-letter:uppercase">
          {name} {y}
        </span>
        <button type="button" aria-label="Mes siguiente" disabled={key(days) >= today} onClick={() => shift(1)} className={arrow}>
          <Icon paths={['m9 18 6-6-6-6']} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center" onMouseLeave={() => setOver(null)}>
        {['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do'].map((d) => (
          <span key={d} className="py-1 text-[12px] font-semibold text-ink-3">
            {d}
          </span>
        ))}
        {Array.from({ length: days }, (_, i) => {
          const day = key(i + 1);
          const edge = !!span && (day === span[0] || day === span[1]);
          const inside = !!span && day > span[0]! && day < span[1]!;
          return (
            <button
              key={day}
              type="button"
              disabled={day < earliest || day > today}
              aria-label={rangeLabel(day, day)}
              aria-pressed={edge || inside}
              style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
              onClick={() => pick(day)}
              onMouseEnter={() => setOver(day)}
              onFocus={() => setOver(day)}
              className={cn(
                'h-8 rounded-lg text-[13px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:pointer-events-none disabled:text-faint-2',
                edge ? 'bg-accent font-semibold text-white' : inside ? 'rounded-none bg-accent-tint text-accent-dark' : cn('text-ink hover:bg-line-3', day === today && 'font-bold ring-1 ring-inset ring-line-2'),
              )}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <p className="mt-auto text-[12px] text-ink-3">{anchor ? 'Elige el último día, o el mismo otra vez para ver solo ese.' : 'Elige un día, o el primero y el último.'}</p>
    </div>
  );
}
