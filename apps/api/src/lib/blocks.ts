import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import {
  blockGroups,
  blockItems,
  blockRevisions,
  exercises,
  mediaAssets,
  programDays,
  programs,
  savedBlocks,
  workoutBlocks,
  workoutVariants,
  workouts,
} from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { Catalog, blockCaches, goalsFrom, parseRutina, toBlockInput } from '@dmtx/core';
import { uuidv7 } from 'uuidv7';
import { writeTogether, type Write } from './trips';
import type { BlockContentInput, BlockGroup, BlockGroupInput, RevisionRef, SavedBlock, WorkoutBlock, WorkoutBlockInput } from '@dmtx/schemas';

/*
 * Blocks («Bloques»): the rows a rutina is made of. Each has its own content
 * (text, groups, video, goals) or links a saved block shared by many rutinas.
 * This file writes blocks and their groups, computes the caches a block and a
 * rutina carry, and serializes them for the admin.
 */

export type WorkoutBlockRow = typeof workoutBlocks.$inferSelect;
export type SavedBlockRow = typeof savedBlocks.$inferSelect;
type GroupRow = typeof blockGroups.$inferSelect;
type ItemRow = typeof blockItems.$inferSelect;

export type BlockOwner = { workoutBlockId: string; savedBlockId?: undefined } | { savedBlockId: string; workoutBlockId?: undefined };

/** The writes that replace a block's groups (parts, groups, loose lines) and their items with these. */
function groupWrites(db: Database, owner: BlockOwner, groups: BlockGroupInput[]): Write[] {
  const rows: (typeof blockGroups.$inferInsert)[] = [];
  const items: (typeof blockItems.$inferInsert)[] = [];
  // A group always comes before the ones inside it.
  const add = (list: BlockGroupInput[], parentGroupId: string | null) => {
    for (const [i, g] of list.entries()) {
      const id = uuidv7();
      rows.push({
        id,
        workoutBlockId: owner.workoutBlockId ?? null,
        savedBlockId: owner.savedBlockId ?? null,
        parentGroupId,
        position: i,
        kind: g.kind,
        type: g.type,
        rounds: g.rounds ?? null,
        label: g.label ?? null,
        notes: g.notes ?? null,
        format: g.kind === 'part' ? (g.format ?? null) : null,
        formatConfig: g.kind === 'part' ? (g.formatConfig ?? null) : null,
      });
      for (const [j, it] of g.items.entries()) {
        items.push({
          groupId: id,
          position: j,
          kind: it.kind,
          exerciseId: it.exerciseId ?? null,
          measure: it.measure ?? null,
          sets: it.sets ?? null,
          reps: it.reps ?? null,
          workSeconds: it.workSeconds ?? null,
          distanceMeters: it.distanceMeters ?? null,
          restBetweenSeconds: it.restBetweenSeconds ?? null,
          tempoOverride: it.tempoOverride ?? null,
          loadPrescription: it.loadPrescription ?? null,
          perSide: it.perSide,
          intervalIndex: it.intervalIndex ?? null,
          notes: it.notes ?? null,
        });
      }
      if (g.groups?.length) add(g.groups, id);
    }
  };
  add(groups, null);
  return [
    db.delete(blockGroups).where(owner.workoutBlockId ? eq(blockGroups.workoutBlockId, owner.workoutBlockId) : eq(blockGroups.savedBlockId, owner.savedBlockId!)),
    ...(rows.length ? [db.insert(blockGroups).values(rows)] : []),
    ...(items.length ? [db.insert(blockItems).values(items)] : []),
  ];
}

/** Replace a block's groups with these. */
export async function replaceGroups(db: Database, owner: BlockOwner, groups: BlockGroupInput[]): Promise<void> {
  await writeTogether(db, groupWrites(db, owner, groups));
}

function serializeItem(it: ItemRow) {
  return {
    id: it.id,
    kind: it.kind,
    exerciseId: it.exerciseId,
    measure: it.measure ?? null,
    sets: it.sets,
    reps: it.reps,
    workSeconds: it.workSeconds,
    distanceMeters: it.distanceMeters,
    restBetweenSeconds: it.restBetweenSeconds,
    tempoOverride: it.tempoOverride ?? null,
    loadPrescription: it.loadPrescription ?? null,
    perSide: it.perSide,
    intervalIndex: it.intervalIndex,
    notes: it.notes,
  };
}

