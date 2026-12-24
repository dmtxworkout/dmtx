'use client';

// What a VARIANT of a rutina shows on the card's second screen, in the program
// builder and on the rutina page alike: its blocks (each a row opening its
// editor), its length and the muscles it works; and the «Variantes» rows that
// open it. The variant dialog («Nueva variante», «Duplicar variante») is in
// variant-dialog.tsx.
import type { ReactNode } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { restrictToParentElement, restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Catalog } from '@dmtx/core';
import { previewLines } from '@/components/rutina-preview';
import { SECTION_TONE } from './nodes';
import { Panel, Row } from './ui';
import { cn } from '@/lib/utils';
import { blocksDuration, fmtMinutes, moveBlockTo, orderBlocks, viewOfBlock, type BlockDraft, type VariantDraft } from './model';
import { WorkoutMusclesPanel } from './workout-panels';

const CHEVRON = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-ink-3">
    <path d="m9 18 6-6-6-6" />
  </svg>
);

/**
 * A variant's blocks as rows opening their editor. Drag and drop among the work blocks (dnd-kit: the rows slide out of
 * the way while one is in hand, so the list previews where it will land); the warm-up stays first and the stretch last.
 */
export function BlockList({ blocks: all, catalog, onBlocks, onOpenBlock }: { blocks: BlockDraft[]; catalog: Catalog; onBlocks: (blocks: BlockDraft[]) => void; onOpenBlock: (b: BlockDraft) => void }) {
  const blocks = orderBlocks(all);
  const mains = blocks.filter((b) => b.section === 'main');
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) onBlocks(moveBlockTo(all, String(active.id), String(over.id)));
  };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis, restrictToParentElement]} onDragEnd={onDragEnd}>
      <SortableContext items={mains.map((b) => b.key)} strategy={verticalListSortingStrategy}>
        <div className="flex flex-col gap-1">
          {blocks.map((b) => (
            <BlockRow key={b.key} b={b} catalog={catalog} movable={b.section === 'main' && mains.length > 1} onOpen={() => onOpenBlock(b)} />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}

/** The variant's screen: Bloques first, then its length, then the muscles it works (its blocks' plus the rutina's hand-picked ones). */
export function VariantScreenBody({ v, extraMuscleIds = [], catalog, exerciseMuscles, onBlocks, onExtraChange, onOpenBlock }: { v: VariantDraft; /** The rutina's hand-picked muscles, shared by its variants. */ extraMuscleIds?: string[]; catalog: Catalog; exerciseMuscles: Map<string, string[]>; onBlocks: (blocks: BlockDraft[]) => void; onExtraChange: (extraMuscleIds: string[]) => void; onOpenBlock: (b: BlockDraft) => void }) {
  return (
    <>
      <Panel title="Bloques">
        {v.blocks.length === 0 ? <p className="text-[13px] text-ink-3">Agrega bloques desde el lienzo con el botón Nuevo bloque.</p> : <BlockList blocks={v.blocks} catalog={catalog} onBlocks={onBlocks} onOpenBlock={onOpenBlock} />}
      </Panel>
      <Panel>
        <Row label="Duración estimada">
          <span className="font-mono text-[13px] text-ink-2">{fmtMinutes(blocksDuration(v.blocks, catalog))}</span>
        </Row>
      </Panel>
      <WorkoutMusclesPanel blocks={v.blocks} extraMuscleIds={extraMuscleIds} onExtraChange={onExtraChange} catalog={catalog} exerciseMuscles={exerciseMuscles} />
    </>
  );
}

/** A block of the list: a grip to drag it by (the work blocks only) and the row that opens it. */
function BlockRow({ b, catalog, movable, onOpen }: { b: BlockDraft; catalog: Catalog; movable: boolean; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: b.key, disabled: !movable });
  const view = viewOfBlock(b, catalog);
  const summary = previewLines(view.parsed, 3).lines.map((l) => `${l.reps} ${l.name}`.trim()).join(' · ');
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn('group/row relative flex items-center rounded-lg bg-surface', isDragging && 'z-10 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.25)] ring-1 ring-line')}>
      {/* The grip shows on the rows that move; it is the only handle, so a click on the row still opens the block. */}
      <button
        ref={setActivatorNodeRef}
        type="button"
        {...attributes}
        {...listeners}
        tabIndex={movable ? 0 : -1}
        aria-label={movable ? 'Arrastra para reordenar' : undefined}
        aria-hidden={!movable}
        className={cn('flex h-8 w-4 shrink-0 items-center justify-center text-faint-2 opacity-0 transition-opacity focus-visible:opacity-100', movable ? 'cursor-grab group-hover/row:opacity-100 active:cursor-grabbing' : 'pointer-events-none', isDragging && 'opacity-100')}
      >
        <svg width="8" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true">
          <circle cx="3" cy="3" r="1.2" />
          <circle cx="7" cy="3" r="1.2" />
          <circle cx="3" cy="7" r="1.2" />
          <circle cx="7" cy="7" r="1.2" />
          <circle cx="3" cy="11" r="1.2" />
          <circle cx="7" cy="11" r="1.2" />
        </svg>
      </button>
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1.5 pl-1 pr-2 text-left hover:bg-line-4">
        <span className="h-8 w-1 shrink-0 self-stretch rounded-full" style={{ backgroundColor: SECTION_TONE[b.section].swatch }} aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[13px] font-semibold text-ink">{view.title}</span>
          {summary && <span className="truncate text-[12px] text-ink-3">{summary}</span>}
        </span>
        {CHEVRON}
      </button>
    </div>
  );
}

/** One row of the «Variantes» panel: the variant's name, what it holds, an optional action link and a way in. */
export function VariantRow({ label, blocks, catalog, onOpen, action }: { label: ReactNode; blocks: BlockDraft[]; catalog: Catalog; onOpen: () => void; action?: { label: string; onClick: () => void } }) {
  const n = blocks.length;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 hover:border-ink-3">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 flex-col text-left">
        <span className="flex min-w-0 items-center text-[14px] font-semibold text-ink">{label}</span>
        {n > 0 && (
          <span className="truncate text-[12px] text-ink-3">
            {n === 1 ? '1 bloque' : `${n} bloques`} · {fmtMinutes(blocks.reduce((s, b) => s + (viewOfBlock(b, catalog).durationSeconds ?? 0), 0))}
          </span>
        )}
      </button>
      {action && (
        <button type="button" onClick={action.onClick} className="shrink-0 text-[12px] font-medium text-ink-3 hover:text-accent-dark">
          {action.label}
        </button>
      )}
      {CHEVRON}
    </div>
  );
}
