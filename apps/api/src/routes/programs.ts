import { createRoute, z } from '@hono/zod-openapi';
import { and, count, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { programDayWorkouts, programDays, programEnrollments, programRevisions, programs, variants, workoutLogs, workoutVariants, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { createProgramSchema, paginated, paginationQuerySchema, PROGRAM_WEEK_MAX_DAYS, programListItemSchema, programSchema, slugify, updateProgramSchema } from '@dmtx/schemas';
import type { ProgramDayInput, ProgramWorkoutInput, RevisionRef, VariantRef } from '@dmtx/schemas';
import { blockLabels, loadWorkouts, uniqueSlug, writeBlocksAndRefresh } from './workouts';
import { missingVideosMessage } from '../lib/blocks';
import { moveAllToLive, publishProgram, visibleEnrollment } from '../lib/revisions';
import { deleteDraft, draftCounts, listDrafts } from '../lib/drafts';
import { retireOrphanedProgramWorkouts } from '../lib/workout-usage';
import { syncWorkoutVariants } from '../lib/variants';
import { createApp } from '../lib/openapi';
import { requireAdmin } from '../middleware/auth';

/** A program slug nobody else has: the base slug, else base-2, base-3, … */
async function uniqueProgramSlug(db: Database, wanted: string): Promise<string> {
  const taken = new Set((await db.select({ slug: programs.slug }).from(programs).where(ilike(programs.slug, `${wanted}%`))).map((r) => r.slug));
  if (!taken.has(wanted)) return wanted;
  for (let n = 2; ; n += 1) {
    const candidate = `${wanted}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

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
    status: p.status,
    thumbnailAssetId: p.thumbnailAssetId,
    posterAssetId: p.posterAssetId,
    thumbnailCrop: p.thumbnailCrop ?? null,
    posterCrop: p.posterCrop ?? null,
    featured: p.featuredAt !== null,
    trailerAssetId: p.trailerAssetId,
    startAnyDay: p.startAnyDay,
    currentRevision,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

/** The variants the days' rutinas of each program carry, each once, in the taxonomy's order. */
async function variantsOf(db: Database, programIds: string[]): Promise<Map<string, VariantRef[]>> {
  const out = new Map<string, VariantRef[]>(programIds.map((id) => [id, []]));
  if (!programIds.length) return out;
  const rows = await db
    .selectDistinct({ programId: programDays.programId, id: variants.id, slug: variants.slug, name: variants.name, position: variants.position })
    .from(programDays)
    .innerJoin(programDayWorkouts, eq(programDayWorkouts.dayId, programDays.id))
    .innerJoin(workoutVariants, eq(workoutVariants.workoutId, programDayWorkouts.workoutId))
    .innerJoin(variants, eq(variants.id, workoutVariants.variantId))
    .where(inArray(programDays.programId, programIds))
    .orderBy(variants.position, variants.name);
  for (const r of rows) out.get(r.programId)?.push({ id: r.id, slug: r.slug, name: r.name });
  return out;
}

/** The days in order with their weeks: by week (stable), weeks renumbered 0, 1, 2… */
function normalizeDays(days: ProgramDayInput[]): ProgramDayInput[] {
  const sorted = days.map((d, i) => ({ d, i })).sort((a, b) => a.d.week - b.d.week || a.i - b.i);
  const ranks = new Map([...new Set(sorted.map((x) => x.d.week))].map((w, k) => [w, k]));
  return sorted.map(({ d }) => ({ ...d, week: ranks.get(d.week)! }));
}

/** «Semana 2 · Día 3» for each day, by its place in its week. */
const dayLabels = (days: ProgramDayInput[]): string[] => days.map((d, i) => `Semana ${d.week + 1} · Día ${days.slice(0, i).filter((x) => x.week === d.week).length + 1}`);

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

/** The days of a program with their rutinas, in order. */
async function daysOf(db: Database, programId: string) {
  const days = await db.select().from(programDays).where(eq(programDays.programId, programId)).orderBy(programDays.position);
  const links = days.length ? await db.select().from(programDayWorkouts).where(inArray(programDayWorkouts.dayId, days.map((d) => d.id))).orderBy(programDayWorkouts.position) : [];
  return days.map((d) => ({ ...d, workoutIds: links.filter((l) => l.dayId === d.id).map((l) => l.workoutId) }));
}

/** The program's days in order and the distinct rutinas they link, whole. */
async function loadFull(db: Database, p: ProgramRow) {
  const days = await daysOf(db, p.id);
  const linked = [...new Set(days.flatMap((d) => d.workoutIds))];
  const rows = linked.length ? await db.select().from(workouts).where(and(inArray(workouts.id, linked), isNull(workouts.deletedAt))) : [];
  const live = new Set(rows.map((w) => w.id));
  const [refs, members, full, drafts] = await Promise.all([programRevisionRefs(db, [p.currentRevisionId]), memberCounts(db, p), loadWorkouts(db, rows, p.id), listDrafts(db, 'program', p.id)]);
  return {
    ...base(p, (p.currentRevisionId && refs.get(p.currentRevisionId)) || null),
    ...members,
    drafts,
    // A rutina gone from the catalog no longer counts for its day.
    days: days.map((d) => ({ id: d.id, position: d.position, week: d.week, isRestDay: d.isRestDay, workoutIds: d.workoutIds.filter((id) => live.has(id)) })),
    workouts: full.map((w) => ({ ...w, createdHere: rows.find((r) => r.id === w.id)?.ownerProgramId === p.id })),
  };
}

/** The rutinas' blocks' videos, labelled by the days they sit on («Semana 1 · Día 3 · Metcon»), for the missing-video check. */
const dayBlocks = (ws: ProgramWorkoutInput[], days: ProgramDayInput[]) => {
  const labels = dayLabels(days);
  return ws.flatMap((w) => blockLabels(days.map((d, i) => (!d.isRestDay && d.workoutKeys.includes(w.key) ? labels[i]! : null)).filter(Boolean).join(', ') || w.name, w.blocks));
};

/** A rutina written in this program and kept out of the catalog follows the program's status and difficulty. */
const followsProgram = (w: Pick<WorkoutRow, 'ownerProgramId' | 'listed'>, programId: string) => w.ownerProgramId === programId && !w.listed;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Write the program's rutinas and days. Each rutina in the request is updated
 * in place (it is one rutina wherever it is used) or, without an id, created as
 * written in this program; a rutina with nothing in it is not created and the
 * days pointing at it lose it. A day may also link an existing rutina by id
 * without it being in the request (the builder's autosave sends only the
 * rutinas that changed). Days with an id are updated, new ones created, the
 * rest deleted; each day's rutinas are set to exactly the ones sent. Rutinas
 * written here that no day links any more are retired (unless listed in the
 * catalog). A published program publishes the revisions of the rutinas written
 * here.
 */
async function syncDays(db: Database, program: ProgramRow, ws: ProgramWorkoutInput[], days: ProgramDayInput[], by: string | null) {
  const existingDays = await daysOf(db, program.id);

  const keepDays = new Set(days.map((d) => d.id).filter((id): id is string => !!id));
  const goneDays = existingDays.filter((d) => !keepDays.has(d.id));
  if (goneDays.length) {
    const goneIds = goneDays.map((d) => d.id);
    // Their sessions stay in the history, but no longer count for any day of the program.
    await db.update(workoutLogs).set({ programDayRemoved: true }).where(inArray(workoutLogs.programDayId, goneIds));
    await db.delete(programDays).where(inArray(programDays.id, goneIds));
  }

  const linkedKeys = new Set(days.flatMap((d) => (d.isRestDay ? [] : d.workoutKeys)));
  const idByKey = new Map<string, string>();
  const sentKeys = new Set(ws.map((w) => w.key));
  const alreadyLinked = new Set(existingDays.flatMap((d) => d.workoutIds));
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
    if (w.id && !current) return; // Gone from the catalog meanwhile: the day loses it.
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
    if (w.variantIds !== undefined) await syncWorkoutVariants(db, id, w.variantIds);
    const [after] = await db.select({ status: workouts.status }).from(workouts).where(eq(workouts.id, id)).limit(1);
    await writeBlocksAndRefresh(db, id, w.blocks, w.extraMuscleIds, after?.status ?? 'draft', by);
  };
  for (const w of toWrite.filter((x) => !x.id)) await writeOne(w);
  for (const w of toWrite.filter((x) => !!x.id)) await writeOne(w);

  // Days: only the ones that changed are written; new ones are created.
  const byId = new Map(existingDays.map((d) => [d.id, d]));
  let lostLinks = goneDays.some((d) => d.workoutIds.length > 0);
  for (let i = 0; i < days.length; i += 1) {
    const d = days[i]!;
    const current = d.id ? byId.get(d.id) : undefined;
    const workoutIds = d.isRestDay ? [] : [...new Set(d.workoutKeys.map((k) => idByKey.get(k)).filter((x): x is string => !!x))];
    const dayValues = { position: i, week: d.week, isRestDay: d.isRestDay };
    let dayId: string;
    if (current) {
      dayId = current.id;
      if (current.position !== i || current.week !== d.week || current.isRestDay !== d.isRestDay) await db.update(programDays).set(dayValues).where(eq(programDays.id, dayId));
      if (JSON.stringify(current.workoutIds) === JSON.stringify(workoutIds)) continue;
      if (current.workoutIds.some((id) => !workoutIds.includes(id))) lostLinks = true;
      await db.delete(programDayWorkouts).where(eq(programDayWorkouts.dayId, dayId));
    } else {
      const [row] = await db.insert(programDays).values({ programId: program.id, ...dayValues }).returning({ id: programDays.id });
      if (!row) throw new Error('No se pudo crear el día');
      dayId = row.id;
    }
    if (workoutIds.length) await db.insert(programDayWorkouts).values(workoutIds.map((workoutId, position) => ({ dayId, workoutId, position })));
  }
  if (lostLinks) await retireOrphanedProgramWorkouts(db, program.id);
}

/**
 * A published program needs every day's rutina published: one written here
 * and kept out of the catalog is published with it; any other must be already.
 */
async function unpublishedDaysMessage(db: Database, programId: string, ws: ProgramWorkoutInput[], days: ProgramDayInput[]): Promise<string | null> {
  const labels = dayLabels(days);
  const ids = ws.map((w) => w.id).filter((id): id is string => !!id);
  const rows = ids.length ? await db.select({ id: workouts.id, name: workouts.name, status: workouts.status, ownerProgramId: workouts.ownerProgramId, listed: workouts.listed }).from(workouts).where(inArray(workouts.id, ids)) : [];
  const bad: string[] = [];
  for (const w of ws) {
    const row = rows.find((r) => r.id === w.id);
    if (!row) continue;
    const listed = w.listed ?? row.listed;
    if (followsProgram({ ownerProgramId: row.ownerProgramId, listed }, programId)) continue;
    if ((w.status ?? row.status) === 'published') continue;
    const onDays = days.map((d, i) => (!d.isRestDay && d.workoutKeys.includes(w.key) ? labels[i]! : null)).filter(Boolean);
    if (onDays.length) bad.push(`${onDays.join(', ')} usa «${w.name.trim() || row.name}», que no está publicada`);
  }
  return bad.length ? `No se puede publicar: ${bad.join('; ')}. Publícala en Rutinas o escribe otra para ese día.` : null;
}

/** An empty day keeps a program from publishing. */
const emptyDayMessage = (days: ProgramDayInput[]): string | null => {
  if (!days.length) return 'No se puede publicar un programa sin días.';
  const labels = dayLabels(days).filter((_, i) => !days[i]!.isRestDay && !days[i]!.workoutKeys.length);
  return labels.length ? `No se puede publicar: ${labels.join(', ')} ${labels.length === 1 ? 'está vacío' : 'están vacíos'}. Ponle una rutina o márcalo como descanso.` : null;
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
    const ids = rows.map((r) => r.id);
    const counts = ids.length ? await db.select({ programId: programDays.programId, value: count() }).from(programDays).where(inArray(programDays.programId, ids)).groupBy(programDays.programId) : [];
    const byP = new Map(counts.map((r) => [r.programId, r.value]));
    const [refs, draftN, vars] = await Promise.all([programRevisionRefs(db, rows.map((p) => p.currentRevisionId)), draftCounts(db, 'program', ids), variantsOf(db, ids)]);
    const data = rows.map((p) => ({ ...base(p, (p.currentRevisionId && refs.get(p.currentRevisionId)) || null), variants: vars.get(p.id) ?? [], dayCount: byP.get(p.id) ?? 0, draftCount: draftN.get(p.id) ?? 0 }));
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
        slug: await uniqueProgramSlug(db, input.slug ?? slugify(input.name)),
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
        days = full.days.map((d) => ({ id: d.id, week: d.week, isRestDay: d.isRestDay, workoutKeys: d.workoutIds }));
      }
      const problem = emptyDayMessage(days) ?? (await missingVideosMessage(db, dayBlocks(ws, days))) ?? (await unpublishedDaysMessage(db, id, ws, days));
      if (problem) return c.json({ error: problem }, 400);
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
    // The details above are live. A revision is created only when the structure (days, their rutinas) changed;
    // members on older revisions stay where they are unless the admin asked to pass them to the new one.
    if (row.status === 'published') {
      await publishProgram(db, row.id, by);
      if (input.moveMembers) await moveAllToLive(db, 'program', row.id);
    }
    // Saved or published from a version in progress: it is spent (what it made is the live program and its revision).
    if (input.draftId) await deleteDraft(db, 'program', row.id, input.draftId);
    const [fresh] = await db.select().from(programs).where(eq(programs.id, id)).limit(1);
    return c.json(await loadFull(db, fresh ?? row), 200);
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