/** Rows → a tree of groups (parts and groups nest to any depth) in position order, with their items. */
export function nestGroups(rows: GroupRow[], items: ItemRow[]): BlockGroup[] {
  const byParent = new Map<string | null, GroupRow[]>();
  for (const r of rows) byParent.set(r.parentGroupId, [...(byParent.get(r.parentGroupId) ?? []), r]);
  const byGroup = new Map<string, ItemRow[]>();
  for (const it of items) byGroup.set(it.groupId, [...(byGroup.get(it.groupId) ?? []), it]);
  const build = (parent: string | null): BlockGroup[] =>
    [...(byParent.get(parent) ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((g) => ({
        id: g.id,
        kind: g.kind,
        type: g.type,
        rounds: g.rounds,
        label: g.label,
        notes: g.notes,
        format: g.format ?? null,
        formatConfig: g.formatConfig ?? null,
        items: (byGroup.get(g.id) ?? []).sort((a, b) => a.position - b.position).map(serializeItem),
        groups: build(g.id),
      }));
  return build(null);
}

/** The groups of many blocks at once, by owner id (a rutina's block or a saved block). */
export async function groupsByOwner(db: Database, workoutBlockIds: string[], savedBlockIds: string[]): Promise<Map<string, BlockGroup[]>> {
  const out = new Map<string, BlockGroup[]>();
  if (!workoutBlockIds.length && !savedBlockIds.length) return out;
  const where = or(
    workoutBlockIds.length ? inArray(blockGroups.workoutBlockId, workoutBlockIds) : undefined,
    savedBlockIds.length ? inArray(blockGroups.savedBlockId, savedBlockIds) : undefined,
  );
  const rows = await db.select().from(blockGroups).where(where);
  const items = rows.length ? await db.select().from(blockItems).where(inArray(blockItems.groupId, rows.map((r) => r.id))) : [];
  const owners = new Map<string, GroupRow[]>();
  for (const r of rows) {
    const owner = r.workoutBlockId ?? r.savedBlockId!;
    owners.set(owner, [...(owners.get(owner) ?? []), r]);
  }
  for (const [owner, gs] of owners) {
    const ids = new Set(gs.map((g) => g.id));
    out.set(
      owner,
      nestGroups(
        gs,
        items.filter((it) => ids.has(it.groupId)),
      ),
    );
  }
  return out;
}

/** The exercise ids of some groups, once per line (repeats count). */
export const exerciseIdsOf = (groups: BlockGroupInput[] | BlockGroup[]): string[] =>
  groups.flatMap((g) => [
    ...g.items.filter((it) => it.kind === 'exercise' && it.exerciseId).map((it) => it.exerciseId!),
    ...exerciseIdsOf(g.groups as BlockGroup[]),
  ]);

/** A block's content as the row stores it, with the caches computed. */
export interface ContentValues {
  sourceText: string | null;
  videoAssetId: string | null;
  goals: BlockContentInput['goals'];
  groups: BlockGroupInput[];
  format: WorkoutBlockRow['format'];
  durationSeconds: number | null;
  hasVideo: boolean;
  isGuided: boolean;
  /** The video pointed at is no longer in the library (dropped). */
  videoMissing: boolean;
}

/**
 * Resolve what the admin sent for a block's content into what the row stores:
 * the video's length comes from the library (a video no longer there counts as
 * none), the caches from the text.
 */
export async function contentValues(db: Database, input: BlockContentInput): Promise<ContentValues> {
  let videoAssetId = input.videoAssetId ?? null;
  let videoSeconds: number | null = null;
  let videoMissing = false;
  if (videoAssetId) {
    const [v] = await db
      .select({ seconds: mediaAssets.durationSeconds })
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, videoAssetId), isNull(mediaAssets.deletedAt)))
      .limit(1);
    if (!v) {
      videoMissing = true;
      videoAssetId = null;
    } else videoSeconds = v.seconds ?? null;
  }
  const caches = blockCaches({ format: input.format ?? null, groups: input.groups, videoSeconds, hasVideo: !!videoAssetId });
  return {
    sourceText: input.sourceText ?? null,
    videoAssetId,
    goals: input.goals ?? [],
    groups: input.groups,
    ...caches,
    videoMissing,
  };
}

