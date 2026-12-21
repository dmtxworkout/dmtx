'use client';

// The nodes on the canvas: the program (or rutina, or skill) at the top, the
// weeks, the days (one branch each) and the blocks hanging under a day.
import { useRef, useState, type ReactNode } from 'react';
import type { Catalog } from '@dmtx/core';
import type { BlockSection } from '@dmtx/schemas';
import { cn } from '@/lib/utils';
import { MediaThumb } from '@/components/media-thumb';
import { Popover } from '@/components/ui/popover';
import { VideoPoster, previewLines } from '@/components/rutina-preview';
import { GAP, PlusDot, Wire, ring } from './ui';
import { viewOfBlock, type BlockDraft } from './model';

export const DAY_W = 280;
export const WIDE_W = 360;

/** The top node: a cover, a kind label, the name and a line of facts. */
export function HeadNode({ on, onClick, name, meta, cover }: { on: boolean; onClick: () => void; name: string; meta: string; cover: string | null }) {
  return (
    <button type="button" data-node onClick={onClick} style={{ width: WIDE_W }} className={cn('flex flex-col gap-2.5 rounded-[18px] bg-surface p-3 text-left text-ink', ring(on))}>
      {/* The trailer (or its stand-in) on top, like a block's video; the name under it. */}
      {cover ? (
        <MediaThumb assetId={cover} className="aspect-video w-full rounded-[12px]" />
      ) : (
        <span className="flex aspect-video w-full items-center justify-center rounded-[12px] bg-[#2b2a26]">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15">
            <svg width="18" height="18" viewBox="0 0 18 18" fill="#ffffff" aria-hidden="true">
              <path d="M6 4l8 5-8 5z" />
            </svg>
          </span>
        </span>
      )}
      <span className="flex min-w-0 flex-col items-start gap-0.5 px-0.5">
        <span className="w-full truncate text-[17px] font-bold">{name || 'Sin nombre'}</span>
        <span className="text-[12px] text-ink-3">{meta}</span>
      </span>
    </button>
  );
}

/** While a copy is being placed, the nodes that can take it. */
export const targetRing = 'cursor-copy border border-dashed border-[#1f3d66] shadow-[0_0_0_4px_rgba(31,61,102,0.12)]';

export function WeekNode({ on, onClick, label, counts, total, tools, target = false }: { on: boolean; onClick: () => void; label: string; counts: string; total: string; tools?: NodeTool[]; target?: boolean }) {
  return (
    <NodeShell on={on} width={WIDE_W} tools={tools}>
    <button type="button" onClick={onClick} style={{ width: WIDE_W }} className={cn('flex w-full items-center gap-3 rounded-[18px] bg-surface px-3.5 py-3 text-left text-ink', target ? targetRing : ring(on))}>
      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-line-3">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1a1a17" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h16M8 3v18" />
        </svg>
      </span>
      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
        <span className="text-[15px] font-bold">{label}</span>
        <span className="text-[12px] text-ink-3">{counts}</span>
      </span>
      <span className="rounded-md bg-line-4 px-2 py-0.5 font-mono text-[12px] text-ink-2">{total}</span>
    </button>
    </NodeShell>
  );
}

export type DayKind = 'rutina' | 'rest' | 'empty';

/** One colour per section: the block node's background (a light tint) and the swatch in the «+» menu. Warm-up amber, main the brand's, stretch teal. */
export const SECTION_TONE: Record<BlockSection, { bg: string; swatch: string }> = {
  warmup: { bg: '#fbf1dc', swatch: '#d9962b' },
  main: { bg: '#fbe9e2', swatch: '#d1502a' },
  cooldown: { bg: '#e3f2ee', swatch: '#2e8f7a' },
};


/** An action shown beside a node on hover (or while it is selected): copy, delete, stats… */
export interface NodeTool {
  label: string;
  /** A 24 × 24 stroke path. */
  path: string;
  onClick: () => void;
  danger?: boolean;
}

export const TOOL_PATHS = {
  copy: 'M8 8h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1zM16 8V5a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h4',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
  stats: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
};

