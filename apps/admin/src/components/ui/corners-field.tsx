'use client';

// How round the corners of something are: one number for the four, or each on its own (the chain, whole or broken).
import { useState } from 'react';
import { fourCorners, joinCorners, type Corners } from '@dmtx/schemas';
import { ChainButton } from './chain-button';
import { NumberField } from './number-field';

/** Around it from the first, each with its own drawn. */
const EACH = [
  ['tl', 'arriba a la izquierda', 'M4 20v-6A10 10 0 0 1 14 4h6'],
  ['tr', 'arriba a la derecha', 'M4 4h6a10 10 0 0 1 10 10v6'],
  ['br', 'abajo a la derecha', 'M20 4v6a10 10 0 0 1-10 10H4'],
  ['bl', 'abajo a la izquierda', 'M20 20h-6A10 10 0 0 1 4 10V4'],
] as const;

/** With `auto` it can be left unset (null), and is so again when it matches it. On a line of its own: apart, the four take the one's place and nothing moves. */
export function CornersField({ label = 'Redondeo', value, auto, max, onChange }: { label?: string; value: Corners | null; auto?: Corners; max: number; onChange: (v: Corners | null) => void }) {
  const shown = value ?? auto ?? 0;
  const c = fourCorners(shown);
  const base = auto === undefined ? null : fourCorners(auto);
  const differ = typeof shown !== 'number';
  const [apart, setApart] = useState(differ);
  // Undone back to different ones, they show apart too.
  const each = apart || differ;
  const put = (v: Corners) => onChange(base && EACH.every(([k]) => fourCorners(v)[k] === base[k]) ? null : v);
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[13px] font-semibold text-ink">{label}</span>
        <ChainButton
          linked={!each}
          label={each ? 'Unir las esquinas' : 'Separar las esquinas'}
          onClick={() => {
            if (differ) put(c.tl);
            setApart(!each);
          }}
        />
      </div>
      {each ? (
        <div className="grid grid-cols-4 gap-2">
          {EACH.map(([k, name, d]) => (
            <NumberField
              key={k}
              hideLabel
              label={`${label}, ${name}`}
              value={c[k]}
              auto={base?.[k]}
              min={0}
              max={max}
              unit={
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                  <path d={d} />
                </svg>
              }
              onChange={(n) => {
                const own = n ?? base?.[k];
                if (own === undefined) return;
                // Edited apart, they stay so even when they come to match.
                setApart(true);
                put(joinCorners({ ...c, [k]: own }));
              }}
            />
          ))}
        </div>
      ) : (
        <NumberField hideLabel label={label} value={value === null ? null : c.tl} auto={typeof auto === 'number' ? auto : undefined} min={0} max={max} unit="px" onChange={(n) => (n === null ? auto !== undefined && onChange(null) : put(n))} />
      )}
    </div>
  );
}
