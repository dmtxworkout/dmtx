import { createRoute, z } from '@hono/zod-openapi';
import { and, count, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { programs, savedBlocks, workoutBlocks, workoutLogs, workoutRevisions, workoutVariantTags, workoutVariants, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { createWorkoutSchema, paginated, paginationQuerySchema, slugify, updateWorkoutSchema, workoutListItemSchema, workoutSchema, workoutStatsSchema } from '@dmtx/schemas';
import type { RevisionRef, WorkoutBlockInput, WorkoutVariant, WorkoutVariantInput, WorkoutVariantRef } from '@dmtx/schemas';
import { createApp } from '../lib/openapi';
import { blocksOfVariants, blocksOfWorkouts, groupsByOwner, missingCoversMessage, missingVideosMessage, refreshWorkoutCaches, replaceGroups, serializeWorkoutBlocks } from '../lib/blocks';
import { publishSavedBlock, publishWorkout, visibleLog, type Publishing } from '../lib/revisions';
import { musclesOfWorkouts, syncSavedBlockTags, syncWorkoutMuscles } from '../lib/workout-muscles';
import { followedWith, workoutUsage } from '../lib/workout-usage';
import { goallessLevelMessage, refreshLevelGoals } from '../lib/levels';
import { syncWorkoutVariants, tagsOfVariants, variantRowsOf } from '../lib/variants';
import { requireAdmin } from '../middleware/auth';
import { deleteDraft, draftRefsByOwner, publishedVersion } from '../lib/drafts';
import { contentVersion } from '../lib/content-version';
import { forAll } from '../lib/trips';

const errorSchema = z.object({ error: z.string() });
const idParam = z.object({ id: z.uuid() });
const blockParam = z.object({ id: z.uuid(), blockId: z.uuid() });

type WorkoutRow = typeof workouts.$inferSelect;

/** The program each rutina was written in, by rutina id. */
export async function programsWritingThese(db: Database, rows: WorkoutRow[]): Promise<Map<string, { id: string; name: string }>> {
  const ids = [...new Set(rows.map((r) => r.ownerProgramId).filter((x): x is string => !!x))];
  if (!ids.length) return new Map();
  const ps = await db.select({ id: programs.id, name: programs.name }).from(programs).where(inArray(programs.id, ids));
  return new Map(rows.filter((r) => r.ownerProgramId).map((r) => [r.id, ps.find((p) => p.id === r.ownerProgramId) ?? null]).filter((e): e is [string, { id: string; name: string }] => !!e[1]));
}

/** The live rutina revisions these ids point at, as short references. */
export async function workoutRevisionRefs(db: Database, ids: (string | null)[]): Promise<Map<string, RevisionRef>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map();
  const rows = await db.select({ id: workoutRevisions.id, number: workoutRevisions.number, publishedAt: workoutRevisions.publishedAt }).from(workoutRevisions).where(inArray(workoutRevisions.id, wanted));
  return new Map(rows.map((r) => [r.id, { id: r.id, number: r.number, publishedAt: r.publishedAt.toISOString() }]));
}

/** The variants of these rutinas for the admin, in order: their tags and caches, and with `withBlocks` their blocks whole. */
export async function variantsOfWorkouts(db: Database, workoutIds: string[], withBlocks: true): Promise<Map<string, WorkoutVariant[]>>;
export async function variantsOfWorkouts(db: Database, workoutIds: string[], withBlocks: false): Promise<Map<string, WorkoutVariantRef[]>>;
export async function variantsOfWorkouts(db: Database, workoutIds: string[], withBlocks: boolean): Promise<Map<string, WorkoutVariantRef[]>> {
  const rows = await variantRowsOf(db, workoutIds);
  const all = [...rows.values()].flat();
  const [tags, blocks] = await Promise.all([tagsOfVariants(db, all.map((v) => v.id)), withBlocks ? blocksOfVariants(db, all.map((v) => v.id)) : null]);
  const whole = new Map((blocks ? await serializeWorkoutBlocks(db, [...blocks.values()].flat()) : []).map((b) => [b.id, b]));
  return new Map(
    [...rows].map(([workoutId, vs]) => [
      workoutId,
      vs.map((v): WorkoutVariantRef | WorkoutVariant => {
        const base: WorkoutVariantRef = { id: v.id, position: v.position, tags: tags.get(v.id) ?? [], format: v.format, estimatedDurationSeconds: v.estimatedDurationSeconds, hasVideo: v.hasVideo, isGuided: v.isGuided };
        return blocks ? { ...base, blocks: (blocks.get(v.id) ?? []).map((b) => whole.get(b.id)!) } : base;
      }),
    ]),
  );
}

export function workoutBase(w: WorkoutRow, createdInProgram: { id: string; name: string } | null, currentRevision: RevisionRef | null) {
  return {
    id: w.id,
    slug: w.slug,
    name: w.name,
    description: w.description,
    hasVideo: w.hasVideo,
    isGuided: w.isGuided,
    fullBody: w.fullBody,
    format: w.format,
    difficulty: w.difficulty,
    estimatedDurationSeconds: w.estimatedDurationSeconds,
    status: w.status,
    thumbnailAssetId: w.thumbnailAssetId,
    posterAssetId: w.posterAssetId,
    thumbnailCrop: w.thumbnailCrop ?? null,
    posterCrop: w.posterCrop ?? null,
    featured: w.featuredAt !== null,
    listed: w.listed,
    createdInProgram,
    currentRevision,
    createdAt: w.createdAt.toISOString(),
    updatedAt: w.updatedAt.toISOString(),
  };
}

/** Whole rutinas for the admin: details, muscles, usage and their variants with their blocks. */
export async function loadWorkouts(db: Database, rows: WorkoutRow[], exceptProgramId?: string, exceptSkillId?: string) {
  if (!rows.length) return [];
  const ids = rows.map((w) => w.id);
  const [written, usage, refs, variants, drafts, muscleRows] = await Promise.all([programsWritingThese(db, rows), workoutUsage(db, ids, exceptProgramId, exceptSkillId), workoutRevisionRefs(db, rows.map((w) => w.currentRevisionId)), variantsOfWorkouts(db, ids, true), draftRefsByOwner(db, 'workout', ids), musclesOfWorkouts(db, ids)]);
  const out = [];
  for (const w of rows) {
    const muscles = muscleRows.get(w.id) ?? [];
    const its = variants.get(w.id) ?? [];
    out.push({
      ...workoutBase(w, written.get(w.id) ?? null, (w.currentRevisionId && refs.get(w.currentRevisionId)) || null),
      muscles,
      contentVersion: await contentVersion(w, muscles.filter((m) => m.manual).map((m) => m.muscleId), its),
      usedIn: usage.get(w.id) ?? { programs: [], skills: [] },
      drafts: drafts.get(w.id) ?? [],
      variants: its,
    });
  }
  return out;
}

export async function loadWorkout(db: Database, w: WorkoutRow) {
  return (await loadWorkouts(db, [w]))[0]!;
}

/** A slug nobody else has: the base slug, else base-2, base-3, … */
export async function uniqueSlug(db: Database, wanted: string): Promise<string> {
  const taken = new Set((await db.select({ slug: workouts.slug }).from(workouts).where(ilike(workouts.slug, `${wanted}%`))).map((r) => r.slug));
  if (!taken.has(wanted)) return wanted;
  for (let n = 2; ; n += 1) {
    const candidate = `${wanted}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** The labels of a rutina's blocks for the missing-video check («Empuje A · Metcon»). */
export const blockLabels = (name: string, blocks: WorkoutBlockInput[]) =>
  blocks.map((b) => ({ label: `${name} · ${b.name ?? (b.section === 'warmup' ? 'Calentamiento' : b.section === 'cooldown' ? 'Estiramiento' : 'bloque')}`, videoAssetId: b.savedBlockId ? null : b.videoAssetId }));

/** Every block of a rutina's variants as sent, for the checks that look at them all. */
export const allBlocks = (variants: WorkoutVariantInput[]) => variants.flatMap((v) => v.blocks);

/** Whether a rutina as sent has something in it: a block with text, exercises, a class or a saved block. */
export const hasContent = (variants: WorkoutVariantInput[]) => allBlocks(variants).some((b) => !!b.savedBlockId || b.groups.length > 0 || !!b.videoAssetId || !!b.sourceText?.trim());

/** The blocks a rutina has now, shaped as inputs (what the missing-video check wants when nothing was sent). */
export async function currentBlockInputs(db: Database, workoutId: string): Promise<WorkoutBlockInput[]> {
  return ((await blocksOfWorkouts(db, [workoutId])).get(workoutId) ?? []).map((b) => ({ section: b.section, name: b.name, savedBlockId: b.savedBlockId, videoAssetId: b.videoAssetId, groups: [], goals: [] }));
}

/**
 * Write a rutina's variants with their blocks and what follows from them
 * (caches, muscles), and publish its revisions when it is published.
 */
export async function writeBlocksAndRefresh(db: Database, workoutId: string, variants: WorkoutVariantInput[] | undefined, extraMuscleIds: string[] | undefined, status: string, by: string | null, publishing?: Publishing) {
  if (variants !== undefined) await syncWorkoutVariants(db, workoutId, variants);
  else if (!((await variantRowsOf(db, [workoutId])).get(workoutId) ?? []).length) await syncWorkoutVariants(db, workoutId, []);
  // Each reads the blocks just written and stores something of its own.
  await forAll(
    [
      () => refreshWorkoutCaches(db, [workoutId]),
      ...(variants !== undefined ? [() => refreshLevelGoals(db, [workoutId])] : []),
      ...(variants !== undefined || extraMuscleIds !== undefined ? [() => syncWorkoutMuscles(db, [workoutId], extraMuscleIds)] : []),
      ...(status === 'published' ? [() => publishWorkout(db, workoutId, by, publishing)] : []),
    ],
    async (follow) => void (await follow()),
  );
}

export const workoutsRoute = createApp();
workoutsRoute.use('*', requireAdmin);

workoutsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/',
    tags: ['workouts'],
    request: { query: paginationQuerySchema.extend({ /** A tag's id: only the rutinas with a variant carrying it. */ variant: z.uuid().optional(), listed: z.enum(['true', 'false']).optional(), /** Only the ones of the catalog, published without a cover. */ missing: z.enum(['cover']).optional() }) },
    responses: {
      200: { description: 'Lista de rutinas', content: { 'application/json': { schema: paginated(workoutListItemSchema) } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { page, pageSize, search, variant, listed, missing } = c.req.valid('query');
    const where = and(
      isNull(workouts.deletedAt),
      // A skill level's rutina is edited from its skill, not here. A program's days' rutinas are rutinas like any other.
      isNull(workouts.ownerSkillId),
      search ? ilike(workouts.name, `%${search}%`) : undefined,
      variant ? sql`exists (select 1 from ${workoutVariants} v join ${workoutVariantTags} t on t.workout_variant_id = v.id where v.workout_id = ${workouts.id} and v.deleted_at is null and t.variant_id = ${variant})` : undefined,
      listed ? eq(workouts.listed, listed === 'true') : undefined,
      missing ? and(eq(workouts.status, 'published'), eq(workouts.listed, true), isNull(workouts.thumbnailAssetId)) : undefined,
    );
    const [rows, [totals]] = await Promise.all([
      db.select().from(workouts).where(where).orderBy(desc(workouts.createdAt)).limit(pageSize).offset((page - 1) * pageSize),
      db.select({ value: count() }).from(workouts).where(where),
    ]);
    const [written, usage, refs, variants] = await Promise.all([programsWritingThese(db, rows), workoutUsage(db, rows.map((w) => w.id)), workoutRevisionRefs(db, rows.map((w) => w.currentRevisionId)), variantsOfWorkouts(db, rows.map((w) => w.id), false)]);
    return c.json(
      {
        data: rows.map((w) => ({ ...workoutBase(w, written.get(w.id) ?? null, (w.currentRevisionId && refs.get(w.currentRevisionId)) || null), usedIn: usage.get(w.id) ?? { programs: [], skills: [] }, variants: variants.get(w.id) ?? [] })),
        total: totals?.value ?? 0,
        page,
        pageSize,
      },
      200,
    );
  },
);

workoutsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/{id}',
    tags: ['workouts'],
    request: { params: idParam },
    responses: {
      200: { description: 'Rutina', content: { 'application/json': { schema: workoutSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const [row] = await db.select().from(workouts).where(and(eq(workouts.id, id), isNull(workouts.deletedAt))).limit(1);
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.json(await loadWorkout(db, row), 200);
  },
);

workoutsRoute.openapi(
  createRoute({
    method: 'post',
    path: '/',
    tags: ['workouts'],
    request: { body: { content: { 'application/json': { schema: createWorkoutSchema } } } },
    responses: {
      201: { description: 'Creada', content: { 'application/json': { schema: workoutSchema } } },
      400: { description: 'No se puede publicar', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const input = c.req.valid('json');
    if (input.status === 'published') {
      const missing = (await missingVideosMessage(db, blockLabels(input.name, allBlocks(input.variants)))) ?? missingCoversMessage({ of: 'de la rutina', cover: input.thumbnailAssetId });
      if (missing) return c.json({ error: missing }, 400);
    }
    const [row] = await db
      .insert(workouts)
      .values({
        slug: await uniqueSlug(db, input.slug ?? slugify(input.name)),
        name: input.name,
        description: input.description ?? null,
        difficulty: input.difficulty,
        status: input.status,
        thumbnailAssetId: input.thumbnailAssetId ?? null,
        posterAssetId: input.posterAssetId ?? null,
        thumbnailCrop: input.thumbnailCrop ?? null,
        posterCrop: input.posterCrop ?? null,
        featuredAt: input.featured ? new Date() : null,
        listed: input.listed ?? true,
      })
      .returning();
    if (!row) throw new Error('No se pudo crear la rutina');
    await writeBlocksAndRefresh(db, row.id, input.variants, input.extraMuscleIds ?? [], input.status, c.get('user')?.id ?? null);
    const [fresh] = await db.select().from(workouts).where(eq(workouts.id, row.id)).limit(1);
    return c.json(await loadWorkout(db, fresh ?? row), 201);
  },
);

workoutsRoute.openapi(
  createRoute({
    method: 'patch',
    path: '/{id}',
    tags: ['workouts'],
    request: { params: idParam, body: { content: { 'application/json': { schema: updateWorkoutSchema } } } },
    responses: {
      200: { description: 'Actualizada', content: { 'application/json': { schema: workoutSchema } } },
      400: { description: 'No se puede publicar', content: { 'application/json': { schema: errorSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const input = c.req.valid('json');
    const [now] = await db.select().from(workouts).where(and(eq(workouts.id, id), isNull(workouts.deletedAt))).limit(1);
    if (!now) return c.json({ error: 'No encontrado' }, 404);
    const status = input.status ?? now.status;
    const goalless = input.variants ? await goallessLevelMessage(db, [{ id, variants: input.variants }]) : null;
    if (goalless) return c.json({ error: goalless }, 400);
    // Published (now or already): every video the blocks point at must still be in the library, and it has its cover.
    if (status === 'published') {
      const blocks = input.variants ? allBlocks(input.variants) : await currentBlockInputs(db, id);
      const cover = input.thumbnailAssetId === undefined ? now.thumbnailAssetId : input.thumbnailAssetId;
      const missing = (await missingVideosMessage(db, blockLabels(input.name ?? now.name, blocks))) ?? missingCoversMessage({ of: 'de la rutina', cover });
      if (missing) return c.json({ error: missing }, 400);
    }
    const set: PgUpdateSetSource<typeof workouts> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name;
    if (input.slug !== undefined) set.slug = input.slug;
    if (input.description !== undefined) set.description = input.description ?? null;
    if (input.difficulty !== undefined) set.difficulty = input.difficulty;
    if (input.status !== undefined) set.status = input.status;
    if (input.thumbnailAssetId !== undefined) set.thumbnailAssetId = input.thumbnailAssetId ?? null;
    if (input.posterAssetId !== undefined) set.posterAssetId = input.posterAssetId ?? null;
    if (input.thumbnailCrop !== undefined) set.thumbnailCrop = input.thumbnailCrop ?? null;
    if (input.posterCrop !== undefined) set.posterCrop = input.posterCrop ?? null;
    // Featuring keeps the date it was first featured: saving it again doesn't put it back on top.
    if (input.featured !== undefined) set.featuredAt = input.featured ? sql`coalesce(${workouts.featuredAt}, now())` : null;
    if (input.listed !== undefined) set.listed = input.listed;
    const [row] = await db.update(workouts).set(set).where(eq(workouts.id, id)).returning();
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    await writeBlocksAndRefresh(db, id, input.variants, input.extraMuscleIds, status, c.get('user')?.id ?? null, { version: await publishedVersion(db, 'workout', id, input.draftId) });
    // Saved from a version in progress: it is spent.
    if (input.draftId) await deleteDraft(db, 'workout', id, input.draftId);
    const [fresh] = await db.select().from(workouts).where(eq(workouts.id, id)).limit(1);
    return c.json(await loadWorkout(db, fresh ?? row), 200);
  },
);

// How the rutina has been trained (the builder's «Estadísticas»): everyone, or from one program day.
workoutsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/{id}/stats',
    tags: ['workouts'],
    request: { params: idParam, query: z.object({ programDayId: z.uuid().optional() }) },
    responses: {
      200: { description: 'Estadísticas', content: { 'application/json': { schema: workoutStatsSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const { programDayId } = c.req.valid('query');
    const where = and(eq(workoutLogs.workoutId, id), visibleLog, programDayId ? eq(workoutLogs.programDayId, programDayId) : undefined);
    const at = sql`coalesce(${workoutLogs.completedAt}, ${workoutLogs.startedAt}, ${workoutLogs.createdAt})`;
    const [t] = await db
      .select({
        people: sql<number>`count(distinct ${workoutLogs.userId})::int`,
        sessions: sql<number>`count(*)::int`,
        completed: sql<number>`count(*) filter (where ${workoutLogs.completedAt} is not null)::int`,
        avgDurationSeconds: sql<number | null>`avg(${workoutLogs.durationSeconds}) filter (where ${workoutLogs.completedAt} is not null)::int`,
        last30Days: sql<number>`count(*) filter (where ${at} > now() - interval '30 days')::int`,
        lastAt: sql<string | null>`max(${at})`,
      })
      .from(workoutLogs)
      .where(where);
    const byBlock = await db
      .select({ blockName: workoutLogs.blockName, sessions: sql<number>`count(*)::int`, people: sql<number>`count(distinct ${workoutLogs.userId})::int` })
      .from(workoutLogs)
      .where(where)
      .groupBy(workoutLogs.blockName)
      .orderBy(desc(sql`count(*)`));
    return c.json(
      {
        people: t?.people ?? 0,
        sessions: t?.sessions ?? 0,
        completed: t?.completed ?? 0,
        avgDurationSeconds: t?.avgDurationSeconds ?? null,
        last30Days: t?.last30Days ?? 0,
        lastAt: t?.lastAt ? new Date(t.lastAt).toISOString() : null,
        byBlock,
      },
      200,
    );
  },
);

// «Desvincular»: the block takes a copy of the saved block's current content and lets go of the link.
workoutsRoute.openapi(
  createRoute({
    method: 'post',
    path: '/{id}/blocks/{blockId}/unlink',
    tags: ['workouts'],
    request: { params: blockParam },
    responses: {
      200: { description: 'Bloque desvinculado', content: { 'application/json': { schema: workoutSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
      409: { description: 'No está vinculado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id, blockId } = c.req.valid('param');
    const [w] = await db.select().from(workouts).where(and(eq(workouts.id, id), isNull(workouts.deletedAt))).limit(1);
    const [b] = await db.select().from(workoutBlocks).where(and(eq(workoutBlocks.id, blockId), eq(workoutBlocks.workoutId, id), isNull(workoutBlocks.deletedAt))).limit(1);
    if (!w || !b) return c.json({ error: 'No encontrado' }, 404);
    if (!b.savedBlockId) return c.json({ error: 'Este bloque no está vinculado a uno reutilizable.' }, 409);
    const [s] = await db.select().from(savedBlocks).where(eq(savedBlocks.id, b.savedBlockId)).limit(1);
    if (!s) return c.json({ error: 'No encontrado' }, 404);
    const groups = (await groupsByOwner(db, [], [s.id])).get(s.id) ?? [];
    await db
      .update(workoutBlocks)
      .set({
        savedBlockId: null,
        sourceText: s.sourceText,
        videoAssetId: s.videoAssetId,
        goals: s.goals,
        format: s.format,
        durationSeconds: s.durationSeconds,
        hasVideo: s.hasVideo,
        isGuided: s.isGuided,
        updatedAt: new Date(),
      })
      .where(eq(workoutBlocks.id, b.id));
    await replaceGroups(db, { workoutBlockId: b.id }, groups);
    await writeBlocksAndRefresh(db, id, undefined, undefined, w.status, c.get('user')?.id ?? null);
    await syncWorkoutMuscles(db, [id]);
    const [fresh] = await db.select().from(workouts).where(eq(workouts.id, id)).limit(1);
    return c.json(await loadWorkout(db, fresh ?? w), 200);
  },
);

// «Guardar para reutilizar»: the block's own content becomes a saved block, and the block links it.
workoutsRoute.openapi(
  createRoute({
    method: 'post',
    path: '/{id}/blocks/{blockId}/save',
    tags: ['workouts'],
    request: { params: blockParam, body: { content: { 'application/json': { schema: z.object({ name: z.string().trim().min(1).max(200) }) } } } },
    responses: {
      200: { description: 'Bloque creado y vinculado', content: { 'application/json': { schema: workoutSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
      409: { description: 'Ya está vinculado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id, blockId } = c.req.valid('param');
    const { name } = c.req.valid('json');
    const [w] = await db.select().from(workouts).where(and(eq(workouts.id, id), isNull(workouts.deletedAt))).limit(1);
    const [b] = await db.select().from(workoutBlocks).where(and(eq(workoutBlocks.id, blockId), eq(workoutBlocks.workoutId, id), isNull(workoutBlocks.deletedAt))).limit(1);
    if (!w || !b) return c.json({ error: 'No encontrado' }, 404);
    if (b.savedBlockId) return c.json({ error: 'Este bloque ya es reutilizable.' }, 409);
    const groups = (await groupsByOwner(db, [b.id], [])).get(b.id) ?? [];
    const [s] = await db
      .insert(savedBlocks)
      .values({
        name,
        sourceText: b.sourceText,
        videoAssetId: b.videoAssetId,
        goals: b.goals,
        format: b.format,
        durationSeconds: b.durationSeconds,
        hasVideo: b.hasVideo,
        isGuided: b.isGuided,
      })
      .returning({ id: savedBlocks.id });
    await replaceGroups(db, { savedBlockId: s!.id }, groups);
    await syncSavedBlockTags(db, s!.id);
    await publishSavedBlock(db, s!.id, c.get('user')?.id ?? null);
    await db
      .update(workoutBlocks)
      .set({ savedBlockId: s!.id, sourceText: null, videoAssetId: null, goals: [], format: null, durationSeconds: null, hasVideo: false, isGuided: false, currentRevisionId: null, updatedAt: new Date() })
      .where(eq(workoutBlocks.id, b.id));
    await replaceGroups(db, { workoutBlockId: b.id }, []);
    await writeBlocksAndRefresh(db, id, undefined, undefined, w.status, c.get('user')?.id ?? null);
    await syncWorkoutMuscles(db, [id]);
    const [fresh] = await db.select().from(workouts).where(eq(workouts.id, id)).limit(1);
    return c.json(await loadWorkout(db, fresh ?? w), 200);
  },
);

workoutsRoute.openapi(
  createRoute({
    method: 'delete',
    path: '/{id}',
    tags: ['workouts'],
    request: { params: idParam },
    responses: {
      204: { description: 'Eliminada' },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
      409: { description: 'En uso', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    // A rutina some program's day or skill's level uses stays: unlink it there first.
    const usage = (await workoutUsage(db, [id])).get(id);
    if (usage && (usage.programs.length || usage.skills.length)) {
      const where = [...usage.programs.map((p) => `el programa «${p.name}» (${p.days.map((d) => `día ${d}`).join(', ')})`), ...usage.skills.map((s) => `el skill «${s.name}»`)];
      return c.json({ error: `No se puede eliminar: la usa ${where.join(' y ')}. Quítala de ahí primero.` }, 409);
    }
    const followed = await followedWith(db, id);
    if (followed.length) return c.json({ error: `No se puede eliminar: hay personas siguiendo una versión anterior ${followed.join(' y ')} que la usa.` }, 409);
    const [row] = await db
      .update(workouts)
      .set({ deletedAt: new Date() })
      .where(and(eq(workouts.id, id), isNull(workouts.deletedAt)))
      .returning({ id: workouts.id });
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.body(null, 204);
  },
);
