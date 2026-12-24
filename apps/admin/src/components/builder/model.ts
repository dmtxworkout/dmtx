// The builder's state: a program (its weeks of days and the rutinas they link),
// a rutina, or a skill (its levels), each rutina as VARIANTS («Gym», «Casa»; at
// least one, without tags on a rutina done anywhere), each a list of BLOCK
// drafts the admin edits as text. What the API gets is built from here with
// the exercise catalog (the text parsed into groups) — see `workoutInput`.
import { api } from '@/lib/api';
import {
  type Catalog,
  blockCaches,
  blockHeading,
  goalsFrom,
  goalsText,
  hasErrors,
  joinSections,
  parseRutina,
  splitSections,
  toBlockInput,
  type ParsedRutina,
} from '@dmtx/core';
import type {
  BlockSection,
  ContentStatus,
  CoverCrop,
  Difficulty,
  MovePreview,
  Program,
  ProgramDraft,
  ProgramRevisionSnapshot,
  ProgramWorkout,
  ProgramWorkoutInput,
  RevisionRef,
  Skill,
  SkillDraftInput,
  SkillGoal,
  SkillRevisionSnapshot,
  Workout,
  WorkoutBlock,
  WorkoutBlockInput,
  WorkoutDraftInput,
  WorkoutRevisionSnapshot,
  WorkoutUsage,
  WorkoutVariant,
  WorkoutVariantInput,
} from '@dmtx/schemas';

let counter = 0;
export const newKey = (prefix = 'new') => `${prefix}-${Date.now().toString(36)}-${(counter += 1)}`;

export const SECTION_LABEL: Record<BlockSection, string> = { warmup: 'Calentamiento', main: 'Bloque', cooldown: 'Estiramiento' };

/** A block as the admin edits it: its own text (the «Objetivo» kept apart as goals) or a link to a saved block. */
export interface BlockDraft {
  key: string;
  id?: string;
  section: BlockSection;
  name: string | null;
  savedBlockId: string | null;
  /** The saved block it links: its name and how many rutinas share it. */
  savedBlock: { id: string; name: string; usedIn: number } | null;
  /** The content as shown (its own, or the saved block's). Edits on a linked block go to the saved block («Editar en todas»). */
  text: string;
  goals: SkillGoal[];
  videoAssetId: string | null;
  /** The video's length, once the field knows it (for the node and the estimate). */
  videoSeconds: number | null;
  /** Which half of the editor is open: the text or the class video. */
  mode: 'text' | 'video';
  currentRevision: RevisionRef | null;
  /** A linked block whose saved block the admin chose to edit here («Editar en todas»). */
  editingSaved?: boolean;
}

/** A variant of a rutina as the admin edits it: its tags («Gym», «Casa»; none on one done anywhere) and its blocks. */
export interface VariantDraft {
  key: string;
  id?: string;
  /** Its tags' ids from the variants taxonomy, any number. */
  variantIds: string[];
  blocks: BlockDraft[];
}

export interface WorkoutDraft {
  key: string;
  id?: string;
  name: string;
  description: string;
  thumbnailAssetId: string | null;
  posterAssetId: string | null;
  thumbnailCrop: CoverCrop | null;
  posterCrop: CoverCrop | null;
  listed: boolean;
  status: ContentStatus;
  difficulty: Difficulty;
  featured: boolean;
  /** Muscles added by hand, the rutina's (every variant's blocks add theirs). */
  extraMuscleIds: string[];
  /** Its variants in order; at least one. */
  variants: VariantDraft[];
  /** Written in this program (it follows the program's status and difficulty while not listed). */
  createdHere: boolean;
  usedIn: WorkoutUsage;
  currentRevision: RevisionRef | null;
  /** The rutina as the server has it: while nothing here differs from it, the program or skill holding it only links it (see `isUntouched`). None on a new one. */
  live?: Workout | ProgramWorkout;
  /** The `contentVersion` the edits started from; the server refuses them if the rutina has changed since. */
  baseVersion?: string;
}

/** A day: a rest day, empty, or one rutina (its variants are what the member picks between). */
export interface DayDraft {
  key: string;
  id?: string;
  isRestDay: boolean;
  workoutKey: string | null;
}

export interface ProgramState {
  name: string;
  description: string;
  difficulty: Difficulty;
  status: ContentStatus;
  featured: boolean;
  startAnyDay: boolean;
  thumbnailAssetId: string | null;
  posterAssetId: string | null;
  thumbnailCrop: CoverCrop | null;
  posterCrop: CoverCrop | null;
  trailerAssetId: string | null;
  /** Its weeks of days; the rutinas below are shared by key (a rutina may sit on several days). */
  weeks: DayDraft[][];
  workouts: Record<string, WorkoutDraft>;
}

export interface LevelDraft {
  key: string;
  id?: string;
  name: string;
  description: string;
  /** Its rutina: written in the skill (`createdHere`) or linked, one rutina wherever it is used. Null until one is picked. */
  workout: WorkoutDraft | null;
}

