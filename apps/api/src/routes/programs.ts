import { createRoute, z } from '@hono/zod-openapi';
import { and, count, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { programDays, programs, workoutBlocks, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { missingVideosMessage, sectionValues } from '../lib/workout-sections';
import {
  createProgramSchema,
  paginated,
  paginationQuerySchema,
  programListItemSchema,
  programSchema,
  slugify,
  updateProgramSchema,
} from '@dmtx/schemas';
import type { ProgramDayInput } from '@dmtx/schemas';
import { syncWorkoutMuscles } from '../lib/workout-muscles';
import { createApp } from '../lib/openapi';
import { requireAdmin } from '../middleware/auth';
import { insertBlocks, uniqueSlug } from './workouts';

const errorSchema = z.object({ error: z.string() });
const idParam = z.object({ id: z.uuid() });

type ProgramRow = typeof programs.$inferSelect;
type DayRow = typeof programDays.$inferSelect;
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
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

type DayWithWorkout = DayRow & { workout: WorkoutRow | null; variants: WorkoutRow[] };

/** The days of one or more programs with their owned workouts (and those workouts' other versions), in order. */
async function daysOf(db: Database, programIds: string[]): Promise<DayWithWorkout[]> {
  if (!programIds.length) return [];
  const rows = await db
    .select({ day: programDays, workout: workouts })
    .from(programDays)
    .leftJoin(workouts, eq(workouts.id, programDays.workoutId))
    .where(inArray(programDays.programId, programIds))
    .orderBy(programDays.position);
  const workoutIds = rows.map((r) => r.workout?.id).filter((id): id is string => !!id);
  const variants = workoutIds.length
    ? await db
        .select()
        .from(workouts)
        .where(and(inArray(workouts.variantOfId, workoutIds), isNull(workouts.deletedAt)))
        .orderBy(workouts.createdAt)
    : [];
  return rows.map((r) => ({ ...r.day, workout: r.workout, variants: variants.filter((v) => v.variantOfId === r.workout?.id) }));
}

function serializeDay(d: DayWithWorkout) {
  return {
    id: d.id,
    isRestDay: d.isRestDay,
    workoutId: d.workout?.id ?? null,
    hasVideo: d.workout?.hasVideo ?? false,
    isGuided: d.workout?.isGuided ?? false,
    sourceText: d.workout?.sourceText ?? '',
    videoAssetId: d.workout?.videoAssetId ?? null,
    warmupVideoAssetId: d.workout?.warmupVideoAssetId ?? null,
    cooldownVideoAssetId: d.workout?.cooldownVideoAssetId ?? null,
    variantLabel: d.workout?.variantLabel ?? null,
    variants: d.variants.map((v) => ({ id: v.id, label: v.variantLabel ?? '', sourceText: v.sourceText ?? '' })),
  };
}

async function loadFull(db: Database, p: ProgramRow) {
  const days = await daysOf(db, [p.id]);
  return { ...base(p), days: days.map(serializeDay) };
}

/**
 * Write the program's days. A day with content owns a rutina (a workout row
 * hidden from the catalog) built from what the admin wrote; a rest day has
 * none. Days with an id are updated in place, new ones created, the rest
 * deleted with their rutina.
 */
/** The days' videos, labelled as the admin reads them («Semana 1 · Día 3»), for the missing-video check. */
const dayRutinas = (days: Pick<ProgramDayInput, 'isRestDay' | 'warmupVideoAssetId' | 'videoAssetId' | 'cooldownVideoAssetId'>[]) =>
  days
    .map((d, i) => ({
      label: `Semana ${Math.floor(i / 7) + 1} · Día ${i + 1}`,
      warmupVideoAssetId: d.isRestDay ? null : d.warmupVideoAssetId,
      videoAssetId: d.isRestDay ? null : d.videoAssetId,
      cooldownVideoAssetId: d.isRestDay ? null : d.cooldownVideoAssetId,
    }));

async function syncDays(db: Database, program: ProgramRow, days: ProgramDayInput[]) {
  const existing = await db.select().from(programDays).where(eq(programDays.programId, program.id));
  const keep = new Set(days.map((d) => d.id).filter((id): id is string => !!id));
  const gone = existing.filter((d) => !keep.has(d.id));
  const retire = (workoutIds: string[]) =>
    workoutIds.length ? db.update(workouts).set({ deletedAt: new Date() }).where(inArray(workouts.id, workoutIds)) : Promise.resolve();
  if (gone.length) {
    await db.delete(programDays).where(inArray(programDays.id, gone.map((d) => d.id)));
    await retire(gone.map((d) => d.workoutId).filter((id): id is string => !!id));
  }
  const byId = new Map(existing.map((d) => [d.id, d]));
  for (let i = 0; i < days.length; i += 1) {
    const d = days[i]!;
    const current = d.id ? byId.get(d.id) : undefined;
    const label = `Día ${i + 1}`;
    // Each section of the day is text or a video; a day with neither is empty.
    const sections = await sectionValues(db, d);
    const hasContent = !d.isRestDay && (sections.hasContent || !!d.sourceText?.trim());
    let workoutId: string | null = null;
    if (hasContent) {
      const values = {
        name: `${program.name} · ${label}`,
        hasVideo: sections.hasVideo,
        isGuided: sections.isGuided,
        format: sections.format,
        difficulty: program.difficulty,
        estimatedDurationSeconds: sections.estimatedDurationSeconds,
        status: program.status,
        sourceText: d.sourceText ?? null,
        videoAssetId: sections.videoAssetId,
        warmupVideoAssetId: sections.warmupVideoAssetId,
        cooldownVideoAssetId: sections.cooldownVideoAssetId,
        ownerProgramId: program.id,
        variantLabel: d.variants.length ? d.variantLabel?.trim() || null : null,
      };
      if (current?.workoutId) {
        workoutId = current.workoutId;
        await db.update(workouts).set(values).where(eq(workouts.id, workoutId));
        await db.delete(workoutBlocks).where(eq(workoutBlocks.workoutId, workoutId));
      } else {
        const [w] = await db
          .insert(workouts)
          .values({ ...values, slug: await uniqueSlug(db, slugify(`${program.name} ${label}`)) })
          .returning({ id: workouts.id });
        if (!w) throw new Error('No se pudo crear la rutina del día');
        workoutId = w.id;
      }
      if (sections.blocks.length) await insertBlocks(db, workoutId, sections.blocks);
      await syncWorkoutMuscles(db, [workoutId]);
      await syncDayVariants(db, program, d, workoutId, `${program.name} · ${label}`);
    } else if (current?.workoutId) {
      // Became a rest day (or was emptied): its rutina goes, and its other versions with it.
      await retire([current.workoutId]);
      await db.update(workouts).set({ deletedAt: new Date() }).where(and(eq(workouts.variantOfId, current.workoutId), isNull(workouts.deletedAt)));
    }
    const dayValues = { position: i, isRestDay: d.isRestDay, workoutId };
    if (current) await db.update(programDays).set(dayValues).where(eq(programDays.id, current.id));
    else await db.insert(programDays).values({ programId: program.id, ...dayValues });
  }
}

/**
 * A day's other versions (e.g. «Casa» beside «Gym»): workout rows linked to
 * the day's rutina (`variant_of_id`), owned by the program like it, written
 * differently and sharing its videos. Kept by id; the ones not sent go.
 */
async function syncDayVariants(db: Database, program: ProgramRow, d: ProgramDayInput, workoutId: string, name: string) {
  const existing = await db
    .select({ id: workouts.id })
    .from(workouts)
    .where(and(eq(workouts.variantOfId, workoutId), isNull(workouts.deletedAt)));
  const keep = new Set(d.variants.map((v) => v.id).filter((id): id is string => !!id));
  const gone = existing.filter((v) => !keep.has(v.id)).map((v) => v.id);
  if (gone.length) await db.update(workouts).set({ deletedAt: new Date() }).where(inArray(workouts.id, gone));
  for (const v of d.variants) {
    // The version's own text with the day's videos.
    const sections = await sectionValues(db, {
      videoAssetId: d.videoAssetId,
      warmupVideoAssetId: d.warmupVideoAssetId,
      cooldownVideoAssetId: d.cooldownVideoAssetId,
      format: v.format,
      blocks: v.blocks,
    });
    const values = {
      name,
      hasVideo: sections.hasVideo,
      isGuided: sections.isGuided,
      format: sections.format,
      difficulty: program.difficulty,
      estimatedDurationSeconds: sections.estimatedDurationSeconds,
      status: program.status,
      sourceText: v.sourceText ?? null,
      videoAssetId: sections.videoAssetId,
      warmupVideoAssetId: sections.warmupVideoAssetId,
      cooldownVideoAssetId: sections.cooldownVideoAssetId,
      ownerProgramId: program.id,
      variantOfId: workoutId,
      variantLabel: v.label.trim(),
    };
    let id = v.id && existing.some((e) => e.id === v.id) ? v.id : null;
    if (id) {
      await db.update(workouts).set(values).where(eq(workouts.id, id));
      await db.delete(workoutBlocks).where(eq(workoutBlocks.workoutId, id));
    } else {
      const [w] = await db
        .insert(workouts)
        .values({ ...values, slug: await uniqueSlug(db, slugify(`${name} ${v.label}`)) })
        .returning({ id: workouts.id });
      if (!w) throw new Error('No se pudo crear la versión del día');
      id = w.id;
    }
    if (sections.blocks.length) await insertBlocks(db, id, sections.blocks);
    await syncWorkoutMuscles(db, [id]);
  }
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
    if (input.status === 'published') {
      const missing = await missingVideosMessage(db, dayRutinas(input.days));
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
    await syncDays(db, row, input.days);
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
    // Published (now or already): no day may point at a video that is gone.
    {
      const [now] = await db.select().from(programs).where(and(eq(programs.id, id), isNull(programs.deletedAt))).limit(1);
      if (!now) return c.json({ error: 'No encontrado' }, 404);
      if ((input.status ?? now.status) === 'published') {
        const rutinas = input.days
          ? dayRutinas(input.days)
          : dayRutinas(
              (await daysOf(db, [id])).map((d) => ({
                isRestDay: d.isRestDay,
                blocks: [],
                warmupVideoAssetId: d.workout?.warmupVideoAssetId ?? null,
                videoAssetId: d.workout?.videoAssetId ?? null,
                cooldownVideoAssetId: d.workout?.cooldownVideoAssetId ?? null,
              })),
            );
        const missing = await missingVideosMessage(db, rutinas);
        if (missing) return c.json({ error: missing }, 400);
      }
    }
    const set: PgUpdateSetSource<typeof programs> = { updatedAt: new Date() };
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

    if (input.days !== undefined) await syncDays(db, row, input.days);
    else {
      // Name, status or difficulty changed: the days' rutinas follow the program.
      await db
        .update(workouts)
        .set({ status: row.status, difficulty: row.difficulty })
        .where(eq(workouts.ownerProgramId, row.id));
    }
    return c.json(await loadFull(db, row), 200);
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
    await db.update(workouts).set({ deletedAt: new Date() }).where(eq(workouts.ownerProgramId, id));
    return c.body(null, 204);
  },
);