/** A block's content from its text alone (restoring a revision): parsed against today's catalog. */
export async function contentFromText(db: Database, text: string, videoAssetId: string | null): Promise<ContentValues> {
  const rows = await db.select({ id: exercises.id, name: exercises.name, aliases: exercises.aliases }).from(exercises).where(isNull(exercises.deletedAt));
  const parsed = parseRutina(text, { catalog: new Catalog(rows) });
  const input = toBlockInput(parsed);
  return contentValues(db, { sourceText: text, format: input.format, groups: input.groups, videoAssetId, goals: goalsFrom(parsed) });
}

/**
 * Publishing is refused while a block points at a video that is no longer in
 * the library: says which block (and for a program which day), so the admin
 * can pick another or take it off. Null when every video exists.
 */
export async function missingVideosMessage(db: Database, blocks: { label: string; videoAssetId?: string | null }[]): Promise<string | null> {
  const wanted = [...new Set(blocks.map((b) => b.videoAssetId).filter((x): x is string => !!x))];
  if (!wanted.length) return null;
  const present = new Set(
    (await db.select({ id: mediaAssets.id }).from(mediaAssets).where(and(inArray(mediaAssets.id, wanted), isNull(mediaAssets.deletedAt)))).map((r) => r.id),
  );
  const bad = blocks.find((b) => b.videoAssetId && !present.has(b.videoAssetId));
  return bad ? `${bad.label} tiene un video que ya no está en la biblioteca. Elige otro o quítalo antes de publicar.` : null;
}

/**
 * What is published has its horizontal cover, chosen by the admin: the app puts
 * nothing in its place. Says which are missing — the piece's own (`own`: «del
 * programa») and its rutinas', by name. Null when none is.
 */
export function missingCoversMessage(own: { of: string; cover: string | null | undefined } | null, rutinas: { name: string; cover: string | null | undefined }[] = []): string | null {
  const names = [...new Set(rutinas.filter((r) => !r.cover).map((r) => `«${r.name}»`))];
  const of = [...(own && !own.cover ? [own.of] : []), ...(names.length ? [`de ${names.join(', ')}`] : [])];
  if (!of.length) return null;
  return `No se puede publicar: falta la portada horizontal ${of.join(' y ')}. Elígela en Multimedia.`;
}

/** Of these saved blocks, the ones that can be linked: they exist and are not in the trash. */
export async function linkableSavedBlocks(db: Database, ids: (string | null | undefined)[]): Promise<Set<string>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Set();
  const rows = await db.select({ id: savedBlocks.id }).from(savedBlocks).where(and(inArray(savedBlocks.id, wanted), isNull(savedBlocks.deletedAt)));
  return new Set(rows.map((r) => r.id));
}

/**
 * The writes that leave a variant's blocks as the admin sent them, in order: a
 * block with an id is kept and updated (its content rewritten, or its link
 * set), new ones are created, the rest are retired (soft-deleted: the sessions
 * done on them keep their revision). A linked block never has content of its
 * own. A block sent with the id of another variant's block (a copy made in the
 * builder) is a new block here. `existing`: the variant's live blocks now;
 * `live`: the saved blocks that can be linked.
 */