export interface SkillState {
  name: string;
  description: string;
  difficulty: Difficulty | null;
  status: ContentStatus;
  featured: boolean;
  thumbnailAssetId: string | null;
  posterAssetId: string | null;
  thumbnailCrop: CoverCrop | null;
  posterCrop: CoverCrop | null;
  trailerAssetId: string | null;
  levels: LevelDraft[];
}

// --- From the API ---------------------------------------------------------------

export function blockFromApi(b: WorkoutBlock): BlockDraft {
  const { main, goal } = splitSections(b.sourceText ?? '');
  const goals = b.goals.length ? b.goals : goal ? [] : [];
  return {
    key: b.id,
    id: b.id,
    section: b.section,
    name: b.name,
    savedBlockId: b.savedBlockId,
    savedBlock: b.savedBlock,
    text: main,
    goals,
    videoAssetId: b.videoAssetId,
    videoSeconds: b.hasVideo && b.durationSeconds && !b.isGuided ? b.durationSeconds : null,
    mode: b.videoAssetId && !main.trim() ? 'video' : 'text',
    currentRevision: b.currentRevision,
  };
}

/**
 * A rutina as the builder holds it: its draft (the version in progress) when there is one (the
 * admin's unsaved work), else what is saved. A program's rutina never carries a
 * draft of its own (the program's draft holds it).
 */
export function workoutFromApi(w: Workout | ProgramWorkout, draft: WorkoutDraftInput | null = null): WorkoutDraft {
  const saved = workoutFromSaved(w);
  return draft ? workoutFromInput({ key: w.id, id: w.id, ...draft }, saved, { status: saved.status, difficulty: saved.difficulty }) : saved;
}

/** Every block of a rutina, variant by variant. */
export const allBlocksOf = (w: WorkoutDraft): BlockDraft[] => w.variants.flatMap((v) => v.blocks);

/**
 * A rutina as a published version had it: its details, its variants with their tags and
 * block order, each block's content as it is today (a variant or block since removed is left out).
 */
export function workoutFromRevision(w: Workout, snap: WorkoutRevisionSnapshot): WorkoutDraft {
  const saved = workoutFromSaved(w);
  const variantsById = new Map(saved.variants.filter((v) => v.id).map((v) => [v.id!, v]));
  const variants = snap.variants
    .map((sv) => {
      const base = variantsById.get(sv.workoutVariantId);
      if (!base) return null;
      const byId = new Map(base.blocks.filter((b) => b.id).map((b) => [b.id!, b]));
      const blocks = sv.blocks.map((sb) => {
        const b = byId.get(sb.workoutBlockId);
        return b ? { ...b, section: sb.section, name: sb.name ?? b.name } : null;
      }).filter((b): b is BlockDraft => !!b);
      return { ...base, variantIds: sv.variantIds, blocks };
    })
    .filter((v): v is VariantDraft => !!v);
  return { ...saved, name: snap.name, description: snap.description ?? '', difficulty: snap.difficulty, thumbnailAssetId: snap.thumbnailAssetId, posterAssetId: snap.posterAssetId, thumbnailCrop: snap.thumbnailCrop, posterCrop: snap.posterCrop, variants: variants.length ? variants : saved.variants };
}

/** Blocks as the draft kept them, with what the draft does not carry (a saved block's name and usage, a video's length) read from the saved copy. */
export function blocksFromInput(blocks: WorkoutBlockInput[], base: BlockDraft[]): BlockDraft[] {
  const savedMeta = new Map(base.map((b) => [b.savedBlockId ?? b.id ?? '', b]));
  return blocks.map((b) => {
    const meta = savedMeta.get(b.savedBlockId ?? b.id ?? '');
    const { main } = splitSections(b.sourceText ?? '');
    return {
      key: b.id ?? newKey('blk'),
      id: b.id,
      section: b.section,
      name: b.name ?? null,
      savedBlockId: b.savedBlockId ?? null,
      savedBlock: b.savedBlockId ? (meta?.savedBlock ?? { id: b.savedBlockId, name: 'Bloque guardado', usedIn: 0 }) : null,
      text: b.savedBlockId ? (meta?.text ?? '') : main,
      goals: b.savedBlockId ? (meta?.goals ?? []) : b.goals,
      videoAssetId: b.savedBlockId ? (meta?.videoAssetId ?? null) : (b.videoAssetId ?? null),
      videoSeconds: meta?.videoSeconds ?? null,
      mode: (b.savedBlockId ? meta?.videoAssetId : b.videoAssetId) && !main.trim() ? 'video' : 'text',
      currentRevision: meta?.currentRevision ?? null,
    } satisfies BlockDraft;
  });
}

type WorkoutInputLike = Omit<WorkoutDraftInput, 'variants' | 'status' | 'difficulty'> & { key: string; id?: string; baseVersion?: string; variants: WorkoutVariantInput[]; status?: ContentStatus; difficulty?: Difficulty };

