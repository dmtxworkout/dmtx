'use client';

// The builder's small pieces: the floating card, its sections, the segmented
// control, the connectors between nodes and the publish bar.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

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
export const Wire = ({ h = 14, dashed = false }: { h?: number; dashed?: boolean }) => (
  <div aria-hidden style={{ height: h }} className={cn('w-0.5 shrink-0', dashed ? 'w-0 border-l-2 border-dashed border-faint-2' : 'bg-faint-2')} />
);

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
export const ring = (on: boolean) => (on ? 'border-2 border-accent shadow-[0_0_0_4px_var(--color-accent-tint)]' : 'border border-[#e3ded4] shadow-[0_1px_2px_rgba(26,26,26,0.05)]');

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
export function FloatingCard({ icon, title, help, onClose, children }: { icon: string; title: ReactNode; help?: ReactNode; onClose: () => void; children: ReactNode }) {
  return (
    <section
      aria-label="Editar lo seleccionado"
      className="builder-card absolute left-4 top-4 z-10 flex max-h-[calc(100%-32px)] w-[560px] max-w-[calc(100%-32px)] cursor-auto select-text flex-col overflow-hidden rounded-[22px] border border-line bg-surface shadow-[0_24px_48px_-28px_rgba(26,26,23,0.35),0_2px_6px_rgba(26,26,23,0.06)]"
    >
      <div className="flex items-start gap-3 border-b border-line-3 px-5 pb-3.5 pt-[18px]">
        <CardIcon path={icon} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[16px] font-bold text-ink">{title}</span>
          {help && <span className="truncate text-[13px] text-ink-3">{help}</span>}
        </span>
        <button type="button" aria-label="Cerrar" onClick={onClose} className="flex h-8 w-8 flex-none items-center justify-center rounded-lg text-ink-3 hover:bg-line-4 hover:text-ink">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pb-6 pt-4">{children}</div>
    </section>
  );
}

/** A round icon button for the top bar (undo, redo, versions). */
export function IconButton({ label, path, onClick, disabled = false }: { label: string; path: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} disabled={disabled} className="flex h-9 w-9 items-center justify-center rounded-full text-ink-2 hover:bg-line-4 hover:text-ink disabled:pointer-events-none disabled:opacity-30">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={path} />
      </svg>
    </button>
  );
}

