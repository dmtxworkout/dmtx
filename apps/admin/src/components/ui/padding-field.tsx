'use client';

// The room around something, as in YouSendIt's builders: up and down and at the
// sides, or each of the four on its own (the chain, whole or broken).
import { useState } from 'react';
import { ChainButton } from './chain-button';
import { NumberField } from './number-field';

export interface Sides {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
const EACH = [
  ['top', 'Arriba'],
  ['right', 'Derecha'],
  ['bottom', 'Abajo'],
  ['left', 'Izquierda'],
] as const;

export function PaddingField({ label = 'Padding', value, limits, onChange }: { label?: string; value: Sides; /** The highest one, up and down and at the sides. */ limits: { y: number; x: number }; onChange: (v: Sides) => void }) {
  const differ = value.top !== value.bottom || value.left !== value.right;
  const [apart, setApart] = useState(differ);
  // Undone back to different ones, they show apart too.
  const each = apart || differ;
  const field = (name: string, side: keyof Sides, put: (n: number) => Partial<Sides>) => (
    <div key={name} className="flex min-w-0 flex-col gap-1">
      <NumberField
        hideLabel
        label={`${label}, ${name.toLowerCase()}`}
        value={value[side]}
        min={0}
        max={side === 'top' || side === 'bottom' ? limits.y : limits.x}
        unit={each ? '' : 'px'}
        onChange={(n) => {
          if (n === null) return;
          // Edited apart, they stay so even when they come to match.
          setApart(each);
          onChange({ ...value, ...put(n) });
        }}
      />
      <span className={each ? 'text-center text-[11.5px] text-ink-3' : 'text-[11.5px] text-ink-3'}>{name}</span>
    </div>
  );
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-ink">{label}</span>
        <ChainButton
          linked={!each}
          label={each ? 'Unir los lados opuestos' : 'Separar los lados'}
          onClick={() => {
            // Two by two, the opposite ones are the same.
            if (differ) onChange({ top: value.top, bottom: value.top, left: value.left, right: value.left });
            setApart(!each);
          }}
        />
      </div>
      {each ? (
        <div className="grid grid-cols-4 gap-2">{EACH.map(([side, name]) => field(name, side, (n) => ({ [side]: n })))}</div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {field('Arriba y abajo', 'top', (n) => ({ top: n, bottom: n }))}
          {field('Derecha e izquierda', 'left', (n) => ({ left: n, right: n }))}
        </div>
      )}
    </div>
  );
}
