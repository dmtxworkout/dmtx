'use client';

import { useQuery } from '@tanstack/react-query';
import type { VariantRef } from '@dmtx/schemas';
import { api } from '@/lib/api';

/** The variants an admin created («Gym», «Casa», …), in order; empty while loading. */
export function useVariants(): VariantRef[] {
  const q = useQuery({ queryKey: ['taxonomy'], queryFn: () => api.taxonomy.get(), staleTime: 60_000 });
  return q.data?.variants ?? [];
}

/** «Gym · Casa» for a rutina's variants; `—` when it has none. */
export const variantNames = (vs: { name: string }[]) => vs.map((v) => v.name).join(' · ') || '—';

/**
 * The variants as stacked buttons with a tick, any number of them on (a
 * rutina can be done in several places). `invalid` paints them red (a form
 * that asked for one). Without any variant created yet it says where to make one.
 */
export function VariantPicker({ value, onChange, invalid = false, size = 'md' }: { value: string[]; onChange: (next: string[]) => void; invalid?: boolean; size?: 'md' | 'sm' }) {
  const options = useVariants();
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  if (!options.length) return <p className="text-[12px] text-ink-3">Aún no hay variantes. Créalas en Variantes (Gym, Casa, …).</p>;
  return (
    <div className={size === 'sm' ? 'flex flex-wrap gap-1.5' : 'flex flex-col gap-2'}>
      {options.map((v) => {
        const on = value.includes(v.id);
        return (
          <button
            key={v.id}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(v.id)}
            className={`flex items-center gap-2.5 rounded-lg border transition-colors ${size === 'sm' ? 'h-8 px-2.5 text-[13px]' : 'h-10 px-3 text-[14px]'} ${on ? 'border-ink bg-surface-2 font-semibold text-ink' : invalid ? 'border-red-400 bg-surface text-ink-2 hover:border-ink-3' : 'border-line-2 bg-surface text-ink-2 hover:border-ink-3'}`}
          >
            <span aria-hidden className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border text-[10px] leading-none ${on ? 'border-ink bg-ink text-white' : 'border-line-2 bg-surface'}`}>
              {on ? '✓' : ''}
            </span>
            {v.name}
          </button>
        );
      })}
    </div>
  );
}
