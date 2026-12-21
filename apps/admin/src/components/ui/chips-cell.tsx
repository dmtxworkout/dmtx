'use client';

import { useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { Popover } from '@/components/ui/popover';

const chip = 'inline-flex items-center whitespace-nowrap rounded-full border border-line-2 bg-surface px-2 text-[12px] font-semibold leading-5 text-ink-2';

/**
 * A list of names in a table cell (a rutina's variants, an exercise's muscles), each a chip: the
 * first `max` in the row and, past that, a «+N» chip whose popover lists the rest while the pointer
 * is on it (or it has the focus). Its clicks never open the row. «—» when the list is empty.
 */
export function ChipsCell({ names, max = 2 }: { names: string[]; max?: number }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // The popover hangs a few pixels under the chip: a short grace lets the pointer cross into it.
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = () => {
    if (closing.current) clearTimeout(closing.current);
    closing.current = null;
    setOpen(true);
  };
  const hide = () => {
    if (closing.current) clearTimeout(closing.current);
    closing.current = setTimeout(() => setOpen(false), 120);
  };
  if (!names.length) return <span className="text-faint-2">—</span>;
  const shown = names.slice(0, max);
  const rest = names.slice(max);
  return (
    <span className="flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()}>
      {shown.map((n) => (
        <span key={n} className={chip}>
          {n}
        </span>
      ))}
      {rest.length > 0 && (
        <>
          <button ref={ref} type="button" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} aria-expanded={open} aria-label={`${rest.length} más: ${rest.join(', ')}`} className={cn(chip, 'cursor-default transition-colors', open && 'border-ink bg-ink text-white')}>
            +{rest.length}
          </button>
          {open && (
            <Popover anchor={ref} onClose={() => setOpen(false)} width="auto">
              <div className="flex min-w-[8rem] max-w-[16rem] flex-col py-1" onMouseEnter={show} onMouseLeave={hide}>
                {rest.map((n) => (
                  <span key={n} className="truncate px-2 py-1.5 text-[13px] font-medium text-ink">
                    {n}
                  </span>
                ))}
              </div>
            </Popover>
          )}
        </>
      )}
    </span>
  );
}
