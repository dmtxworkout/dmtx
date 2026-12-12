import { createRoute, z } from '@hono/zod-openapi';
import { and, count, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { programDays, programEnrollments, programs, workoutBlocks, workoutLogs, workoutMuscles, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { missingVideosMessage, sectionValues } from '../lib/workout-sections';
import {
  createProgramSchema,
  paginated,
  paginationQuerySchema,
  PROGRAM_WEEK_MAX_DAYS,
  programDraftSchema,
  programListItemSchema,
  programSchema,
  slugify,
  updateProgramSchema,
} from '@dmtx/schemas';
import type { ProgramDayInput, ProgramWorkoutInput } from '@dmtx/schemas';
import { syncWorkoutMuscles } from '../lib/workout-muscles';
import { retireOrphanedProgramWorkouts, workoutUsage } from '../lib/workout-usage';
import { createApp } from '../lib/openapi';
import { requireAdmin } from '../middleware/auth';
import { insertBlocks, uniqueSlug } from './workouts';

const errorSchema = z.object({ error: z.string() });
const idParam = z.object({ id: z.uuid() });

type ProgramRow = typeof programs.$inferSelect;
type WorkoutRow = typeof workouts.$inferSelect;

function base(p: ProgramRow) {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description,
    difficulty: p.difficulty,
    status: p.status,
    thumbnailAssetId: p.thumbnailAssetId,
    posterAssetId: p.posterAssetId,
    thumbnailCrop: p.thumbnailCrop ?? null,
    posterCrop: p.posterCrop ?? null,
    featured: p.featuredAt !== null,
    trailerAssetId: p.trailerAssetId,
    startAnyDay: p.startAnyDay,
    draftUpdatedAt: p.draftUpdatedAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

type DayRowOut = { id: string; position: number; week: number; isRestDay: boolean; workoutId: string | null };

/** The days in order with their weeks: by week (stable), weeks renumbered 0, 1, 2… (a day without one — older drafts — goes by sevens). */
function normalizeDays(days: ProgramDayInput[]): (ProgramDayInput & { week: number })[] {
  const withWeek = days.map((d, i) => ({ ...d, week: d.week ?? Math.floor(i / 7) }));
  const sorted = withWeek.map((d, i) => ({ d, i })).sort((a, b) => a.d.week - b.d.week || a.i - b.i);
  const ranks = new Map([...new Set(sorted.map((x) => x.d.week))].map((w, k) => [w, k]));
  return sorted.map(({ d }) => ({ ...d, week: ranks.get(d.week)! }));
}

/** «Semana 2 · Día 3» for each day, by its place in its week. */
function dayLabels(days: ProgramDayInput[]): string[] {
  const norm = days.map((d, i) => d.week ?? Math.floor(i / 7));
  return norm.map((w, i) => `Semana ${w + 1} · Día ${norm.slice(0, i).filter((x) => x === w).length + 1}`);
}

/** A week holds at most seven days, rest days included. */
function longWeekMessage(days: (ProgramDayInput & { week: number })[]): string | null {
  const counts = new Map<number, number>();
  for (const d of days) counts.set(d.week, (counts.get(d.week) ?? 0) + 1);
  const long = [...counts].find(([, n]) => n > PROGRAM_WEEK_MAX_DAYS);
  return long ? `La semana ${long[0] + 1} tiene ${long[1]} días: una semana tiene ${PROGRAM_WEEK_MAX_DAYS} como máximo, contando los descansos.` : null;
}


/**
 * The program's days in order, and the distinct rutinas they link — each with
 * its other versions, its hand-picked muscles and where else it is used.
 */
async function loadFull(db: Database, p: ProgramRow) {
  // The days and the rutinas they link, in one round trip each way: the rutinas come through the days' link.
  const [days, rows] = await Promise.all([
    db.select().from(programDays).where(eq(programDays.programId, p.id)).orderBy(programDays.position),
    db
      .select({ w: workouts })
      .from(programDays)
      .innerJoin(workouts, eq(workouts.id, programDays.workoutId))
      .where(and(eq(programDays.programId, p.id), isNull(workouts.deletedAt)))
      .then((rs) => {
        const seen = new Set<string>();
        return rs.map((r) => r.w).filter((w) => (seen.has(w.id) ? false : (seen.add(w.id), true)));
      }),
  ]);
  const ids = rows.map((w) => w.id);
  const live = new Set(rows.map((w) => w.id));
  const [variants, manual, usage, enrolled] = await Promise.all([
    ids.length
      ? db
          .select()
          .from(workouts)
          .where(and(inArray(workouts.variantOfId, ids), isNull(workouts.deletedAt)))
          .orderBy(workouts.createdAt)
      : [],
    ids.length
      ? db
          .select({ workoutId: workoutMuscles.workoutId, muscleId: workoutMuscles.muscleId })
          .from(workoutMuscles)
          .where(and(inArray(workoutMuscles.workoutId, ids), eq(workoutMuscles.manual, true)))
      : [],
    workoutUsage(db, ids, p.id),
    // Members following the program now: changing its days changes their progress.
    db
      .select({ n: count() })
      .from(programEnrollments)
      .where(and(eq(programEnrollments.programId, p.id), isNull(programEnrollments.endedAt)))
      .then((r) => r[0]?.n ?? 0),
  ]);
  return {
    ...base(p),
    enrolledCount: enrolled,
    draft: p.draft ?? null,
    // A day whose rutina is gone (deleted from the catalog) reads as empty.
    days: days.map((d): DayRowOut => ({ id: d.id, position: d.position, week: d.week, isRestDay: d.isRestDay, workoutId: d.workoutId && live.has(d.workoutId) ? d.workoutId : null })),
    workouts: rows.map((w) => ({
      id: w.id,
      name: w.name,
      description: w.description,
      status: w.status,
      difficulty: w.difficulty,
      listed: w.listed,
      createdHere: w.ownerProgramId === p.id,
      thumbnailAssetId: w.thumbnailAssetId,
      posterAssetId: w.posterAssetId,
      thumbnailCrop: w.thumbnailCrop ?? null,
      posterCrop: w.posterCrop ?? null,
      extraMuscleIds: manual.filter((m) => m.workoutId === w.id).map((m) => m.muscleId),
      hasVideo: w.hasVideo,
      isGuided: w.isGuided,
      sourceText: w.sourceText ?? '',
      videoAssetId: w.videoAssetId,
      segmentVideos: w.segmentVideos ?? null,
      warmupVideoAssetId: w.warmupVideoAssetId,
      cooldownVideoAssetId: w.cooldownVideoAssetId,
      variantLabel: w.variantLabel,
      variants: variants.filter((v) => v.variantOfId === w.id).map((v) => ({ id: v.id, label: v.variantLabel ?? '', sourceText: v.sourceText ?? '' })),
      usedIn: usage.get(w.id) ?? { programs: [], skills: [] },
    })),
  };
}

/** The rutinas' videos, labelled by the days they sit on («Día 3»), for the missing-video check. */
const dayRutinas = (
  ws: Pick<ProgramWorkoutInput, 'key' | 'name' | 'warmupVideoAssetId' | 'videoAssetId' | 'segmentVideos' | 'cooldownVideoAssetId'>[],
  days: ProgramDayInput[],
) =>
  ws.map((w) => ({
    label:
      days
        .map((d, i) => (!d.isRestDay && d.workoutKey === w.key ? dayLabels(days)[i]! : null))
        .filter(Boolean)
        .join(', ') || w.name,
    warmupVideoAssetId: w.warmupVideoAssetId,
    videoAssetId: w.videoAssetId,
    segmentVideos: w.segmentVideos,
    cooldownVideoAssetId: w.cooldownVideoAssetId,
  }));

/** A rutina written in this program and kept out of the catalog follows the program's status and difficulty. */
const followsProgram = (w: Pick<WorkoutRow, 'ownerProgramId' | 'listed'>, programId: string) => w.ownerProgramId === programId && !w.listed;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Write the program's rutinas and days. Each rutina in the request is updated
 * in place (it is one rutina wherever it is used) or, without an id, created
 * as written in this program; a rutina with nothing in it is not created and
 * the days pointing at it stay empty. A day may also link an existing rutina
 * by id without it being in the request: it is linked as it is (the editor's
 * autosave sends only the rutinas that changed). Days with an id are updated,
 * new ones created, the rest deleted. Rutinas written here that no day links
 * any more are retired (unless listed in the catalog).
 */
async function syncDays(db: Database, program: ProgramRow, ws: ProgramWorkoutInput[], days: ProgramDayInput[]) {
  const existingDays = await db.select().from(programDays).where(eq(programDays.programId, program.id));
  const keepDays = new Set(days.map((d) => d.id).filter((id): id is string => !!id));
  const goneDays = existingDays.filter((d) => !keepDays.has(d.id));
  if (goneDays.length) {
    const goneIds = goneDays.map((d) => d.id);
    // Their sessions stay in the history, but no longer count for any day of the program.
    await db.update(workoutLogs).set({ programDayRemoved: true }).where(inArray(workoutLogs.programDayId, goneIds));
    await db.delete(programDays).where(inArray(programDays.id, goneIds));
  }

  // Only the rutinas a day links are written.
  const linkedKeys = new Set(days.flatMap((d) => (!d.isRestDay && d.workoutKey ? [d.workoutKey] : [])));
  const idByKey = new Map<string, string>();
  // Linked by id and not sent: kept as they are, if they still exist.
  const sentKeys = new Set(ws.map((w) => w.key));
  const alreadyLinked = new Set(existingDays.map((d) => d.workoutId).filter((x): x is string => !!x));
  const linkOnly = [...linkedKeys].filter((k) => !sentKeys.has(k) && UUID.test(k));
  for (const k of linkOnly) if (alreadyLinked.has(k)) idByKey.set(k, k);
  const toCheck = linkOnly.filter((k) => !alreadyLinked.has(k));
  if (toCheck.length) {
    const live = await db.select({ id: workouts.id }).from(workouts).where(and(inArray(workouts.id, toCheck), isNull(workouts.deletedAt)));
    for (const r of live) idByKey.set(r.id, r.id);
  }
  // Each sent rutina is written on its own; the ones to create go one by one (their slugs must not collide), the rest at once.
  const toWrite = ws.filter((w) => linkedKeys.has(w.key));
  const writeOne = async (w: ProgramWorkoutInput) => {
    const sections = await sectionValues(db, w);
    const hasContent = sections.hasContent || !!w.sourceText?.trim();
    const [current] = w.id ? await db.select().from(workouts).where(and(eq(workouts.id, w.id), isNull(workouts.deletedAt))).limit(1) : [];
    if (w.id && !current) return; // Gone from the catalog meanwhile: the day stays empty.
    if (!current && !hasContent) return;
    const name = w.name.trim();
    const own = current ? followsProgram(current, program.id) : true;
    const listed = w.listed ?? current?.listed ?? false;
    const values = {
      name,
      description: w.description?.trim() ? w.description : null,
      thumbnailAssetId: w.thumbnailAssetId ?? null,
      posterAssetId: w.posterAssetId ?? null,
      thumbnailCrop: w.thumbnailAssetId ? (w.thumbnailCrop ?? null) : null,
      posterCrop: w.posterAssetId ? (w.posterCrop ?? null) : null,
      listed,
      hasVideo: sections.hasVideo,
      isGuided: sections.isGuided,
      format: sections.format,
      estimatedDurationSeconds: sections.estimatedDurationSeconds,
      sourceText: w.sourceText ?? null,
      videoAssetId: sections.videoAssetId,
      segmentVideos: sections.segmentVideos,
      warmupVideoAssetId: sections.warmupVideoAssetId,
      cooldownVideoAssetId: sections.cooldownVideoAssetId,
      variantLabel: w.variants.length ? w.variantLabel?.trim() || null : null,
      // Written here and kept out of the catalog: the program's status and difficulty.
      ...(own && !listed ? { status: program.status, difficulty: program.difficulty } : {}),
    };
    let id: string;
    if (current) {
      id = current.id;
      await db.update(workouts).set({ ...values, updatedAt: new Date() }).where(eq(workouts.id, id));
      await db.delete(workoutBlocks).where(eq(workoutBlocks.workoutId, id));
    } else {
      const [row] = await db
        .insert(workouts)
        .values({ ...values, status: program.status, difficulty: program.difficulty, ownerProgramId: program.id, slug: await uniqueSlug(db, slugify(name)) })
        .returning({ id: workouts.id });
      if (!row) throw new Error('No se pudo crear la rutina del día');
      id = row.id;
    }
    idByKey.set(w.key, id);
    if (sections.blocks.length) await insertBlocks(db, id, sections.blocks);
    await Promise.all([
      syncWorkoutMuscles(db, [id], w.extraMuscleIds),
      syncVariants(db, program, w, id, name, { ...values, ...(current ? { status: current.status, difficulty: current.difficulty } : { status: program.status, difficulty: program.difficulty }) }, own && !listed),
    ]);
  };
  for (const w of toWrite.filter((x) => !x.id)) await writeOne(w);
  await Promise.all(toWrite.filter((x) => !!x.id).map(writeOne));

  // Days: only the ones that changed are written; new ones are created.
  const byId = new Map(existingDays.map((d) => [d.id, d]));
  const writes: Promise<unknown>[] = [];
  let lostLinks = goneDays.some((d) => !!d.workoutId);
  for (let i = 0; i < days.length; i += 1) {
    const d = days[i]!;
    const current = d.id ? byId.get(d.id) : undefined;
    const workoutId = !d.isRestDay && d.workoutKey ? (idByKey.get(d.workoutKey) ?? null) : null;
    const week = d.week ?? Math.floor(i / 7);
    const dayValues = { position: i, week, isRestDay: d.isRestDay, workoutId };
    if (current) {
      if (current.position === i && current.week === week && current.isRestDay === d.isRestDay && current.workoutId === workoutId) continue;
      if (current.workoutId && current.workoutId !== workoutId) lostLinks = true;
      writes.push(db.update(programDays).set(dayValues).where(eq(programDays.id, current.id)));
    } else writes.push(db.insert(programDays).values({ programId: program.id, ...dayValues }));
  }
  await Promise.all(writes);
  // A rutina written here may have lost its last day: only then is there anything to retire.
  if (lostLinks) await retireOrphanedProgramWorkouts(db, program.id);
}

type VariantAbout = Pick<
  typeof workouts.$inferInsert,
  'description' | 'thumbnailAssetId' | 'posterAssetId' | 'thumbnailCrop' | 'posterCrop' | 'listed' | 'status' | 'difficulty'
>;

/**
 * A rutina's other versions (e.g. «Casa» beside «Gym»): workout rows linked to
 * it (`variant_of_id`), written differently and sharing its videos, name,
 * description, covers, status and difficulty. Kept by id; the ones not sent go.
 */
async function syncVariants(db: Database, program: ProgramRow, w: ProgramWorkoutInput, workoutId: string, name: string, about: VariantAbout, own: boolean) {
  const existing = await db
    .select({ id: workouts.id })
    .from(workouts)
    .where(and(eq(workouts.variantOfId, workoutId), isNull(workouts.deletedAt)));
  const keep = new Set(w.variants.map((v) => v.id).filter((id): id is string => !!id));
  const gone = existing.filter((v) => !keep.has(v.id)).map((v) => v.id);
  if (gone.length) await db.update(workouts).set({ deletedAt: new Date() }).where(inArray(workouts.id, gone));
  for (const v of w.variants) {
    const sections = await sectionValues(db, {
      videoAssetId: w.videoAssetId,
      segmentVideos: w.segmentVideos,
      warmupVideoAssetId: w.warmupVideoAssetId,
      cooldownVideoAssetId: w.cooldownVideoAssetId,
      format: v.format,
      blocks: v.blocks,
    });
    const values = {
      name,
      ...about,
      listed: false,
      hasVideo: sections.hasVideo,
      isGuided: sections.isGuided,
      format: sections.format,
      estimatedDurationSeconds: sections.estimatedDurationSeconds,
      sourceText: v.sourceText ?? null,
      videoAssetId: sections.videoAssetId,
      segmentVideos: sections.segmentVideos,
      warmupVideoAssetId: sections.warmupVideoAssetId,
      cooldownVideoAssetId: sections.cooldownVideoAssetId,
      ownerProgramId: own ? program.id : undefined,
      variantOfId: workoutId,
      variantLabel: v.label.trim(),
    };
    let id = v.id && existing.some((e) => e.id === v.id) ? v.id : null;
    if (id) {
      await db.update(workouts).set(values).where(eq(workouts.id, id));
      await db.delete(workoutBlocks).where(eq(workoutBlocks.workoutId, id));
    } else {
      const [row] = await db
        .insert(workouts)
        .values({ ...values, slug: await uniqueSlug(db, slugify(`${name} ${v.label}`)) })
        .returning({ id: workouts.id });
      if (!row) throw new Error('No se pudo crear la versión de la rutina');
      id = row.id;
    }
    if (sections.blocks.length) await insertBlocks(db, id, sections.blocks);
    await syncWorkoutMuscles(db, [id], w.extraMuscleIds);
  }
}

/**
 * A published program needs every day's rutina published: one written here
 * and kept out of the catalog is published with it; any other must be already.
 */
async function unpublishedDaysMessage(db: Database, programId: string, ws: ProgramWorkoutInput[], days: ProgramDayInput[]): Promise<string | null> {
  const ids = ws.map((w) => w.id).filter((id): id is string => !!id);
  const rows = ids.length ? await db.select({ id: workouts.id, name: workouts.name, status: workouts.status, ownerProgramId: workouts.ownerProgramId, listed: workouts.listed }).from(workouts).where(inArray(workouts.id, ids)) : [];
  const bad: string[] = [];
  for (const w of ws) {
    const row = rows.find((r) => r.id === w.id);
    if (!row) continue;
    const listed = w.listed ?? row.listed;
    if (followsProgram({ ownerProgramId: row.ownerProgramId, listed }, programId)) continue;
    if (row.status === 'published') continue;
    const labels = dayLabels(days);
    const onDays = days.map((d, i) => (!d.isRestDay && d.workoutKey === w.key ? labels[i]! : null)).filter(Boolean);
    if (onDays.length) bad.push(`${onDays.join(', ')} usa «${w.name.trim() || row.name}», que no está publicada`);
  }
  return bad.length ? `No se puede publicar: ${bad.join('; ')}. Publícala en Rutinas o escribe otra para ese día.` : null;
}

export const programsRoute = createApp();
programsRoute.use('*', requireAdmin);

programsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/',
    tags: ['programs'],
    request: { query: paginationQuerySchema },
    responses: {
      200: {
        description: 'Lista de programas',
        content: { 'application/json': { schema: paginated(programListItemSchema) } },
      },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { page, pageSize, search } = c.req.valid('query');
    const where = and(isNull(programs.deletedAt), search ? ilike(programs.name, `%${search}%`) : undefined);
    const [rows, [totals]] = await Promise.all([
      db
        .select()
        .from(programs)
        .where(where)
        .orderBy(desc(programs.createdAt))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      db.select({ value: count() }).from(programs).where(where),
    ]);
    const counts = rows.length
      ? await db
          .select({ programId: programDays.programId, value: count() })
          .from(programDays)
          .where(inArray(programDays.programId, rows.map((r) => r.id)))
          .groupBy(programDays.programId)
      : [];
    const byP = new Map(counts.map((r) => [r.programId, r.value]));
    const data = rows.map((p) => ({ ...base(p), dayCount: byP.get(p.id) ?? 0 }));
    return c.json({ data, total: totals?.value ?? 0, page, pageSize }, 200);
  },
);

programsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/{id}',
    tags: ['programs'],
    request: { params: idParam },
    responses: {
      200: { description: 'Programa', content: { 'application/json': { schema: programSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const [row] = await db
      .select()
      .from(programs)
      .where(and(eq(programs.id, id), isNull(programs.deletedAt)))
      .limit(1);
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.json(await loadFull(db, row), 200);
  },
);

programsRoute.openapi(
  createRoute({
    method: 'post',
    path: '/',
    tags: ['programs'],
    request: { body: { content: { 'application/json': { schema: createProgramSchema } } } },
    responses: {
      201: { description: 'Creado', content: { 'application/json': { schema: programSchema } } },
      400: { description: 'No se puede publicar', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const input = c.req.valid('json');
    input.days = normalizeDays(input.days);
    const long = longWeekMessage(input.days as (ProgramDayInput & { week: number })[]);
    if (long) return c.json({ error: long }, 400);
    if (input.status === 'published') {
      const missing = await missingVideosMessage(db, dayRutinas(input.workouts, input.days));
      if (missing) return c.json({ error: missing }, 400);
    }
    const [row] = await db
      .insert(programs)
      .values({
        slug: input.slug ?? slugify(input.name),
        name: input.name,
        description: input.description ?? null,
        difficulty: input.difficulty,
        status: input.status,
        thumbnailAssetId: input.thumbnailAssetId ?? null,
        posterAssetId: input.posterAssetId ?? null,
        thumbnailCrop: input.thumbnailCrop ?? null,
        posterCrop: input.posterCrop ?? null,
        featuredAt: input.featured ? new Date() : null,
        trailerAssetId: input.trailerAssetId ?? null,
        startAnyDay: input.startAnyDay ?? true,
      })
      .returning();
    if (!row) throw new Error('No se pudo crear el programa');
    await syncDays(db, row, input.workouts, input.days);
    return c.json(await loadFull(db, row), 201);
  },
);

programsRoute.openapi(
  createRoute({
    method: 'patch',
    path: '/{id}',
    tags: ['programs'],
    request: {
      params: idParam,
      body: { content: { 'application/json': { schema: updateProgramSchema } } },
    },
    responses: {
      200: { description: 'Actualizado', content: { 'application/json': { schema: programSchema } } },
      400: { description: 'No se puede publicar', content: { 'application/json': { schema: errorSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const input = c.req.valid('json');
    // A week holds seven days at most, whatever the status: the editor lets them be arranged past it, never saved.
    if (input.days !== undefined) {
      input.days = normalizeDays(input.days);
      const long = longWeekMessage(input.days as (ProgramDayInput & { week: number })[]);
      if (long) return c.json({ error: long }, 400);
    }
    // Published (now or already): no day may point at a video that is gone, nor at a rutina of the catalog that isn't published.
    {
      const [now] = await db.select().from(programs).where(and(eq(programs.id, id), isNull(programs.deletedAt))).limit(1);
      if (!now) return c.json({ error: 'No encontrado' }, 404);
      if ((input.status ?? now.status) === 'published') {
        let ws: ProgramWorkoutInput[];
        let days: ProgramDayInput[];
        if (input.days !== undefined) {
          ws = input.workouts ?? [];
          days = input.days;
        } else {
          const full = await loadFull(db, now);
          ws = full.workouts.map((w) => ({ ...w, key: w.id, variants: [], blocks: [] }));
          days = full.days.map((d) => ({ id: d.id, week: d.week, isRestDay: d.isRestDay, workoutKey: d.workoutId }));
        }
        const missing = await missingVideosMessage(db, dayRutinas(ws, days));
        if (missing) return c.json({ error: missing }, 400);
        const unpublished = await unpublishedDaysMessage(db, id, ws, days);
        if (unpublished) return c.json({ error: unpublished }, 400);
      }
    }
    const set: PgUpdateSetSource<typeof programs> = { updatedAt: new Date() };
    // Publishing (days along): what is published is the latest, the editor's draft is spent.
    if (input.days !== undefined) {
      set.draft = null;
      set.draftUpdatedAt = null;
    }
    if (input.name !== undefined) set.name = input.name;
    if (input.slug !== undefined) set.slug = input.slug;
    if (input.description !== undefined) set.description = input.description ?? null;
    if (input.difficulty !== undefined) set.difficulty = input.difficulty;
    if (input.status !== undefined) set.status = input.status;
    if (input.thumbnailAssetId !== undefined) set.thumbnailAssetId = input.thumbnailAssetId ?? null;
    if (input.posterAssetId !== undefined) set.posterAssetId = input.posterAssetId ?? null;
    if (input.thumbnailCrop !== undefined) set.thumbnailCrop = input.thumbnailCrop ?? null;
    if (input.posterCrop !== undefined) set.posterCrop = input.posterCrop ?? null;
    if (input.trailerAssetId !== undefined) set.trailerAssetId = input.trailerAssetId ?? null;
    if (input.startAnyDay !== undefined) set.startAnyDay = input.startAnyDay;
    // Featuring keeps the date it was first featured: saving it again doesn't put it back on top.
    if (input.featured !== undefined) set.featuredAt = input.featured ? sql`coalesce(${programs.featuredAt}, now())` : null;

    const [row] = await db
      .update(programs)
      .set(set)
      .where(and(eq(programs.id, id), isNull(programs.deletedAt)))
      .returning();
    if (!row) return c.json({ error: 'No encontrado' }, 404);

    if (input.days !== undefined) await syncDays(db, row, input.workouts ?? [], input.days);
    else {
      // Status or difficulty changed: the rutinas written here and kept out of the catalog follow the program.
      await db
        .update(workouts)
        .set({ status: row.status, difficulty: row.difficulty })
        .where(and(eq(workouts.ownerProgramId, row.id), eq(workouts.listed, false), isNull(workouts.deletedAt)));
    }
    return c.json(await loadFull(db, row), 200);
  },
);

// The editor's autosave: the whole program as the admin left it, kept aside until «Publicar».
programsRoute.openapi(
  createRoute({
    method: 'put',
    path: '/{id}/draft',
    tags: ['programs'],
    request: { params: idParam, body: { content: { 'application/json': { schema: programDraftSchema } } } },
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
      .update(programs)
      .set({ draft, draftUpdatedAt: now })
      .where(and(eq(programs.id, id), isNull(programs.deletedAt)))
      .returning({ id: programs.id });
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.json({ draftUpdatedAt: now.toISOString() }, 200);
  },
);

programsRoute.openapi(
  createRoute({
    method: 'delete',
    path: '/{id}/draft',
    tags: ['programs'],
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
      .update(programs)
      .set({ draft: null, draftUpdatedAt: null })
      .where(and(eq(programs.id, id), isNull(programs.deletedAt)))
      .returning({ id: programs.id });
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.body(null, 204);
  },
);

programsRoute.openapi(
  createRoute({
    method: 'delete',
    path: '/{id}',
    tags: ['programs'],
    request: { params: idParam },
    responses: {
      204: { description: 'Eliminado' },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const [row] = await db
      .update(programs)
      .set({ deletedAt: new Date() })
      .where(and(eq(programs.id, id), isNull(programs.deletedAt)))
      .returning({ id: programs.id });
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    // The rutinas written here that nothing else links go with it (the catalog's stay).
    await retireOrphanedProgramWorkouts(db, id);
    return c.body(null, 204);
  },
);
