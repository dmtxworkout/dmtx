'use client';

// A select in the portal's own clothes: a field-like button with the chosen
// option and a chevron, and under it a panel of options (a check on the current
// one), rendered at the document root so nothing clips it. Arrow keys move,
// Enter or Space pick, Escape closes; typing a letter jumps to an option. A long
// one can have a search on top (`search`): what is typed there narrows it down.
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

export interface DropdownOption<T extends string> {
  value: T;
  label: ReactNode;
  /** A word under the label (what the option means). */
  hint?: ReactNode;
  /** The heading it goes under; the options of a group go together. */
  group?: string;
  disabled?: boolean;
}

/** What an option is found by. */
const wordsOf = (o: DropdownOption<string>) => plain(typeof o.label === 'string' ? o.label : o.value);
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function Dropdown<T extends string>({
  value,
  options: all,
  onChange,
  disabled = false,
  placeholder = 'Elegir…',
  className,
  search,
  menuWidth = 0,
  'aria-label': ariaLabel,
}: {
  value: T | null;
  options: DropdownOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  /** With a search, which says this while it is empty. */
  search?: string;
  /** At least this wide, though the button is narrower. */
  menuWidth?: number;
  'aria-label'?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; width: number } | null>(null);
  const [query, setQuery] = useState('');
  const current = all.find((o) => o.value === value) ?? null;
  const options = query.trim() ? all.filter((o) => wordsOf(o).includes(plain(query.trim()))) : all;
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);

  const count = all.length;
  const chosen = all.findIndex((o) => o.value === value);
  // Under the button, as wide as it; above it when the bottom of the window is near.
  useLayoutEffect(() => {
    if (!open) return setPos(null);
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const height = search ? 346 : Math.min(count, 8) * 36 + 10;
    const below = window.innerHeight - r.bottom - 8 >= height || r.top < height;
    const width = Math.max(r.width, menuWidth);
    setPos({ ...(below ? { top: r.bottom + 4 } : { bottom: window.innerHeight - r.top + 4 }), left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), width });
    setQuery('');
    setActive(Math.max(0, chosen));
  }, [open, count, chosen, search, menuWidth]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!button.current?.contains(e.target as Node) && !panel.current?.contains(e.target as Node)) setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (!panel.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', () => setOpen(false));
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);
  // The active option stays in view while the arrows move it.
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const pick = (i: number) => {
    const o = options[i];
    if (!o || o.disabled) return;
    onChange(o.value);
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  const move = (dir: 1 | -1) => {
    if (!enabled.length) return;
    const at = enabled.indexOf(active);
    const next = at < 0 ? (dir > 0 ? enabled[0]! : enabled[enabled.length - 1]!) : enabled[(at + dir + enabled.length) % enabled.length]!;
    setActive(next);
  };
  /** In the search, what is typed is what is looked for. */
  const onSearchKey = (e: React.KeyboardEvent) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Tab'].includes(e.key)) onKeyDown(e);
    if (e.key === 'Escape') button.current?.focus({ preventScroll: true });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    const handled: Record<string, () => void> = {
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
      Home: () => setActive(enabled[0] ?? 0),
      End: () => setActive(enabled[enabled.length - 1] ?? 0),
      Enter: () => pick(active),
      ' ': () => pick(active),
      Escape: () => setOpen(false),
    };
    const run = handled[e.key];
    if (run) {
      e.preventDefault();
      run();
    } else if (e.key === 'Tab') setOpen(false);
    else if (e.key.length === 1 && /\S/.test(e.key)) {
      // Jump to the next option starting with the letter typed.
      const ch = e.key.toLowerCase();
      const from = enabled.indexOf(active);
      const order = [...enabled.slice(from + 1), ...enabled.slice(0, from + 1)];
      const hit = order.find((i) => wordsOf(options[i]!).startsWith(ch));
      if (hit !== undefined) setActive(hit);
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        // Focus without scrolling: inside a scaled canvas the browser would otherwise pan to the untransformed box.
        onMouseDown={(e) => {
          e.preventDefault();
          button.current?.focus({ preventScroll: true });
        }}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-label={ariaLabel}
        className={cn(
          'flex h-10 w-full items-center justify-between gap-2 rounded-lg border bg-surface px-3 text-left text-sm text-ink',
          'focus-visible:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/15 disabled:cursor-not-allowed disabled:opacity-50',
          open ? 'border-accent/40 ring-2 ring-accent/15' : 'border-line-2 hover:border-line-3',
          className,
        )}
      >
        <span className={cn('min-w-0 truncate', !current && 'text-muted-2')}>{current ? current.label : placeholder}</span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={cn('shrink-0 text-ink-3 transition-transform', open && 'rotate-180')}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={panel}
            style={{ position: 'fixed', ...pos }}
            className="z-[80] flex flex-col overflow-hidden rounded-xl border border-line-2 bg-surface shadow-[0_12px_32px_-10px_rgba(0,0,0,0.25)]"
          >
            {search && (
              <label className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3 text-ink-3">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="shrink-0">
                  <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" />
                </svg>
                <input
                  ref={(el) => el?.focus({ preventScroll: true })}
                  value={query}
                  placeholder={search}
                  aria-label={search}
                  aria-controls={`${id}-list`}
                  aria-activedescendant={options.length ? `${id}-opt-${active}` : undefined}
                  onChange={(e) => (setQuery(e.target.value), setActive(0))}
                  onKeyDown={onSearchKey}
                  className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-ink placeholder:text-muted focus:outline-none"
                />
              </label>
            )}
            <div id={`${id}-list`} role="listbox" aria-activedescendant={`${id}-opt-${active}`} className="max-h-[298px] overflow-y-auto p-1">
            {!options.length && <p className="px-2.5 py-2 text-[13px] text-ink-3">Sin resultados</p>}
            {options.map((o, i) => {
              const selected = o.value === value;
              return (
                <Fragment key={o.value}>
                {o.group && o.group !== options[i - 1]?.group && <div role="presentation" className={cn('px-2.5 pb-1 text-[11.5px] font-semibold text-ink-3', i ? 'pt-3' : 'pt-1.5')}>{o.group}</div>}
                <div
                  id={`${id}-opt-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={selected}
                  aria-disabled={o.disabled || undefined}
                  onMouseEnter={() => !o.disabled && setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(i)}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px]',
                    o.disabled ? 'cursor-not-allowed opacity-40' : active === i ? 'bg-surface-2 text-ink' : 'text-ink-2',
                    selected && 'font-semibold text-ink',
                  )}
                >
                  <span className="flex w-3.5 shrink-0 justify-center text-accent-dark">
                    {selected && (
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    )}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{o.label}</span>
                    {o.hint && <span className="text-[11px] font-normal text-muted">{o.hint}</span>}
                  </span>
                </div>
                </Fragment>
              );
            })}
          </div>
          </div>,
          document.body,
        )}
    </>
  );
}