export async function blockWrites(db: Database, workoutId: string, variantId: string, inputs: WorkoutBlockInput[], existing: WorkoutBlockRow[], live: Set<string>): Promise<Write[]> {
  const byId = new Map(existing.map((b) => [b.id, b]));
  const keep = new Set(inputs.map((b) => b.id).filter((id): id is string => !!id && byId.has(id)));
  const gone = existing.filter((b) => !keep.has(b.id)).map((b) => b.id);
  const writes = await Promise.all(
    inputs.map(async (b, i): Promise<Write[]> => {
      const linked = b.savedBlockId && live.has(b.savedBlockId) ? b.savedBlockId : null;
      const content = linked
        ? null
        : await contentValues(db, { sourceText: b.sourceText, format: b.format, groups: b.groups, videoAssetId: b.videoAssetId, goals: b.goals });
      const values = {
        position: i,
        section: b.section,
        name: b.name?.trim() || null,
        savedBlockId: linked,
        sourceText: content?.sourceText ?? null,
        videoAssetId: content?.videoAssetId ?? null,
        goals: content?.goals ?? [],
        format: content?.format ?? null,
        durationSeconds: content?.durationSeconds ?? null,
        hasVideo: content?.hasVideo ?? false,
        isGuided: content?.isGuided ?? false,
      };
      const current = b.id ? byId.get(b.id) : undefined;
      const id = current?.id ?? uuidv7();
      return [
        current ? db.update(workoutBlocks).set({ ...values, updatedAt: new Date() }).where(eq(workoutBlocks.id, id)) : db.insert(workoutBlocks).values({ id, workoutId, variantId, ...values }),
        // A linked block keeps no groups of its own; an own block's are rewritten from what was sent.
        ...groupWrites(db, { workoutBlockId: id }, content?.groups ?? []),
      ];
    }),
  );
  return [...(gone.length ? [db.update(workoutBlocks).set({ deletedAt: new Date() }).where(inArray(workoutBlocks.id, gone))] : []), ...writes.flat()];
}

const pickCaches = (s: SavedBlockRow) => ({ format: s.format, durationSeconds: s.durationSeconds, hasVideo: s.hasVideo, isGuided: s.isGuided });

/**
 * Recompute the caches of these rutinas' variants from their blocks (their own
 * and their linked saved blocks alike) — the first main block's format, the
 * durations added up, whether some block has a video / is written — and the
 * rutina's over its variants: the first variant's format and length, a video
 * or a guide in any. Muscles are synced apart (`syncWorkoutMuscles`).
 */
export async function refreshWorkoutCaches(db: Database, workoutIds: string[]): Promise<void> {
  if (!workoutIds.length) return;
  const [variantRows, blocks] = await Promise.all([
    db
      .select()
      .from(workoutVariants)
      .where(and(inArray(workoutVariants.workoutId, workoutIds), isNull(workoutVariants.deletedAt)))
      .orderBy(workoutVariants.position, workoutVariants.createdAt),
    db
      .select()
      .from(workoutBlocks)
      .where(and(inArray(workoutBlocks.workoutId, workoutIds), isNull(workoutBlocks.deletedAt)))
      .orderBy(workoutBlocks.position),
  ]);
  const savedIds = [...new Set(blocks.map((b) => b.savedBlockId).filter((x): x is string => !!x))];
  const saved = new Map((savedIds.length ? await db.select().from(savedBlocks).where(inArray(savedBlocks.id, savedIds)) : []).map((s) => [s.id, s]));
  type Caches = { format: WorkoutBlockRow['format']; estimatedDurationSeconds: number | null; hasVideo: boolean; isGuided: boolean };
  const cachesOf = (variantId: string): Caches => {
    const mine = blocks
      .filter((b) => b.variantId === variantId)
      .map((b) => (b.savedBlockId && saved.get(b.savedBlockId) ? { ...b, ...pickCaches(saved.get(b.savedBlockId)!) } : b));
    const main = mine.filter((b) => b.section === 'main');
    const duration = mine.reduce((s, b) => s + (b.durationSeconds ?? 0), 0);
    return { format: main.find((b) => b.format)?.format ?? null, estimatedDurationSeconds: duration > 0 ? duration : null, hasVideo: mine.some((b) => b.hasVideo), isGuided: main.some((b) => b.isGuided) };
  };
  const writes: Write[] = [];
  for (const workoutId of workoutIds) {
    const mine = variantRows.filter((v) => v.workoutId === workoutId);
    const all: Caches[] = [];
    for (const v of mine) {
      const c = cachesOf(v.id);
      all.push(c);
      if (c.format !== v.format || c.estimatedDurationSeconds !== v.estimatedDurationSeconds || c.hasVideo !== v.hasVideo || c.isGuided !== v.isGuided) writes.push(db.update(workoutVariants).set(c).where(eq(workoutVariants.id, v.id)));
    }
    const first = all[0];
    writes.push(
      db
        .update(workouts)
        .set({
          format: first?.format ?? null,
          estimatedDurationSeconds: first?.estimatedDurationSeconds ?? null,
          hasVideo: all.some((c) => c.hasVideo),
          isGuided: all.some((c) => c.isGuided),
        })
        .where(eq(workouts.id, workoutId)),
    );
  }
  await writeTogether(db, writes);
}

