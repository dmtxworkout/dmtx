'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * A number with its unit. It applies as it is typed while it is within the
 * limits, and is brought into them on leaving. With `auto` it can be emptied
 * (null), and then shows that one in gray.
 */
export function NumberField({ label, value, auto, min, max, step = 1, unit = '', onChange, hideLabel = false, className }: { label: string; value: number | null; auto?: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number | null) => void; hideLabel?: boolean; className?: string }) {
  // Only while it is being typed; otherwise what shows is the value (an undo, another block).
  const [typed, setTyped] = useState<string | null>(null);
  const read = (t: string) => (t.trim() === '' ? null : Number(t.replace(',', '.')));
  return (
    <label className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      {!hideLabel && <span className="truncate text-[13px] font-semibold text-ink">{label}</span>}
      <span className="flex h-[38px] items-center rounded-[10px] border border-line-2 bg-surface pr-2.5 focus-within:border-accent/40">
        <input
          type="number"
          inputMode="decimal"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={typed ?? value ?? ''}
          placeholder={auto === undefined ? undefined : String(auto)}
          onChange={(e) => {
            setTyped(e.target.value);
            const n = read(e.target.value);
            if (n === null ? auto !== undefined : n >= min && n <= max) onChange(n);
          }}
          onBlur={() => {
            const n = typed === null ? null : read(typed);
            if (n !== null && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
            setTyped(null);
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="h-full w-full min-w-0 bg-transparent pl-3 text-[14px] text-ink placeholder:text-muted focus:outline-none"
        />
        {unit && <span className="shrink-0 text-[12px] text-ink-3">{unit}</span>}
      </span>
    </label>
  );
}

export function SliderField({ label, value, min, max, step = 1, unit = '%', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex justify-between text-[13px]">
        <span className="font-semibold text-ink">{label}</span>
        <span className="tabular-nums text-ink-3">
          {Math.round(value)}
          {unit}
        </span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-accent" />
    </label>
  );
}