/** The variants as the draft kept them, each block filled in from the saved copy where the draft does not carry it (see `blocksFromInput`). */
export function variantsFromInput(variants: WorkoutVariantInput[], base: VariantDraft[]): VariantDraft[] {
  const all = base.flatMap((v) => v.blocks);
  const out = variants.map((v) => ({ key: v.id ?? newKey('var'), id: v.id, variantIds: v.variantIds, blocks: blocksFromInput(v.blocks, all) }));
  return out.length ? out : [newVariantDraft()];
}

/** A rutina rebuilt from what the draft kept (a program's draft, or the rutina's own). */
export function workoutFromInput(w: WorkoutInputLike, base: WorkoutDraft | undefined, fallback: { status: ContentStatus; difficulty: Difficulty }): WorkoutDraft {
  return {
    key: w.key,
    id: w.id,
    name: w.name,
    description: w.description ?? '',
    thumbnailAssetId: w.thumbnailAssetId ?? null,
    posterAssetId: w.posterAssetId ?? null,
    thumbnailCrop: w.thumbnailCrop ?? null,
    posterCrop: w.posterCrop ?? null,
    listed: w.listed ?? base?.listed ?? false,
    status: w.status ?? base?.status ?? fallback.status,
    difficulty: w.difficulty ?? base?.difficulty ?? fallback.difficulty,
    featured: w.featured ?? base?.featured ?? false,
    extraMuscleIds: w.extraMuscleIds ?? base?.extraMuscleIds ?? [],
    variants: variantsFromInput(w.variants, base?.variants ?? []),
    createdHere: base ? base.createdHere : !w.id,
    usedIn: base?.usedIn ?? { programs: [], skills: [] },
    currentRevision: base?.currentRevision ?? null,
    live: base?.live,
    baseVersion: w.baseVersion,
  };
}

const variantFromApi = (v: WorkoutVariant): VariantDraft => ({ key: v.id, id: v.id, variantIds: v.tags.map((t) => t.id), blocks: v.blocks.map(blockFromApi) });

function workoutFromSaved(w: Workout | ProgramWorkout): WorkoutDraft {
  return {
    key: w.id,
    id: w.id,
    name: w.name,
    description: w.description ?? '',
    thumbnailAssetId: w.thumbnailAssetId,
    posterAssetId: w.posterAssetId,
    thumbnailCrop: w.thumbnailCrop,
    posterCrop: w.posterCrop,
    listed: w.listed,
    status: w.status,
    difficulty: w.difficulty,
    featured: w.featured,
    extraMuscleIds: w.muscles.filter((m) => m.manual).map((m) => m.muscleId),
    variants: w.variants.length ? w.variants.map(variantFromApi) : [newVariantDraft()],
    createdHere: 'createdHere' in w ? w.createdHere : false,
    usedIn: w.usedIn,
    currentRevision: w.currentRevision,
    live: w,
    baseVersion: w.contentVersion,
  };
}

/** A new variant: no tags, no blocks (the rutina's first, or one added to it). */
export const newVariantDraft = (variantIds: string[] = [], blocks: BlockDraft[] = []): VariantDraft => ({ key: newKey('var'), variantIds, blocks });

/** A copy of a variant («Duplicar variante»): the same saved blocks linked, copies of its own blocks, the tags given. */
export const copyVariantDraft = (src: VariantDraft, variantIds: string[]): VariantDraft => ({ key: newKey('var'), variantIds, blocks: src.blocks.map((b) => ({ ...b, key: newKey('blk'), id: undefined, currentRevision: b.savedBlockId ? b.currentRevision : null, editingSaved: false })) });

export function newWorkoutDraft(name: string, difficulty: Difficulty, status: ContentStatus): WorkoutDraft {
  return {
    key: newKey('new'),
    name,
    description: '',
    thumbnailAssetId: null,
    posterAssetId: null,
    thumbnailCrop: null,
    posterCrop: null,
    listed: false,
    status,
    difficulty,
    featured: false,
    extraMuscleIds: [],
    variants: [newVariantDraft()],
    createdHere: true,
    usedIn: { programs: [], skills: [] },
    currentRevision: null,
  };
}

// --- The order of a rutina's blocks --------------------------------------------------

/** The blocks in the order the rutina plays them: the warm-up, the work blocks, the stretch. */
export const orderBlocks = (blocks: BlockDraft[]) => [...blocks.filter((b) => b.section === 'warmup'), ...blocks.filter((b) => b.section === 'main'), ...blocks.filter((b) => b.section === 'cooldown')];

/** A new block in its slot: the warm-up first, the stretch last, a work block after the other work blocks. */
export function insertBlock(blocks: BlockDraft[], b: BlockDraft): BlockDraft[] {
  if (b.section === 'warmup') return [b, ...blocks];
  if (b.section === 'cooldown') return [...blocks, b];
  const at = blocks.findIndex((x) => x.section === 'cooldown');
  return at < 0 ? [...blocks, b] : [...blocks.slice(0, at), b, ...blocks.slice(at)];
}

/** A new work block right after `afterKey` («Nuevo bloque» between two blocks), or first among the work blocks (`null`: the one under the warm-up). */
export function insertBlockAfter(blocks: BlockDraft[], afterKey: string | null, b: BlockDraft): BlockDraft[] {
  const ordered = orderBlocks(blocks);
  const at = afterKey === null ? ordered.filter((x) => x.section === 'warmup').length : ordered.findIndex((x) => x.key === afterKey) + 1;
  return [...ordered.slice(0, at), b, ...ordered.slice(at)];
}

