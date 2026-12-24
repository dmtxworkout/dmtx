'use client';

// The nodes on the canvas: the program (or rutina, or skill) at the top, the
// weeks, the days (one branch each) and the blocks hanging under a day.
import type { CoverCrop } from '@dmtx/schemas';
import { useState, type ReactNode } from 'react';
import type { Catalog } from '@dmtx/core';
import type { BlockSection, SkillGoal } from '@dmtx/schemas';
import { cn } from '@/lib/utils';
import { MediaThumb } from '@/components/media-thumb';
import { VideoPoster, previewLines, skillGoalMark } from '@/components/rutina-preview';
import { DashedButton, GAP, Wire, ring } from './ui';
import { viewOfBlock, type BlockDraft } from './model';
import { VariantDialog } from './variant-dialog';

export const DAY_W = 280;
export const WIDE_W = 360;

/** The top node: a cover, a kind label, the name and a line of facts. */
export function HeadNode({ on, onClick, name, meta, cover, coverCrop = null }: { on: boolean; onClick: () => void; name: string; meta: string; cover: string | null; /** The cover's framing in «Multimedia». */ coverCrop?: CoverCrop | null }) {
  return (
    <button type="button" data-node onClick={onClick} style={{ width: WIDE_W }} className={cn('flex flex-col gap-2.5 rounded-[18px] bg-surface p-3 text-left text-ink', ring(on))}>
      {/* The trailer (or its stand-in) on top, like a block's video; the name under it. */}
      {cover ? (
        <MediaThumb assetId={cover} crop={coverCrop} className="aspect-video w-full rounded-[12px]" />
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
  up: 'M12 19V5M5 12l7-7 7 7',
  down: 'M12 5v14M19 12l-7 7-7-7',
  left: 'M19 12H5M12 19l-7-7 7-7',
  right: 'M5 12h14M12 5l7 7-7 7',
};

/** The node with its toolbar: the tools float above its right edge while the pointer is on it or it is selected. */
function NodeShell({ on, width, tools, children }: { on: boolean; width: number; tools?: NodeTool[]; children: ReactNode }) {
  return (
    <div data-node style={{ width }} className="group relative">
      {children}
      {tools && tools.length > 0 && (
        <div role="toolbar" aria-label="Acciones" className={cn('absolute bottom-full right-0 z-10 flex gap-1 pb-1.5 transition-opacity', on ? 'opacity-100' : 'opacity-0 focus-within:opacity-100 group-hover:opacity-100')}>
          <ToolButtons tools={tools} />
        </div>
      )}
    </div>
  );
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
 * moon for a rest day; dashed orange when empty. A day with several rutinas
 * (alternatives, one per place) is drawn as one branch per rutina, each with
 * its own node.
 */
export function DayNode({ on, onClick, kind, name, meta, cover, coverCrop = null, wideCover = false, shared, label, tools, target = false, variants = [] }: { on: boolean; onClick: () => void; kind: DayKind; name: string; meta: string; cover: string | null; /** The cover's framing in «Multimedia». */ coverCrop?: CoverCrop | null; /** The whole 16:9 cover (the rutina page's top node), instead of the day rows' short strip. */ wideCover?: boolean; shared?: boolean; label?: string; tools?: NodeTool[]; target?: boolean; variants?: string[] }) {
  const frame = cn('flex w-full flex-col rounded-2xl text-ink', kind === 'rest' ? 'bg-surface-2' : 'bg-surface', target ? targetRing : kind === 'empty' && !on ? 'border-[1.5px] border-dashed border-[#e3a58f]' : ring(on));
  return (
    <NodeShell on={on} width={DAY_W} tools={tools}>
      <button type="button" onClick={onClick} className={cn(frame, 'items-start gap-1 p-2.5 text-left')}>
        {kind === 'rutina' && (
          <span className={cn('relative block w-full overflow-hidden rounded-lg', wideCover ? 'aspect-video' : 'h-14', cover ? 'bg-[#6b655a]' : 'bg-surface-2')}>
            {cover ? (
              <MediaThumb assetId={cover} crop={coverCrop} className="h-full w-full" />
            ) : (
              <span title="Sin portada: agrégala en Multimedia" className="flex h-full w-full items-center justify-center">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#b5b0a6" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 6h16v12H4zM4 15l5-5 4 4 3-3 4 4M15 9h.01" />
                </svg>
              </span>
            )}
            {shared && (
              <span title="Esta rutina se usa en más lugares" className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-surface">
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="#9c3618" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                  <path d="M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 0 1 4.5 9l1-1" />
                </svg>
              </span>
            )}
          </span>
        )}
        {/* An empty day: the same placeholder area as the others, a dashed box with a plus, so it lines up and reads as «put something here». */}
        {kind === 'empty' && (
          <span className="flex h-14 w-full items-center justify-center rounded-lg border border-dashed border-[#e3a58f] bg-[#fdf6f2]">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#c9704f" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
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
        {/* The name and, for a rutina, its variants on the same line: every day node stays the same height. */}
        <span className="flex w-full items-center justify-between gap-2">
          <span className={cn('min-w-0 truncate text-[13px] leading-tight', kind === 'rutina' ? 'font-bold text-ink' : kind === 'rest' ? 'font-medium text-ink-3' : 'font-bold text-accent-dark')}>{name}</span>
          {kind === 'rutina' && <VariantChips names={variants} className="shrink-0 flex-nowrap" />}
        </span>
        {meta && <span className="text-[11px] text-ink-3">{meta}</span>}
      </button>
    </NodeShell>
  );
}

/** A block's goals beside their exercise, as the app shows them: the target and the mark. */
function GoalMark({ goals }: { goals: SkillGoal[] }) {
  const marks = goals.map(skillGoalMark).join(', ');
  return (
    <span className="flex shrink-0 items-center gap-1 font-mono text-[11px] font-semibold text-ink" title={`Objetivo: ${marks}`}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-accent">
        <path d="M13 3.06a9 9 0 1 0 7.94 7.94M12 7a5 5 0 1 0 5 5M12 12l3-3M15 9V6l3-3v3h3l-3 3z" />
      </svg>
      <span className="sr-only">Objetivo: </span>
      {marks}
    </span>
  );
}

/** A block's node: its heading, then a preview of what the member sees (exercises with reps, the note, or the class video). */
export function BlockNode({ block, catalog, on, onClick, tools }: { block: BlockDraft; catalog: Catalog; on: boolean; onClick: () => void; tools?: NodeTool[] }) {
  const view = viewOfBlock(block, catalog);
  const lines = previewLines(view.parsed, 8);
  // Each goal goes on its exercise's first line; one whose exercise isn't listed gets a line of its own.
  const goalsAt = (i: number) => {
    const id = lines.lines[i]!.exerciseId;
    return id && lines.lines.findIndex((l) => l.exerciseId === id) === i ? block.goals.filter((g) => g.exerciseId === id) : [];
  };
  const looseGoals = block.goals.filter((g) => !lines.lines.some((l) => l.exerciseId === g.exerciseId));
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
            <span key={i} className="flex w-full items-center justify-between gap-2 text-[12px] leading-[1.35] text-ink">
              <span className="min-w-0 truncate">
                {l.reps && <span className="font-mono text-[11px] text-ink-2">{l.reps} </span>}
                {l.name}
              </span>
              {goalsAt(i).length > 0 && <GoalMark goals={goalsAt(i)} />}
            </span>
          ))}
          {lines.more > 0 && <span className="text-[11px] text-muted">y {lines.more} {lines.more === 1 ? 'ejercicio' : 'ejercicios'} más</span>}
          {looseGoals.map((g, i) => (
            <span key={`goal-${i}`} className="flex w-full items-center justify-between gap-2 text-[12px] leading-[1.35] text-ink">
              <span className="min-w-0 truncate">{g.exerciseName}</span>
              <GoalMark goals={[g]} />
            </span>
          ))}
          {lines.note && <span className="text-[10px] italic leading-[1.35] text-ink-3">{lines.note}</span>}
          {!lines.lines.length && !block.videoAssetId && <span className="text-[11px] text-muted">{isVideo ? '' : 'Vacío: escribe el bloque'}</span>}
        </button>
      </div>
    </NodeShell>
  );
}

/** The «+» under a day's blocks: Calentamiento / Bloque / Estiramiento / Bloque guardado…. */
/**
 * A rutina's blocks chained on the canvas, in three fixed slots so every button
 * sits where its block will appear: the warm-up at the top (the node, or a
 * dashed «Calentamiento» to add it), the work blocks in the middle («Nuevo
 * bloque» under the warm-up, between two and after the last one), and the
 * stretch at the bottom (the node, or a dashed «Estiramiento»); nothing goes
 * after the stretch. A work block's tools take it up or down the chain.
 */
export function BlockChain({ blocks, catalog, wired = true, isOn, onOpen, tools, onAdd, onInsertAfter, onMove }: { blocks: BlockDraft[]; catalog: Catalog; /** A wire before the first slot (a version branch draws its own). */ wired?: boolean; isOn: (b: BlockDraft) => boolean; onOpen: (b: BlockDraft) => void; tools: (b: BlockDraft) => NodeTool[]; onAdd: (section: BlockSection) => void; /** A work block right after that one, or first among them (`null`). */ onInsertAfter: (afterKey: string | null) => void; /** «Subir» / «Bajar» on a work block. */ onMove: (key: string, dir: -1 | 1) => void }) {
  const warm = blocks.find((b) => b.section === 'warmup');
  const cool = blocks.find((b) => b.section === 'cooldown');
  const mains = blocks.filter((b) => b.section === 'main');
  const node = (b: BlockDraft, k = -1) => (
    <BlockNode
      block={b}
      catalog={catalog}
      on={isOn(b)}
      onClick={() => onOpen(b)}
      tools={[
        ...(k > 0 ? [{ label: 'Subir', path: TOOL_PATHS.up, onClick: () => onMove(b.key, -1) }] : []),
        ...(k >= 0 && k < mains.length - 1 ? [{ label: 'Bajar', path: TOOL_PATHS.down, onClick: () => onMove(b.key, 1) }] : []),
        ...tools(b),
      ]}
    />
  );
  return (
    <>
      {wired && <Wire />}
      {warm ? node(warm) : <DashedButton label="Calentamiento" title="Agregar el calentamiento" onClick={() => onAdd('warmup')} />}
      {mains.map((b, k) => (
        <div key={b.key} className="flex flex-col items-center">
          <Wire />
          <DashedButton label="Nuevo bloque" title="Insertar un bloque de trabajo aquí" onClick={() => onInsertAfter(k > 0 ? mains[k - 1]!.key : null)} />
          <Wire />
          {node(b, k)}
        </div>
      ))}
      <Wire />
      <DashedButton label="Nuevo bloque" title="Agregar un bloque de trabajo" onClick={() => onAdd('main')} />
      <Wire />
      {cool ? node(cool) : <DashedButton label="Estiramiento" title="Agregar el estiramiento" onClick={() => onAdd('cooldown')} />}
    </>
  );
}

/**
 * «Nueva variante» under a day's rutina: a dashed button that opens the variant
 * dialog — the variants the day does not have yet («Casa», «Hotel»…) and a name
 * for a new one. Picking one adds that version at once.
 */
export function NewVariantMenu({ options, onPick, onCreate, align = 'center', label = 'Nueva variante', title = 'Otra versión de este día para otro lugar (Casa, Hotel…)' }: { options: { id: string; name: string }[]; onPick: (id: string) => void; onCreate: (name: string) => void | Promise<void>; /** In a card: left-aligned and wider than on the canvas. */ align?: 'center' | 'start'; label?: string; title?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cn('flex flex-col', align === 'center' ? 'items-center' : 'items-start')}>
      <DashedButton label={label} title={title} onClick={() => setOpen(true)} className={align === 'start' ? 'h-9 w-full max-w-[280px] rounded-[10px] text-[13px]' : undefined} />
      {open && (
        <VariantDialog
          title="Nueva variante"
          intro="Otra versión de la rutina para otro lugar o forma de hacerla. Elige una variante, o crea una nueva."
          options={options}
          onClose={() => setOpen(false)}
          onPick={(id) => {
            setOpen(false);
            onPick(id);
          }}
          onCreate={async (name) => {
            await onCreate(name);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

/**
 * A rutina's variants as separate chips («Gym» «Casa» «Hotel»), so a rutina
 * that serves several places reads as one rutina with several variants, never
 * as a variant with a compound name; the fallback as plain text when it has none.
 */
export function VariantNames({ names, fallback = 'Sin variante', size = 'md', className }: { names: string[]; fallback?: string; /** `sm` inside a crumb. */ size?: 'sm' | 'md'; className?: string }) {
  if (!names.length) return <span className={className}>{fallback}</span>;
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1 align-middle', className)}>
      {names.map((n) => (
        <span key={n} className={cn('rounded-full border border-line-2 bg-surface font-semibold text-ink-2', size === 'sm' ? 'px-1.5 text-[11px] leading-[18px]' : 'px-2 text-[12px] leading-5')}>
          {n}
        </span>
      ))}
    </span>
  );
}

/** The round icon buttons of a toolbar (a node's, a pill's). */
function ToolButtons({ tools }: { tools: NodeTool[] }) {
  return (
    <>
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
    </>
  );
}

/**
 * The pill heading a branch of the fan (a version of the day, a rutina of the family): one chip per
 * variant, all filled while that branch is the active one. Its `tools` («Duplicar variante»,
 * «Archivar variante») float to its right while the pointer is on it or it is active, like a node's.
 */
export function VariantPill({ names, fallback = 'Sin variante', on, onClick, title, tools }: { names: string[]; fallback?: string; on: boolean; onClick: () => void; title?: string; tools?: NodeTool[] }) {
  const chip = cn('rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors', on ? 'border-ink bg-ink text-white' : 'border-line bg-surface text-ink-2 group-hover:border-ink-3');
  return (
    <span className="group relative inline-flex">
      <button type="button" onClick={onClick} title={title} className="flex items-center gap-1">
        {names.length ? names.map((n) => <span key={n} className={chip}>{n}</span>) : <span className={chip}>{fallback}</span>}
      </button>
      {tools && tools.length > 0 && (
        <span role="toolbar" aria-label="Acciones de la variante" className={cn('absolute left-full top-1/2 z-10 flex -translate-y-1/2 gap-1 pl-1.5 transition-opacity', on ? 'opacity-100' : 'opacity-0 focus-within:opacity-100 group-hover:opacity-100')}>
          <ToolButtons tools={tools} />
        </span>
      )}
    </span>
  );
}

/** A day's branch: its pill, the day node, its blocks chained under it and the «+». */
/** Where a column sits on the fan that splits one wire into the branches: it draws its stretch of the bus and the drop to its pill. */
export type FanPos = 'only' | 'first' | 'mid' | 'last';

/** The gap between branch columns (Tailwind gap-6); the bus reaches halfway into it from each side. */
export const BRANCH_GAP = 24;

export function DayBranch({ pill, fan, join = false, children }: { pill: ReactNode; fan?: FanPos; /** The branches meet again under the row (the wire goes on to the next week). */ join?: boolean; children: ReactNode }) {
  /**
   * The column's piece of the fan, at the top (the split) or the bottom (the join): the first and
   * last columns draw an elbow with a rounded corner, the middle ones a straight bus with a drop.
   */
  const elbow = (edge: 'top' | 'bottom') => {
    if (!fan) return null;
    if (fan === 'first' || fan === 'last') {
      const side = fan === 'first' ? 'left' : 'right';
      return (
        <span
          className={cn('absolute h-full border-solid border-faint-2', edge === 'top' ? 'top-0 border-t-2' : 'bottom-0 border-b-2', side === 'left' ? 'border-l-2' : 'border-r-2', edge === 'top' ? (side === 'left' ? 'rounded-tl-xl' : 'rounded-tr-xl') : side === 'left' ? 'rounded-bl-xl' : 'rounded-br-xl')}
          style={{ left: side === 'left' ? 'calc(50% - 1px)' : -BRANCH_GAP / 2, right: side === 'right' ? 'calc(50% - 1px)' : -BRANCH_GAP / 2 }}
        />
      );
    }
    return (
      <>
        {fan === 'mid' && <span className={cn('absolute h-0.5 bg-faint-2', edge === 'top' ? 'top-0' : 'bottom-0')} style={{ left: -BRANCH_GAP / 2, right: -BRANCH_GAP / 2 }} />}
        <span className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 bg-faint-2" />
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
