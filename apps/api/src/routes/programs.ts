import { createRoute, z } from '@hono/zod-openapi';
import { and, count, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { programDays, programEnrollments, programRevisions, programs, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { createProgramSchema, movePreviewSchema, paginated, paginationQuerySchema, PROGRAM_WEEK_MAX_DAYS, programListItemSchema, programSchema, publishPreviewSchema, rutinaConflictsSchema, slugify, updateProgramSchema } from '@dmtx/schemas';
import type { ProgramDayInput, ProgramWorkoutInput, RevisionRef } from '@dmtx/schemas';
import { allBlocks, blockLabels, hasContent, loadWorkouts, uniqueSlug, writeBlocksAndRefresh } from './workouts';
import { missingCoversMessage, missingVideosMessage } from '../lib/blocks';
import { moveAllToLive, publishPreview, publishProgram, visibleEnrollment } from '../lib/revisions';
import { deleteDraft, draftCounts, listDrafts, publishedVersion } from '../lib/drafts';
import { retireOrphanedProgramWorkouts } from '../lib/workout-usage';
import { goallessLevelMessage } from '../lib/levels';
import { asInputs, changedMeanwhile, conflictMessage, isUuid, linkableRows } from '../lib/held-rutinas';
import { createApp } from '../lib/openapi';
import { forAll, writeTogether, type Write } from '../lib/trips';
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
const daysOf = (db: Database, programId: string) => db.select().from(programDays).where(eq(programDays.programId, programId)).orderBy(programDays.position);

/** The program's days in order and the distinct rutinas they link, whole. */
async function loadFull(db: Database, p: ProgramRow) {
  const days = await daysOf(db, p.id);
  const linked = [...new Set(days.map((d) => d.workoutId).filter((x): x is string => !!x))];
  const rows = linked.length ? await db.select().from(workouts).where(and(inArray(workouts.id, linked), isNull(workouts.deletedAt))) : [];
  const live = new Set(rows.map((w) => w.id));
  const [refs, members, full, drafts] = await Promise.all([programRevisionRefs(db, [p.currentRevisionId]), memberCounts(db, p), loadWorkouts(db, rows, p.id), listDrafts(db, 'program', p.id)]);
  return {
    ...base(p, (p.currentRevisionId && refs.get(p.currentRevisionId)) || null),
    ...members,
    drafts,
    // A rutina gone from the catalog no longer counts for its day.
    days: days.map((d) => ({ id: d.id, position: d.position, week: d.week, isRestDay: d.isRestDay, workoutId: d.workoutId && live.has(d.workoutId) ? d.workoutId : null })),
    workouts: full.map((w) => ({ ...w, createdHere: rows.find((r) => r.id === w.id)?.ownerProgramId === p.id })),
  };
}

/** The rutinas' blocks' videos, labelled by the days they sit on («Semana 1 · Día 3 · Metcon»), for the missing-video check. */
const dayBlocks = (ws: ProgramWorkoutInput[], days: ProgramDayInput[]) => {
  const labels = dayLabels(days);
  return ws.flatMap((w) => blockLabels(days.map((d, i) => (!d.isRestDay && d.workoutKey === w.key ? labels[i]! : null)).filter(Boolean).join(', ') || w.name, allBlocks(w.variants)));
};

/** A rutina written in this program and kept out of the catalog follows the program's status and difficulty. */
const followsProgram = (w: Pick<WorkoutRow, 'ownerProgramId' | 'listed'>, programId: string) => w.ownerProgramId === programId && !w.listed;

/** The rutinas the days link by id without the request carrying them: linked as they are, not written. */
function linkedOnly(ws: ProgramWorkoutInput[], days: ProgramDayInput[]): string[] {
  const sent = new Set(ws.map((w) => w.key));
  return [...new Set(days.flatMap((d) => (!d.isRestDay && d.workoutKey && !sent.has(d.workoutKey) && isUuid(d.workoutKey) ? [d.workoutKey] : [])))];
}

/**
 * Write the program's rutinas and days. Each rutina in the request is updated
 * in place (it is one rutina wherever it is used) or, without an id, created as
 * written in this program; a rutina with nothing in it is not created and the
 * day pointing at it loses it. A rutina the days link by id without it being
 * in the request (one not edited in the builder) is linked, not written: one
 * written here still takes the program's status and difficulty. Days with an id are updated, new ones created, the
 * rest deleted; each day's rutina is set to the one sent. A day an older version
 * had comes back as the same day, so what was done on it counts again. A
 * published program publishes the revisions of the rutinas written here.
 */
async function syncDays(db: Database, program: ProgramRow, ws: ProgramWorkoutInput[], days: ProgramDayInput[], by: string | null) {
  const existingDays = await daysOf(db, program.id);

  const keepDays = new Set(days.map((d) => d.id).filter((id): id is string => !!id));
  const goneDays = existingDays.filter((d) => !keepDays.has(d.id));
  // Their sessions keep the day's id: whoever stays on a version that has it goes on with it.
  if (goneDays.length) await db.delete(programDays).where(inArray(programDays.id, goneDays.map((d) => d.id)));

  const linkedKeys = new Set(days.flatMap((d) => (d.isRestDay || !d.workoutKey ? [] : [d.workoutKey])));
  const idByKey = new Map<string, string>();
  const toWrite = ws.filter((w) => linkedKeys.has(w.key));
  const only = linkedOnly(ws, days);
  const rows = await linkableRows(db, [...only, ...toWrite.map((w) => w.id).filter((x): x is string => !!x)], { programId: program.id });
  await forAll(rows.filter((r) => only.includes(r.id)), async (r) => {
    idByKey.set(r.id, r.id);
    if (!followsProgram(r, program.id)) return;
    if (!r.deletedAt && r.status === program.status && r.difficulty === program.difficulty && (program.status !== 'published' || r.currentRevisionId)) return;
    await db.update(workouts).set({ status: program.status, difficulty: program.difficulty, deletedAt: null }).where(eq(workouts.id, r.id));
    if (program.status === 'published') await writeBlocksAndRefresh(db, r.id, undefined, undefined, 'published', by);
  });
  // The new ones get their row first, in turn (each needs a slug nobody has); then every rutina is written at once.
  const writing = new Map<string, () => Promise<void>>();
  for (const w of [...toWrite.filter((x) => !x.id), ...toWrite.filter((x) => !!x.id)]) {
    const current = w.id ? rows.find((r) => r.id === w.id) : undefined;
    if (w.id && !current) continue; // Gone from the catalog meanwhile: the day loses it.
    if (!current && !hasContent(w.variants)) continue;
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
    if (current) {
      idByKey.set(w.key, current.id);
      writing.set(current.id, async () => {
        const [row] = await db.update(workouts).set({ ...values, deletedAt: null, updatedAt: new Date() }).where(eq(workouts.id, current.id)).returning({ status: workouts.status });
        await writeBlocksAndRefresh(db, current.id, w.variants, w.extraMuscleIds, row?.status ?? 'draft', by);
      });
      continue;
    }
    const [row] = await db
      .insert(workouts)
      .values({ ...values, status: program.status, difficulty: program.difficulty, ownerProgramId: program.id, slug: await uniqueSlug(db, slugify(name)) })
      .returning({ id: workouts.id });
    if (!row) throw new Error('No se pudo crear la rutina del día');
    idByKey.set(w.key, row.id);
    writing.set(row.id, () => writeBlocksAndRefresh(db, row.id, w.variants, w.extraMuscleIds, program.status, by));
  }
  await forAll([...writing.values()], (write) => write());

  // Days: only the ones that changed are written; new ones are created.
  const byId = new Map(existingDays.map((d) => [d.id, d]));
  const back = await pastDays(db, program.id, [...keepDays].filter((id) => !byId.has(id)));
  const dayWrites: Write[] = [];
  for (let i = 0; i < days.length; i += 1) {
    const d = days[i]!;
    const current = d.id ? byId.get(d.id) : undefined;
    const workoutId = d.isRestDay || !d.workoutKey ? null : (idByKey.get(d.workoutKey) ?? null);
    const dayValues = { position: i, week: d.week, isRestDay: d.isRestDay, workoutId };
    if (current) {
      if (current.position !== i || current.week !== d.week || current.isRestDay !== d.isRestDay || current.workoutId !== workoutId) dayWrites.push(db.update(programDays).set(dayValues).where(eq(programDays.id, current.id)));
    } else dayWrites.push(db.insert(programDays).values({ ...(d.id && back.delete(d.id) ? { id: d.id } : {}), programId: program.id, ...dayValues }));
  }
  await writeTogether(db, dayWrites);
}

/** Of these ids, the ones of days some version of the program had. */
async function pastDays(db: Database, programId: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db.select({ snapshot: programRevisions.snapshot }).from(programRevisions).where(eq(programRevisions.programId, programId));
  const had = new Set(rows.flatMap((r) => r.snapshot.days.map((d) => d.dayId)));
  return new Set(ids.filter((id) => had.has(id)));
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
    const onDays = days.map((d, i) => (!d.isRestDay && d.workoutKey === w.key ? labels[i]! : null)).filter(Boolean);
    if (onDays.length) bad.push(`${onDays.join(', ')} usa «${w.name.trim() || row.name}», que no está publicada`);
  }
  return bad.length ? `No se puede publicar: ${bad.join('; ')}. Publícala en Rutinas o escribe otra para ese día.` : null;
}

/** An empty day keeps a program from publishing. */
const emptyDayMessage = (days: ProgramDayInput[]): string | null => {
  if (!days.length) return 'No se puede publicar un programa sin días.';
  const labels = dayLabels(days).filter((_, i) => !days[i]!.isRestDay && !days[i]!.workoutKey);
  return labels.length ? `No se puede publicar: ${labels.join(', ')} ${labels.length === 1 ? 'está vacío' : 'están vacíos'}. Ponle una rutina o márcalo como descanso.` : null;
};

/**
 * What keeps a program from publishing: an empty day, a rutina that is gone or
 * isn't published, a block's video that is gone, a cover not chosen. Saving
 * only the details of one already published (`detailsOnly`) looks at its own
 * cover, not at its days'.
 */
async function unpublishableMessage(db: Database, programId: string | null, sent: ProgramWorkoutInput[], days: ProgramDayInput[], cover: string | null | undefined, detailsOnly = false): Promise<string | null> {
  const empty = emptyDayMessage(days);
  if (empty) return empty;
  const only = linkedOnly(sent, days);
  const rows = await linkableRows(db, [...only, ...sent.map((w) => w.id).filter((x): x is string => !!x)], programId ? { programId } : {});
  const there = new Set(rows.map((r) => r.id));
  const labels = dayLabels(days);
  const gone = labels.filter((_, i) => {
    const key = days[i]!.isRestDay ? null : days[i]!.workoutKey;
    if (!key) return false;
    const w = sent.find((x) => x.key === key);
    return w ? !!w.id && !there.has(w.id) : !there.has(key);
  });
  if (gone.length) return `No se puede publicar: la rutina de ${gone.join(', ')} ya no existe. Elige otra o márcalo como descanso.`;
  const ws = [...sent, ...(await asInputs(db, rows.filter((r) => only.includes(r.id))))];
  const used = new Set(days.flatMap((d) => (d.isRestDay || !d.workoutKey ? [] : [d.workoutKey])));
  return (
    (await missingVideosMessage(db, dayBlocks(ws, days))) ??
    (programId ? await unpublishedDaysMessage(db, programId, ws, days) : null) ??
    missingCoversMessage({ of: 'del programa', cover }, detailsOnly ? [] : ws.filter((w) => used.has(w.key)).map((w) => ({ name: w.name.trim(), cover: w.thumbnailAssetId })))
  );
}

export const programsRoute = createApp();
programsRoute.use('*', requireAdmin);

programsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/',
    tags: ['programs'],
    request: { query: paginationQuerySchema.extend({ /** Only the published ones without a cover. */ missing: z.enum(['cover']).optional() }) },
    responses: {
      200: { description: 'Lista de programas', content: { 'application/json': { schema: paginated(programListItemSchema) } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { page, pageSize, search, missing } = c.req.valid('query');
    const where = and(isNull(programs.deletedAt), missing ? and(eq(programs.status, 'published'), isNull(programs.thumbnailAssetId)) : undefined, search ? ilike(programs.name, `%${search}%`) : undefined);
    const [rows, [totals]] = await Promise.all([
      db.select().from(programs).where(where).orderBy(desc(programs.createdAt)).limit(pageSize).offset((page - 1) * pageSize),
      db.select({ value: count() }).from(programs).where(where),
    ]);
    const ids = rows.map((r) => r.id);
    const counts = ids.length ? await db.select({ programId: programDays.programId, value: count() }).from(programDays).where(inArray(programDays.programId, ids)).groupBy(programDays.programId) : [];
    const byP = new Map(counts.map((r) => [r.programId, r.value]));
    const [refs, draftN] = await Promise.all([programRevisionRefs(db, rows.map((p) => p.currentRevisionId)), draftCounts(db, 'program', ids)]);
    const data = rows.map((p) => ({ ...base(p, (p.currentRevisionId && refs.get(p.currentRevisionId)) || null), dayCount: byP.get(p.id) ?? 0, draftCount: draftN.get(p.id) ?? 0 }));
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
      const problem = await unpublishableMessage(db, null, input.workouts, input.days, input.thumbnailAssetId);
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
      409: { description: 'Una rutina editada aquí cambió en otra parte', content: { 'application/json': { schema: rutinaConflictsSchema } } },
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
    const sent = input.days ? (input.workouts ?? []) : [];
    const unpublishable = async () => {
      const days = input.days ?? (await loadFull(db, now)).days.map((d) => ({ id: d.id, week: d.week, isRestDay: d.isRestDay, workoutKey: d.workoutId }));
      const cover = input.thumbnailAssetId === undefined ? now.thumbnailAssetId : input.thumbnailAssetId;
      return unpublishableMessage(db, id, sent, days, cover, !input.days && now.status === 'published');
    };
    const [goalless, problem, conflicts, version] = await Promise.all([
      goallessLevelMessage(db, sent),
      // Published (now or already): no empty day, no block pointing at a video that is gone, no catalog rutina that isn't published, no cover missing.
      status === 'published' ? unpublishable() : null,
      changedMeanwhile(db, sent, { programId: id }),
      publishedVersion(db, 'program', id, input.draftId),
    ]);
    if (goalless ?? problem) return c.json({ error: (goalless ?? problem)! }, 400);
    // A rutina edited here that someone changed elsewhere since: nothing is written until the admin says which one stays.
    if (conflicts.length) return c.json({ error: conflictMessage(conflicts), conflicts }, 409);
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
      if (row.status === 'published') await forAll(own, (w) => writeBlocksAndRefresh(db, w.id, undefined, undefined, 'published', by));
    }
    // The details above are live: saved on their own they make no revision; a version in progress always makes one.
    // The members on the same days go on to it; with other days they stay where they are unless the admin asked to move them.
    if (row.status === 'published') {
      await publishProgram(db, row.id, by, { version });
      if (input.moveMembers) await moveAllToLive(db, 'program', row.id);
    }
    if (input.days !== undefined) await retireOrphanedProgramWorkouts(db, row.id);
    // Saved or published from a version in progress: it is spent (what it made is the live program and its revision).
    if (input.draftId) await deleteDraft(db, 'program', row.id, input.draftId);
    const [fresh] = await db.select().from(programs).where(eq(programs.id, id)).limit(1);
    return c.json(await loadFull(db, fresh ?? row), 200);
  },
);

programsRoute.openapi(
  createRoute({
    method: 'post',
    path: '/{id}/publish-preview',
    tags: ['programs'],
    request: { params: idParam, body: { content: { 'application/json': { schema: publishPreviewSchema } } } },
    responses: {
      200: { description: 'Qué pasaría al mover a todos a una versión con estos días', content: { 'application/json': { schema: movePreviewSchema } } },
    },
  }),
  async (c) => {
    const { id } = c.req.valid('param');
    const days = normalizeDays(c.req.valid('json').days);
    return c.json(await publishPreview(c.get('db'), id, days.map((d, i) => ({ dayId: d.id ?? `new-${i}`, week: d.week, position: i, isRestDay: d.isRestDay, workoutId: d.isRestDay ? null : (d.workoutKey ?? null) }))), 200);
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
    await retireOrphanedProgramWorkouts(db, id, { deleted: true });
    return c.body(null, 204);
  },
);
