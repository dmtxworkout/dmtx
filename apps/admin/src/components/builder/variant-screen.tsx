'use client';

// What a VARIANT of a rutina shows on the card's second screen, in the program
// builder and on the rutina page alike: its blocks (each a row opening its
// editor), its length and the muscles it works; and the «Variantes» rows that
// open it. The variant dialog («Nueva variante», «Duplicar variante») is in
// variant-dialog.tsx.
import type { ReactNode } from 'react';
import type { Catalog } from '@dmtx/core';
import { previewLines } from '@/components/rutina-preview';
import { SECTION_TONE } from './nodes';
import { Panel, Row } from './ui';
import { fmtMinutes, viewOfBlock, workoutDuration, type BlockDraft, type WorkoutDraft } from './model';
import { WorkoutDetailsPanel, WorkoutMediaPanel, WorkoutMusclesPanel } from './workout-panels';

const CHEVRON = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-ink-3">
    <path d="m9 18 6-6-6-6" />
  </svg>
);

/** The variant's screen: Bloques first, then its length, then the muscles it works. */
export function VariantScreenBody({ w, catalog, exerciseMuscles, onPatch, onOpenBlock, muscles = true, details = false }: { w: WorkoutDraft; catalog: Catalog; exerciseMuscles: Map<string, string[]>; onPatch: (p: Partial<WorkoutDraft>) => void; onOpenBlock: (b: BlockDraft) => void; /** Off for a skill's level: its rutina keeps no muscles of its own. */ muscles?: boolean; /** The variant's own name, description and covers too (a sibling on the rutina page, whose details are nowhere else on it). */ details?: boolean }) {
  return (
    <>
      {details && <WorkoutDetailsPanel w={w} onChange={onPatch} idPrefix={`v-${w.key}`} />}
      <Panel title="Bloques">
        {w.blocks.length === 0 ? (
          <p className="text-[13px] text-ink-3">Agrega bloques desde el lienzo con «Nuevo bloque».</p>
        ) : (
          <div className="flex flex-col gap-1">
            {w.blocks.map((b) => {
              const view = viewOfBlock(b, catalog);
              const summary = previewLines(view.parsed, 3).lines.map((l) => `${l.reps} ${l.name}`.trim()).join(' · ');
              return (
                <button key={b.key} type="button" onClick={() => onOpenBlock(b)} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-line-4">
                  <span className="h-8 w-1 shrink-0 self-stretch rounded-full" style={{ backgroundColor: SECTION_TONE[b.section].swatch }} aria-hidden="true" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[13px] font-semibold text-ink">{view.title}</span>
                    {summary && <span className="truncate text-[12px] text-ink-3">{summary}</span>}
                  </span>
                  {CHEVRON}
                </button>
              );
            })}
          </div>
        )}
      </Panel>
      <Panel title="En la app">
        <Row label="Duración estimada">
          <span className="font-mono text-[13px] text-ink-2">{fmtMinutes(workoutDuration(w, catalog))}</span>
        </Row>
      </Panel>
      {details && <WorkoutMediaPanel w={w} onChange={onPatch} />}
      {muscles && <WorkoutMusclesPanel w={w} onChange={onPatch} catalog={catalog} exerciseMuscles={exerciseMuscles} />}
    </>
  );
}

/** One row of the «Variantes» panel: the variant's name, what it holds, an optional action link and a way in. */
export function VariantRow({ label, blocks, catalog, onOpen, action }: { label: ReactNode; blocks: BlockDraft[]; catalog: Catalog; onOpen: () => void; action?: { label: string; onClick: () => void } }) {
  const n = blocks.length;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 hover:border-ink-3">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 flex-col text-left">
        <span className="flex min-w-0 items-center text-[14px] font-semibold text-ink">{label}</span>
        <span className="truncate text-[12px] text-ink-3">
          {n === 0 ? 'Sin bloques' : n === 1 ? '1 bloque' : `${n} bloques`}
          {n > 0 && ` · ${fmtMinutes(blocks.reduce((s, b) => s + (viewOfBlock(b, catalog).durationSeconds ?? 0), 0))}`}
        </span>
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
