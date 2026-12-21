'use client';

// The builder's small pieces: the floating card, its sections, the segmented
// control, the connectors between nodes and the publish bar.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Popover } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ActionsMenu, type ActionItem } from '@/components/ui/actions-menu';
import { Tooltip } from '@/components/ui/icon-button';

/** A rounded white section inside the floating card. */
export function Panel({ title, children, className, dashed = false }: { title?: ReactNode; children: ReactNode; className?: string; dashed?: boolean }) {
  return (
    <section className={cn('flex flex-col gap-3 rounded-[14px] border p-4', dashed ? 'border-dashed border-faint-2' : 'border-line', className)}>
      {title && <h3 className="text-[14px] font-semibold text-ink">{title}</h3>}
      {children}
    </section>
  );
}

/** A labelled row inside a panel: the label left, the control right. */
export function Row({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[13px] font-semibold text-ink">{label}</span>
        {hint && <span className="text-[12px] leading-snug text-ink-3">{hint}</span>}
      </span>
      <span className="flex shrink-0 items-center">{children}</span>
    </div>
  );
}

/** «Gym | Casa», «Texto | Video»: one of a few, the chosen one white on the grey track. */
export function Seg<T extends string>({ value, options, onChange, size = 'md', label }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; size?: 'sm' | 'md'; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-0.5 rounded-[10px] bg-line-3 p-[3px]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded-lg border-0 text-[13px] transition-colors',
            size === 'sm' ? 'h-7 px-3' : 'h-[30px] px-3.5',
            o.value === value ? 'bg-surface font-semibold text-ink shadow-[0_1px_2px_rgba(26,26,26,0.08)]' : 'text-ink-2 hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A labelled text field, the card's own look. */
export function Field({ label, children, htmlFor }: { label: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-semibold text-ink">
        {label}
      </label>
      {children}
    </div>
  );
}

export const inputClass = 'h-[38px] w-full rounded-[10px] border border-line-2 bg-surface px-3 text-[14px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/20';

/** The vertical line between two nodes. */
/** One gap for the whole canvas (between any two nodes, a pill and its node, a node and a «+»): room for a node's toolbar above it. */
export const GAP = 48;

export const Wire = ({ h = GAP, dashed = false }: { h?: number; dashed?: boolean }) => (
  <div aria-hidden style={{ height: h }} className={cn('w-0.5 shrink-0', dashed ? 'w-0 border-l-2 border-dashed border-faint-2' : 'bg-faint-2')} />
);

/**
 * The gate a shared thing opens on (like YouSendIt's universal content): what
 * else uses it, a primary «Editar globalmente», an optional way to edit only here,
 * a line that explains both, and quiet links under it.
 */
export function SharedGate({ name, where, primary, secondary, explain, children }: { /** Only when it differs from the card's title (a saved block's own name). */ name?: string; where?: ReactNode; primary: { label: string; onClick: () => void }; secondary?: { label: string; onClick: () => void }; explain: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      {(name || where) && (
        <div className="flex flex-col gap-1">
          {name && <span className="text-[15px] font-bold text-ink">{name}</span>}
          {where && <p className="text-[13.5px] leading-snug text-ink-2">{where}</p>}
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Button className="h-11 justify-center bg-ink text-[14px] hover:bg-ink-2" onClick={primary.onClick}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mr-2">
            <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z" />
          </svg>
          {primary.label}
        </Button>
        {secondary && (
          <Button variant="outline" className="h-11 justify-center text-[14px]" onClick={secondary.onClick}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mr-2">
              <path d="M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 1 1 0 10h-2M8 12h8" />
            </svg>
            {secondary.label}
          </Button>
        )}
      </div>
      <p className="text-[12.5px] leading-relaxed text-ink-3">{explain}</p>
      {children && <div className="flex flex-wrap gap-x-4 gap-y-1">{children}</div>}
    </div>
  );
}
/** A quiet link under a gate («Quitar este bloque de la rutina»). */
export function GateLink({ onClick, danger = false, children }: { onClick: () => void; danger?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cn('text-[13px] font-medium underline-offset-2 hover:underline', danger ? 'text-accent-dark' : 'text-ink-2')}>
      {children}
    </button>
  );
}

/** A quiet one-line notice at the top of a card («También en Semana 2 · Día 5»), with inline actions. */
export function Notice({ children }: { children: ReactNode }) {
  return <p className="-mb-1 text-[12.5px] leading-relaxed text-ink-3">{children}</p>;
}
export function NoticeAction({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <>
      {' · '}
      <button type="button" onClick={onClick} className="font-semibold text-ink underline-offset-2 hover:underline">
        {children}
      </button>
    </>
  );
}

/** The dashed «+ Nueva semana» / «+ Nuevo nivel» button on the canvas. */
export function DashedButton({ label, title, onClick, className, disabled = false }: { label: string; title?: string; onClick: () => void; className?: string; disabled?: boolean }) {
  return (
    <button type="button" title={title} onClick={onClick} disabled={disabled} className={cn('h-11 rounded-[14px] border-[1.5px] border-dashed border-faint-2 bg-white/60 px-4.5 text-[14px] text-ink-2 hover:border-ink-3 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-faint-2', className)}>
      {label}
    </button>
  );
}

/** The round «+» on a wire. */
export function PlusDot({ onClick, label, size = 28 }: { onClick: () => void; label: string; size?: number }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-full border border-line-2 bg-surface p-0 text-ink-3 shadow-sm hover:border-ink-3 hover:text-ink"
    >
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M6 2v8M2 6h8" />
      </svg>
    </button>
  );
}

/** The ring around a selected node. */
// The same 1 px border on and off (a thicker one moved the content by a pixel); the selection is drawn with shadows.
export const ring = (on: boolean) => (on ? 'border border-accent shadow-[0_0_0_1px_var(--color-accent),0_0_0_5px_var(--color-accent-tint)]' : 'border border-[#e3ded4] shadow-[0_1px_2px_rgba(26,26,26,0.05)]');

/** The card's top-left round icon. */
export function CardIcon({ path }: { path: string }) {
  return (
    <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-line-3">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1a1a17" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={path} />
      </svg>
    </span>
  );
}

export const ICONS = {
  program: 'M5 4l14 8-14 8z',
  week: 'M4 6h16M4 12h16M4 18h16M8 3v18',
  day: 'M4 5h16v15H4zM4 10h16M9 3v4M15 3v4',
  rest: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z',
  block: 'M5 6h14M5 12h14M5 18h9',
  skill: 'M12 3l2.5 5.5L20 9.5l-4 4 1 5.5-5-2.7-5 2.7 1-5.5-4-4 5.5-1z',
  level: 'M4 20h16M6 20V10M12 20V4M18 20v-8',
};

/**
 * The floating card over the canvas: a header with the round icon, title, help
 * line and ×, then the scrolling body. One width for all (560 px).
 */
/** One level of the card's header crumbs; the last one is where we are, the others go there on a click. */
export interface CardCrumb {
  label: ReactNode;
  onClick?: () => void;
}

function CardCrumbs({ items }: { items: CardCrumb[] }) {
  // When the trail does not fit, its first levels fold into a «…» menu, one more each pass, until the
  // ones left read whole. The last level is never folded and gives way last: the ones before it are cut first.
  const ref = useRef<HTMLSpanElement>(null);
  const [folded, setFolded] = useState(0);
  const names = items.map((c) => (typeof c.label === 'string' ? c.label : '?')).join('\u0000');
  useLayoutEffect(() => {
    setFolded(0);
  }, [names]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const cut = [...el.querySelectorAll<HTMLElement>('[data-crumb]')].some((c) => c.scrollWidth > c.clientWidth + 1);
      if (cut) setFolded((n) => (n < items.length - 2 ? n + 1 : n));
    };
    measure();
    const ro = new ResizeObserver(() => setFolded(0));
    ro.observe(el);
    return () => ro.disconnect();
  }, [items.length, folded, names]);
  const hidden = items.slice(0, folded);
  const shown = items.slice(folded);
  const sep = (
    <span aria-hidden className="shrink-0 font-normal text-ink-4">
      /
    </span>
  );
  return (
    <span ref={ref} className="flex min-w-0 items-center gap-1.5 text-[14px] font-semibold text-ink">
      {hidden.length > 0 && (
        <>
          <ActionsMenu
            label={<span aria-hidden>…</span>}
            ariaLabel={`Niveles anteriores: ${hidden.map((c) => (typeof c.label === 'string' ? c.label : '')).join(', ')}`}
            chevron={false}
            size="sm"
            align="left"
            items={hidden.map((c) => ({ label: c.label, onSelect: c.onClick ?? (() => {}), disabled: !c.onClick }))}
            menuClassName="w-max min-w-[11rem] max-w-[24rem]"
            className="h-6 shrink-0 rounded-md border-0 bg-transparent px-1 text-[14px] font-medium text-ink-3 shadow-none hover:bg-line-4 hover:text-ink"
          />
          {sep}
        </>
      )}
      {shown.map((c, k) => {
        const last = k === shown.length - 1;
        return (
          <span key={folded + k} className={cn('flex min-w-0 items-center gap-1.5', last && 'shrink-[0.01]')}>
            {k > 0 && sep}
            {!last && c.onClick ? (
              <button type="button" data-crumb onClick={c.onClick} className="min-w-0 truncate font-medium text-ink-3 hover:text-ink hover:underline">
                {c.label}
              </button>
            ) : (
              <span data-crumb className={cn('min-w-0 truncate', !last && 'font-medium text-ink-3')}>
                {c.label}
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

export function FloatingCard({ icon, title, help, crumbs, onClose, actions, screen, children }: { icon: string; title: ReactNode; help?: ReactNode; /** Breadcrumbs in the title's place (the day, its rutina, a variant, a block…). */ crumbs?: CardCrumb[]; onClose: () => void; /** Icon buttons in the header, before ×. */ actions?: ReactNode; /** A second screen over the body (the history, a variant): its title or crumbs, and a way back. */ screen?: { title?: ReactNode; crumbs?: CardCrumb[]; body: ReactNode; onBack: () => void } | null; children: ReactNode }) {
  const sub = screen ? (screen.crumbs ? null : title) : crumbs ? null : help;
  return (
    <section
      aria-label="Editar lo seleccionado"
      className="builder-card absolute left-4 top-4 z-10 flex h-[calc(100%-32px)] w-[560px] max-w-[calc(100%-32px)] cursor-auto select-text flex-col overflow-hidden rounded-[22px] border border-line bg-surface shadow-[0_24px_48px_-28px_rgba(26,26,23,0.35),0_2px_6px_rgba(26,26,23,0.06)]"
    >
      <div className={cn('flex items-start gap-3 border-b border-line-3 px-5', (screen ? screen.crumbs : crumbs) ? 'py-3' : 'pb-3.5 pt-[18px]')}>
        {/* Crumbs say where we are and lead back on their own: no icon and no back button beside them. */}
        {screen ? (
          screen.crumbs ? null : (
            <button type="button" aria-label="Volver" onClick={screen.onBack} className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-line-3 text-ink hover:bg-line-2">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>
          )
        ) : crumbs ? null : (
          <CardIcon path={icon} />
        )}
        <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 self-stretch">
          {screen ? screen.crumbs ? <CardCrumbs items={screen.crumbs} /> : <span className="truncate text-[16px] font-bold text-ink">{screen.title}</span> : crumbs ? <CardCrumbs items={crumbs} /> : <span className="truncate text-[16px] font-bold text-ink">{title}</span>}
          {sub && <span className="truncate text-[13px] text-ink-3">{sub}</span>}
        </span>
        <span className="flex flex-none items-center gap-0.5 self-center">
          {!screen && actions}
          <Tooltip label="Cerrar">
            <button type="button" aria-label="Cerrar" onClick={onClose} className={HEADER_BUTTON}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </Tooltip>
        </span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pb-6 pt-4">{screen ? screen.body : children}</div>
    </section>
  );
}

/** A round icon button for the top bar (undo, redo, versions). */
/** A broken chain: «Desvincular», in a card's header. */
export const UNLINK_ICON = 'm18.84 12.25 1.72-1.71a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71M5.17 11.75l-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71M8 2v3M2 8h3M16 19v3M19 16h3';

/** The card header's buttons («Desvincular», «···», ×) share one look: 32 px, square corners, muted until hovered. */
export const HEADER_BUTTON = 'flex h-8 w-8 flex-none items-center justify-center rounded-lg text-ink-3 hover:bg-line-4 hover:text-ink';

/** One of the card header's icon buttons, named (and explained) in a tooltip on hover. */
export function HeaderButton({ label, description, path, onClick }: { label: string; description?: ReactNode; path: string; onClick: () => void }) {
  return (
    <Tooltip label={label} description={description}>
      <button type="button" aria-label={label} onClick={onClick} className={HEADER_BUTTON}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={path} />
        </svg>
      </button>
    </Tooltip>
  );
}

export function IconButton({ label, path, onClick, disabled = false, size = 'default' }: { label: string; path: string; onClick: () => void; disabled?: boolean; /** `sm`: a card header's button. */ size?: 'default' | 'sm' }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} disabled={disabled} className={cn(size === 'sm' ? HEADER_BUTTON : 'flex h-9 w-9 items-center justify-center rounded-full text-ink-2 hover:bg-line-4 hover:text-ink', 'disabled:pointer-events-none disabled:opacity-30')}>
      <svg width={size === 'sm' ? 16 : 18} height={size === 'sm' ? 16 : 18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={path} />
      </svg>
    </button>
  );
}

/** A button in the top bar's right side. */
export interface BarAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** Why it is disabled, on hover. */
  title?: string;
  variant?: 'outline' | 'solid';
  busy?: boolean;
  busyLabel?: string;
  /** Alternatives under a chevron glued to the button («Guardar como versión 3», «Eliminar versión»); the chevron works even when the button is disabled. */
  menu?: (ActionItem & { title?: string })[];
}

function SplitAction({ a }: { a: BarAction }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const outline = a.variant === 'outline';
  // One frame around both halves and a hairline between them; disabled, only the label fades.
  const half = outline ? 'text-ink hover:bg-ink hover:text-white disabled:text-muted' : 'text-white hover:bg-ink-2 disabled:text-white/50';
  return (
    <div ref={ref} className={cn('relative inline-flex h-9 overflow-visible rounded-[10px]', outline ? 'border-[1.5px] border-ink' : 'bg-ink')}>
      <button type="button" onClick={a.onClick} disabled={a.disabled} title={a.title} className={cn('inline-flex items-center rounded-l-[8px] px-3.5 text-[13.5px] font-semibold transition-colors disabled:pointer-events-none', half)}>
        {a.busy ? (a.busyLabel ?? a.label) : a.label}
      </button>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label="Más opciones" className={cn('inline-flex items-center rounded-r-[8px] border-l px-2 transition-colors', outline ? 'border-ink/30' : 'border-white/25', half)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cn('transition-transform', open && 'rotate-180')} aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} width="auto" align="end" bare>
          <div role="menu" className="flex flex-col" style={{ minWidth: ref.current?.offsetWidth }}>
            {a.menu!.map((it, i) => (
              <button
                key={i}
                type="button"
                role="menuitem"
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.onSelect();
                }}
                title={it.title}
                className={cn('flex w-full items-center whitespace-nowrap px-3 py-2 text-left text-[13px] font-semibold disabled:opacity-50', it.danger ? 'text-accent-dark hover:bg-red-50' : 'text-ink-2 hover:bg-surface-2')}
              >
                {it.label}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
}

/**
 * The builders' top bar: crumbs and status on the left; on the right the
 * tools, a note («Cambios sin guardar»), and the actions of the moment.
 */
export function TopBar({ crumbs, status, note, actions, right }: { crumbs: { label: string; href?: string; onClick?: () => void; title?: string }[]; status?: ReactNode; note?: ReactNode; actions: BarAction[]; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-6 py-3">
      <div className="flex min-w-0 items-center gap-2 text-[14px] text-ink-3">
        {crumbs.map((c, i) => (
          <span key={i} className="flex min-w-0 items-center gap-2">
            {i > 0 && <span aria-hidden>/</span>}
            {c.href ? (
              <a href={c.href} className="truncate hover:text-ink">
                {c.label}
              </a>
            ) : c.onClick ? (
              <button type="button" onClick={c.onClick} title={c.title} className="-mx-2 truncate rounded-lg px-2 py-1 font-semibold text-ink transition-colors hover:bg-line-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line-2">
                {c.label}
              </button>
            ) : (
              <span className="truncate font-semibold text-ink">{c.label}</span>
            )}
          </span>
        ))}
        {status}
      </div>
      <div className="flex items-center gap-2.5">
        {right}
        {note && <span className="text-[13px] text-ink-3">{note}</span>}
        {actions.map((a) =>
          a.menu?.length ? (
            <SplitAction key={a.label} a={a} />
          ) : (
            <Button key={a.label} variant={a.variant === 'outline' ? 'outline' : undefined} onClick={a.onClick} disabled={a.disabled} title={a.title} className={a.variant === 'outline' ? undefined : 'bg-ink hover:bg-ink-2 disabled:opacity-40'}>
              {a.busy ? (a.busyLabel ?? a.label) : a.label}
            </Button>
          ),
        )}
      </div>
    </div>
  );
}

/**
 * The dotted canvas with its zoom control. The flow pans with the trackpad or
 * mouse wheel (both axes), by dragging the background, and zooms with a pinch
 * (ctrl + wheel) or the control; it slides right with an animation while the
 * card is open, so nothing hides under it.
 */
export function CanvasFrame({ zoom, setZoom, cardOpen, children, card, banner }: { zoom: number; setZoom: (z: number) => void; cardOpen: boolean; children: ReactNode; card: ReactNode; /** A pill pinned to the top of the frame (a mode like «Copiando el día…»). */ banner?: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLDivElement>(null);
  const [pan, setPan] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  // The ref drives the maths; the state drives the cursor (a ref alone left the closed hand after a drag).
  const [dragging, setDragging] = useState(false);
  // The zoom between renders: pinch events come faster than React commits, and a passive effect
  // syncing it from the prop ran late and put back a stale value (one step off → the flow jumped).
  // So the ref is the truth and the prop only overrides it when someone else changed it.
  const zoomRef = useRef(zoom);
  const zoomSent = useRef(zoom);
  if (zoom !== zoomSent.current) {
    zoomRef.current = zoom;
    zoomSent.current = zoom;
  }
  const setZoomRef = useRef(setZoom);
  setZoomRef.current = setZoom;
  const leftRef = useRef(cardOpen ? CARD_ROOM : 24);
  leftRef.current = cardOpen ? CARD_ROOM : 24;

  /**
   * The flow pans like a scroll area with a margin: a flow larger than the frame scrolls edge to
   * edge (never past them), a smaller one stays inside. So it can never be dragged out of sight.
   */
  const clamp = useCallback((p: { x: number; y: number }, z = zoomRef.current) => {
    const el = frame.current;
    const fl = flow.current;
    if (!el || !fl) return p;
    const w = fl.scrollWidth * z;
    const h = fl.scrollHeight * z;
    const room = el.clientWidth - leftRef.current - 24;
    const axis = (size: number, span: number, v: number) => {
      // Past the scroll bounds there is a third of the frame of slack, so the hand is not stopped short.
      const slack = span / 3;
      const lo = Math.min(MARGIN, span - size - MARGIN) - slack;
      const hi = Math.max(MARGIN, span - size - MARGIN) + slack;
      return Math.min(hi, Math.max(lo, v));
    };
    return { x: axis(w, room, p.x), y: axis(h, el.clientHeight, p.y) };
  }, []);

  /** Zoom keeping the flow point under (cx, cy) — frame coordinates, the card's room taken out — where it is. */
  const [smooth, setSmooth] = useState(true);
  const smoothRef = useRef(true);
  const zoomAt = useCallback((next: number, cx: number, cy: number, animated = false) => {
    const z = zoomRef.current;
    if (next === z) return;
    zoomRef.current = next;
    zoomSent.current = next;
    // A pinch that starts mid-animation goes on from where the flow is drawn, not from where it was heading.
    if (!animated && smoothRef.current && flow.current) {
      const m = new DOMMatrix(getComputedStyle(flow.current).transform);
      const drawn = m.a || z;
      // Also the zoom as drawn, so the point under the pointer stays put.
      setPan(clamp({ x: cx - ((cx - m.e) * next) / drawn, y: cy - ((cy - m.f) * next) / drawn }, next));
    } else {
      setPan((p) => (p ? clamp({ x: cx - ((cx - p.x) * next) / z, y: cy - ((cy - p.y) * next) / z }, next) : p));
    }
    smoothRef.current = animated;
    setSmooth(animated);
    setZoomRef.current(next);
  }, [clamp]);
  /** The buttons zoom around the middle of what is visible. */
  const zoomCentred = (next: number) => {
    const el = frame.current;
    if (!el) return;
    zoomAt(next, (el.clientWidth - leftRef.current) / 2, el.clientHeight / 2, true);
  };

  // Start centred horizontally (the card's room taken out), a little under the top.
  const centred = useRef(false);
  useLayoutEffect(() => {
    if (centred.current || !frame.current || !flow.current) return;
    centred.current = true;
    const room = frame.current.clientWidth - (cardOpen ? CARD_ROOM : 24) - 24;
    const w = flow.current.scrollWidth * zoomRef.current;
    setPan({ x: Math.max(0, (room - w) / 2), y: 36 });
  }, [cardOpen]);

  // The wheel pans (a pinch zooms): a non-passive listener, so the page never scrolls instead.
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // Inside the card (or the zoom control) the wheel scrolls that, not the flow.
      if ((e.target as HTMLElement).closest('[data-no-pan]')) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        if (e.deltaY === 0) return;
        // Multiplicative, like every canvas: the same gesture feels the same at 50 % and at 100 %.
        const next = Math.min(1.2, Math.max(0.4, Math.round(zoomRef.current * Math.exp(-e.deltaY * 0.01) * 100) / 100));
        const r = el.getBoundingClientRect();
        zoomAt(next, e.clientX - r.left - leftRef.current, e.clientY - r.top);
        return;
      }
      setPan((p) => (p ? clamp({ x: p.x - e.deltaX, y: p.y - e.deltaY }) : p));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt, clamp]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only the background drags: a node or button keeps its click.
    if ((e.target as HTMLElement).closest('button, a, input, textarea, [role="dialog"], [data-no-pan]')) return;
    if (!pan) return;
    drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    setDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    setPan(clamp({ x: d.px + (e.clientX - d.x), y: d.py + (e.clientY - d.y) }));
  };
  const onPointerUp = () => {
    drag.current = null;
    setDragging(false);
  };

  // The card opening or closing: the flow slides so what was in the middle stays in the middle
  // (horizontally; the zoom stays). A click on a node centres that node itself instead (below).
  const wasOpen = useRef(cardOpen);
  const centredByClick = useRef(false);
  useEffect(() => {
    if (wasOpen.current !== cardOpen) {
      const shift = (CARD_ROOM - 24) / 2;
      if (!cardOpen || !centredByClick.current) {
        smoothRef.current = true;
        setSmooth(true);
        setPan((p) => (p ? clamp({ ...p, x: p.x + (cardOpen ? -shift : shift) }) : p));
      }
    }
    centredByClick.current = false;
    wasOpen.current = cardOpen;
  }, [cardOpen, clamp]);

  // A click on a node centres it horizontally in the room beside the card (animated).
  const onClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    // The node's hover tools (duplicate, delete, stats…) and its own controls (a dropdown in it) act on it without bringing it to the middle.
    if (target.closest('[role="toolbar"], [data-no-pan]')) return;
    const node = target.closest<HTMLElement>('[data-node]');
    const el = frame.current;
    const fl = flow.current;
    if (!node || !el || !fl || !fl.contains(node)) return;
    const r = node.getBoundingClientRect();
    const f = fl.getBoundingClientRect();
    const z = zoomRef.current;
    const centre = (r.left + r.width / 2 - f.left) / z;
    // The card is about to open for this node, so its room counts even before it does.
    const want = (el.clientWidth - CARD_ROOM) / 2 - centre * z;
    centredByClick.current = true;
    smoothRef.current = true;
    setSmooth(true);
    setPan((p) => (p && Math.abs(p.x - want) > 1 ? clamp({ ...p, x: want }) : p));
  };

  return (
    <div
      ref={frame}
      className={cn('relative min-h-0 flex-1 overflow-hidden select-none', dragging ? 'cursor-grabbing' : 'cursor-grab')}
      style={{ backgroundColor: '#f9f8f6', backgroundImage: 'radial-gradient(#e2ded6 1px, transparent 1px)', backgroundSize: '18px 18px', touchAction: 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClickCapture={onClickCapture}
    >
      <div role="toolbar" aria-label="Zoom" data-no-pan className="absolute right-5 top-5 z-20 flex items-center gap-0.5 rounded-full border border-line bg-surface p-1 shadow-sm">
        <button type="button" aria-label="Alejar" onClick={() => zoomCentred(Math.max(0.4, Math.round((zoom - 0.1) * 10) / 10))} className="flex h-9 w-9 items-center justify-center rounded-full text-ink-2 hover:bg-line-4">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M3 8h10" />
          </svg>
        </button>
        <span className="w-11 text-center font-mono text-[12px] text-ink-2">{Math.round(zoom * 100)}%</span>
        <button type="button" aria-label="Acercar" onClick={() => zoomCentred(Math.min(1.2, Math.round((zoom + 0.1) * 10) / 10))} className="flex h-9 w-9 items-center justify-center rounded-full text-ink-2 hover:bg-line-4">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M8 3v10M3 8h10" />
          </svg>
        </button>
      </div>
      <div data-no-pan className="contents">
        {card}
      </div>
      {banner && (
        <div role="status" data-no-pan className="pointer-events-none absolute inset-x-0 top-5 z-20 flex justify-center px-4">
          <div className="pointer-events-auto flex max-w-full items-center gap-3 rounded-full bg-ink py-2 pl-4 pr-2 text-[13px] text-white shadow-lg">{banner}</div>
        </div>
      )}
      {/* The flow: its left edge slides with the card (animated); the pan and the zoom are a transform. */}
      <div
        className="absolute top-0 transition-[left] duration-300 ease-out"
        style={{ left: cardOpen ? CARD_ROOM : 24, visibility: pan ? 'visible' : 'hidden' }}
      >
        <div
          ref={flow}
          className="flex w-max flex-col items-center select-text"
          style={{ transform: `translate(${pan?.x ?? 0}px, ${pan?.y ?? 0}px) scale(${zoom})`, transformOrigin: '0 0', transition: drag.current || !smooth ? 'none' : 'transform 300ms cubic-bezier(0.2, 0.8, 0.2, 1)' }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/** How far the flow moves right while the card is open: its width plus a margin. */
const CARD_ROOM = 600;
/** The breathing room the flow keeps from the frame's edges when panned to a limit (px). */
const MARGIN = 48;
