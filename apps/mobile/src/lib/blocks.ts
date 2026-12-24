import { blockHeading } from '@dmtx/core';
import type { BlockGroup, PlayView, WorkoutBlock, WorkoutDetail } from './types';

/*
 * A rutina is a list of BLOCKS («Bloques»): a warm-up, a strength piece, a
 * metcon, a stretch. Each one plays and logs on its own. Inside a block, the
 * structure is GROUPS (parts with a format, groups of items, loose lines).
 */

/**
 * The players and lists walk one level of groups with their items. Groups can
 * nest deeper (a "3 rondas" group holding an AMRAP part, which holds groups):
 * for now the inner structure plays as a plain sequence inside its group — the
 * group's rounds are kept, inner timers are not.
 */
export function flattenGroups(groups: BlockGroup[]): BlockGroup[] {
  const out: BlockGroup[] = [];
  for (const g of groups) {
    if (!g.groups.length) {
      out.push(g);
      continue;
    }
    if (g.kind === 'part') {
      out.push(...flattenGroups(g.groups));
      continue;
    }
    // A group with nested groups: one group, every descendant item in order.
    out.push({ ...g, items: [...g.items, ...descendantItems(g.groups)], groups: [] });
  }
  return out;
}

function descendantItems(groups: BlockGroup[]): BlockGroup['items'] {
  return groups.flatMap((g) => [...g.items, ...descendantItems(g.groups)]);
}

const SECTION_LABEL: Record<WorkoutBlock['section'], string> = { warmup: 'Calentamiento', main: 'Rutina', cooldown: 'Estiramiento' };

/** What a block is called: its name, else its first part's header («Circuito · 4 rondas»), «Clase en video», or its section. */
export function blockTitle(b: WorkoutBlock): string {
  if (b.name) return b.name;
  if (b.section !== 'main') return SECTION_LABEL[b.section];
  return blockHeading(b.groups.map((g) => ({ kind: g.kind, format: g.format, formatConfig: g.formatConfig as Parameters<typeof blockHeading>[0][number]['formatConfig'] })), b.hasVideo) ?? 'Rutina';
}

/**
 * How the app names a rutina: its own name, and above it whose it is — a program's («Fuerza base · Semana 1») or a
 * skill's («Dominadas · Nivel 1»). A level's rutina is stored as «Skill · Nivel» (and logged so: the history says
 * the whole name), so on screen its title is the level's name.
 */
export function headingOf(w: Pick<WorkoutDetail, 'name' | 'partOf'>): { title: string; above: string | null } {
  const p = w.partOf;
  if (!p) return { title: w.name, above: null };
  if (p.kind === 'program') return { title: w.name, above: [p.name, p.label].filter(Boolean).join(' · ') };
  const level = p.level ? `Nivel ${p.level}` : null;
  // A level without a name is called «Nivel 1» already: not said twice.
  return { title: p.label ?? w.name, above: [p.name, level !== p.label ? level : null].filter(Boolean).join(' · ') };
}

/** A session's name on screen: the rutina and its block («Colgarse y remar · Fuerza»). */
export const sessionTitle = (w: Pick<WorkoutDetail, 'name' | 'partOf'>, blockName?: string | null) => [headingOf(w).title, blockName].filter(Boolean).join(' · ');

export const blockOf = (w: WorkoutDetail, id: string | null | undefined): WorkoutBlock | undefined =>
  id ? w.blocks.find((b) => b.id === id) : undefined;

export const mainBlocks = (w: WorkoutDetail) => w.blocks.filter((b) => b.section === 'main');
export const sectionBlocks = (w: WorkoutDetail, section: WorkoutBlock['section']) => w.blocks.filter((b) => b.section === section);

const sameDay = (iso: string | null | undefined, now = new Date()) => {
  if (!iso) return false;
  const d = new Date(iso);
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
};

/** The member's last session of a block (the API's per-block one, else among the rutina's recent ones). */
export const lastLogOf = (w: WorkoutDetail, b: WorkoutBlock) => b.lastLog ?? w.lastLogs?.find((l) => l.workoutBlockId === b.id) ?? null;

/** Trained already: from this program day, or today on a rutina of its own. A session left half-way does not count. */
export function blockDone(w: WorkoutDetail, b: WorkoutBlock, programDayId: string | null = null): boolean {
  const l = lastLogOf(w, b);
  if (!l?.completedAt) return false;
  return programDayId ? l.programDayId === programDayId : sameDay(l.completedAt);
}

/** The first main block not done yet (to start, or to log), else the first main block. */
export function nextBlock(w: WorkoutDetail, programDayId: string | null = null): WorkoutBlock | null {
  const main = mainBlocks(w);
  return main.find((b) => !blockDone(w, b, programDayId)) ?? main[0] ?? w.blocks[0] ?? null;
}

/** Several main blocks: the rutina screen numbers them, and each one plays and logs on its own. */
export const hasSeveralBlocks = (w: WorkoutDetail) => mainBlocks(w).length > 1;

/** The block's class video, playable (the member has access and it is ready). */
export const blockVideoUrl = (b: WorkoutBlock | null | undefined): string | null => b?.video?.url ?? null;

/**
 * One block as the players see it: a rutina-shaped slice whose `blocks` are
 * the block's groups, with the block's own format, video and goals.
 */
export function playView(w: WorkoutDetail, b: WorkoutBlock): PlayView {
  return {
    id: w.id,
    name: w.name,
    partOf: w.partOf ?? null,
    variantId: w.variantId ?? null,
    block: b,
    revisionId: w.revisionId ?? null,
    format: b.format,
    formatConfig: null,
    hasVideo: b.hasVideo,
    isGuided: b.isGuided,
    video: b.video,
    estimatedDurationSeconds: b.durationSeconds,
    blocks: b.groups,
    goals: b.goals,
    lastLog: lastLogOf(w, b),
  };
}

/** The block (and revisions) a session of a view saves. */
export const blockFields = (v: PlayView) => ({
  workoutVariantId: v.variantId ?? null,
  workoutBlockId: v.block?.id ?? null,
  blockName: v.block?.name ?? null,
  workoutRevisionId: v.revisionId,
  blockRevisionId: v.block?.revisionId ?? null,
  // Trained as a skill's level: that skill advances, also when its rutina is used elsewhere.
  skillId: v.partOf?.kind === 'skill' ? v.partOf.id : null,
});

/** Whether a view has exercises the app can guide. */
export const hasExercises = (v: PlayView) => flattenGroups(v.blocks).some((g) => g.items.some((it) => it.kind === 'exercise' && it.exercise));
