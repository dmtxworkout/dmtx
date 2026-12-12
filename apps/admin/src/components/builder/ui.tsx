'use client';

// The builder's small pieces: the floating card, its sections, the segmented
// control, the connectors between nodes and the publish bar.
import { type ReactNode } from 'react';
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
      className="absolute left-4 top-4 z-10 flex max-h-[calc(100%-32px)] w-[560px] max-w-[calc(100%-32px)] flex-col overflow-hidden rounded-[22px] border border-line bg-surface shadow-[0_24px_48px_-28px_rgba(26,26,23,0.35),0_2px_6px_rgba(26,26,23,0.06)]"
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
}: {
  crumbs: { label: string; href?: string }[];
  status?: ReactNode;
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

/** The dotted canvas with its zoom control. */
export function CanvasFrame({ zoom, setZoom, cardOpen, children, card }: { zoom: number; setZoom: (z: number) => void; cardOpen: boolean; children: ReactNode; card: ReactNode }) {
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden" style={{ backgroundColor: '#f3f1ed', backgroundImage: 'radial-gradient(#d9d4ca 1px, transparent 1px)', backgroundSize: '18px 18px' }}>
      <div role="toolbar" aria-label="Zoom" className="absolute right-5 top-5 z-20 flex items-center gap-0.5 rounded-full border border-line bg-surface p-1 shadow-sm">
        <button type="button" aria-label="Alejar" onClick={() => setZoom(Math.max(0.4, Math.round((zoom - 0.1) * 10) / 10))} className="flex h-9 w-9 items-center justify-center rounded-full text-ink-2 hover:bg-line-4">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M3 8h10" />
          </svg>
        </button>
        <span className="w-11 text-center font-mono text-[12px] text-ink-2">{Math.round(zoom * 100)}%</span>
        <button type="button" aria-label="Acercar" onClick={() => setZoom(Math.min(1.2, Math.round((zoom + 0.1) * 10) / 10))} className="flex h-9 w-9 items-center justify-center rounded-full text-ink-2 hover:bg-line-4">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M8 3v10M3 8h10" />
          </svg>
        </button>
      </div>
      {card}
      {/* The canvas pans by scrolling; it shifts right while the card is open so nothing hides under it. */}
      <div className="h-full overflow-auto" style={{ paddingLeft: cardOpen ? 600 : 24, paddingRight: 24, paddingTop: 36, paddingBottom: 80 }}>
        <div style={{ zoom }} className="flex min-w-max flex-col items-center">
          {children}
        </div>
      </div>
    </div>
  );
}