/** The node with its toolbar: the tools float above its right edge while the pointer is on it or it is selected. */
function NodeShell({ on, width, tools, children }: { on: boolean; width: number; tools?: NodeTool[]; children: ReactNode }) {
  return (
    <div data-node style={{ width }} className="group relative">
      {children}
      {tools && tools.length > 0 && (
        <div role="toolbar" aria-label="Acciones" className={cn('absolute bottom-full right-0 z-10 flex gap-1 pb-1.5 transition-opacity', on ? 'opacity-100' : 'opacity-0 focus-within:opacity-100 group-hover:opacity-100')}>
          {tools.map((t) => (
            <button
              key={t.label}
              type="button"
              title={t.label}
              aria-label={t.label}
              onClick={(e) => {
                e.stopPropagation();
                t.onClick();
              }}
              className={cn('flex h-7 w-7 items-center justify-center rounded-full bg-surface text-ink-3 shadow-sm ring-1 ring-line hover:text-ink hover:ring-ink-3', t.danger && 'hover:text-accent-dark hover:ring-accent')}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={t.path} />
              </svg>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** One of a day's rutinas, as its node lists them when the day has several. */
export interface DayAlternative {
  key: string;
  name: string;
  cover: string | null;
  /** Its variants' names («Gym», «Casa»), the chips that tell the alternatives apart. */
  variants: string[];
  /** The one on the canvas: its blocks hang under the node. */
  active: boolean;
  onPick: () => void;
}

/** «Gym» · «Casa»: a rutina's variants as small chips. */
function VariantChips({ names, className }: { names: string[]; className?: string }) {
  if (!names.length) return null;
  return (
    <span className={cn('flex flex-wrap gap-1', className)}>
      {names.map((n) => (
        <span key={n} className="rounded-full border border-line-2 bg-surface px-1.5 font-mono text-[9.5px] uppercase leading-4 tracking-wider text-ink-3">
          {n}
        </span>
      ))}
    </span>
  );
}

/**
 * A day's node (240 px): cover, the rutina's name, its variants as chips; a
 * moon for a rest day; dashed orange when empty. A day with ALTERNATIVES
 * (several rutinas, one per place) lists them instead, one row each with its
 * variants, the active one marked: a click on a row brings it to the front
 * (its blocks hang under the node) and opens the day; «+ Añadir alternativa»
 * opens the day too.
 */
export function DayNode({ on, onClick, kind, name, meta, cover, shared, label, tools, target = false, variants = [], alternatives, onAdd }: { on: boolean; onClick: () => void; kind: DayKind; name: string; meta: string; cover: string | null; shared?: boolean; label?: string; tools?: NodeTool[]; target?: boolean; variants?: string[]; alternatives?: DayAlternative[]; onAdd?: () => void }) {
  const frame = cn('flex w-full flex-col rounded-2xl text-ink', kind === 'rest' ? 'bg-surface-2' : 'bg-surface', target ? targetRing : kind === 'empty' && !on ? 'border-[1.5px] border-dashed border-[#e3a58f]' : ring(on));
  if (alternatives && alternatives.length > 1) {
    return (
      <NodeShell on={on} width={DAY_W} tools={tools}>
        <div className={cn(frame, 'gap-0.5 p-1.5')}>
          {alternatives.map((a) => (
            <button
              key={a.key}
              type="button"
              onClick={a.onPick}
              aria-pressed={a.active}
              className={cn('flex w-full items-center gap-2 rounded-xl px-1.5 py-1.5 text-left', a.active ? 'bg-line-4' : 'hover:bg-surface-2')}
            >
              <span className={cn('relative block h-8 w-11 shrink-0 overflow-hidden rounded-md', a.cover ? 'bg-[#6b655a]' : 'bg-surface-2')}>
                {a.cover && <MediaThumb assetId={a.cover} className="h-full w-full" />}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className={cn('truncate text-[12.5px] leading-tight', a.active ? 'font-bold text-ink' : 'font-semibold text-ink-2')}>{a.name}</span>
                <VariantChips names={a.variants} />
              </span>
              <span aria-hidden className={cn('h-2 w-2 shrink-0 rounded-full', a.active ? 'bg-accent' : 'border border-line-2')} />
            </button>
          ))}
          {onAdd && (
            <button type="button" onClick={onAdd} className="mt-0.5 rounded-xl border border-dashed border-line-2 px-2 py-1 text-[11.5px] text-ink-3 hover:border-ink-3 hover:text-ink">
              + Añadir alternativa
            </button>
          )}
        </div>
      </NodeShell>
    );
  }
  return (
    <NodeShell on={on} width={DAY_W} tools={tools}>
      <button type="button" onClick={onClick} className={cn(frame, 'items-start gap-1 p-2.5 text-left')}>
        {kind === 'rutina' && (
          <span className={cn('relative block h-14 w-full overflow-hidden rounded-lg', cover ? 'bg-[#6b655a]' : 'bg-surface-2')}>
            {cover ? (
              <MediaThumb assetId={cover} className="h-full w-full" />
            ) : (
              <span title="Sin portada: agrégala en «Multimedia»" className="flex h-full w-full items-center justify-center">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#b5b0a6" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 6h16v12H4zM4 15l5-5 4 4 3-3 4 4M15 9h.01" />
                </svg>
              </span>
            )}
            {shared && (
              <span title="Esta rutina está en más días o programas" className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-surface">
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="#9c3618" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                  <path d="M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 0 1 4.5 9l1-1" />
                </svg>
              </span>
            )}
          </span>
        )}
        {kind === 'rest' && (
          <span className="flex h-14 w-full items-center justify-center rounded-lg bg-line-3">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#77746c" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
            </svg>
          </span>
        )}
        {label && <span className="font-mono text-[10px] uppercase tracking-wider text-muted">{label}</span>}
        <span className={cn('truncate text-[13px] leading-tight', kind === 'rutina' ? 'w-full font-bold text-ink' : kind === 'rest' ? 'font-medium text-ink-3' : 'font-bold text-accent-dark')}>{name}</span>
        {meta && <span className="text-[11px] text-ink-3">{meta}</span>}
        {kind === 'rutina' && <VariantChips names={variants} className="mt-0.5" />}
      </button>
    </NodeShell>
  );
}

/** A block's node: its heading, then a preview of what the member sees (exercises with reps, the note, or the class video). */
export function BlockNode({ block, catalog, on, onClick, tools }: { block: BlockDraft; catalog: Catalog; on: boolean; onClick: () => void; tools?: NodeTool[] }) {
  const view = viewOfBlock(block, catalog);
  const lines = previewLines(view.parsed, 8);
  const isVideo = !!block.videoAssetId && !view.isGuided;
  const tone = SECTION_TONE[block.section];
  return (
    <NodeShell on={on} width={DAY_W} tools={tools}>
      <div className={cn('flex flex-col gap-1.5 rounded-xl p-2.5 text-ink', ring(on))} style={{ backgroundColor: tone.bg }}>
        <button type="button" onClick={onClick} className="flex w-full items-start justify-between gap-2 text-left outline-none">
          <span className="flex min-w-0 items-center gap-1.5 text-[12px] font-bold leading-tight">
            <span className="min-w-0">{view.title}</span>
            {block.savedBlock && (
              // A chain: a saved block, shared with other rutinas (the card says with how many).
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="#1f3d66" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true" className="shrink-0">
                <title>Bloque guardado</title>
                <path d="M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 0 1 4.5 9l1-1" />
              </svg>
            )}
          </span>
          {view.hasErrors && <span className="shrink-0 rounded bg-accent-tint px-1 font-mono text-[9px] font-semibold text-accent-dark">errores</span>}
        </button>
        <button type="button" onClick={onClick} aria-label={`Vista previa de ${view.title}`} className="flex w-full flex-col gap-[3px] border-t border-ink/10 pt-1.5 text-left outline-none">
          {block.videoAssetId && (
            <span className="relative w-full">
              <VideoPoster assetId={block.videoAssetId} seconds={block.videoSeconds} className="rounded-md" />
            </span>
          )}
          {view.head && <span className={cn('pb-0.5 font-mono text-[11px] font-medium text-ink', block.videoAssetId && 'pt-1')}>{view.head}</span>}
          {lines.lines.map((l, i) => (
            // One line per exercise, the count in front of the name (no columns: «1 min» must not wrap).
            <span key={i} className="truncate text-[12px] leading-[1.35] text-ink">
              {l.reps && <span className="font-mono text-[11px] text-ink-2">{l.reps} </span>}
              {l.name}
            </span>
          ))}
          {lines.more > 0 && <span className="text-[11px] text-muted">y {lines.more} {lines.more === 1 ? 'ejercicio' : 'ejercicios'} más</span>}
          {lines.note && <span className="text-[10px] italic leading-[1.35] text-ink-3">{lines.note}</span>}
          {!lines.lines.length && !block.videoAssetId && <span className="text-[11px] text-muted">{isVideo ? '' : 'Vacío: escribe el bloque'}</span>}
        </button>
      </div>
    </NodeShell>
  );
}

/** The «+» under a day's blocks: Calentamiento / Bloque / Estiramiento / Bloque guardado…. */
export function AddBlockMenu({ onAdd, onPickSaved, hasWarmup, hasCooldown, size = 26 }: { onAdd: (section: BlockSection) => void; onPickSaved: () => void; hasWarmup: boolean; hasCooldown: boolean; size?: number }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const item = (label: string, hint: string, fn: () => void, disabled = false, tone?: string) => (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        setOpen(false);
        fn();
      }}
      className="flex w-full flex-col items-start whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-line-4 disabled:opacity-40"
    >
      <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
        {tone && <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: tone }} />}
        {label}
      </span>
      <span className="text-[11px] text-ink-3">{hint}</span>
    </button>
  );
  return (
    <div ref={anchor} className="flex flex-col items-center">
      <PlusDot size={size} label="Agregar un bloque" onClick={() => setOpen(true)} />
      {open && (
        <Popover anchor={anchor} onClose={() => setOpen(false)} width="auto">
          <div className="flex flex-col p-1">
            {item('Calentamiento', 'Al principio del día', () => onAdd('warmup'), hasWarmup, SECTION_TONE.warmup.swatch)}
            {item('Bloque', 'Fuerza, Metcon…', () => onAdd('main'), false, SECTION_TONE.main.swatch)}
            {item('Estiramiento', 'Al final del día', () => onAdd('cooldown'), hasCooldown, SECTION_TONE.cooldown.swatch)}
            <div className="my-1 h-px bg-line-3" />
            {item('Bloque guardado…', 'Compartido con otras rutinas', onPickSaved)}
          </div>
        </Popover>
      )}
    </div>
  );
}

/** A day's branch: its pill, the day node, its blocks chained under it and the «+». */
/** Where a column sits on the fan that splits one wire into the branches: it draws its stretch of the bus and the drop to its pill. */
export type FanPos = 'only' | 'first' | 'mid' | 'last';

/** The gap between branch columns (Tailwind gap-6); the bus reaches halfway into it from each side. */
export const BRANCH_GAP = 24;

export function DayBranch({ pill, fan, join = false, dashed = false, children }: { pill: ReactNode; fan?: FanPos; /** The branches meet again under the row (the wire goes on to the next week). */ join?: boolean; dashed?: boolean; children: ReactNode }) {
  /**
   * The column's piece of the fan, at the top (the split) or the bottom (the join): the first and
   * last columns draw an elbow with a rounded corner, the middle ones a straight bus with a drop.
   */
  const elbow = (edge: 'top' | 'bottom') => {
    if (!fan) return null;
    const line = dashed ? 'border-dashed' : 'border-solid';
    if (fan === 'first' || fan === 'last') {
      const side = fan === 'first' ? 'left' : 'right';
      return (
        <span
          className={cn('absolute h-full border-faint-2', line, edge === 'top' ? 'top-0 border-t-2' : 'bottom-0 border-b-2', side === 'left' ? 'border-l-2' : 'border-r-2', edge === 'top' ? (side === 'left' ? 'rounded-tl-xl' : 'rounded-tr-xl') : side === 'left' ? 'rounded-bl-xl' : 'rounded-br-xl')}
          style={{ left: side === 'left' ? 'calc(50% - 1px)' : -BRANCH_GAP / 2, right: side === 'right' ? 'calc(50% - 1px)' : -BRANCH_GAP / 2 }}
        />
      );
    }
    return (
      <>
        {fan === 'mid' && <span className={cn('absolute h-0.5 bg-faint-2', edge === 'top' ? 'top-0' : 'bottom-0')} style={{ left: -BRANCH_GAP / 2, right: -BRANCH_GAP / 2 }} />}
        <span className={cn('absolute left-1/2 top-0 h-full -translate-x-1/2', dashed ? 'w-0 border-l-2 border-dashed border-faint-2' : 'w-0.5 bg-faint-2')} />
      </>
    );
  };
  return (
    <div style={{ minWidth: DAY_W }} className={cn('flex flex-col items-center', join && 'self-stretch')}>
      {fan && (
        <div aria-hidden className="relative h-6 w-full">
          {elbow('top')}
        </div>
      )}
      {pill}
      <Wire />
      {children}
      {join && fan && (
        <>
          {/* The wire runs on past the last node, however tall the other columns are, down to the bus. */}
          <span aria-hidden className="w-0.5 flex-1 bg-faint-2" style={{ minHeight: GAP }} />
          <div aria-hidden className="relative h-6 w-full">
            {elbow('bottom')}
          </div>
        </>
      )}
    </div>
  );
}

/** The fan position of column `i` of `n`. */
export const fanPos = (i: number, n: number): FanPos => (n === 1 ? 'only' : i === 0 ? 'first' : i === n - 1 ? 'last' : 'mid');

export const Pill = ({ children, dashed = false }: { children: ReactNode; dashed?: boolean }) => (
  <span className={cn('rounded-full px-2.5 py-0.5 text-[11px] font-semibold', dashed ? 'border border-dashed border-faint-2 text-ink-3' : 'border border-line bg-surface text-ink-2')}>{children}</span>
);
