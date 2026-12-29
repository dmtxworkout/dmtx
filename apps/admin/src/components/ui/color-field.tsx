'use client';

// A color, picked as in YouSendIt's builders: a square of tones, the hue bar,
// its HEX, the brand's colors and the last ones used. A color that can be left
// to be worked out starts with «Automático».
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { cn } from '@/lib/utils';
import { useBrand } from '@/components/brand/fonts';
import { Popover } from './popover';

interface Hsv {
  h: number;
  s: number;
  v: number;
}
const clamp = (n: number) => Math.min(1, Math.max(0, n));
/** «abc», «#AABBCC», «rgb(…)» → «#aabbcc»; null when it isn't a color. */
export function toHex(input: string | null | undefined): string | null {
  const s = (input ?? '').trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(s)) return `#${[...s].map((c) => c + c).join('')}`;
  if (/^[0-9a-f]{6}$/.test(s)) return `#${s}`;
  const m = s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
  return m ? `#${m.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')}` : null;
}
function toHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}
function fromHsv({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return `#${[f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
}

const RECENT = 'dmtx.recent-colors';
function recent(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RECENT) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function remember(hex: string) {
  try {
    localStorage.setItem(RECENT, JSON.stringify([hex, ...recent().filter((c) => c !== hex)].slice(0, 9)));
  } catch {
    // Private mode: they just aren't kept.
  }
}

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

export interface AutoColor {
  label: string;
  active: boolean;
  onPick: () => void;
}

/** The picker itself, to go in a popover. */
export function ColorPanel({ value, onChange, auto, onBack }: { value: string; onChange: (hex: string) => void; auto?: AutoColor; /** It is the dark mode's own: back to the light one's. */ onBack?: () => void }) {
  const brand = useBrand().data;
  const [hsv, setHsv] = useState(() => toHsv(value));
  const [text, setText] = useState(value.slice(1));
  const [lately] = useState(recent);
  const last = useRef(value);
  const hex = fromHsv(hsv);
  // The color it ends up with is kept among the recent ones.
  useEffect(() => () => void (last.current !== value && remember(last.current)), []);

  const put = (next: Hsv) => {
    const h = fromHsv(next);
    setHsv(next);
    setText(h.slice(1));
    if (h === last.current) return;
    last.current = h;
    onChange(h);
  };
  const pick = (input: string) => {
    const h = toHex(input);
    if (!h) return;
    setHsv(toHsv(h));
    setText(h.slice(1));
    last.current = h;
    onChange(h);
  };
  const drag = (e: ReactPointerEvent<HTMLDivElement>, apply: (x: number, y: number) => void) => {
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    const at = (ev: { clientX: number; clientY: number }) => apply(clamp((ev.clientX - r.left) / r.width), clamp((ev.clientY - r.top) / r.height));
    at(e);
    el.setPointerCapture(e.pointerId);
    el.onpointermove = at;
    el.onpointerup = el.onpointercancel = () => {
      el.onpointermove = el.onpointerup = el.onpointercancel = null;
    };
  };
  const dropper = typeof window !== 'undefined' ? (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper : undefined;
  const own = [...new Set([...(brand ? [brand.accent, ...(brand.dark.accent ? [brand.dark.accent] : []), ...brand.colors.map((c) => c.hex)] : [])].map((c) => c.toLowerCase()))];
  const names = new Map(brand?.colors.map((c) => [c.hex.toLowerCase(), c.name]));
  const swatches = (label: string, list: string[]) =>
    list.length > 0 && (
      <div className="flex flex-col gap-1.5">
        <span className="text-[11.5px] font-semibold text-ink-3">{label}</span>
        <div className="grid grid-cols-9 gap-1.5">
          {list.map((c) => (
            <button key={c} type="button" title={names.get(c) || c} aria-label={names.get(c) || c} onClick={() => pick(c)} className={cn('h-[22px] w-[22px] rounded-md border border-black/15', c === hex && !auto?.active && 'ring-2 ring-accent ring-offset-1')} style={{ background: c }} />
          ))}
        </div>
      </div>
    );
  const knob = 'pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]';
  return (
    <div className="flex w-[256px] flex-col gap-3 p-1">
      {auto && (
        <button type="button" onClick={auto.onPick} aria-pressed={auto.active} className={cn('flex h-8 items-center gap-2 rounded-lg border px-2.5 text-left text-[13px] font-medium', auto.active ? 'border-accent bg-accent-tint/50 text-ink' : 'border-line-2 text-ink-2 hover:bg-surface-2')}>
          <span className="relative h-4 w-4 overflow-hidden rounded border border-line-2 bg-surface">
            <span className="absolute left-1/2 top-1/2 h-px w-6 -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-accent" />
          </span>
          {auto.label}
        </button>
      )}
      {onBack && (
        <button type="button" onClick={onBack} className="-mt-1 self-start text-[12.5px] font-semibold text-accent-dark hover:underline">
          Usar el del modo claro
        </button>
      )}
      <div
        role="slider"
        tabIndex={0}
        aria-label="Tono claro u oscuro"
        aria-valuenow={Math.round(hsv.v * 100)}
        aria-valuetext={hex}
        onPointerDown={(e) => drag(e, (x, y) => put({ ...hsv, s: x, v: 1 - y }))}
        onKeyDown={(e) => {
          const d = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] }[e.key];
          if (!d) return;
          e.preventDefault();
          put({ ...hsv, s: clamp(hsv.s + d[0]!), v: clamp(hsv.v + d[1]!) });
        }}
        className="relative h-[140px] cursor-crosshair touch-none rounded-lg"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))` }}
      >
        <span className={knob} style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex }} />
      </div>
      <div className="flex items-center gap-2.5">
        <input
          type="range"
          aria-label="Color"
          min={0}
          max={359}
          value={Math.round(hsv.h)}
          onChange={(e) => put({ ...hsv, h: Number(e.target.value) })}
          className="h-3 min-w-0 flex-1 cursor-pointer appearance-none rounded-full [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-transparent [&::-webkit-slider-thumb]:shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
          style={{ background: 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)' }}
        />
        {dropper && (
          <button
            type="button"
            title="Tomar un color de la pantalla"
            aria-label="Tomar un color de la pantalla"
            onClick={() => new dropper().open().then((r) => pick(r.sRGBHex)).catch(() => undefined)}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-line-4 hover:text-ink"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m2 22 1-1h3l9-9M3 21v-3l9-9M15 6l3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3z" />
            </svg>
          </button>
        )}
      </div>
      <label className="flex h-8 items-center gap-1 rounded-lg border border-line-2 px-2.5 text-[13px] focus-within:border-accent/40">
        <span className="text-ink-3">#</span>
        <input
          aria-label="Código HEX"
          value={text}
          onChange={(e) => {
            const t = e.target.value.replace(/[^0-9a-f]/gi, '').slice(0, 6);
            setText(t);
            if (t.length === 6) pick(t);
          }}
          onBlur={() => (text.length === 3 ? pick(text) : setText(hex.slice(1)))}
          className="w-full min-w-0 bg-transparent uppercase text-ink focus:outline-none"
        />
      </label>
      {swatches('Marca', own)}
      {swatches('Recientes', lately.filter((c) => !own.includes(c)))}
    </div>
  );
}

