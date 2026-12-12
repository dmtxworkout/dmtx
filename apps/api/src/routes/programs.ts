import { createRoute, z } from '@hono/zod-openapi';
import { and, count, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { programDays, programEnrollments, programRevisions, programs, workoutLogs, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import {
  createProgramSchema,
  duplicateProgramSchema,
  paginated,
  paginationQuerySchema,
  PROGRAM_WEEK_MAX_DAYS,
  programDraftSchema,
  programListItemSchema,
  programSchema,
  slugify,
  updateProgramSchema,
} from '@dmtx/schemas';
import type { ProgramDayInput, ProgramWorkoutInput, RevisionRef } from '@dmtx/schemas';
import { blockLabels, duplicateWorkout, loadWorkouts, uniqueSlug, writeBlocksAndRefresh } from './workouts';
import { missingVideosMessage } from '../lib/blocks';
import { moveAllToLive, publishProgram, visibleEnrollment } from '../lib/revisions';
import { retireOrphanedProgramWorkouts } from '../lib/workout-usage';
import { createApp } from '../lib/openapi';
import { requireAdmin } from '../middleware/auth';

const errorSchema = z.object({ error: z.string() });
const idParam = z.object({ id: z.uuid() });

type ProgramRow = typeof programs.$inferSelect;
type WorkoutRow = typeof workouts.$inferSelect;

async function programRevisionRefs(db: Database, ids: (string | null)[]): Promise<Map<string, RevisionRef>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map();
  const rows = await db.select({ id: programRevisions.id, number: programRevisions.number, publishedAt: programRevisions.publishedAt }).from(programRevisions).where(inArray(programRevisions.id, wanted));
  return new Map(rows.map((r) => [r.id, { id: r.id, number: r.number, publishedAt: r.publishedAt.toISOString() }]));
}

function base(p: ProgramRow, currentRevision: RevisionRef | null) {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description,
    difficulty: p.difficulty,
    place: p.place,
    status: p.status,
    thumbnailAssetId: p.thumbnailAssetId,
    posterAssetId: p.posterAssetId,
    thumbnailCrop: p.thumbnailCrop ?? null,
    posterCrop: p.posterCrop ?? null,
    featured: p.featuredAt !== null,
    trailerAssetId: p.trailerAssetId,
    startAnyDay: p.startAnyDay,
    currentRevision,
    draftUpdatedAt: p.draftUpdatedAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

/** The days in order with their weeks: by week (stable), weeks renumbered 0, 1, 2… */
function normalizeDays(days: ProgramDayInput[]): ProgramDayInput[] {
  const sorted = days.map((d, i) => ({ d, i })).sort((a, b) => a.d.week - b.d.week || a.i - b.i);
  const ranks = new Map([...new Set(sorted.map((x) => x.d.week))].map((w, k) => [w, k]));
  return sorted.map(({ d }) => ({ ...d, week: ranks.get(d.week)! }));
}

/** «Semana 2 · Día 3» for each day, by its place in its week. */
function dayLabels(days: ProgramDayInput[]): string[] {
  return days.map((d, i) => `Semana ${d.week + 1} · Día ${days.slice(0, i).filter((x) => x.week === d.week).length + 1}`);
}

/** A week holds at most seven days, rest days included. */
function longWeekMessage(days: ProgramDayInput[]): string | null {
  const counts = new Map<number, number>();
  for (const d of days) counts.set(d.week, (counts.get(d.week) ?? 0) + 1);
  const long = [...counts].find(([, n]) => n > PROGRAM_WEEK_MAX_DAYS);
  return long ? `La semana ${long[0] + 1} tiene ${long[1]} días: una semana tiene ${PROGRAM_WEEK_MAX_DAYS} como máximo, contando los descansos.` : null;
}

/** Members following the program now, and how many of them on an older revision than the live one. */
async function memberCounts(db: Database, p: ProgramRow): Promise<{ enrolledCount: number; onOlderRevision: number }> {
  const [all] = await db
    .select({ n: count(), older: sql<number>`count(*) filter (where ${programEnrollments.programRevisionId} <> ${p.currentRevisionId ?? sql`null`}::uuid)::int` })
    .from(programEnrollments)
    .where(and(eq(programEnrollments.programId, p.id), isNull(programEnrollments.endedAt), visibleEnrollment));
  return { enrolledCount: Number(all?.n ?? 0), onOlderRevision: p.currentRevisionId ? Number(all?.older ?? 0) : 0 };
}

/** The program's days in order, and the distinct rutinas they link, whole. */
async function loadFull(db: Database, p: ProgramRow) {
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
  const live = new Set(rows.map((w) => w.id));
  const [refs, members, full] = await Promise.all([programRevisionRefs(db, [p.currentRevisionId]), memberCounts(db, p), loadWorkouts(db, rows, p.id)]);
  return {
    ...base(p, (p.currentRevisionId && refs.get(p.currentRevisionId)) || null),
    ...members,
    draft: p.draft ?? null,
    // A day whose rutina is gone (deleted from the catalog) reads as empty.
    days: days.map((d) => ({ id: d.id, position: d.position, week: d.week, isRestDay: d.isRestDay, workoutId: d.workoutId && live.has(d.workoutId) ? d.workoutId : null })),
    workouts: full.map((w) => ({ ...w, createdHere: rows.find((r) => r.id === w.id)?.ownerProgramId === p.id })),
  };
}

/** The rutinas' blocks' videos, labelled by the days they sit on («Semana 1 · Día 3 · Metcon»), for the missing-video check. */
const dayBlocks = (ws: ProgramWorkoutInput[], days: ProgramDayInput[]) => {
  const labels = dayLabels(days);
  return ws.flatMap((w) => {
    const onDays = days.map((d, i) => (!d.isRestDay && d.workoutKey === w.key ? labels[i]! : null)).filter(Boolean);
    return blockLabels(onDays.join(', ') || w.name, w.blocks);
  });
};

/** A rutina written in this program and kept out of the catalog follows the program's status and difficulty. */
const followsProgram = (w: Pick<WorkoutRow, 'ownerProgramId' | 'listed'>, programId: string) => w.ownerProgramId === programId && !w.listed;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Write the program's rutinas and days. Each rutina in the request is updated
 * in place (it is one rutina wherever it is used) or, without an id, created
 * as written in this program; a rutina with nothing in it is not created and
 * the days pointing at it stay empty. A day may also link an existing rutina
 * by id without it being in the request (the builder's autosave sends only the
 * rutinas that changed). Days with an id are updated, new ones created, the
 * rest deleted. Rutinas written here that no day links any more are retired
 * (unless listed in the catalog). A published program publishes the revisions
 * of the rutinas written here.
 */
async function syncDays(db: Database, program: ProgramRow, ws: ProgramWorkoutInput[], days: ProgramDayInput[], by: string | null) {
  const existingDays = await db.select().from(programDays).where(eq(programDays.programId, program.id));
  const keepDays = new Set(days.map((d) => d.id).filter((id): id is string => !!id));
  const goneDays = existingDays.filter((d) => !keepDays.has(d.id));
  if (goneDays.length) {
    const goneIds = goneDays.map((d) => d.id);
    // Their sessions stay in the history, but no longer count for any day of the program.
    await db.update(workoutLogs).set({ programDayRemoved: true }).where(inArray(workoutLogs.programDayId, goneIds));
    await db.delete(programDays).where(inArray(programDays.id, goneIds));
  }

  const linkedKeys = new Set(days.flatMap((d) => (!d.isRestDay && d.workoutKey ? [d.workoutKey] : [])));
  const idByKey = new Map<string, string>();
  const sentKeys = new Set(ws.map((w) => w.key));
  const alreadyLinked = new Set(existingDays.map((d) => d.workoutId).filter((x): x is string => !!x));
  const linkOnly = [...linkedKeys].filter((k) => !sentKeys.has(k) && UUID.test(k));
  for (const k of linkOnly) if (alreadyLinked.has(k)) idByKey.set(k, k);
  const toCheck = linkOnly.filter((k) => !alreadyLinked.has(k));
  if (toCheck.length) {
    const live = await db.select({ id: workouts.id }).from(workouts).where(and(inArray(workouts.id, toCheck), isNull(workouts.deletedAt)));
    for (const r of live) idByKey.set(r.id, r.id);
  }
  const toWrite = ws.filter((w) => linkedKeys.has(w.key));
  const writeOne = async (w: ProgramWorkoutInput) => {
    const hasContent = w.blocks.some((b) => b.savedBlockId || b.groups.length || b.videoAssetId || b.sourceText?.trim());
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
      place: w.place ?? current?.place ?? program.place,
      // Written here and kept out of the catalog: the program's status and difficulty. Listed: its own.
      ...(own && !listed ? { status: program.status, difficulty: program.difficulty } : { ...(w.status ? { status: w.status } : {}), ...(w.difficulty ? { difficulty: w.difficulty } : {}) }),
    };
    let id: string;
    if (current) {
      id = current.id;
      await db.update(workouts).set({ ...values, updatedAt: new Date() }).where(eq(workouts.id, id));
    } else {
      const [row] = await db
        .insert(workouts)
        .values({ ...values, status: program.status, difficulty: program.difficulty, ownerProgramId: program.id, slug: await uniqueSlug(db, slugify(name)) })
        .returning({ id: workouts.id });
      if (!row) throw new Error('No se pudo crear la rutina del día');
      id = row.id;
    }
    idByKey.set(w.key, id);
    const [after] = await db.select({ status: workouts.status }).from(workouts).where(eq(workouts.id, id)).limit(1);
    await writeBlocksAndRefresh(db, id, w.blocks, w.extraMuscleIds, after?.status ?? 'draft', by);
  };
  for (const w of toWrite.filter((x) => !x.id)) await writeOne(w);
  for (const w of toWrite.filter((x) => !!x.id)) await writeOne(w);

  // Days: only the ones that changed are written; new ones are created.
  const byId = new Map(existingDays.map((d) => [d.id, d]));
  const writes: Promise<unknown>[] = [];
  let lostLinks = goneDays.some((d) => !!d.workoutId);
  for (let i = 0; i < days.length; i += 1) {
    const d = days[i]!;
    const current = d.id ? byId.get(d.id) : undefined;
    const workoutId = !d.isRestDay && d.workoutKey ? (idByKey.get(d.workoutKey) ?? null) : null;
    const dayValues = { position: i, week: d.week, isRestDay: d.isRestDay, workoutId };
    if (current) {
      if (current.position === i && current.week === d.week && current.isRestDay === d.isRestDay && current.workoutId === workoutId) continue;
      if (current.workoutId && current.workoutId !== workoutId) lostLinks = true;
      writes.push(db.update(programDays).set(dayValues).where(eq(programDays.id, current.id)));
    } else writes.push(db.insert(programDays).values({ programId: program.id, ...dayValues }));
  }
  await Promise.all(writes);
  if (lostLinks) await retireOrphanedProgramWorkouts(db, program.id);
}

/**
 * A published program needs every day's rutina published: one written here
 * and kept out of the catalog is published with it; any other must be already.
 */
async function unpublishedDaysMessage(db: Database, programId: string, ws: ProgramWorkoutInput[], days: ProgramDayInput[]): Promise<string | null> {
  const ids = ws.map((w) => w.id).filter((id): id is string => !!id);
  const rows = ids.length ? await db.select({ id: workouts.id, name: workouts.name, status: workouts.status, ownerProgramId: workouts.ownerProgramId, listed: workouts.listed }).from(workouts).where(inArray(workouts.id, ids)) : [];
  const bad: string[] = [];
  const labels = dayLabels(days);
  for (const w of ws) {
    const row = rows.find((r) => r.id === w.id);
    if (!row) continue;
    const listed = w.listed ?? row.listed;
    if (followsProgram({ ownerProgramId: row.ownerProgramId, listed }, programId)) continue;
    if ((w.status ?? row.status) === 'published') continue;
    const onDays = days.map((d, i) => (!d.isRestDay && d.workoutKey === w.key ? labels[i]! : null)).filter(Boolean);
    if (onDays.length) bad.push(`${onDays.join(', ')} usa «${w.name.trim() || row.name}», que no está publicada`);
  }
  return bad.length ? `No se puede publicar: ${bad.join('; ')}. Publícala en Rutinas o escribe otra para ese día.` : null;
}

/** An empty day keeps a program from publishing. */
const emptyDayMessage = (days: ProgramDayInput[]): string | null => {
  if (!days.length) return 'No se puede publicar un programa sin días.';
  const labels = dayLabels(days);
  const empty = days.map((d, i) => (!d.isRestDay && !d.workoutKey ? labels[i]! : null)).filter(Boolean);
  return empty.length ? `No se puede publicar: ${empty.join(', ')} ${empty.length === 1 ? 'está vacío' : 'están vacíos'}. Ponle una rutina o márcalo como descanso.` : null;
};

export const programsRoute = createApp();
programsRoute.use('*', requireAdmin);

programsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/',
    tags: ['programs'],
    request: { query: paginationQuerySchema },
    responses: {
      200: { description: 'Lista de programas', content: { 'application/json': { schema: paginated(programListItemSchema) } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { page, pageSize, search } = c.req.valid('query');
    const where = and(isNull(programs.deletedAt), search ? ilike(programs.name, `%${search}%`) : undefined);
    const [rows, [totals]] = await Promise.all([
      db.select().from(programs).where(where).orderBy(desc(programs.createdAt)).limit(pageSize).offset((page - 1) * pageSize),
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
    const refs = await programRevisionRefs(db, rows.map((p) => p.currentRevisionId));
    const data = rows.map((p) => ({ ...base(p, (p.currentRevisionId && refs.get(p.currentRevisionId)) || null), dayCount: byP.get(p.id) ?? 0 }));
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
    const [row] = await db.select().from(programs).where(and(eq(programs.id, id), isNull(programs.deletedAt))).limit(1);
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
    const long = longWeekMessage(input.days);
    if (long) return c.json({ error: long }, 400);
    if (input.status === 'published') {
      const problem = emptyDayMessage(input.days) ?? (await missingVideosMessage(db, dayBlocks(input.workouts, input.days)));
      if (problem) return c.json({ error: problem }, 400);
    }
    const [row] = await db
      .insert(programs)
      .values({
        slug: input.slug ?? slugify(input.name),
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
        trailerAssetId: input.trailerAssetId ?? null,
        startAnyDay: input.startAnyDay ?? true,
      })
      .returning();
    if (!row) throw new Error('No se pudo crear el programa');
    const by = c.get('user')?.id ?? null;
    await syncDays(db, row, input.workouts, input.days, by);
    if (row.status === 'published') await publishProgram(db, row.id, by);
    const [fresh] = await db.select().from(programs).where(eq(programs.id, row.id)).limit(1);
    return c.json(await loadFull(db, fresh ?? row), 201);
  },
);

programsRoute.openapi(
  createRoute({
    method: 'patch',
    path: '/{id}',
    tags: ['programs'],
    request: { params: idParam, body: { content: { 'application/json': { schema: updateProgramSchema } } } },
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
    const [now] = await db.select().from(programs).where(and(eq(programs.id, id), isNull(programs.deletedAt))).limit(1);
    if (!now) return c.json({ error: 'No encontrado' }, 404);
    // A week holds seven days at most, whatever the status: the builder lets them be arranged past it, never saved.
    if (input.days !== undefined) {
      input.days = normalizeDays(input.days);
      const long = longWeekMessage(input.days);
      if (long) return c.json({ error: long }, 400);
    }
    const status = input.status ?? now.status;
    // Published (now or already): no empty day, no block pointing at a video that is gone, no catalog rutina that isn't published.
    if (status === 'published') {
      let ws: ProgramWorkoutInput[];
      let days: ProgramDayInput[];
      if (input.days !== undefined) {
        ws = input.workouts ?? [];
        days = input.days;
      } else {
        const full = await loadFull(db, now);
        ws = full.workouts.map((w) => ({ key: w.id, id: w.id, name: w.name, blocks: w.blocks.map((b) => ({ ...b, groups: [], goals: [] })) }));
        days = full.days.map((d) => ({ id: d.id, week: d.week, isRestDay: d.isRestDay, workoutKey: d.workoutId }));
      }
      const problem = emptyDayMessage(days) ?? (await missingVideosMessage(db, dayBlocks(ws, days))) ?? (await unpublishedDaysMessage(db, id, ws, days));
      if (problem) return c.json({ error: problem }, 400);
    }
    const set: PgUpdateSetSource<typeof programs> = { updatedAt: new Date() };
    // Publishing (days along): what is published is the latest, the builder's draft is spent.
    if (input.days !== undefined) {
      set.draft = null;
      set.draftUpdatedAt = null;
    }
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
    if (input.trailerAssetId !== undefined) set.trailerAssetId = input.trailerAssetId ?? null;
    if (input.startAnyDay !== undefined) set.startAnyDay = input.startAnyDay;
    // Featuring keeps the date it was first featured: saving it again doesn't put it back on top.
    if (input.featured !== undefined) set.featuredAt = input.featured ? sql`coalesce(${programs.featuredAt}, now())` : null;

    const [row] = await db.update(programs).set(set).where(eq(programs.id, id)).returning();
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    const by = c.get('user')?.id ?? null;

    if (input.days !== undefined) await syncDays(db, row, input.workouts ?? [], input.days, by);
    else {
      // Status or difficulty changed: the rutinas written here and kept out of the catalog follow the program.
      const own = await db
        .update(workouts)
        .set({ status: row.status, difficulty: row.difficulty })
        .where(and(eq(workouts.ownerProgramId, row.id), eq(workouts.listed, false), isNull(workouts.deletedAt)))
        .returning({ id: workouts.id });
      if (row.status === 'published') for (const w of own) await writeBlocksAndRefresh(db, w.id, undefined, undefined, 'published', by);
    }
    if (row.status === 'published') {
      await publishProgram(db, row.id, by);
      // Members on older revisions stay where they are unless the admin asked to pass them to the new one.
      if (input.moveMembers) await moveAllToLive(db, 'program', row.id);
    }
    const [fresh] = await db.select().from(programs).where(eq(programs.id, id)).limit(1);
    return c.json(await loadFull(db, fresh ?? row), 200);
  },
);

// «Duplicar como Casa»: a copy of the program with the other place, its days linking copies of its rutinas (same saved blocks).
programsRoute.openapi(
  createRoute({
    method: 'post',
    path: '/{id}/duplicate',
    tags: ['programs'],
    request: { params: idParam, body: { content: { 'application/json': { schema: duplicateProgramSchema } } } },
    responses: {
      201: { description: 'Copia creada (borrador)', content: { 'application/json': { schema: programSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const input = c.req.valid('json');
    const [p] = await db.select().from(programs).where(and(eq(programs.id, id), isNull(programs.deletedAt))).limit(1);
    if (!p) return c.json({ error: 'No encontrado' }, 404);
    const name = input.name ?? `${p.name} · ${input.place === 'home' ? 'Casa' : 'Gym'}`;
    const [copy] = await db
      .insert(programs)
      .values({
        slug: await (async () => {
          const base = slugify(name);
          const taken = new Set((await db.select({ slug: programs.slug }).from(programs).where(ilike(programs.slug, `${base}%`))).map((r) => r.slug));
          let s = base;
          for (let n = 2; taken.has(s); n += 1) s = `${base}-${n}`;
          return s;
        })(),
        name,
        description: p.description,
        difficulty: p.difficulty,
        place: input.place,
        status: 'draft',
        thumbnailAssetId: p.thumbnailAssetId,
        posterAssetId: p.posterAssetId,
        thumbnailCrop: p.thumbnailCrop,
        posterCrop: p.posterCrop,
        trailerAssetId: p.trailerAssetId,
        startAnyDay: p.startAnyDay,
      })
      .returning();
    const days = await db.select().from(programDays).where(eq(programDays.programId, p.id)).orderBy(programDays.position);
    const workoutIds = [...new Set(days.map((d) => d.workoutId).filter((x): x is string => !!x))];
    const rows = workoutIds.length ? await db.select().from(workouts).where(and(inArray(workouts.id, workoutIds), isNull(workouts.deletedAt))) : [];
    const copies = new Map<string, string>();
    for (const w of rows) copies.set(w.id, (await duplicateWorkout(db, w, { place: input.place, ownerProgramId: copy!.id })).id);
    if (days.length) {
      await db.insert(programDays).values(
        days.map((d) => ({ programId: copy!.id, position: d.position, week: d.week, isRestDay: d.isRestDay, workoutId: d.workoutId ? (copies.get(d.workoutId) ?? null) : null })),
      );
    }
    return c.json(await loadFull(db, copy!), 201);
  },
);

// The builder's autosave: the whole program as the admin left it, kept aside until «Publicar».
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
