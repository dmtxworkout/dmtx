import { createRoute, z } from '@hono/zod-openapi';
import { and, count, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { skillLevels, skillProgress, skillRevisions, skills, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { createSkillSchema, paginated, paginationQuerySchema, rutinaConflictsSchema, skillListItemSchema, skillSchema, slugify, updateSkillSchema } from '@dmtx/schemas';
import type { RevisionRef, SkillLevelInput } from '@dmtx/schemas';
import { allBlocks, blockLabels, hasContent, loadWorkouts, uniqueSlug, writeBlocksAndRefresh } from './workouts';
import { missingCoversMessage, missingVideosMessage } from '../lib/blocks';
import { goallessLevelMessage, goalsOfWorkouts, haveGoals } from '../lib/levels';
import { forAll, writeTogether } from '../lib/trips';
import { retireOrphanedSkillWorkouts } from '../lib/workout-usage';
import { moveAllToLive, publishSkill, visibleProgress } from '../lib/revisions';
import { asInputs, changedMeanwhile, conflictMessage, linkableRows } from '../lib/held-rutinas';
import { createApp } from '../lib/openapi';
import { requireAdmin } from '../middleware/auth';
import { deleteDraft, listDrafts, publishedVersion } from '../lib/drafts';

const errorSchema = z.object({ error: z.string() });
const idParam = z.object({ id: z.uuid() });

type SkillRow = typeof skills.$inferSelect;
type LevelRow = typeof skillLevels.$inferSelect;
type WorkoutRow = typeof workouts.$inferSelect;

async function skillRevisionRefs(db: Database, ids: (string | null)[]): Promise<Map<string, RevisionRef>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map();
  const rows = await db.select({ id: skillRevisions.id, number: skillRevisions.number, publishedAt: skillRevisions.publishedAt }).from(skillRevisions).where(inArray(skillRevisions.id, wanted));
  return new Map(rows.map((r) => [r.id, { id: r.id, number: r.number, publishedAt: r.publishedAt.toISOString() }]));
}

function base(s: SkillRow, currentRevision: RevisionRef | null) {
  return {
    id: s.id,
    slug: s.slug,
    name: s.name,
    description: s.description,
    difficulty: s.difficulty,
    status: s.status,
    thumbnailAssetId: s.thumbnailAssetId,
    posterAssetId: s.posterAssetId,
    thumbnailCrop: s.thumbnailCrop ?? null,
    posterCrop: s.posterCrop ?? null,
    featured: s.featuredAt !== null,
    trailerAssetId: s.trailerAssetId,
    currentRevision,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

/** A rutina written in this skill and kept out of the catalog follows the level's name and the skill's status and difficulty; any other is linked and keeps its own. */
const followsSkill = (w: Pick<WorkoutRow, 'ownerSkillId' | 'listed'>, skillId: string) => w.ownerSkillId === skillId && !w.listed;

async function serializeLevels(db: Database, levels: LevelRow[], skillId: string) {
  const ids = [...new Set(levels.map((l) => l.workoutId))];
  const rows = ids.length ? await db.select().from(workouts).where(and(inArray(workouts.id, ids), isNull(workouts.deletedAt))) : [];
  const full = await loadWorkouts(db, rows, undefined, skillId);
  return levels.map((l) => {
    const w = full.find((x) => x.id === l.workoutId);
    const own = rows.some((r) => r.id === l.workoutId && r.ownerSkillId === skillId);
    return {
      id: l.id,
      position: l.position,
      name: l.name,
      description: l.description,
      workoutId: l.workoutId,
      unlockGoals: l.unlockGoals ?? [],
      thumbnailAssetId: l.thumbnailAssetId,
      // A rutina of its own with no block yet is only the row's place: the level has none.
      workout: w && !(own && w.variants.every((v) => !v.blocks.length)) ? { ...w, createdHere: own } : null,
    };
  });
}

async function memberCounts(db: Database, s: SkillRow): Promise<{ memberCount: number; onOlderRevision: number }> {
  const [all] = await db
    .select({ n: count(), older: sql<number>`count(*) filter (where ${skillProgress.skillRevisionId} <> ${s.currentRevisionId ?? sql`null`}::uuid)::int` })
    .from(skillProgress)
    .where(and(eq(skillProgress.skillId, s.id), visibleProgress));
  return { memberCount: Number(all?.n ?? 0), onOlderRevision: s.currentRevisionId ? Number(all?.older ?? 0) : 0 };
}

async function loadFull(db: Database, s: SkillRow) {
  const levels = await db.select().from(skillLevels).where(eq(skillLevels.skillId, s.id)).orderBy(skillLevels.position);
  const [refs, members, drafts] = await Promise.all([skillRevisionRefs(db, [s.currentRevisionId]), memberCounts(db, s), listDrafts(db, 'skill', s.id)]);
  return { ...base(s, (s.currentRevisionId && refs.get(s.currentRevisionId)) || null), ...members, drafts, levels: await serializeLevels(db, levels, s.id) };
}

/**
 * Write the skill's levels, each with its rutina. A linked rutina is updated in
 * place, as a program does with its days' (it is one rutina wherever it is
 * used); one written here takes the level's name and the skill's status and
 * difficulty. A level that only names its rutina (`workoutId`, not edited in
 * the builder) links it without writing it. Levels with an id are updated, new ones created, the rest
 * deleted. A level an older version had comes back as the same level, so whoever
 * opened it still has it. The unlock goals are read back from the blocks.
 */
async function syncLevels(db: Database, skill: SkillRow, levels: SkillLevelInput[], by: string | null) {
  const wanted = levels.map((l) => l.workout?.id ?? l.workoutId).filter((x): x is string => !!x);
  const [existing, linkable] = await Promise.all([db.select().from(skillLevels).where(eq(skillLevels.skillId, skill.id)), linkableRows(db, wanted, { skillId: skill.id })]);
  const keep = new Set(levels.map((l) => l.id).filter((id): id is string => !!id));
  const gone = existing.filter((l) => !keep.has(l.id));
  if (gone.length) await db.delete(skillLevels).where(inArray(skillLevels.id, gone.map((l) => l.id)));
  const byId = new Map(existing.map((l) => [l.id, l]));
  // First every level gets its rutina's row, in turn (a new one needs a slug nobody has); then what is in them is written at once.
  const places: { workoutId: string; write: () => Promise<void> }[] = [];
  for (const l of levels) {
    const current = l.id ? byId.get(l.id) : undefined;
    const row = linkable.find((r) => r.id === (l.workout?.id ?? l.workoutId));
    // A level left without a rutina keeps the row it had, unless another level took it.
    const place = !row && !(l.workout && hasContent(l.workout.variants)) && current && !wanted.includes(current.workoutId) ? await liveWorkoutRow(db, current.workoutId) : undefined;
    places.push(await placeLevelWorkout(db, skill, l, row, place, by));
  }
  await forAll(places, (p) => p.write());
  const [goals, back] = await Promise.all([goalsOfWorkouts(db, [...new Set(places.map((p) => p.workoutId))]), pastLevels(db, skill.id, [...keep].filter((id) => !byId.has(id)))]);
  await writeTogether(
    db,
    levels.map((l, i) => {
      const { workoutId } = places[i]!;
      const current = l.id ? byId.get(l.id) : undefined;
      const levelValues = { position: i, name: l.name, description: l.description ?? null, workoutId, unlockGoals: goals.get(workoutId) ?? [], thumbnailAssetId: l.thumbnailAssetId ?? null };
      return current ? db.update(skillLevels).set(levelValues).where(eq(skillLevels.id, current.id)) : db.insert(skillLevels).values({ ...(l.id && back.delete(l.id) ? { id: l.id } : {}), skillId: skill.id, ...levelValues });
    }),
  );
}

/** Of these ids, the ones of levels some version of the skill had. */
async function pastLevels(db: Database, skillId: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db.select({ snapshot: skillRevisions.snapshot }).from(skillRevisions).where(eq(skillRevisions.skillId, skillId));
  const had = new Set(rows.flatMap((r) => r.snapshot.levels.map((l) => l.levelId)));
  return new Set(ids.filter((id) => had.has(id)));
}

const liveWorkoutRow = async (db: Database, id: string | null | undefined): Promise<WorkoutRow | undefined> =>
  id ? (await db.select().from(workouts).where(and(eq(workouts.id, id), isNull(workouts.deletedAt))).limit(1))[0] : undefined;

/**
 * The rutina a level is, and what is left to write in it. `row`: the one it
 * names, if it can be linked; `place`: the empty one it already had. A level
 * always has a row: one without a rutina yet keeps an empty one of its own.
 */
async function placeLevelWorkout(db: Database, skill: SkillRow, l: SkillLevelInput, row: WorkoutRow | undefined, place: WorkoutRow | undefined, by: string | null): Promise<{ workoutId: string; write: () => Promise<void> }> {
  const w = l.workout;
  if (row && !followsSkill(row, skill.id)) {
    return {
      workoutId: row.id,
      write: async () => {
        // Only linked: it stays as it is.
        if (!w) return;
        const [after] = await db
          .update(workouts)
          .set({
            name: w.name.trim(),
            description: w.description?.trim() ? w.description : null,
            thumbnailAssetId: w.thumbnailAssetId ?? null,
            posterAssetId: w.posterAssetId ?? null,
            thumbnailCrop: w.thumbnailAssetId ? (w.thumbnailCrop ?? null) : null,
            posterCrop: w.posterAssetId ? (w.posterCrop ?? null) : null,
            ...(w.listed !== undefined ? { listed: w.listed } : {}),
            ...(w.status ? { status: w.status } : {}),
            ...(w.difficulty ? { difficulty: w.difficulty } : {}),
            updatedAt: new Date(),
          })
          .where(eq(workouts.id, row.id))
          .returning({ status: workouts.status });
        await writeBlocksAndRefresh(db, row.id, w.variants, w.extraMuscleIds, after?.status ?? row.status, by);
      },
    };
  }
  const values = {
    name: `${skill.name} · ${l.name}`,
    description: l.description ?? null,
    difficulty: skill.difficulty ?? ('beginner' as const),
    status: skill.status,
    ownerSkillId: skill.id,
    // Reached through the skill only, never as a rutina of the catalog.
    listed: false,
  };
  const covers = {
    thumbnailAssetId: w?.thumbnailAssetId ?? null,
    posterAssetId: w?.posterAssetId ?? null,
    thumbnailCrop: w?.thumbnailAssetId ? (w.thumbnailCrop ?? null) : null,
    posterCrop: w?.posterAssetId ? (w.posterCrop ?? null) : null,
  };
  // Its own, not edited: only what it takes from the skill and the level, when that changed.
  if (!w && row) {
    return {
      workoutId: row.id,
      write: async () => {
        const same = !row.deletedAt && (Object.keys(values) as (keyof typeof values)[]).every((k) => row[k] === values[k]);
        if (!same) await db.update(workouts).set({ ...values, deletedAt: null, updatedAt: new Date() }).where(eq(workouts.id, row.id));
        if (skill.status === 'published' && (!same || !row.currentRevisionId)) await writeBlocksAndRefresh(db, row.id, undefined, undefined, 'published', by);
      },
    };
  }
  // Its own rutina, or (nothing written yet) the empty row that keeps its place.
  const own = row ?? place;
  if (own && followsSkill(own, skill.id)) {
    return {
      workoutId: own.id,
      write: async () => {
        await db.update(workouts).set({ ...values, ...covers, deletedAt: null, updatedAt: new Date() }).where(eq(workouts.id, own.id));
        await writeBlocksAndRefresh(db, own.id, w?.variants ?? [], w?.extraMuscleIds, skill.status, by);
      },
    };
  }
  const [created] = await db
    .insert(workouts)
    .values({ ...values, ...covers, slug: await uniqueSlug(db, slugify(`${skill.name} ${l.name}`)) })
    .returning({ id: workouts.id });
  if (!created) throw new Error('No se pudo crear la rutina del nivel');
  // Its variants and blocks are new too, also when the rutina sent was retired meanwhile (a version in progress may still carry it).
  const variants = (w?.variants ?? []).map((v) => ({ ...v, id: undefined, blocks: v.blocks.map((b) => ({ ...b, id: undefined })) }));
  return { workoutId: created.id, write: () => writeBlocksAndRefresh(db, created.id, variants, w?.extraMuscleIds, skill.status, by) };
}

/** The levels for the checks: a rutina only linked comes with what it has now (one that is gone leaves its level without any). */
async function withLinked(db: Database, skillId: string | null, levels: SkillLevelInput[]): Promise<SkillLevelInput[]> {
  const only = levels.flatMap((l) => (!l.workout && l.workoutId ? [l.workoutId] : []));
  if (!only.length) return levels;
  const inputs = await asInputs(db, await linkableRows(db, only, skillId ? { skillId } : {}));
  return levels.map((l) => (l.workout ? l : { ...l, workout: inputs.find((w) => w.id === l.workoutId) ?? null }));
}

/** The same rutina on two levels: passing one would pass the other at once. */
function repeatedRutinaMessage(levels: SkillLevelInput[]): string | null {
  for (const [i, l] of levels.entries()) {
    const first = l.workout?.id ? levels.findIndex((x) => x.workout?.id === l.workout!.id) : i;
    if (first < i) return `«${l.workout!.name}» está en el nivel ${first + 1} y en el ${i + 1}. Cada nivel necesita su propia rutina.`;
  }
  return null;
}

/** What keeps a skill from publishing: a level without a rutina, a linked one that isn't published, a video that is gone, no goal (it opens the next level; the last one's completes the skill), or a cover not chosen. */
async function unpublishableMessage(db: Database, skillId: string | null, levels: SkillLevelInput[], cover: string | null | undefined): Promise<string | null> {
  const label = (l: SkillLevelInput) => `«${l.name}»`;
  const without = levels.filter((l) => !l.workout);
  if (without.length) return `No se puede publicar: ${without.map(label).join(', ')} no tiene rutina. Usa una existente o crea una nueva.`;
  const blank = levels.filter((l) => !hasContent(l.workout!.variants));
  if (blank.length) return `No se puede publicar: la rutina de ${blank.map(label).join(', ')} está vacía. Escribe al menos un bloque.`;
  const ids = levels.map((l) => l.workout!.id).filter((id): id is string => !!id);
  const rows = ids.length ? await db.select().from(workouts).where(inArray(workouts.id, ids)) : [];
  const unpublished = levels.filter((l) => {
    const row = rows.find((r) => r.id === l.workout!.id);
    return row && !row.deletedAt && row.ownerSkillId !== skillId && (l.workout!.status ?? row.status) !== 'published';
  });
  if (unpublished.length) return `No se puede publicar: ${unpublished.map((l) => `${label(l)} usa «${l.workout!.name}», que no está publicada`).join('; ')}. Publícala en Rutinas o elige otra.`;
  const missing = await missingVideosMessage(db, levels.flatMap((l) => blockLabels(l.name, allBlocks(l.workout!.variants))));
  if (missing) return missing;
  const has = await haveGoals(db, levels.map((l) => l.workout!.variants));
  const bad = levels.filter((_, i) => !has[i]);
  if (bad.length) return `No se puede publicar: ${bad.map(label).join(', ')} no tiene objetivo. Cada nivel necesita uno: abre el siguiente, y el del último completa el skill.`;
  return missingCoversMessage({ of: 'del skill', cover }, levels.map((l) => ({ name: l.name, cover: l.workout!.thumbnailAssetId })));
}

/** The levels as saved, shaped as inputs: what the checks look at when none were sent. */
const savedLevels = (levels: Awaited<ReturnType<typeof serializeLevels>>): SkillLevelInput[] =>
  levels.map((l) => ({
    id: l.id,
    name: l.name,
    workout: l.workout && { key: l.workout.id, id: l.workout.id, name: l.workout.name, thumbnailAssetId: l.workout.thumbnailAssetId, variants: l.workout.variants.map((v) => ({ id: v.id, variantIds: v.tags.map((t) => t.id), blocks: v.blocks.map((b) => ({ ...b, groups: [] })) })) },
  }));

export const skillsRoute = createApp();
skillsRoute.use('*', requireAdmin);

skillsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/',
    tags: ['skills'],
    request: { query: paginationQuerySchema.extend({ /** Only the published ones without a cover. */ missing: z.enum(['cover']).optional() }) },
    responses: {
      200: { description: 'Lista de skills', content: { 'application/json': { schema: paginated(skillListItemSchema) } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { page, pageSize, search, missing } = c.req.valid('query');
    const where = and(isNull(skills.deletedAt), missing ? and(eq(skills.status, 'published'), isNull(skills.thumbnailAssetId)) : undefined, search ? ilike(skills.name, `%${search}%`) : undefined);
    const [rows, [totals]] = await Promise.all([
      db.select().from(skills).where(where).orderBy(desc(skills.createdAt)).limit(pageSize).offset((page - 1) * pageSize),
      db.select({ value: count() }).from(skills).where(where),
    ]);
    const counts = rows.length
      ? await db.select({ skillId: skillLevels.skillId, n: count() }).from(skillLevels).where(inArray(skillLevels.skillId, rows.map((r) => r.id))).groupBy(skillLevels.skillId)
      : [];
    const byS = new Map(counts.map((r) => [r.skillId, Number(r.n)]));
    const refs = await skillRevisionRefs(db, rows.map((s) => s.currentRevisionId));
    const data = rows.map((s) => ({ ...base(s, (s.currentRevisionId && refs.get(s.currentRevisionId)) || null), levelCount: byS.get(s.id) ?? 0 }));
    return c.json({ data, total: totals?.value ?? 0, page, pageSize }, 200);
  },
);

skillsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/{id}',
    tags: ['skills'],
    request: { params: idParam },
    responses: {
      200: { description: 'Skill', content: { 'application/json': { schema: skillSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const [row] = await db.select().from(skills).where(and(eq(skills.id, id), isNull(skills.deletedAt))).limit(1);
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.json(await loadFull(db, row), 200);
  },
);

skillsRoute.openapi(
  createRoute({
    method: 'post',
    path: '/',
    tags: ['skills'],
    request: { body: { content: { 'application/json': { schema: createSkillSchema } } } },
    responses: {
      201: { description: 'Creada', content: { 'application/json': { schema: skillSchema } } },
      400: { description: 'No se puede publicar', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const input = c.req.valid('json');
    const levels = await withLinked(db, null, input.levels);
    const problem = repeatedRutinaMessage(levels) ?? (await goallessLevelMessage(db, input.levels.flatMap((l) => l.workout ?? []))) ?? (input.status === 'published' ? await unpublishableMessage(db, null, levels, input.thumbnailAssetId) : null);
    if (problem) return c.json({ error: problem }, 400);
    const [row] = await db
      .insert(skills)
      .values({
        slug: input.slug ?? slugify(input.name),
        name: input.name,
        description: input.description ?? null,
        difficulty: input.difficulty ?? null,
        status: input.status,
        thumbnailAssetId: input.thumbnailAssetId ?? null,
        posterAssetId: input.posterAssetId ?? null,
        thumbnailCrop: input.thumbnailCrop ?? null,
        posterCrop: input.posterCrop ?? null,
        featuredAt: input.featured ? new Date() : null,
        trailerAssetId: input.trailerAssetId ?? null,
      })
      .returning();
    if (!row) throw new Error('No se pudo crear el skill');
    const by = c.get('user')?.id ?? null;
    await syncLevels(db, row, input.levels, by);
    if (row.status === 'published') await publishSkill(db, row.id, by);
    const [fresh] = await db.select().from(skills).where(eq(skills.id, row.id)).limit(1);
    return c.json(await loadFull(db, fresh ?? row), 201);
  },
);

skillsRoute.openapi(
  createRoute({
    method: 'patch',
    path: '/{id}',
    tags: ['skills'],
    request: { params: idParam, body: { content: { 'application/json': { schema: updateSkillSchema } } } },
    responses: {
      200: { description: 'Actualizada', content: { 'application/json': { schema: skillSchema } } },
      400: { description: 'No se puede publicar', content: { 'application/json': { schema: errorSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
      409: { description: 'Una rutina editada aquí cambió en otra parte', content: { 'application/json': { schema: rutinaConflictsSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const input = c.req.valid('json');
    const [now] = await db.select().from(skills).where(and(eq(skills.id, id), isNull(skills.deletedAt))).limit(1);
    if (!now) return c.json({ error: 'No encontrado' }, 404);
    const status = input.status ?? now.status;
    // Checked before anything is written: the levels sent, or the ones it has.
    const levels = input.levels && (await withLinked(db, id, input.levels));
    const cover = input.thumbnailAssetId === undefined ? now.thumbnailAssetId : input.thumbnailAssetId;
    const sent = (input.levels ?? []).flatMap((l) => l.workout ?? []);
    const [goalless, unpublishable, conflicts, version] = await Promise.all([
      goallessLevelMessage(db, sent, id),
      status === 'published' ? (levels ? unpublishableMessage(db, id, levels, cover) : loadFull(db, now).then((full) => unpublishableMessage(db, id, savedLevels(full.levels), cover))) : null,
      changedMeanwhile(db, sent, { skillId: id }),
      publishedVersion(db, 'skill', id, input.draftId),
    ]);
    const problem = (levels ? repeatedRutinaMessage(levels) : null) ?? goalless ?? unpublishable;
    if (problem) return c.json({ error: problem }, 400);
    // A rutina edited here that someone changed elsewhere since: nothing is written until the admin says which one stays.
    if (conflicts.length) return c.json({ error: conflictMessage(conflicts), conflicts }, 409);
    const set: PgUpdateSetSource<typeof skills> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name;
    if (input.slug !== undefined) set.slug = input.slug;
    if (input.description !== undefined) set.description = input.description ?? null;
    if (input.difficulty !== undefined) set.difficulty = input.difficulty ?? null;
    if (input.status !== undefined) set.status = input.status;
    if (input.thumbnailAssetId !== undefined) set.thumbnailAssetId = input.thumbnailAssetId ?? null;
    if (input.posterAssetId !== undefined) set.posterAssetId = input.posterAssetId ?? null;
    if (input.trailerAssetId !== undefined) set.trailerAssetId = input.trailerAssetId ?? null;
    if (input.thumbnailCrop !== undefined) set.thumbnailCrop = input.thumbnailCrop ?? null;
    if (input.posterCrop !== undefined) set.posterCrop = input.posterCrop ?? null;
    // Featuring keeps the date it was first featured: saving it again doesn't put it back on top.
    if (input.featured !== undefined) set.featuredAt = input.featured ? sql`coalesce(${skills.featuredAt}, now())` : null;
    const [row] = await db.update(skills).set(set).where(eq(skills.id, id)).returning();
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    const by = c.get('user')?.id ?? null;

    if (input.levels !== undefined) await syncLevels(db, row, input.levels, by);
    else {
      // Name, status or difficulty changed: the levels' rutinas follow the skill.
      const own = await db
        .update(workouts)
        .set({ status: row.status, difficulty: row.difficulty ?? 'beginner' })
        .where(and(eq(workouts.ownerSkillId, row.id), eq(workouts.listed, false), isNull(workouts.deletedAt)))
        .returning({ id: workouts.id });
      if (row.status === 'published') await forAll(own, (w) => writeBlocksAndRefresh(db, w.id, undefined, undefined, 'published', by));
    }
    if (row.status === 'published') {
      // A version in progress always makes a revision. The members on the same levels and goals go on to it; with others they stay unless the admin asked to move them.
      await publishSkill(db, row.id, by, { version });
      if (input.moveMembers) await moveAllToLive(db, 'skill', row.id);
    }
    if (input.levels !== undefined) await retireOrphanedSkillWorkouts(db, row.id);
    // Saved or published from a version in progress: it is spent.
    if (input.draftId) await deleteDraft(db, 'skill', row.id, input.draftId);
    const [fresh] = await db.select().from(skills).where(eq(skills.id, id)).limit(1);
    return c.json(await loadFull(db, fresh ?? row), 200);
  },
);

skillsRoute.openapi(
  createRoute({
    method: 'delete',
    path: '/{id}',
    tags: ['skills'],
    request: { params: idParam },
    responses: {
      204: { description: 'Eliminada' },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const [row] = await db
      .update(skills)
      .set({ deletedAt: new Date() })
      .where(and(eq(skills.id, id), isNull(skills.deletedAt)))
      .returning({ id: skills.id });
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    // The rutinas written here go with it; the linked ones stay.
    await retireOrphanedSkillWorkouts(db, id, { deleted: true });
    return c.body(null, 204);
  },
);
