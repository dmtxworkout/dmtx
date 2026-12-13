import { createRoute, z } from '@hono/zod-openapi';
import { and, count, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { programs, savedBlocks, workoutBlocks, workoutLogs, workoutRevisions, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { createWorkoutSchema, duplicateWorkoutSchema, paginated, paginationQuerySchema, placeSchema, slugify, updateWorkoutSchema, workoutDraftSchema, workoutListItemSchema, workoutSchema, workoutStatsSchema } from '@dmtx/schemas';
import type { RevisionRef, WorkoutBlockInput } from '@dmtx/schemas';
import { createApp } from '../lib/openapi';
import { blocksOfWorkouts, groupsByOwner, missingVideosMessage, refreshWorkoutCaches, replaceGroups, serializeWorkoutBlocks, syncWorkoutBlocks } from '../lib/blocks';
import { publishSavedBlock, publishWorkout, visibleLog } from '../lib/revisions';
import { musclesOfWorkout, syncSavedBlockTags, syncWorkoutMuscles } from '../lib/workout-muscles';
import { workoutUsage } from '../lib/workout-usage';
import { requireAdmin } from '../middleware/auth';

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
    place: w.place,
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
    draft: w.draft ?? null,
    draftUpdatedAt: w.draftUpdatedAt?.toISOString() ?? null,
  };
}