/** The rutinas linking any of these saved blocks (to refresh them when a saved block changes). */
export async function workoutsLinking(db: Database, savedBlockIds: string[]): Promise<string[]> {
  if (!savedBlockIds.length) return [];
  const rows = await db
    .selectDistinct({ id: workoutBlocks.workoutId })
    .from(workoutBlocks)
    .where(and(inArray(workoutBlocks.savedBlockId, savedBlockIds), isNull(workoutBlocks.deletedAt)));
  return rows.map((r) => r.id);
}

/** Where saved blocks are used: the rutinas linking each (with the block's name there) and the published programs those rutinas sit in. */
export async function savedBlockUsage(db: Database, savedBlockIds: string[]): Promise<Map<string, SavedBlock['usedIn']>> {
  const out = new Map<string, SavedBlock['usedIn']>(savedBlockIds.map((id) => [id, { workouts: [], programs: [] }]));
  if (!savedBlockIds.length) return out;
  const links = await db
    .select({ savedBlockId: workoutBlocks.savedBlockId, blockName: workoutBlocks.name, workoutId: workouts.id, workoutName: workouts.name })
    .from(workoutBlocks)
    .innerJoin(workouts, eq(workouts.id, workoutBlocks.workoutId))
    .where(and(inArray(workoutBlocks.savedBlockId, savedBlockIds), isNull(workoutBlocks.deletedAt), isNull(workouts.deletedAt)))
    .orderBy(workouts.name);
  const workoutIds = [...new Set(links.map((l) => l.workoutId))];
  const inPrograms = workoutIds.length
    ? await db
        .selectDistinct({ workoutId: programDays.workoutId, programId: programs.id, programName: programs.name })
        .from(programDays)
        .innerJoin(programs, eq(programs.id, programDays.programId))
        .where(and(inArray(programDays.workoutId, workoutIds), eq(programs.status, 'published'), isNull(programs.deletedAt)))
    : [];
  for (const l of links) {
    const u = out.get(l.savedBlockId!)!;
    if (!u.workouts.some((w) => w.id === l.workoutId)) u.workouts.push({ id: l.workoutId, name: l.workoutName, blockName: l.blockName });
    for (const p of inPrograms.filter((x) => x.workoutId === l.workoutId)) if (!u.programs.some((x) => x.id === p.programId)) u.programs.push({ id: p.programId, name: p.programName });
  }
  return out;
}

/** The revisions these ids point at, as short references. */
export async function revisionRefs(db: Database, ids: (string | null)[]): Promise<Map<string, RevisionRef>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map();
  const rows = await db.select({ id: blockRevisions.id, number: blockRevisions.number, publishedAt: blockRevisions.publishedAt }).from(blockRevisions).where(inArray(blockRevisions.id, wanted));
  return new Map(rows.map((r) => [r.id, { id: r.id, number: r.number, publishedAt: r.publishedAt.toISOString() }]));
}

/**
 * A rutina's blocks for the admin: each with its content (its own, or the
 * saved block's read through the link), the saved block it links and the live
 * revision of its content.
 */
