import { createRoute, z } from '@hono/zod-openapi';
import { and, count, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { skillLevels, skillProgress, skillRevisions, skills, workoutBlocks, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { createSkillSchema, paginated, paginationQuerySchema, skillDraftSchema, skillListItemSchema, skillSchema, slugify, updateSkillSchema } from '@dmtx/schemas';
import type { RevisionRef, SkillGoal, SkillLevelInput } from '@dmtx/schemas';
import { blockLabels, uniqueSlug, writeBlocksAndRefresh } from './workouts';
import { blocksOfWorkouts, missingVideosMessage, serializeWorkoutBlocks } from '../lib/blocks';
import { moveAllToLive, publishSkill, visibleProgress } from '../lib/revisions';
import { createApp } from '../lib/openapi';
import { requireAdmin } from '../middleware/auth';

const errorSchema = z.object({ error: z.string() });
const idParam = z.object({ id: z.uuid() });

type SkillRow = typeof skills.$inferSelect;
type LevelRow = typeof skillLevels.$inferSelect;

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
    draft: s.draft ?? null,
    draftUpdatedAt: s.draftUpdatedAt?.toISOString() ?? null,
  };
}

/** A level's unlock goals: the goals of every block of its rutina (its own, or its saved block's), each with its block. */
export async function levelGoals(db: Database, workoutId: string): Promise<SkillGoal[]> {
  const blocks = (await blocksOfWorkouts(db, [workoutId])).get(workoutId) ?? [];
  const full = await serializeWorkoutBlocks(db, blocks);
  return full.flatMap((b) => b.goals.map((g) => ({ ...g, workoutBlockId: b.id })));
}

async function serializeLevels(db: Database, levels: LevelRow[]) {
  const blocks = await blocksOfWorkouts(db, levels.map((l) => l.workoutId));
  const out = [];
  for (const l of levels) {
    out.push({
      id: l.id,
      position: l.position,
      name: l.name,
      description: l.description,
      workoutId: l.workoutId,
      unlockGoals: l.unlockGoals ?? [],
      thumbnailAssetId: l.thumbnailAssetId,
      blocks: await serializeWorkoutBlocks(db, blocks.get(l.workoutId) ?? []),
    });
  }
  return out;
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
  const [refs, members] = await Promise.all([skillRevisionRefs(db, [s.currentRevisionId]), memberCounts(db, s)]);
  return { ...base(s, (s.currentRevisionId && refs.get(s.currentRevisionId)) || null), ...members, levels: await serializeLevels(db, levels) };
}

/**
 * Write the skill's levels: each level owns a rutina (a workout row hidden
 * from the catalog) made of the blocks the admin wrote. Levels with an id are
 * updated in place, new ones created, the rest deleted with their rutina. The
 * level's unlock goals are read back from its blocks' goals.
 */
async function syncLevels(db: Database, skill: SkillRow, levels: SkillLevelInput[], by: string | null) {
  const existing = await db.select().from(skillLevels).where(eq(skillLevels.skillId, skill.id));
  const keep = new Set(levels.map((l) => l.id).filter((id): id is string => !!id));
  const gone = existing.filter((l) => !keep.has(l.id));
  if (gone.length) {
    await db.delete(skillLevels).where(inArray(skillLevels.id, gone.map((l) => l.id)));
    await db.update(workouts).set({ deletedAt: new Date() }).where(inArray(workouts.id, gone.map((l) => l.workoutId)));
  }
  const byId = new Map(existing.map((l) => [l.id, l]));
  for (let i = 0; i < levels.length; i += 1) {
    const l = levels[i]!;
    const workoutValues = {
      name: `${skill.name} · ${l.name}`,
      description: l.description ?? null,
      difficulty: skill.difficulty ?? 'beginner',
      status: skill.status,
      thumbnailAssetId: l.thumbnailAssetId ?? null,
      ownerSkillId: skill.id,
      // Reached through the skill only, never as a rutina of the catalog.
      listed: false,
    };
    const current = l.id ? byId.get(l.id) : undefined;
    let workoutId: string;
    if (current) {
      workoutId = current.workoutId;
      await db.update(workouts).set({ ...workoutValues, updatedAt: new Date() }).where(eq(workouts.id, workoutId));
    } else {
      const [w] = await db
        .insert(workouts)
        .values({ ...workoutValues, slug: await uniqueSlug(db, slugify(`${skill.name} ${l.name}`)) })
        .returning({ id: workouts.id });
      if (!w) throw new Error('No se pudo crear la rutina del nivel');
      workoutId = w.id;
    }
    await writeBlocksAndRefresh(db, workoutId, l.blocks, undefined, skill.status, by);
    const unlockGoals = await levelGoals(db, workoutId);
    const levelValues = { position: i, name: l.name, description: l.description ?? null, unlockGoals, thumbnailAssetId: l.thumbnailAssetId ?? null };
    if (current) await db.update(skillLevels).set(levelValues).where(eq(skillLevels.id, current.id));
    else await db.insert(skillLevels).values({ skillId: skill.id, workoutId, ...levelValues });
  }
}

