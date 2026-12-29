'use client';

// One measure over the period: columns for what adds up (money), a line for a
// level (how many are subscribed). Drawn by hand in SVG: a hairline grid, one
// colour, a readout that follows the pointer or the arrow keys, and the same
// numbers as a table.
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

export interface TrendPoint {
  key: string;
  /** Under the axis. */
  tick: string;
  /** In the readout and the table. */
  label: string;
  value: number;
  /** More about it, under the value. */
  note?: string;
}

const HEIGHT = 232;
const TOP = 12;
const BOTTOM = 26;
const COLOR = 'var(--color-accent)';

/** Round steps from zero up to over the highest value: 0, 5, 10… (never less than `min` apart). */
function ticksFor(max: number, min: number): number[] {
  const raw = Math.max(max / 4, min);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw && (min < 1 || Number.isInteger(s / min))) ?? 10 * power;
  const out = [0];
  while (out[out.length - 1]! < max) out.push(out[out.length - 1]! + step);
  return out.length > 1 ? out : [0, step];
}

export function TrendChart({
  title,
  summary,
  points,
  form,
  format,
  formatTick,
  minStep = 1,
  empty,
  measure,
}: {
  title: string;
  /** Beside the title: what the period comes to. */
  summary?: ReactNode;
  points: TrendPoint[];
  form: 'columns' | 'line';
  format: (v: number) => string;
  formatTick: (v: number) => string;
  minStep?: number;
  /** Said instead of a flat chart when every value is zero. */
  empty: string;
  /** The table's heading for the value. */
  measure: string;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const nothing = points.every((p) => p.value === 0);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measureIt = () => setWidth(el.clientWidth);
    measureIt();
    const seen = new ResizeObserver(measureIt);
    seen.observe(el);
    return () => seen.disconnect();
  }, [table, nothing]);

  const ticks = ticksFor(Math.max(...points.map((p) => p.value), 0), minStep);
  const top = ticks[ticks.length - 1]!;
  const left = Math.max(...ticks.map((t) => formatTick(t).length)) * 7 + 12;
  const plot = Math.max(width - left - 4, 0);
  const slot = points.length ? plot / points.length : 0;
  const x = (i: number) => left + slot * (i + 0.5);
  const y = (v: number) => TOP + (HEIGHT - TOP - BOTTOM) * (1 - v / top);
  const base = y(0);
  const bar = Math.min(24, Math.max(slot - 2, 1));
  const every = Math.max(1, Math.ceil(58 / (slot || 58)));
  const hovered = at !== null ? points[at] : undefined;

  const pointAt = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left - left;
    setAt(slot ? Math.max(0, Math.min(points.length - 1, Math.floor(px / slot))) : null);
  };
  const onKey = (e: KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!move) return;
    e.preventDefault();
    setAt((i) => Math.max(0, Math.min(points.length - 1, (i ?? (move > 0 ? -1 : points.length)) + move)));
  };
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.value)}`).join('');
  const last = points.length - 1;

  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface px-5 pb-4 pt-[18px] shadow-card">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={id} className="text-[15px] font-bold">
            {title}
          </h2>
          {summary && <p className="text-[13px] text-ink-3">{summary}</p>}
        </div>
        {!nothing && (
          <button type="button" onClick={() => setTable(!table)} className="shrink-0 text-[12px] font-semibold text-ink-3 hover:text-ink">
            {table ? 'Ver gráfico' : 'Ver tabla'}
          </button>
        )}
      </div>

      {nothing ? (
        <div className="flex items-center justify-center rounded-lg bg-surface-2 px-6 text-center text-[13px] text-ink-3" style={{ height: HEIGHT }}>
          {empty}
        </div>
      ) : table ? (
        <div className="overflow-y-auto" style={{ height: HEIGHT }}>
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-surface text-left text-[12px] text-ink-3">
              <tr>
                <th className="border-b border-line py-1.5 font-semibold">Fecha</th>
                <th className="border-b border-line py-1.5 text-right font-semibold">{measure}</th>
                <th className="border-b border-line py-1.5 pr-2">
                  <span className="sr-only">Detalle</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.key}>
                  <td className="border-b border-line-4 py-1.5 text-ink-2">{p.label}</td>
                  <td className="border-b border-line-4 py-1.5 text-right tabular-nums text-ink">{format(p.value)}</td>
                  <td className="border-b border-line-4 py-1.5 pl-4 pr-2 text-right text-ink-3">{p.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={box} className="relative" style={{ height: HEIGHT }}>
          {width > 0 && (
            <svg
              width={width}
              height={HEIGHT}
              role="img"
              tabIndex={0}
              aria-label={`${title}: ${points.map((p) => `${p.label}, ${format(p.value)}`).join('; ')}`}
              className="block rounded outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
              onPointerMove={pointAt}
              onPointerLeave={() => setAt(null)}
              onKeyDown={onKey}
              onBlur={() => setAt(null)}
            >
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={left} x2={width} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--color-line-2)' : 'var(--color-line-3)'} />
                  <text x={left - 10} y={y(t)} dy="0.35em" textAnchor="end" className="fill-ink-3 text-[11px] tabular-nums">
                    {formatTick(t)}
                  </text>
                </g>
              ))}
              {/* From the end back, so the latest always has its date. */}
              {points.map((p, i) =>
                (last - i) % every === 0 && x(i) - 20 > left - 14 ? (
                  <text key={p.key} x={Math.min(x(i), width - 20)} y={HEIGHT - 6} textAnchor="middle" className="fill-ink-3 text-[11px]">
                    {p.tick}
                  </text>
                ) : null,
              )}
              {form === 'columns' ? (
                points.map((p, i) => {
                  const h = base - y(p.value);
                  const r = Math.min(4, h, bar / 2);
                  const x0 = x(i) - bar / 2;
                  return h > 0 ? (
                    <path
                      key={p.key}
                      d={`M${x0},${base}V${base - h + r}q0,${-r} ${r},${-r}H${x0 + bar - r}q${r},0 ${r},${r}V${base}Z`}
                      fill={COLOR}
                      opacity={at === null || at === i ? 1 : 0.45}
                    />
                  ) : null;
                })
              ) : (
                <>
                  <path d={`${line}L${x(last)},${base}L${x(0)},${base}Z`} fill={COLOR} opacity={0.1} />
                  {at !== null && <line x1={x(at)} x2={x(at)} y1={TOP} y2={base} stroke="var(--color-faint)" />}
                  <path d={line} fill="none" stroke={COLOR} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  <circle cx={x(at ?? last)} cy={y(points[at ?? last]!.value)} r={5} fill={COLOR} stroke="var(--color-surface)" strokeWidth={2} />
                </>
              )}
            </svg>
          )}
          {hovered && at !== null && (
            <div
              role="status"
              className="pointer-events-none absolute z-10 flex w-max max-w-[220px] flex-col gap-0.5 rounded-lg border border-line-2 bg-surface px-3 py-2 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.25)]"
              style={{ top: TOP, ...(x(at) > width / 2 ? { right: width - x(at) + 16 } : { left: x(at) + 16 }) }}
            >
              <span className="text-[15px] font-bold tracking-[-0.01em] text-ink">{format(hovered.value)}</span>
              <span className="text-[12px] text-ink-3">{hovered.label}</span>
              {hovered.note && <span className="text-[12px] text-ink-3">{hovered.note}</span>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