/** The bar at the top: breadcrumb left, «Cambios sin publicar · Descartar · Publicar cambios» right. */
export function TopBar({
  crumbs,
  status,
  dirty,
  saving,
  note,
  onDiscard,
  onSave,
  saveLabel,
  canSave = true,
  right,
  autosave,
}: {
  crumbs: { label: string; href?: string }[];
  status?: ReactNode;
  /** Shown next to the name: a spinner while the draft is being saved, a check once it is. */
  autosave?: 'saving' | 'saved' | null;
  dirty: boolean;
  saving: boolean;
  note?: ReactNode;
  onDiscard: () => void;
  onSave: () => void;
  saveLabel: string;
  canSave?: boolean;
  right?: ReactNode;
}) {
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
            ) : (
              <span className="truncate font-semibold text-ink">{c.label}</span>
            )}
          </span>
        ))}
        {autosave === 'saving' && (
          <span role="status" aria-label="Guardando borrador" title="Guardando borrador…" className="flex h-5 w-5 items-center justify-center">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="animate-spin text-ink-3">
              <path d="M8 1.5A6.5 6.5 0 1 1 1.5 8" />
            </svg>
          </span>
        )}
        {autosave === 'saved' && (
          <span role="status" aria-label="Borrador guardado" title="Borrador guardado" className="flex h-5 w-5 items-center justify-center">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-[#2e7d4f]">
              <path d="M3 8.5l3 3 7-7" />
            </svg>
          </span>
        )}
        {status}
      </div>
      <div className="flex items-center gap-2.5">
        {right}
        {dirty ? (
          <>
            <span className="text-[13px] text-ink-3">{note ?? 'Cambios sin guardar'}</span>
            <Button variant="outline" onClick={onDiscard} disabled={saving}>
              Descartar
            </Button>
            <Button onClick={onSave} disabled={saving || !canSave} className="bg-ink hover:bg-ink-2">
              {saving ? 'Guardando…' : saveLabel}
            </Button>
          </>
        ) : (
          note && <span className="text-[13px] text-ink-3">{note}</span>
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
export function CanvasFrame({ zoom, setZoom, cardOpen, children, card }: { zoom: number; setZoom: (z: number) => void; cardOpen: boolean; children: ReactNode; card: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLDivElement>(null);
  const [pan, setPan] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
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

  /** Zoom keeping the flow point under (cx, cy) — frame coordinates, the card's room taken out — where it is. */
  const [smooth, setSmooth] = useState(true);
  const smoothRef = useRef(true);
  const zoomAt = useCallback((next: number, cx: number, cy: number, animated = false) => {
    const z = zoomRef.current;
    if (next === z) return;
    zoomRef.current = next;
    zoomSent.current = next;
    // A pinch that starts mid-animation goes on from where the flow is drawn, not from where it was heading.
    let from: { x: number; y: number } | null = null;
    if (!animated && smoothRef.current && flow.current) {
      const m = new DOMMatrix(getComputedStyle(flow.current).transform);
      const drawn = m.a || z;
      from = { x: m.e, y: m.f };
      // Also the zoom as drawn, so the point under the pointer stays put.
      setPan({ x: cx - ((cx - from.x) * next) / drawn, y: cy - ((cy - from.y) * next) / drawn });
    } else {
      setPan((p) => (p ? { x: cx - ((cx - p.x) * next) / z, y: cy - ((cy - p.y) * next) / z } : p));
    }
    smoothRef.current = animated;
    setSmooth(animated);
    setZoomRef.current(next);
  }, []);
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
      setPan((p) => (p ? { x: p.x - e.deltaX, y: p.y - e.deltaY } : p));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only the background drags: a node or button keeps its click.
    if ((e.target as HTMLElement).closest('button, a, input, textarea, [role="dialog"], [data-no-pan]')) return;
    if (!pan) return;
    drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    setPan({ x: d.px + (e.clientX - d.x), y: d.py + (e.clientY - d.y) });
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  // The card closing: the flow slides so what was in the middle stays in the middle (horizontally; the zoom stays).
  const wasOpen = useRef(cardOpen);
  useEffect(() => {
    if (wasOpen.current && !cardOpen) {
      smoothRef.current = true;
      setSmooth(true);
      setPan((p) => (p ? { ...p, x: p.x + (CARD_ROOM - 24) / 2 } : p));
    }
    wasOpen.current = cardOpen;
  }, [cardOpen]);

  // A click on a node centres it horizontally in the room beside the card (animated).
  const onClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    const node = (e.target as HTMLElement).closest<HTMLElement>('[data-node]');
    const el = frame.current;
    const fl = flow.current;
    if (!node || !el || !fl || !fl.contains(node)) return;
    const r = node.getBoundingClientRect();
    const f = fl.getBoundingClientRect();
    const z = zoomRef.current;
    const centre = (r.left + r.width / 2 - f.left) / z;
    // The card is about to open for this node, so its room counts even before it does.
    const want = (el.clientWidth - CARD_ROOM) / 2 - centre * z;
    smoothRef.current = true;
    setSmooth(true);
    setPan((p) => (p && Math.abs(p.x - want) > 1 ? { ...p, x: want } : p));
  };

  return (
    <div
      ref={frame}
      className={cn('relative min-h-0 flex-1 overflow-hidden select-none', drag.current ? 'cursor-grabbing' : 'cursor-grab')}
      style={{ backgroundColor: '#f3f1ed', backgroundImage: 'radial-gradient(#d9d4ca 1px, transparent 1px)', backgroundSize: '18px 18px', touchAction: 'none' }}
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
