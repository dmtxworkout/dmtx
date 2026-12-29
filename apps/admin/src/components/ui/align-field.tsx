'use client';

// Where something goes, picked by its icon as in YouSendIt's builders: across
// (left, center, right) or, with `vertical`, up and down.
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

const START = (
  <>
    <rect x="6" y="4" width="16" height="6" rx="2" />
    <rect x="6" y="14" width="9" height="6" rx="2" />
    <path d="M2 2v20" />
  </>
);
const CENTER = <path d="M12 2v20M8 10H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4M16 10h4a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-4M8 20H7a2 2 0 0 1-2-2v-2a2 2 0 0 1 2-2h1M16 14h1a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-1" />;
const END = (
  <>
    <rect x="2" y="4" width="16" height="6" rx="2" />
    <rect x="9" y="14" width="9" height="6" rx="2" />
    <path d="M22 22V2" />
  </>
);
const ACROSS = [
  { value: 'left', label: 'Izquierda', icon: START },
  { value: 'center', label: 'Centro', icon: CENTER },
  { value: 'right', label: 'Derecha', icon: END },
] as const;
const DOWN = [
  { value: 'top', label: 'Arriba', icon: START },
  { value: 'center', label: 'Centro', icon: CENTER },
  { value: 'bottom', label: 'Abajo', icon: END },
] as const;

type Across = (typeof ACROSS)[number]['value'];
type Down = (typeof DOWN)[number]['value'];

function Choice<T extends string>({ label, hideLabel, options, value, onChange, turned }: { label: string; hideLabel: boolean; options: readonly { value: T; label: string; icon: ReactNode }[]; value: T; onChange: (v: T) => void; turned: boolean }) {
  return (
    <div className="flex flex-col gap-1.5">
      {!hideLabel && <span className="text-[13px] font-semibold text-ink">{label}</span>}
      <div role="radiogroup" aria-label={label} className="grid grid-cols-3 gap-1 rounded-[10px] bg-line-3 p-1">
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={o.value === value} title={o.label} aria-label={o.label} onClick={() => onChange(o.value)} className={cn('flex h-[30px] items-center justify-center rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30', o.value === value ? 'bg-surface text-accent shadow-[0_1px_2px_rgba(26,26,26,0.12)]' : 'text-ink-2 hover:bg-surface/60 hover:text-ink')}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {/* Up and down are the same icons with their axes swapped. */}
              <g transform={turned ? 'matrix(0 1 1 0 0 0)' : undefined}>{o.icon}</g>
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}

export const AlignField = ({ label = 'Alineación', hideLabel = false, value, onChange }: { label?: string; /** Under a title that already says it. */ hideLabel?: boolean; value: Across; onChange: (v: Across) => void }) => <Choice label={label} hideLabel={hideLabel} options={ACROSS} value={value} onChange={onChange} turned={false} />;
/** Under a title that already says what it is. */
export const PlaceField = ({ label, value, onChange }: { label: string; value: Down; onChange: (v: Down) => void }) => <Choice label={label} hideLabel options={DOWN} value={value} onChange={onChange} turned />;
