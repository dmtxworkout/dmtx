import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** A number, how it moved from the period before (when there is one to compare with), and what it is made of. */
export function Tile({
  label,
  value,
  now,
  before,
  show = String,
  since = 'antes',
  percent = true,
  goodUp = true,
  moved,
  children,
}: {
  label: string;
  value: string;
  now?: number;
  before?: number;
  show?: (n: number) => string;
  since?: string;
  /** How much it moved, in %; not for what is a % already. */
  percent?: boolean;
  /** Going up is good news. */
  goodUp?: boolean;
  /** Said in place of the comparison. */
  moved?: ReactNode;
  children: ReactNode;
}) {
  const up = (now ?? 0) > (before ?? 0);
  const change = percent && before && now !== undefined ? `${Math.round((Math.abs(now - before) / before) * 100)}%` : null;
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface px-[18px] py-4 shadow-card">
      <span className="text-[13px] font-semibold text-ink-3">{label}</span>
      <span className="truncate text-[28px] font-bold leading-none tracking-[-0.03em]">{value}</span>
      <span className="flex flex-wrap items-baseline gap-x-1.5 text-[13px] text-ink-3">
        {moved ??
          (now === undefined || before === undefined ? (
            'Sin datos para comparar'
          ) : now === before ? (
            'Sin cambios'
          ) : (
            <>
              {(change || !percent) && (
                <span className={cn('font-semibold', up === goodUp ? 'text-[#276b34]' : 'text-accent-dark')}>
                  {up ? '↑ Subió' : '↓ Bajó'}
                  {change && ` ${change}`}
                </span>
              )}
              <span>
                {show(before)} {since}
              </span>
            </>
          ))}
      </span>
      <span className="border-t border-line-3 pt-2 text-[13px] text-ink-3">{children}</span>
    </div>
  );
}