/** A work block one place up or down among the work blocks («Subir» / «Bajar»); the warm-up and the stretch stay where they are. */
export function moveBlock(blocks: BlockDraft[], key: string, dir: -1 | 1): BlockDraft[] {
  const ordered = orderBlocks(blocks);
  const mains = ordered.filter((b) => b.section === 'main');
  const i = mains.findIndex((b) => b.key === key);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= mains.length) return blocks;
  [mains[i], mains[j]] = [mains[j]!, mains[i]!];
  return [...ordered.filter((b) => b.section === 'warmup'), ...mains, ...ordered.filter((b) => b.section === 'cooldown')];
}

/** A work block dropped on another's place (drag and drop in the variant's block list): it takes that position among the work blocks. */
export function moveBlockTo(blocks: BlockDraft[], key: string, toKey: string): BlockDraft[] {
  const ordered = orderBlocks(blocks);
  const mains = ordered.filter((b) => b.section === 'main');
  const i = mains.findIndex((b) => b.key === key);
  const j = mains.findIndex((b) => b.key === toKey);
  if (i < 0 || j < 0 || i === j) return blocks;
  const [m] = mains.splice(i, 1);
  mains.splice(j, 0, m!);
  return [...ordered.filter((b) => b.section === 'warmup'), ...mains, ...ordered.filter((b) => b.section === 'cooldown')];
}

/** A copy of a block for the same rutina: its own content copied; a linked block keeps its link. */
export function copyBlockDraft(b: BlockDraft): BlockDraft {
  return { ...b, key: newKey('blk'), id: undefined, currentRevision: null, editingSaved: false };
}

export function newBlockDraft(section: BlockSection, name: string | null = null): BlockDraft {
  return { key: newKey('blk'), section, name, savedBlockId: null, savedBlock: null, text: '', goals: [], videoAssetId: null, videoSeconds: null, mode: 'text', currentRevision: null };
}

/** A block linking a saved block, showing its content read-only; its section is the slot's (the caller sets it). */
export function linkedBlockDraft(saved: { id: string; name: string; sourceText: string | null; goals: SkillGoal[]; videoAssetId: string | null; usedIn: number; currentRevision: RevisionRef | null; durationSeconds: number | null; isGuided: boolean }): BlockDraft {
  const { main } = splitSections(saved.sourceText ?? '');
  return {
    key: newKey('blk'),
    section: 'main',
    name: null,
    savedBlockId: saved.id,
    savedBlock: { id: saved.id, name: saved.name, usedIn: saved.usedIn },
    text: main,
    goals: saved.goals,
    videoAssetId: saved.videoAssetId,
    videoSeconds: saved.isGuided ? null : saved.durationSeconds,
    mode: saved.videoAssetId && !main.trim() ? 'video' : 'text',
    currentRevision: saved.currentRevision,
  };
}

/**
 * The program as the builder holds it: the draft (the version in progress) when there is one
 * (the admin's unpublished work), else what is published. The draft carries only
 * the rutinas edited in it (without the saved blocks' names and usage): those it
 * just links, and what the others lack, come from `rutinas`, as they are today.
 */
/** Days (saved or from a draft) grouped into weeks, in order. */
export function weeksOf(days: { id?: string; week: number; isRestDay: boolean; workoutKey?: string | null; workoutId?: string | null }[]): DayDraft[][] {
  const weeks: DayDraft[][] = [];
  for (const d of days) {
    const w = d.week;
    while (weeks.length <= w) weeks.push([]);
    weeks[w]!.push({ key: d.id ?? newKey('day'), id: d.id, isRestDay: d.isRestDay, workoutKey: d.isRestDay ? null : (d.workoutKey ?? d.workoutId ?? null) });
  }
  return weeks.filter((w) => w.length);
}

export function programFromApi(p: Program, d: ProgramDraft | null = null, rutinas: ProgramWorkout[] = []): ProgramState {
  const published = Object.fromEntries([...p.workouts, ...rutinas].map((w) => [w.id, workoutFromSaved(w)]));
  if (!d) {
    return {
      name: p.name,
      description: p.description ?? '',
      difficulty: p.difficulty,
      status: p.status,
      featured: p.featured,
      startAnyDay: p.startAnyDay,
      thumbnailAssetId: p.thumbnailAssetId,
      posterAssetId: p.posterAssetId,
      thumbnailCrop: p.thumbnailCrop,
      posterCrop: p.posterCrop,
      trailerAssetId: p.trailerAssetId,
      weeks: weeksOf(p.days),
      workouts: published,
    };
  }
  const workouts: Record<string, WorkoutDraft> = { ...published };
  for (const w of d.workouts) workouts[w.key] = workoutFromInput(w, w.id ? published[w.id] : undefined, { status: d.status, difficulty: d.difficulty });
  return {
    name: d.name,
    description: d.description ?? '',
    difficulty: d.difficulty,
    status: d.status,
    featured: d.featured ?? p.featured,
    startAnyDay: d.startAnyDay ?? p.startAnyDay,
    thumbnailAssetId: d.thumbnailAssetId ?? null,
    posterAssetId: d.posterAssetId ?? null,
    thumbnailCrop: d.thumbnailCrop ?? null,
    posterCrop: d.posterCrop ?? null,
    trailerAssetId: d.trailerAssetId ?? null,
    // A rutina deleted since is no longer the day's.
    weeks: weeksOf(d.days.map((x) => (x.workoutKey && !workouts[x.workoutKey] ? { ...x, workoutKey: null } : x))),
    workouts,
  };
}