/** Whole rutinas for the admin: details, muscles, usage and blocks with their content. */
export async function loadWorkouts(db: Database, rows: WorkoutRow[], exceptProgramId?: string) {
  if (!rows.length) return [];
  const ids = rows.map((w) => w.id);
  const [written, usage, refs, blocks] = await Promise.all([programsWritingThese(db, rows), workoutUsage(db, ids, exceptProgramId), workoutRevisionRefs(db, rows.map((w) => w.currentRevisionId)), blocksOfWorkouts(db, ids)]);
  const out = [];
  for (const w of rows) {
    out.push({
      ...workoutBase(w, written.get(w.id) ?? null, (w.currentRevisionId && refs.get(w.currentRevisionId)) || null),
      muscles: await musclesOfWorkout(db, w.id),
      usedIn: usage.get(w.id) ?? { programs: [], skills: [] },
      blocks: await serializeWorkoutBlocks(db, blocks.get(w.id) ?? []),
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

/**
 * Write a rutina's blocks and what follows from them (caches, muscles), and
 * publish its revisions when it is published.
 */
export async function writeBlocksAndRefresh(db: Database, workoutId: string, blocks: WorkoutBlockInput[] | undefined, extraMuscleIds: string[] | undefined, status: string, by: string | null) {
  if (blocks !== undefined) await syncWorkoutBlocks(db, workoutId, blocks);
  await refreshWorkoutCaches(db, [workoutId]);
  if (blocks !== undefined || extraMuscleIds !== undefined) await syncWorkoutMuscles(db, [workoutId], extraMuscleIds);
  if (status === 'published') await publishWorkout(db, workoutId, by);
}

/**
 * A copy of a rutina with another place («Duplicar como Casa»): the same
 * saved-block links, copies of its own blocks, no revisions yet (a draft).
 */
export async function duplicateWorkout(db: Database, w: WorkoutRow, input: { place: WorkoutRow['place']; name?: string; ownerProgramId?: string | null }): Promise<WorkoutRow> {
  const name = input.name ?? w.name;
  const [row] = await db
    .insert(workouts)
    .values({
      slug: await uniqueSlug(db, slugify(`${name} ${input.place === 'home' ? 'casa' : 'gym'}`)),
      name,
      description: w.description,
      difficulty: w.difficulty,
      place: input.place,
      status: 'draft',
      thumbnailAssetId: w.thumbnailAssetId,
      posterAssetId: w.posterAssetId,
      thumbnailCrop: w.thumbnailCrop,
      posterCrop: w.posterCrop,
      listed: w.listed,
      ownerProgramId: input.ownerProgramId === undefined ? w.ownerProgramId : input.ownerProgramId,
      ownerSkillId: null,
    })
    .returning();
  const blocks = (await blocksOfWorkouts(db, [w.id])).get(w.id) ?? [];
  const groups = await groupsByOwner(db, blocks.filter((b) => !b.savedBlockId).map((b) => b.id), []);
  for (const b of blocks) {
    const [nb] = await db
      .insert(workoutBlocks)
      .values({
        workoutId: row!.id,
        position: b.position,
        section: b.section,
        name: b.name,
        savedBlockId: b.savedBlockId,
        sourceText: b.sourceText,
        videoAssetId: b.videoAssetId,
        goals: b.goals,
        format: b.format,
        durationSeconds: b.durationSeconds,
        hasVideo: b.hasVideo,
        isGuided: b.isGuided,
      })
      .returning({ id: workoutBlocks.id });
    if (!b.savedBlockId) await replaceGroups(db, { workoutBlockId: nb!.id }, groups.get(b.id) ?? []);
  }
  await refreshWorkoutCaches(db, [row!.id]);
  const manual = (await musclesOfWorkout(db, w.id)).filter((m) => m.manual).map((m) => m.muscleId);
  await syncWorkoutMuscles(db, [row!.id], manual);
  const [fresh] = await db.select().from(workouts).where(eq(workouts.id, row!.id)).limit(1);
  return fresh!;
}

export const workoutsRoute = createApp();
workoutsRoute.use('*', requireAdmin);

workoutsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/',
    tags: ['workouts'],
    request: { query: paginationQuerySchema.extend({ place: placeSchema.optional(), listed: z.enum(['true', 'false']).optional() }) },
    responses: {
      200: { description: 'Lista de rutinas', content: { 'application/json': { schema: paginated(workoutListItemSchema) } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { page, pageSize, search, place, listed } = c.req.valid('query');
    const where = and(
      isNull(workouts.deletedAt),
      // A skill level's rutina is edited from its skill, not here. A program's days' rutinas are rutinas like any other.
      isNull(workouts.ownerSkillId),
      search ? ilike(workouts.name, `%${search}%`) : undefined,
      place ? eq(workouts.place, place) : undefined,
      listed ? eq(workouts.listed, listed === 'true') : undefined,
    );
    const [rows, [totals]] = await Promise.all([
      db.select().from(workouts).where(where).orderBy(desc(workouts.createdAt)).limit(pageSize).offset((page - 1) * pageSize),
      db.select({ value: count() }).from(workouts).where(where),
    ]);
    const [written, usage, refs] = await Promise.all([programsWritingThese(db, rows), workoutUsage(db, rows.map((w) => w.id)), workoutRevisionRefs(db, rows.map((w) => w.currentRevisionId))]);
    return c.json(
      {
        data: rows.map((w) => ({ ...workoutBase(w, written.get(w.id) ?? null, (w.currentRevisionId && refs.get(w.currentRevisionId)) || null), usedIn: usage.get(w.id) ?? { programs: [], skills: [] } })),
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
      const missing = await missingVideosMessage(db, blockLabels(input.name, input.blocks));
      if (missing) return c.json({ error: missing }, 400);
    }
    const [row] = await db
      .insert(workouts)
      .values({
        slug: await uniqueSlug(db, input.slug ?? slugify(input.name)),
        name: input.name,
        description: input.description ?? null,
        difficulty: input.difficulty,
        place: input.place,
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
    await writeBlocksAndRefresh(db, row.id, input.blocks, input.extraMuscleIds ?? [], input.status, c.get('user')?.id ?? null);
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
    // Published (now or already): every video the blocks point at must still be in the library.
    if (status === 'published') {
      const blocks: WorkoutBlockInput[] =
        input.blocks ??
        ((await blocksOfWorkouts(db, [id])).get(id) ?? []).map((b) => ({ section: b.section, name: b.name, savedBlockId: b.savedBlockId, videoAssetId: b.videoAssetId, groups: [], goals: [] }));
      const missing = await missingVideosMessage(db, blockLabels(input.name ?? now.name, blocks));
      if (missing) return c.json({ error: missing }, 400);
    }
    const set: PgUpdateSetSource<typeof workouts> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name;
    if (input.slug !== undefined) set.slug = input.slug;
    if (input.description !== undefined) set.description = input.description ?? null;
    if (input.difficulty !== undefined) set.difficulty = input.difficulty;
    if (input.place !== undefined) set.place = input.place;
    if (input.status !== undefined) set.status = input.status;
    if (input.thumbnailAssetId !== undefined) set.thumbnailAssetId = input.thumbnailAssetId ?? null;
    if (input.posterAssetId !== undefined) set.posterAssetId = input.posterAssetId ?? null;
    if (input.thumbnailCrop !== undefined) set.thumbnailCrop = input.thumbnailCrop ?? null;
    if (input.posterCrop !== undefined) set.posterCrop = input.posterCrop ?? null;
    // Featuring keeps the date it was first featured: saving it again doesn't put it back on top.
    if (input.featured !== undefined) set.featuredAt = input.featured ? sql`coalesce(${workouts.featuredAt}, now())` : null;
    if (input.listed !== undefined) set.listed = input.listed;
    // Saving: what is saved is the latest, the builder's draft is spent.
    set.draft = null;
    set.draftUpdatedAt = null;
    const [row] = await db.update(workouts).set(set).where(eq(workouts.id, id)).returning();
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    await writeBlocksAndRefresh(db, id, input.blocks, input.extraMuscleIds, status, c.get('user')?.id ?? null);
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

// The builder's autosave: the whole rutina as the admin left it, kept aside until «Guardar».
workoutsRoute.openapi(
  createRoute({
    method: 'put',
    path: '/{id}/draft',
    tags: ['workouts'],
    request: { params: idParam, body: { content: { 'application/json': { schema: workoutDraftSchema } } } },
    responses: {
      200: { description: 'Borrador guardado', content: { 'application/json': { schema: z.object({ draftUpdatedAt: z.iso.datetime() }) } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const draft = c.req.valid('json');
    const now = new Date();
    const [row] = await db
      .update(workouts)
      .set({ draft, draftUpdatedAt: now })
      .where(and(eq(workouts.id, id), isNull(workouts.deletedAt)))
      .returning({ id: workouts.id });
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.json({ draftUpdatedAt: now.toISOString() }, 200);
  },
);

workoutsRoute.openapi(
  createRoute({
    method: 'delete',
    path: '/{id}/draft',
    tags: ['workouts'],
    request: { params: idParam },
    responses: {
      204: { description: 'Borrador descartado' },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const [row] = await db
      .update(workouts)
      .set({ draft: null, draftUpdatedAt: null })
      .where(and(eq(workouts.id, id), isNull(workouts.deletedAt)))
      .returning({ id: workouts.id });
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.body(null, 204);
  },
);

// «Duplicar como Casa»: a copy with the other place, the same saved blocks and copies of its own blocks.
workoutsRoute.openapi(
  createRoute({
    method: 'post',
    path: '/{id}/duplicate',
    tags: ['workouts'],
    request: { params: idParam, body: { content: { 'application/json': { schema: duplicateWorkoutSchema } } } },
    responses: {
      201: { description: 'Copia creada', content: { 'application/json': { schema: workoutSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const input = c.req.valid('json');
    const [row] = await db.select().from(workouts).where(and(eq(workouts.id, id), isNull(workouts.deletedAt))).limit(1);
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    const copy = await duplicateWorkout(db, row, { place: input.place, name: input.name });
    return c.json(await loadWorkout(db, copy), 201);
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
    if (!b.savedBlockId) return c.json({ error: 'Este bloque no está vinculado a un bloque guardado.' }, 409);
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

// «Guardar como bloque guardado»: the block's own content becomes a saved block, and the block links it.
workoutsRoute.openapi(
  createRoute({
    method: 'post',
    path: '/{id}/blocks/{blockId}/save',
    tags: ['workouts'],
    request: { params: blockParam, body: { content: { 'application/json': { schema: z.object({ name: z.string().trim().min(1).max(200) }) } } } },
    responses: {
      200: { description: 'Bloque guardado creado y vinculado', content: { 'application/json': { schema: workoutSchema } } },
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
    if (b.savedBlockId) return c.json({ error: 'Este bloque ya es un bloque guardado.' }, 409);
    const groups = (await groupsByOwner(db, [b.id], [])).get(b.id) ?? [];
    const [s] = await db
      .insert(savedBlocks)
      .values({
        name,
        section: b.section,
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
    const [row] = await db
      .update(workouts)
      .set({ deletedAt: new Date() })
      .where(and(eq(workouts.id, id), isNull(workouts.deletedAt)))
      .returning({ id: workouts.id });
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.body(null, 204);
  },
);
