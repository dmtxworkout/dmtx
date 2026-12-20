'use client';

import { VARIANT, VARIANT_LABEL, type Variant } from '@dmtx/schemas';

/**
 * Gym and Casa as two stacked buttons with a tick, none ticked until the admin
 * chooses. `multiple` lets both be on (a program with two variants); otherwise
 * ticking one clears the other (a rutina has a single variant). `meta` adds a
 * note after a label («2 semanas · 10 días»); `keepOne` refuses to untick the
 * last one ticked.
 */
export function VariantPicker({ value, onChange, multiple = false, invalid = false, keepOne = false, meta }: { value: Set<Variant>; onChange: (next: Set<Variant>) => void; multiple?: boolean; invalid?: boolean; keepOne?: boolean; meta?: Partial<Record<Variant, string>> }) {
  const toggle = (v: Variant) => {
    if (keepOne && value.has(v) && value.size === 1) return;
    const next = new Set(multiple ? value : []);
    if (value.has(v)) next.delete(v);
    else next.add(v);
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-2">
      {VARIANT.map((v) => {
        const on = value.has(v);
        return (
          <button
            key={v}
            type="button"
            aria-pressed={on}
            title={keepOne && on && value.size === 1 ? 'El programa necesita al menos una variante' : undefined}
            onClick={() => toggle(v)}
            className={`flex h-10 items-center gap-2.5 rounded-lg border px-3 text-[14px] transition-colors ${on ? 'border-ink bg-surface-2 font-semibold text-ink' : invalid ? 'border-red-400 bg-surface text-ink-2 hover:border-ink-3' : 'border-line-2 bg-surface text-ink-2 hover:border-ink-3'}`}
          >
            <span aria-hidden className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border text-[10px] leading-none ${on ? 'border-ink bg-ink text-white' : 'border-line-2 bg-surface'}`}>
              {on ? '✓' : ''}
            </span>
            {VARIANT_LABEL[v]}
            {meta?.[v] && <span className="truncate text-[12px] font-normal text-ink-3">{meta[v]}</span>}
          </button>
        );
      })}
    </div>
  );
}