/** The skill as the builder holds it: its draft (the version in progress) when there is one, else what is saved. */
export function skillFromApi(s: Skill, d: SkillDraftInput | null = null, live: ProgramWorkout[] = []): SkillState {
  const saved = skillFromSaved(s);
  if (!d) return saved;
  const byId = new Map(saved.levels.filter((l) => l.id).map((l) => [l.id!, l]));
  // As they are today: the live levels', and the ones this version links or edits.
  const rutinas = new Map([...saved.levels.flatMap((l) => (l.workout?.id ? [[l.workout.id, l.workout] as const] : [])), ...live.map((w) => [w.id, workoutFromSaved(w)] as const)]);
  return {
    name: d.name,
    description: d.description ?? '',
    difficulty: d.difficulty ?? null,
    status: d.status,
    featured: d.featured ?? saved.featured,
    thumbnailAssetId: d.thumbnailAssetId ?? null,
    posterAssetId: d.posterAssetId ?? null,
    thumbnailCrop: d.thumbnailCrop ?? null,
    posterCrop: d.posterCrop ?? null,
    trailerAssetId: d.trailerAssetId ?? null,
    levels: d.levels.map((l) => {
      const w = l.workout;
      const known = w?.id ? rutinas.get(w.id) : undefined;
      return {
        key: (l.id && byId.get(l.id)?.key) || newKey('lvl'),
        id: l.id,
        name: l.name,
        description: l.description ?? '',
        workout: w ? workoutFromInput(w, known, { status: d.status, difficulty: d.difficulty ?? 'beginner' }) : ((l.workoutId && rutinas.get(l.workoutId)) || null),
      };
    }),
  };
}

function skillFromSaved(s: Skill): SkillState {
  return {
    name: s.name,
    description: s.description ?? '',
    difficulty: s.difficulty,
    status: s.status,
    featured: s.featured,
    thumbnailAssetId: s.thumbnailAssetId,
    posterAssetId: s.posterAssetId,
    thumbnailCrop: s.thumbnailCrop,
    posterCrop: s.posterCrop,
    trailerAssetId: s.trailerAssetId,
    levels: s.levels.map((l) => ({
      key: l.id,
      id: l.id,
      name: l.name,
      description: l.description ?? '',
      workout: l.workout ? workoutFromSaved(l.workout) : null,
    })),
  };
}

// --- After a save: what the server returns, under the keys the canvas already uses ----

/**
 * The saved items under the keys they had on screen: matched by id, and one that was new (no id yet) by its place.
 * Without this, saving would rename what was just added, and the card open on it would close.
 */
function keepKeys<T extends { key: string; id?: string }>(before: T[], after: T[], inner: (b: T, a: T) => T = (_b, a) => a): T[] {
  return after.map((a, i) => {
    const at = before[i];
    const b = before.find((x) => x.id && x.id === a.id) ?? (at && !at.id ? at : undefined);
    return b ? { ...inner(b, a), key: b.key } : a;
  });
}

export const keepWorkoutKeys = (before: WorkoutDraft, after: WorkoutDraft): WorkoutDraft => ({
  ...after,
  variants: keepKeys(before.variants, after.variants, (b, a) => ({ ...a, blocks: keepKeys(b.blocks, a.blocks) })),
});

export const keepSkillKeys = (before: SkillState, after: SkillState): SkillState => ({
  ...after,
  levels: keepKeys(before.levels, after.levels, (b, a) => ({ ...a, workout: b.workout && a.workout && (!b.workout.id || b.workout.id === a.workout.id) ? keepWorkoutKeys(b.workout, a.workout) : a.workout })),
});

/** The days keep theirs, and each day's rutina its variants' and blocks' (the rutinas themselves go by id: the days point at them). */
export function keepProgramKeys(before: ProgramState, after: ProgramState): ProgramState {
  const workouts = { ...after.workouts };
  const weeks = after.weeks.map((week, w) => {
    const was = before.weeks[w] ?? [];
    return keepKeys(was, week, (b, a) => {
      const old = b.workoutKey ? before.workouts[b.workoutKey] : undefined;
      const now = a.workoutKey ? after.workouts[a.workoutKey] : undefined;
      if (old && now && (!old.id || old.id === now.id)) workouts[a.workoutKey!] = keepWorkoutKeys(old, now);
      return a;
    });
  });
  return { ...after, weeks, workouts };
}