/** Beside what the dark mode has of its own: back to the light one's. */
export function SameAsLight({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" title="Usar el del modo claro" aria-label="Usar el del modo claro" onClick={onClick} className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-accent hover:bg-accent-tint/60">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
      </svg>
    </button>
  );
}

/** A labelled color. `auto`: it can be left unset (`null`), and then it is this one; `showAuto` says which, instead of `autoLabel`. */
export function ColorField({ label, value, auto, autoLabel = 'Automático', showAuto = false, onChange, onBack, hideLabel = false }: { showAuto?: boolean; label: string; hideLabel?: boolean; /** It is the dark mode's own: back to the light one's. */ onBack?: () => void; value: string | null; auto?: string; autoLabel?: string; onChange: (hex: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const shown = value ?? toHex(auto) ?? '#ffffff';
  // One see-through has no code to say.
  const said = value ?? (showAuto ? (auto === 'transparent' ? 'Sin color' : /^#/.test(auto ?? '') ? auto : autoLabel) : autoLabel);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {!hideLabel && (
        <span className="flex h-5 items-center justify-between gap-1 text-[13px] font-semibold text-ink">
          <span className="truncate">{label}</span>
          {onBack && <SameAsLight onClick={onBack} />}
        </span>
      )}
      <button ref={button} type="button" aria-label={`${label}: ${said}`} aria-expanded={open} onClick={() => setOpen((o) => !o)} className={cn('flex h-[38px] w-full min-w-0 items-center gap-2 rounded-[10px] border bg-surface px-2 text-left text-[13px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/20', open ? 'border-accent/40' : 'border-line-2 hover:border-faint-2')}>
        <span className="h-[22px] w-[22px] shrink-0 rounded-md border border-black/15" style={{ background: value ?? auto ?? 'transparent' }} />
        <span className={cn('truncate', said?.startsWith('#') ? 'uppercase' : 'text-ink-3')}>{said}</span>
      </button>
      {open && (
        <Popover anchor={button} onClose={() => setOpen(false)} width="auto">
          <ColorPanel
            value={shown.toLowerCase()}
            onChange={onChange}
            auto={
              auto !== undefined
                ? {
                    label: autoLabel,
                    active: value === null,
                    onPick: () => {
                      onChange(null);
                      setOpen(false);
                    },
                  }
                : undefined
            }
          />
        </Popover>
      )}
    </div>
  );
}