export async function serializeWorkoutBlocks(db: Database, blocks: WorkoutBlockRow[]): Promise<WorkoutBlock[]> {
  const savedIds = [...new Set(blocks.map((b) => b.savedBlockId).filter((x): x is string => !!x))];
  const ownIds = blocks.filter((b) => !b.savedBlockId).map((b) => b.id);
  const [saved, groups, usage] = await Promise.all([
    savedIds.length ? db.select().from(savedBlocks).where(inArray(savedBlocks.id, savedIds)) : Promise.resolve([] as SavedBlockRow[]),
    groupsByOwner(db, ownIds, savedIds),
    savedIds.length
      ? db
          .select({ id: workoutBlocks.savedBlockId, n: sql<number>`count(distinct ${workoutBlocks.workoutId})` })
          .from(workoutBlocks)
          .where(and(inArray(workoutBlocks.savedBlockId, savedIds), isNull(workoutBlocks.deletedAt)))
          .groupBy(workoutBlocks.savedBlockId)
      : Promise.resolve([] as { id: string | null; n: number }[]),
  ]);
  const savedBy = new Map(saved.map((s) => [s.id, s]));
  const uses = new Map(usage.map((u) => [u.id!, Number(u.n)]));
  const refs = await revisionRefs(db, [...blocks.map((b) => b.currentRevisionId), ...saved.map((s) => s.currentRevisionId)]);
  return blocks.map((b) => {
    const s = b.savedBlockId ? savedBy.get(b.savedBlockId) : undefined;
    const content = s ?? b;
    return {
      id: b.id,
      position: b.position,
      section: b.section,
      name: b.name,
      savedBlockId: b.savedBlockId,
      savedBlock: s ? { id: s.id, name: s.name, usedIn: uses.get(s.id) ?? 0 } : null,
      sourceText: content.sourceText,
      videoAssetId: content.videoAssetId,
      goals: content.goals ?? [],
      format: content.format ?? null,
      durationSeconds: content.durationSeconds,
      hasVideo: content.hasVideo,
      isGuided: content.isGuided,
      groups: groups.get(s ? s.id : b.id) ?? [],
      currentRevision: (content.currentRevisionId && refs.get(content.currentRevisionId)) || null,
    };
  });
}

/** The live blocks of these rutinas (every variant's, variants in order), by rutina. */
export async function blocksOfWorkouts(db: Database, workoutIds: string[]): Promise<Map<string, WorkoutBlockRow[]>> {
  const out = new Map<string, WorkoutBlockRow[]>(workoutIds.map((id) => [id, []]));
  if (!workoutIds.length) return out;
  const rows = await db
    .select({ block: workoutBlocks })
    .from(workoutBlocks)
    .innerJoin(workoutVariants, eq(workoutVariants.id, workoutBlocks.variantId))
    .where(and(inArray(workoutBlocks.workoutId, workoutIds), isNull(workoutBlocks.deletedAt), isNull(workoutVariants.deletedAt)))
    .orderBy(workoutVariants.position, workoutBlocks.position);
  for (const r of rows) out.get(r.block.workoutId)!.push(r.block);
  return out;
}

/** The live blocks of these variants, in order, by variant. */
export async function blocksOfVariants(db: Database, variantIds: string[]): Promise<Map<string, WorkoutBlockRow[]>> {
  const out = new Map<string, WorkoutBlockRow[]>(variantIds.map((id) => [id, []]));
  if (!variantIds.length) return out;
  const rows = await db
    .select()
    .from(workoutBlocks)
    .where(and(inArray(workoutBlocks.variantId, variantIds), isNull(workoutBlocks.deletedAt)))
    .orderBy(workoutBlocks.position);
  for (const r of rows) out.get(r.variantId)!.push(r);
  return out;
}

/** A saved block for the admin, with its groups and where it is used. */
export async function serializeSavedBlocks(db: Database, rows: SavedBlockRow[], withGroups: boolean): Promise<SavedBlock[]> {
  const ids = rows.map((r) => r.id);
  const [groups, usage, refs] = await Promise.all([
    withGroups ? groupsByOwner(db, [], ids) : Promise.resolve(new Map<string, BlockGroup[]>()),
    savedBlockUsage(db, ids),
    revisionRefs(db, rows.map((r) => r.currentRevisionId)),
  ]);
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    sourceText: s.sourceText,
    videoAssetId: s.videoAssetId,
    goals: s.goals ?? [],
    format: s.format ?? null,
    durationSeconds: s.durationSeconds,
    hasVideo: s.hasVideo,
    isGuided: s.isGuided,
    groups: groups.get(s.id) ?? [],
    muscleIds: s.muscleIds ?? [],
    equipmentIds: s.equipmentIds ?? [],
    usedIn: usage.get(s.id) ?? { workouts: [], programs: [] },
    currentRevision: (s.currentRevisionId && refs.get(s.currentRevisionId)) || null,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  }));
}