// --- To the API -------------------------------------------------------------------

/** A block's whole text as stored: its content plus its «Objetivo». */
export const blockSourceText = (b: BlockDraft) => joinSections({ main: b.text, goal: goalsText(b.goals) });

export const parseBlock = (b: BlockDraft, catalog: Catalog): ParsedRutina => parseRutina(blockSourceText(b), { catalog });

/** What the API gets for a block: a link, or the text parsed into groups with its goals and video. */
export function blockInput(b: BlockDraft, catalog: Catalog): WorkoutBlockInput {
  if (b.savedBlockId) return { id: b.id, section: b.section, name: b.name, savedBlockId: b.savedBlockId, groups: [], goals: [] };
  const parsed = parseBlock(b, catalog);
  const input = toBlockInput(parsed);
  return {
    id: b.id,
    section: b.section,
    name: b.name,
    savedBlockId: null,
    sourceText: blockSourceText(b),
    format: input.format,
    groups: input.groups,
    videoAssetId: b.videoAssetId,
    goals: goalsFrom(parsed),
  };
}

/** A variant as the API takes it: its tags and its blocks parsed. */
export const variantInput = (v: VariantDraft, catalog: Catalog): WorkoutVariantInput => ({ id: v.id, variantIds: v.variantIds, blocks: v.blocks.map((b) => blockInput(b, catalog)) });

export function workoutInput(w: WorkoutDraft, catalog: Catalog) {
  return {
    name: w.name,
    description: w.description || null,
    difficulty: w.difficulty,
    status: w.status,
    thumbnailAssetId: w.thumbnailAssetId,
    posterAssetId: w.posterAssetId,
    thumbnailCrop: w.thumbnailCrop,
    posterCrop: w.posterCrop,
    featured: w.featured,
    listed: w.listed,
    extraMuscleIds: w.extraMuscleIds,
    variants: w.variants.map((v) => variantInput(v, catalog)),
  };
}

/** The days as the API takes them, in order with their weeks. */
const daysInput = (weeks: DayDraft[][]) =>
  // Empty weeks exist only in the editor: the saved numbering skips them.
  weeks.filter((week) => week.length).flatMap((week, w) => week.map((d) => ({ id: d.id, week: w, isRestDay: d.isRestDay, workoutKey: d.isRestDay ? null : d.workoutKey })));

/** A rutina as the program or the skill that holds it sends it; only a listed one keeps a status and difficulty of its own. */
const heldWorkoutInput = (w: WorkoutDraft, catalog: Catalog): ProgramWorkoutInput => ({
  key: w.id ?? w.key,
  id: w.id,
  baseVersion: w.id ? w.baseVersion : undefined,
  name: w.name,
  description: w.description || null,
  thumbnailAssetId: w.thumbnailAssetId,
  posterAssetId: w.posterAssetId,
  thumbnailCrop: w.thumbnailCrop,
  posterCrop: w.posterCrop,
  listed: w.listed,
  status: w.listed ? w.status : undefined,
  difficulty: w.listed ? w.difficulty : undefined,
  extraMuscleIds: w.extraMuscleIds,
  variants: w.variants.map((v) => variantInput(v, catalog)),
});

// What each rutina object sends, kept while that object lives: an edit makes a new one for its rutina only.
const sentBy = new WeakMap<object, { catalog: Catalog; input: ProgramWorkoutInput; content: string }>();
function heldOf(w: WorkoutDraft, catalog: Catalog) {
  const known = sentBy.get(w);
  if (known?.catalog === catalog) return known;
  const input = heldWorkoutInput(w, catalog);
  const { key: _key, baseVersion: _base, extraMuscleIds, ...rest } = input;
  const made = { catalog, input, content: JSON.stringify({ ...rest, extraMuscleIds: [...(extraMuscleIds ?? [])].sort() }) };
  sentBy.set(w, made);
  return made;
}
const liveDrafts = new WeakMap<object, WorkoutDraft>();
function liveDraftOf(live: Workout | ProgramWorkout): WorkoutDraft {
  const known = liveDrafts.get(live) ?? workoutFromSaved(live);
  liveDrafts.set(live, known);
  return known;
}

/** Whether a rutina is just as the server has it: then whoever holds it links it, and it keeps what it has the day this is published. `levelNamed`: its name and description are the level's, not compared. */
export function isUntouched(w: WorkoutDraft, catalog: Catalog, levelNamed = false): boolean {
  if (!w.id || !w.live) return false;
  const was = liveDraftOf(w.live);
  if (!levelNamed || (w.name === was.name && w.description === was.description)) return heldOf(w, catalog).content === heldOf(was, catalog).content;
  return heldOf({ ...w, name: was.name, description: was.description }, catalog).content === heldOf(was, catalog).content;
}

/** The rutinas on the canvas as the server has them: what a version saved from it is opened with. */
export const liveRutinas = (ws: WorkoutDraft[]): ProgramWorkout[] => ws.flatMap((w) => (w.live ? [{ ...w.live, createdHere: w.createdHere }] : []));

