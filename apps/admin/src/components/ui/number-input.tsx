'use client';

import type { InputHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import { Input } from './input';
import { Steppers, selectOnTap, stepped } from './steppers';

/** A number of a form, kept as it is typed (with a point or a comma) until the form reads it. */
export function NumberInput({ value, onValue, min = 0, max, step = 1, unit, className, inputClassName, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max' | 'step'> & { value: string; onValue: (v: string) => void; min?: number; max?: number; step?: number; unit?: string; inputClassName?: string }) {
  const go = (dir: 1 | -1) => {
    const text = value.trim();
    const now = Number(text.replace(',', '.'));
    // Empty, it starts at the first one there can be.
    if (!text) return onValue(String(min));
    if (!Number.isFinite(now)) return;
    // «9.90» goes on with its two decimals, and a comma stays a comma.
    const places = text.split(/[.,]/)[1]?.length ?? 0;
    const next = stepped(now, dir * step, min, max);
    const out = places ? next.toFixed(places) : String(next);
    onValue(text.includes(',') ? out.replace('.', ',') : out);
  };
  return (
    <span className={cn('relative block', className)}>
      <Input
        inputMode="decimal"
        {...props}
        {...selectOnTap}
        value={value}
        onChange={(e) => onValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
          e.preventDefault();
          go(e.key === 'ArrowUp' ? 1 : -1);
        }}
        className={cn('cursor-pointer focus:cursor-text', unit ? 'pr-12' : 'pr-7', inputClassName)}
      />
      <span className="pointer-events-none absolute inset-y-0 right-1.5 flex items-center gap-1">
        {unit && <span className="text-[12px] text-muted">{unit}</span>}
        <Steppers onStep={go} className="pointer-events-auto" />
      </span>
    </span>
  );
}