/** Saving refuses a level without goals unless it is the last (there they are optional). */
const goallessMessage = async (db: Database, skillId: string): Promise<string | null> => {
  const levels = await db.select({ name: skillLevels.name, unlockGoals: skillLevels.unlockGoals }).from(skillLevels).where(eq(skillLevels.skillId, skillId)).orderBy(skillLevels.position);
  const bad = levels.slice(0, -1).filter((l) => !(l.unlockGoals ?? []).length);
  return bad.length ? `No se puede publicar: ${bad.map((l) => `«${l.name}»`).join(', ')} no tiene objetivo. Cada nivel menos el último necesita uno para abrir el siguiente.` : null;
};

export const skillsRoute = createApp();
skillsRoute.use('*', requireAdmin);

skillsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/',
    tags: ['skills'],
    request: { query: paginationQuerySchema },
    responses: {
      200: { description: 'Lista de skills', content: { 'application/json': { schema: paginated(skillListItemSchema) } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { page, pageSize, search } = c.req.valid('query');
    const where = and(isNull(skills.deletedAt), search ? ilike(skills.name, `%${search}%`) : undefined);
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
    if (input.status === 'published') {
      const missing = await missingVideosMessage(db, input.levels.flatMap((l) => blockLabels(l.name, l.blocks)));
      if (missing) return c.json({ error: missing }, 400);
    }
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
    if (row.status === 'published') {
      const goalless = await goallessMessage(db, row.id);
      if (goalless) {
        await db.update(skills).set({ status: 'draft' }).where(eq(skills.id, row.id));
        return c.json({ error: goalless }, 400);
      }
      await publishSkill(db, row.id, by);
    }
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
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const input = c.req.valid('json');
    const [now] = await db.select().from(skills).where(and(eq(skills.id, id), isNull(skills.deletedAt))).limit(1);
    if (!now) return c.json({ error: 'No encontrado' }, 404);
    const status = input.status ?? now.status;
    if (status === 'published') {
      const blocks = input.levels
        ? input.levels.flatMap((l) => blockLabels(l.name, l.blocks))
        : await (async () => {
            const levels = await db.select().from(skillLevels).where(eq(skillLevels.skillId, id));
            const rows = await db.select().from(workoutBlocks).where(and(inArray(workoutBlocks.workoutId, levels.map((l) => l.workoutId)), isNull(workoutBlocks.deletedAt)));
            return rows.map((b) => ({ label: `${levels.find((l) => l.workoutId === b.workoutId)?.name ?? 'Nivel'} · ${b.name ?? 'bloque'}`, videoAssetId: b.savedBlockId ? null : b.videoAssetId }));
          })();
      const missing = await missingVideosMessage(db, blocks);
      if (missing) return c.json({ error: missing }, 400);
    }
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
    // Saving: what is saved is the latest, the builder's draft is spent.
    set.draft = null;
    set.draftUpdatedAt = null;

    const [row] = await db.update(skills).set(set).where(eq(skills.id, id)).returning();
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    const by = c.get('user')?.id ?? null;

    if (input.levels !== undefined) await syncLevels(db, row, input.levels, by);
    else {
      // Name, status or difficulty changed: the levels' rutinas follow the skill.
      const own = await db
        .update(workouts)
        .set({ status: row.status, difficulty: row.difficulty ?? 'beginner' })
        .where(and(eq(workouts.ownerSkillId, row.id), isNull(workouts.deletedAt)))
        .returning({ id: workouts.id });
      if (row.status === 'published') for (const w of own) await writeBlocksAndRefresh(db, w.id, undefined, undefined, 'published', by);
    }
    if (row.status === 'published') {
      const goalless = await goallessMessage(db, row.id);
      if (goalless) {
        await db.update(skills).set({ status: now.status === 'published' ? 'published' : 'draft' }).where(eq(skills.id, row.id));
        return c.json({ error: goalless }, 400);
      }
      await publishSkill(db, row.id, by);
      if (input.moveMembers) await moveAllToLive(db, 'skill', row.id);
    }
    const [fresh] = await db.select().from(skills).where(eq(skills.id, id)).limit(1);
    return c.json(await loadFull(db, fresh ?? row), 200);
  },
);

// The builder's autosave: the whole skill as the admin left it, kept aside until «Guardar».
skillsRoute.openapi(
  createRoute({
    method: 'put',
    path: '/{id}/draft',
    tags: ['skills'],
    request: { params: idParam, body: { content: { 'application/json': { schema: skillDraftSchema } } } },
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
      .update(skills)
      .set({ draft, draftUpdatedAt: now })
      .where(and(eq(skills.id, id), isNull(skills.deletedAt)))
      .returning({ id: skills.id });
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.json({ draftUpdatedAt: now.toISOString() }, 200);
  },
);

skillsRoute.openapi(
  createRoute({
    method: 'delete',
    path: '/{id}/draft',
    tags: ['skills'],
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
      .update(skills)
      .set({ draft: null, draftUpdatedAt: null })
      .where(and(eq(skills.id, id), isNull(skills.deletedAt)))
      .returning({ id: skills.id });
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.body(null, 204);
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
    await db.update(workouts).set({ deletedAt: new Date() }).where(eq(workouts.ownerSkillId, id));
    return c.body(null, 204);
  },
);