/** After an action that wrote a rutina on the server at once («Guardar como bloque guardado»): what it has now is where its edits start from. */
export const rebased = (w: WorkoutDraft, fresh: Workout): WorkoutDraft => ({ ...w, live: { ...fresh, usedIn: w.usedIn }, baseVersion: fresh.contentVersion });

/** A level's rutina as the skill sends it: whole when it was written or edited here, else only its id. One written here goes by its skill and level. */
export function levelRutinaInput(w: WorkoutDraft | null, name: string, catalog: Catalog): { workout: ProgramWorkoutInput | null; workoutId?: string } {
  if (!w) return { workout: null };
  if (isUntouched(w, catalog, w.createdHere)) return { workout: null, workoutId: w.id };
  return { workout: { ...heldOf(w, catalog).input, ...(w.createdHere ? { name: name.slice(0, 200), description: null } : {}) } };
}

/** The publish payload of a program (also what a draft version holds). */
export function programInput(s: ProgramState, catalog: Catalog): ProgramDraft {
  const days = daysInput(s.weeks);
  const linked = new Set(days.map((d) => d.workoutKey).filter((k): k is string => !!k));
  return {
    name: s.name,
    description: s.description || null,
    difficulty: s.difficulty,
    status: s.status,
    featured: s.featured,
    startAnyDay: s.startAnyDay,
    thumbnailAssetId: s.thumbnailAssetId,
    posterAssetId: s.posterAssetId,
    thumbnailCrop: s.thumbnailCrop,
    posterCrop: s.posterCrop,
    trailerAssetId: s.trailerAssetId,
    // Only the ones written or edited here: the days link the rest by id.
    workouts: Object.values(s.workouts)
      .filter((w) => linked.has(w.key) && !isUntouched(w, catalog))
      .map((w) => heldOf(w, catalog).input),
    days,
  };
}

/** The structure of a program (its days and what their rutinas link), apart from its settings: what makes a new version. */
export const programStructureJson = (d: ProgramDraft) => JSON.stringify({ days: d.days, workouts: d.workouts });

// --- What the nodes show -----------------------------------------------------------

export interface BlockView {
  /** The node's heading: the block's name, or its format («Circuito 4 rondas»), or «Clase en video». */
  title: string;
  /** The format line under a named block's heading («AMRAP 12 min»), when it has one. */
  head: string | null;
  durationSeconds: number | null;
  hasErrors: boolean;
  parsed: ParsedRutina;
  isVideo: boolean;
  isGuided: boolean;
}

export function viewOfBlock(b: BlockDraft, catalog: Catalog): BlockView {
  const parsed = parseBlock(b, catalog);
  const input = toBlockInput(parsed);
  const caches = blockCaches({ format: input.format, groups: input.groups, videoSeconds: b.videoSeconds, hasVideo: !!b.videoAssetId });
  const heading = blockHeading(input.groups, !!b.videoAssetId);
  const fallback = b.section === 'warmup' ? 'Calentamiento' : b.section === 'cooldown' ? 'Estiramiento' : heading ?? 'Bloque';
  return {
    title: b.name?.trim() || fallback,
    head: b.name?.trim() || b.section !== 'main' ? heading : null,
    durationSeconds: caches.durationSeconds,
    hasErrors: hasErrors(parsed),
    parsed,
    isVideo: caches.hasVideo,
    isGuided: caches.isGuided,
  };
}

/** A variant's length: its blocks' durations added up. */
export const blocksDuration = (blocks: BlockDraft[], catalog: Catalog) => blocks.reduce((s, b) => s + (viewOfBlock(b, catalog).durationSeconds ?? 0), 0);
/** A rutina's length: its first variant's. */
export const workoutDuration = (w: WorkoutDraft, catalog: Catalog) => blocksDuration(w.variants[0]?.blocks ?? [], catalog);

