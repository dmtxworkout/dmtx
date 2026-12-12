'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { ActionsMenu, type ActionItem } from '@/components/ui/actions-menu';

/**
 * The list pages' table, the same on every one (Rutinas, Ejercicios, Programas…): a white area
 * under the page header, a borderless table whose rows are divided by lines, and a grey rounded
 * header bar that stays at the top while the rows scroll. With rows ticked, the bar turns into the
 * selection bar: a «N seleccionadas ▾» pill on the left, the actions on the right.
 */

/** The scrolling white area that holds the table (and, at its bottom, the page pill). */
export function ListBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('relative min-h-0 flex-1 overflow-y-auto bg-surface px-6 pb-6', className)}>{children}</div>;
}

/** A column label in the header bar. */
export const TABLE_LABEL = 'font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-muted-2';

/**
 * The header bar. `cols` is the table's grid (the same string the rows use); the children are
 * its cells — the column labels, or the selection bar in their place.
 */
export function TableHead({ cols, children, className }: { cols: string; children: ReactNode; className?: string }) {
  return (
    // A white strip around the grey bar, so no row shows at its rounded corners while it is stuck.
    <div className="sticky top-0 z-10 bg-surface pb-1 pt-3">
      <div className={cn('grid h-11 rounded-lg bg-surface-2', cols, className)}>{children}</div>
    </div>
  );
}

/** The column labels of a header, in order; an empty string leaves the cell blank. */
export function TableLabels({ labels, right = [] }: { labels: string[]; right?: number[] }) {
  return (
    <>
      {labels.map((h, i) => (
        <span key={i} className={cn(TABLE_LABEL, right.includes(i) && 'text-right')}>
          {h}
        </span>
      ))}
    </>
  );
}

/** A row's classes: divided by a line, lit on hover; `on` paints a ticked row. */
export function rowClass(cols: string, { on = false, clickable = true, className }: { on?: boolean; clickable?: boolean; className?: string } = {}) {
  return cn('group grid border-b border-line py-2.5 text-sm transition-colors', cols, clickable && 'cursor-pointer', on ? 'bg-accent-tint/40' : 'hover:bg-surface-2', className);
}

/**
 * The selection bar's left side: «3 seleccionadas ▾», whose menu selects every row of the page
 * or clears the selection. `actions` go to the right end of the bar.
 */
export function SelectionBar({
  count,
  noun,
  pageCount,
  allSelected,
  onSelectPage,
  onClear,
  actions,
  span,
}: {
  count: number;
  /** [singular, plural], agreed with the noun: ['seleccionada', 'seleccionadas'] for rutinas. */
  noun: [string, string];
  pageCount: number;
  allSelected: boolean;
  onSelectPage: () => void;
  onClear: () => void;
  actions?: ReactNode;
  /** How many grid columns the bar spans after the checkbox (the rest of the row). */
  span: number;
}) {
  const items: ActionItem[] = [
    ...(!allSelected ? [{ label: `Seleccionar ${pageCount === 1 ? 'la' : 'las'} ${pageCount} de esta página`, onSelect: onSelectPage }] : []),
    { label: 'Quitar la selección', onSelect: onClear },
  ];
  return (
    <div className="flex items-center gap-2" style={{ gridColumn: `span ${span} / span ${span}` }}>
      <ActionsMenu
        label={`${count} ${count === 1 ? noun[0] : noun[1]}`}
        align="left"
        size="sm"
        className="border-accent font-semibold text-accent hover:bg-accent-tint/50"
        items={items}
      />
      {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
    </div>
  );
}
