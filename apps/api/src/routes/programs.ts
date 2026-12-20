import { createRoute, z } from '@hono/zod-openapi';
import { and, count, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { programDays, programEnrollments, programRevisions, programVariants, programs, workoutLogs, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { createProgramSchema, paginated, paginationQuerySchema, PROGRAM_WEEK_MAX_DAYS, programListItemSchema, programSchema, slugify, updateProgramSchema, VARIANT_LABEL } from '@dmtx/schemas';
import type { ProgramDayInput, ProgramVariantInput, ProgramWorkoutInput, RevisionRef, Variant } from '@dmtx/schemas';
import { blockLabels, loadWorkouts, uniqueSlug, writeBlocksAndRefresh } from './workouts';
import { missingVideosMessage } from '../lib/blocks';
import { moveAllToLive, publishProgram, visibleEnrollment } from '../lib/revisions';
import { deleteDraft, draftCounts, listDrafts } from '../lib/drafts';
import { retireOrphanedProgramWorkouts } from '../lib/workout-usage';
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
type VariantRow = typeof programVariants.$inferSelect;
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

/** The variants of some programs, in order. */
async function variantsOf(db: Database, programIds: string[]): Promise<Map<string, VariantRow[]>> {
  const out = new Map<string, VariantRow[]>(programIds.map((id) => [id, []]));
  if (!programIds.length) return out;
  const rows = await db.select().from(programVariants).where(inArray(programVariants.programId, programIds)).orderBy(programVariants.position, programVariants.createdAt);
  for (const r of rows) out.get(r.programId)?.push(r);
  return out;
}

/** The days in order with their weeks: by week (stable), weeks renumbered 0, 1, 2… */
function normalizeDays(days: ProgramDayInput[]): ProgramDayInput[] {
  const sorted = days.map((d, i) => ({ d, i })).sort((a, b) => a.d.week - b.d.week || a.i - b.i);
  const ranks = new Map([...new Set(sorted.map((x) => x.d.week))].map((w, k) => [w, k]));
  return sorted.map(({ d }) => ({ ...d, week: ranks.get(d.week)! }));
}

/** «Semana 2 · Día 3» for each day, by its place in its week; with the variant's name first when the program has several («Casa · Semana 2 · Día 3»). */
function dayLabels(v: ProgramVariantInput, several: boolean): string[] {
  const prefix = several ? `${VARIANT_LABEL[v.variant]} · ` : '';
  return v.days.map((d, i) => `${prefix}Semana ${d.week + 1} · Día ${v.days.slice(0, i).filter((x) => x.week === d.week).length + 1}`);
}

/** A week holds at most seven days, rest days included. */
function longWeekMessage(variants: ProgramVariantInput[]): string | null {
  for (const v of variants) {
    const counts = new Map<number, number>();
    for (const d of v.days) counts.set(d.week, (counts.get(d.week) ?? 0) + 1);
    const long = [...counts].find(([, n]) => n > PROGRAM_WEEK_MAX_DAYS);
    if (long) return `${variants.length > 1 ? `${VARIANT_LABEL[v.variant]}: la` : 'La'} semana ${long[0] + 1} tiene ${long[1]} días: una semana tiene ${PROGRAM_WEEK_MAX_DAYS} como máximo, contando los descansos.`;
  }
  return null;
}

/** Members following the program now, and how many of them on an older revision than the live one. */
async function memberCounts(db: Database, p: ProgramRow): Promise<{ enrolledCount: number; onOlderRevision: number }> {
  const [all] = await db
    .select({ n: count(), older: sql<number>`count(*) filter (where ${programEnrollments.programRevisionId} <> ${p.currentRevisionId ?? sql`null`}::uuid)::int` })
    .from(programEnrollments)
    .where(and(eq(programEnrollments.programId, p.id), isNull(programEnrollments.endedAt), visibleEnrollment));
  return { enrolledCount: Number(all?.n ?? 0), onOlderRevision: p.currentRevisionId ? Number(all?.older ?? 0) : 0 };
}

/** The program's variants with their days in order, and the distinct rutinas the days link, whole. */
async function loadFull(db: Database, p: ProgramRow) {
  const [variants, days, rows] = await Promise.all([
    variantsOf(db, [p.id]).then((m) => m.get(p.id) ?? []),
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
  const [refs, members, full, drafts] = await Promise.all([programRevisionRefs(db, [p.currentRevisionId]), memberCounts(db, p), loadWorkouts(db, rows, p.id), listDrafts(db, 'program', p.id)]);
  return {
    ...base(p, (p.currentRevisionId && refs.get(p.currentRevisionId)) || null),
    ...members,
    drafts,
    variants: variants.map((v) => ({
      id: v.id,
      variant: v.variant,
      position: v.position,
      // A day whose rutina is gone (deleted from the catalog) reads as empty.
      days: days.filter((d) => d.variantId === v.id).map((d) => ({ id: d.id, position: d.position, week: d.week, isRestDay: d.isRestDay, workoutId: d.workoutId && live.has(d.workoutId) ? d.workoutId : null })),
    })),
    workouts: full.map((w) => ({ ...w, createdHere: rows.find((r) => r.id === w.id)?.ownerProgramId === p.id })),
  };
}

/** The rutinas' blocks' videos, labelled by the days they sit on («Semana 1 · Día 3 · Metcon»), for the missing-video check. */
const dayBlocks = (ws: ProgramWorkoutInput[], variants: ProgramVariantInput[]) =>
  ws.flatMap((w) => {
    const onDays = variants.flatMap((v) => {
      const labels = dayLabels(v, variants.length > 1);
      return v.days.map((d, i) => (!d.isRestDay && d.workoutKey === w.key ? labels[i]! : null)).filter(Boolean);
    });
    return blockLabels(onDays.join(', ') || w.name, w.blocks);
  });

/** A rutina written in this program and kept out of the catalog follows the program's status and difficulty. */
const followsProgram = (w: Pick<WorkoutRow, 'ownerProgramId' | 'listed'>, programId: string) => w.ownerProgramId === programId && !w.listed;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The variant each day sits on, for the rutina's own variant when it is not said. */
const variantOfKey = (variants: ProgramVariantInput[], key: string): Variant | undefined => variants.find((v) => v.days.some((d) => !d.isRestDay && d.workoutKey === key))?.variant;

/**
 * Write the program's rutinas, variants and days. Each rutina in the request is
 * updated in place (it is one rutina wherever it is used) or, without an id,
 * created as written in this program; a rutina with nothing in it is not
 * created and the days pointing at it stay empty. A day may also link an
 * existing rutina by id without it being in the request (the builder's
 * autosave sends only the rutinas that changed). Variants are matched by
 * value (one row per «Gym» / «Casa»); one missing from the request goes with
 * its days. Days with an id are updated, new ones created, the rest deleted.
 * Rutinas written here that no day links any more are retired (unless listed
 * in the catalog). A published program publishes the revisions of the rutinas
 * written here.
 */
async function syncVariants(db: Database, program: ProgramRow, ws: ProgramWorkoutInput[], variants: ProgramVariantInput[], by: string | null) {
  const existingVariants = (await variantsOf(db, [program.id])).get(program.id) ?? [];
  const existingDays = await db.select().from(programDays).where(eq(programDays.programId, program.id));

  // Variants: one row per value, in the order sent; the rest go with their days.
  const variantIdByValue = new Map<Variant, string>();
  for (let i = 0; i < variants.length; i += 1) {
    const v = variants[i]!;
    const current = existingVariants.find((x) => x.variant === v.variant);
    if (current) {
      if (current.position !== i) await db.update(programVariants).set({ position: i, updatedAt: new Date() }).where(eq(programVariants.id, current.id));
      variantIdByValue.set(v.variant, current.id);
    } else {
      const [row] = await db.insert(programVariants).values({ programId: program.id, variant: v.variant, position: i }).returning({ id: programVariants.id });
      if (!row) throw new Error('No se pudo crear la variante');
      variantIdByValue.set(v.variant, row.id);
    }
  }
  const goneVariantIds = existingVariants.filter((x) => !variantIdByValue.has(x.variant)).map((x) => x.id);

  const allDays = variants.flatMap((v) => v.days);
  const keepDays = new Set(allDays.map((d) => d.id).filter((id): id is string => !!id));
  const goneDays = existingDays.filter((d) => !keepDays.has(d.id) || goneVariantIds.includes(d.variantId));
  if (goneDays.length) {
    const goneIds = goneDays.map((d) => d.id);
    // Their sessions stay in the history, but no longer count for any day of the program.
    await db.update(workoutLogs).set({ programDayRemoved: true }).where(inArray(workoutLogs.programDayId, goneIds));
    await db.delete(programDays).where(inArray(programDays.id, goneIds));
  }
  if (goneVariantIds.length) await db.delete(programVariants).where(inArray(programVariants.id, goneVariantIds));

  const linkedKeys = new Set(allDays.flatMap((d) => (!d.isRestDay && d.workoutKey ? [d.workoutKey] : [])));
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
      // Its own variant, else the one of the days it sits on.
      variant: w.variant ?? current?.variant ?? variantOfKey(variants, w.key) ?? 'gym',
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

  // Days: only the ones that changed are written; new ones are created. Positions run per variant.
  const byId = new Map(existingDays.map((d) => [d.id, d]));
  const writes: Promise<unknown>[] = [];
  let lostLinks = goneDays.some((d) => !!d.workoutId);
  for (const v of variants) {
    const variantId = variantIdByValue.get(v.variant)!;
    for (let i = 0; i < v.days.length; i += 1) {
      const d = v.days[i]!;
      const current = d.id ? byId.get(d.id) : undefined;
      const workoutId = !d.isRestDay && d.workoutKey ? (idByKey.get(d.workoutKey) ?? null) : null;
      const dayValues = { variantId, position: i, week: d.week, isRestDay: d.isRestDay, workoutId };
      if (current) {
        if (current.variantId === variantId && current.position === i && current.week === d.week && current.isRestDay === d.isRestDay && current.workoutId === workoutId) continue;
        if (current.workoutId && current.workoutId !== workoutId) lostLinks = true;
        writes.push(db.update(programDays).set(dayValues).where(eq(programDays.id, current.id)));
      } else writes.push(db.insert(programDays).values({ programId: program.id, ...dayValues }));
    }
  }
  await Promise.all(writes);
  if (lostLinks) await retireOrphanedProgramWorkouts(db, program.id);
}

/**
 * A published program needs every day's rutina published: one written here
 * and kept out of the catalog is published with it; any other must be already.
 */
async function unpublishedDaysMessage(db: Database, programId: string, ws: ProgramWorkoutInput[], variants: ProgramVariantInput[]): Promise<string | null> {
  const ids = ws.map((w) => w.id).filter((id): id is string => !!id);
  const rows = ids.length ? await db.select({ id: workouts.id, name: workouts.name, status: workouts.status, ownerProgramId: workouts.ownerProgramId, listed: workouts.listed }).from(workouts).where(inArray(workouts.id, ids)) : [];
  const bad: string[] = [];
  for (const w of ws) {
    const row = rows.find((r) => r.id === w.id);
    if (!row) continue;
    const listed = w.listed ?? row.listed;
    if (followsProgram({ ownerProgramId: row.ownerProgramId, listed }, programId)) continue;
    if ((w.status ?? row.status) === 'published') continue;
    const onDays = variants.flatMap((v) => {
      const labels = dayLabels(v, variants.length > 1);
      return v.days.map((d, i) => (!d.isRestDay && d.workoutKey === w.key ? labels[i]! : null)).filter(Boolean);
    });
    if (onDays.length) bad.push(`${onDays.join(', ')} usa «${w.name.trim() || row.name}», que no está publicada`);
  }
  return bad.length ? `No se puede publicar: ${bad.join('; ')}. Publícala en Rutinas o escribe otra para ese día.` : null;
}

/** An empty day, or a variant without days, keeps a program from publishing. */
const emptyDayMessage = (variants: ProgramVariantInput[]): string | null => {
  const several = variants.length > 1;
  for (const v of variants) {
    if (!v.days.length) return several ? `No se puede publicar: la variante ${VARIANT_LABEL[v.variant]} no tiene días. Ponle días o quítala.` : 'No se puede publicar un programa sin días.';
  }
  const labels = variants.flatMap((v) => dayLabels(v, several).filter((_, i) => !v.days[i]!.isRestDay && !v.days[i]!.workoutKey));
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
    const variants = await variantsOf(db, ids);
    // The days of each program's first variant.
    const firstIds = ids.map((id) => variants.get(id)?.[0]?.id).filter((x): x is string => !!x);
    const counts = firstIds.length
      ? await db.select({ variantId: programDays.variantId, value: count() }).from(programDays).where(inArray(programDays.variantId, firstIds)).groupBy(programDays.variantId)
      : [];
    const byV = new Map(counts.map((r) => [r.variantId, r.value]));
    const [refs, draftN] = await Promise.all([programRevisionRefs(db, rows.map((p) => p.currentRevisionId)), draftCounts(db, 'program', ids)]);
    const data = rows.map((p) => {
      const vs = variants.get(p.id) ?? [];
      return { ...base(p, (p.currentRevisionId && refs.get(p.currentRevisionId)) || null), variants: vs.map((v) => v.variant), dayCount: (vs[0] && byV.get(vs[0].id)) ?? 0, draftCount: draftN.get(p.id) ?? 0 };
    });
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

/** The variants as sent, each with its days in order (weeks renumbered). */
const normalizeVariants = (variants: ProgramVariantInput[]): ProgramVariantInput[] => variants.map((v) => ({ ...v, days: normalizeDays(v.days) }));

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
    input.variants = normalizeVariants(input.variants);
    const long = longWeekMessage(input.variants);
    if (long) return c.json({ error: long }, 400);
    if (input.status === 'published') {
      const problem = emptyDayMessage(input.variants) ?? (await missingVideosMessage(db, dayBlocks(input.workouts, input.variants)));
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
    await syncVariants(db, row, input.workouts, input.variants, by);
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
    if (input.variants !== undefined) {
      input.variants = normalizeVariants(input.variants);
      const long = longWeekMessage(input.variants);
      if (long) return c.json({ error: long }, 400);
    }
    const status = input.status ?? now.status;
    // Published (now or already): no empty day, no block pointing at a video that is gone, no catalog rutina that isn't published.
    if (status === 'published') {
      let ws: ProgramWorkoutInput[];
      let variants: ProgramVariantInput[];
      if (input.variants !== undefined) {
        ws = input.workouts ?? [];
        variants = input.variants;
      } else {
        const full = await loadFull(db, now);
        ws = full.workouts.map((w) => ({ key: w.id, id: w.id, name: w.name, blocks: w.blocks.map((b) => ({ ...b, groups: [], goals: [] })) }));
        variants = full.variants.map((v) => ({ id: v.id, variant: v.variant, days: v.days.map((d) => ({ id: d.id, week: d.week, isRestDay: d.isRestDay, workoutKey: d.workoutId })) }));
      }
      const problem = emptyDayMessage(variants) ?? (await missingVideosMessage(db, dayBlocks(ws, variants))) ?? (await unpublishedDaysMessage(db, id, ws, variants));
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

    if (input.variants !== undefined) await syncVariants(db, row, input.workouts ?? [], input.variants, by);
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