/** Names as a sentence for a title or a confirm: «Gym», «Gym y Casa», «Gym, Casa y Hotel». */
export const listNames = (names: string[]) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`);

/** «38 min», «1 h 05». */
export const fmtMinutes = (seconds: number | null | undefined) => {
  if (!seconds) return '—';
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};

/** The text of some main blocks (a variant's, or every variant's), as written and through their saved blocks, for the muscles card. */
export const mainTextOf = (blocks: BlockDraft[]) =>
  blocks
    .filter((b) => b.section === 'main')
    .map((b) => b.text)
    .join('\n');

/** Whether a rutina (as a program's day) is also somewhere else: other programs' days, skills, or more days here. */
export function sharedWhere(w: WorkoutDraft, state: ProgramState | null, dayKey: string | null): string | null {
  const here: string[] = [];
  if (state) {
    state.weeks.forEach((week, wi) =>
      week.forEach((d, di) => {
        if (d.workoutKey === w.key && d.key !== dayKey) here.push(`Semana ${wi + 1} · Día ${di + 1}`);
      }),
    );
  }
  // Listed in the catalog, it is also a rutina on its own in the app: editing it changes that too.
  const elsewhere = [...(w.listed ? ['el catálogo'] : []), ...w.usedIn.programs.map((p) => p.name), ...w.usedIn.skills.map((s) => `el skill ${s.name}`)];
  const all = [...here, ...elsewhere];
  if (!all.length) return null;
  return all.length <= 2 ? all.join(' y ') : `${all.slice(0, 2).join(', ')} y ${all.length - 2} más`;
}

/**
 * A draft's linked block whose saved copy no longer links the same saved block
 * (it was unlinked on the server after the draft was written) comes out empty:
 * its content lives in the saved block. This fetches those and rebuilds them.
 */
export function isOrphanLinked(b: BlockDraft): boolean {
  return !!b.savedBlockId && !!b.savedBlock && b.savedBlock.usedIn === 0 && b.savedBlock.name === 'Bloque guardado' && !b.text.trim();
}
export async function hydrateLinkedBlocks(blocks: BlockDraft[]): Promise<Map<string, BlockDraft>> {
  const out = new Map<string, BlockDraft>();
  const ids = [...new Set(blocks.filter(isOrphanLinked).map((b) => b.savedBlockId!))];
  if (!ids.length) return out;
  const saved = new Map(await Promise.all(ids.map(async (id) => [id, await api.savedBlocks.get(id).catch(() => null)] as const)));
  for (const b of blocks) {
    if (!isOrphanLinked(b)) continue;
    const s = saved.get(b.savedBlockId!);
    if (s) out.set(b.key, { ...linkedBlockDraft({ ...s, usedIn: s.usedIn.workouts.length }), key: b.key, id: b.id, section: b.section, name: b.name });
  }
  return out;
}

/** A program as a published version had it: its days with their rutinas (a rutina since deleted is left out). The settings are live: the ones of today. */
export function programFromRevision(p: Program, snap: ProgramRevisionSnapshot): ProgramState {
  const live = programFromApi(p, null);
  const weeks: DayDraft[][] = [];
  for (const d of [...snap.days].sort((a, b) => a.position - b.position)) {
    while (weeks.length <= d.week) weeks.push([]);
    weeks[d.week]!.push({ key: d.dayId, id: d.dayId, isRestDay: d.isRestDay, workoutKey: !d.isRestDay && d.workoutId && live.workouts[d.workoutId] ? d.workoutId : null });
  }
  return { ...live, weeks: weeks.filter((w) => w.length) };
}

/**
 * A copy of a rutina for this program alone («Desvincular y editar independientemente»):
 * a new draft written here, every variant copied — the same saved blocks linked,
 * copies of its own blocks.
 */
export function copyWorkoutDraft(src: WorkoutDraft, name = src.name): WorkoutDraft {
  return {
    ...src,
    key: newKey('new'),
    id: undefined,
    name,
    listed: false,
    createdHere: true,
    usedIn: { programs: [], skills: [] },
    currentRevision: null,
    live: undefined,
    baseVersion: undefined,
    variants: src.variants.map((v) => copyVariantDraft(v, v.variantIds)),
  };
}

/** A skill as a published version had it: its details and the levels that still exist, in that order and with those names. */
export function skillFromRevision(s: Skill, snap: SkillRevisionSnapshot): SkillState {
  const live = skillFromApi(s, null);
  const byId = new Map(live.levels.filter((l) => l.id).map((l) => [l.id!, l]));
  const levels = [...snap.levels]
    .sort((a, b) => a.position - b.position)
    .map((l) => {
      const base = byId.get(l.levelId);
      // The rutina it had then, while some level still has it; else the level comes without one, as a program's day does.
      return base ? { ...base, name: l.name, workout: live.levels.find((x) => x.workout?.id === l.workoutId)?.workout ?? null } : null;
    })
    .filter((l): l is LevelDraft => !!l);
  return { ...live, name: snap.name, description: snap.description ?? '', difficulty: snap.difficulty ?? null, thumbnailAssetId: snap.thumbnailAssetId, posterAssetId: snap.posterAssetId, trailerAssetId: snap.trailerAssetId, thumbnailCrop: snap.thumbnailCrop, posterCrop: snap.posterCrop, levels };
}

/** What passing them to the new version does to them, in a sentence. */
export function moveEffect(p: MovePreview, kind: 'program' | 'skill', to = 'esta versión'): string {
  if (kind === 'skill') return p.total === 1 ? `Pasa a ${to} y no pierde los niveles que ya abrió.` : `Pasan a ${to} y no pierden los niveles que ya abrieron.`;
  const parts = [
    p.same ? `${p.same} ${p.same === 1 ? 'sigue' : 'siguen'} en el mismo día` : null,
    p.advance ? `${p.advance} ${p.advance === 1 ? 'avanza' : 'avanzan'} a otro día` : null,
    p.finish ? `${p.finish} ${p.finish === 1 ? 'termina' : 'terminan'} el programa` : null,
  ].filter((x): x is string => !!x);
  return `${p.total === 1 ? 'Pasa' : 'Pasan'} a ${to} sin perder lo que ya ${p.total === 1 ? 'hizo' : 'hicieron'}${parts.length ? `: ${listNames(parts)}` : ''}.`;
}
