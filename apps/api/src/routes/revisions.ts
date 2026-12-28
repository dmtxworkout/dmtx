import { createRoute, z } from '@hono/zod-openapi';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { programDays, savedBlocks, skillLevels, skills, workoutBlocks, workoutVariants, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import {
  deleteRevisionSchema,
  movePreviewSchema,
  moveResultSchema,
  revisionDetailSchema,
  revisionKindSchema,
  revisionListSchema,
} from '@dmtx/schemas';
import type { BlockRevisionSnapshot, ProgramRevisionSnapshot, RevisionKind, SkillRevisionSnapshot, WorkoutRevisionSnapshot } from '@dmtx/schemas';
import { createApp } from '../lib/openapi';
import { deleteRevision, listRevisions, moveMembers, movePreview, publishProgram, publishSavedBlock, publishSkill, publishWorkout, restoreRevision, revisionDetail } from '../lib/revisions';
import { onlyGoalMessage, refreshLevelGoals, withOutsideGoals } from '../lib/levels';
import { rutinasOfRevision } from '../lib/held-rutinas';
import { contentFromText, refreshWorkoutCaches, replaceGroups, workoutsLinking } from '../lib/blocks';
import { syncSavedBlockTags, syncWorkoutMuscles } from '../lib/workout-muscles';
import { syncVariantTags } from '../lib/variants';
import { requireAdmin } from '../middleware/auth';

const errorSchema = z.object({ error: z.string() });
const ownerParam = z.object({ kind: revisionKindSchema, ownerId: z.uuid() });
const revParam = ownerParam.extend({ revisionId: z.uuid() });

/**
 * The version history of a block, saved block, rutina, program or skill:
 * `/api/revisions/:kind/:ownerId`. «Ver», «Restaurar», «Eliminar» (30-day
 * trash), «Recuperar», and moving the members of a revision to the live one.
 */
export const revisionsRoute = createApp();
revisionsRoute.use('*', requireAdmin);

revisionsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/{kind}/{ownerId}',
    tags: ['revisions'],
    request: { params: ownerParam },
    responses: {
      200: { description: 'Historial de versiones', content: { 'application/json': { schema: revisionListSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const { kind, ownerId } = c.req.valid('param');
    const list = await listRevisions(c.get('db'), kind, ownerId);
    if (!list) return c.json({ error: 'No encontrado' }, 404);
    return c.json(list, 200);
  },
);

revisionsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/{kind}/{ownerId}/{revisionId}',
    tags: ['revisions'],
    request: { params: revParam },
    responses: {
      200: { description: 'Una versión, como era', content: { 'application/json': { schema: revisionDetailSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const { kind, ownerId, revisionId } = c.req.valid('param');
    const detail = await revisionDetail(c.get('db'), kind, ownerId, revisionId);
    if (!detail) return c.json({ error: 'No encontrado' }, 404);
    return c.json({ ...detail, ...(await rutinasOfRevision(c.get('db'), ownerId, detail)) }, 200);
  },
);

const NOT_RESTORED = 'No se pudo restaurar esta versión.';

/**
 * «Restaurar»: publish a new revision that copies an old one. A block takes
 * back its text, video and goals; a rutina its details and its variants' tags
 * and block order (variants and blocks it no longer has are left out); a
 * program its days (days it no longer has are recreated); a skill its details
 * and level order and goals. Null when done, else why not.
 */
async function restoreFrom(db: Database, kind: RevisionKind, ownerId: string, revisionId: string, by: string | null): Promise<string | null> {
  const detail = await revisionDetail(db, kind, ownerId, revisionId);
  if (!detail) return NOT_RESTORED;
  if (kind === 'block' || kind === 'saved_block') {
    // The old text becomes the content again: parsed against today's catalog, its groups rewritten.
    const snap = detail.snapshot as BlockRevisionSnapshot;
    const content = await contentFromText(db, snap.sourceText ?? '', snap.videoAssetId);
    const values = {
      sourceText: snap.sourceText,
      videoAssetId: content.videoAssetId,
      goals: content.goals,
      format: content.format,
      durationSeconds: content.durationSeconds,
      hasVideo: content.hasVideo,
      isGuided: content.isGuided,
      updatedAt: new Date(),
    };
    if (kind === 'block') {
      const [b] = await db.select().from(workoutBlocks).where(eq(workoutBlocks.id, ownerId)).limit(1);
      if (!b || b.savedBlockId) return NOT_RESTORED;
      if (b.goals.length && !content.goals.length) {
        const goalless = await onlyGoalMessage(db, [b.workoutId], (x) => x.id === ownerId);
        if (goalless) return `${NOT_RESTORED} ${goalless}`;
      }
      await db.update(workoutBlocks).set({ ...values, name: snap.name }).where(eq(workoutBlocks.id, ownerId));
      await replaceGroups(db, { workoutBlockId: ownerId }, content.groups);
      await refreshWorkoutCaches(db, [b.workoutId]);
      await syncWorkoutMuscles(db, [b.workoutId]);
      await refreshLevelGoals(db, [b.workoutId]);
      const [w] = await db.select({ status: workouts.status, ownerSkillId: workouts.ownerSkillId, listed: workouts.listed }).from(workouts).where(eq(workouts.id, b.workoutId)).limit(1);
      if (w?.status === 'published') await publishWorkout(db, b.workoutId, by);
      // In a rutina written in a skill it is an edit of the skill: its goals are a new version of it.
      if (w?.ownerSkillId && !w.listed) {
        const [sk] = await db.select({ status: skills.status }).from(skills).where(eq(skills.id, w.ownerSkillId)).limit(1);
        if (sk?.status === 'published') await publishSkill(db, w.ownerSkillId, by);
      }
      return null;
    }
    const linking = await workoutsLinking(db, [ownerId]);
    if (!content.goals.length) {
      const goalless = await onlyGoalMessage(db, linking, (x) => x.savedBlockId === ownerId);
      if (goalless) return `${NOT_RESTORED} ${goalless}`;
    }
    await db.update(savedBlocks).set({ ...values, name: snap.name ?? undefined }).where(eq(savedBlocks.id, ownerId));
    await replaceGroups(db, { savedBlockId: ownerId }, content.groups);
    await syncSavedBlockTags(db, ownerId);
    await publishSavedBlock(db, ownerId, by);
    await refreshWorkoutCaches(db, linking);
    await syncWorkoutMuscles(db, linking);
    await refreshLevelGoals(db, linking);
    return null;
  }
  if (kind === 'workout') {
    const s = detail.snapshot as WorkoutRevisionSnapshot;
    // A version from before it had a cover keeps the one it has now: what is published always has one.
    const own = s.thumbnailAssetId ? { thumbnailAssetId: s.thumbnailAssetId, thumbnailCrop: s.thumbnailCrop } : {};
    await db
      .update(workouts)
      .set({
        name: s.name,
        description: s.description,
        difficulty: s.difficulty,
        ...own,
        posterAssetId: s.posterAssetId,
        posterCrop: s.posterCrop,
        updatedAt: new Date(),
      })
      .where(eq(workouts.id, ownerId));
    const variants = await db.select().from(workoutVariants).where(and(eq(workoutVariants.workoutId, ownerId), isNull(workoutVariants.deletedAt)));
    const blocks = await db.select().from(workoutBlocks).where(and(eq(workoutBlocks.workoutId, ownerId), isNull(workoutBlocks.deletedAt)));
    const kept = s.variants.filter((v) => variants.some((x) => x.id === v.workoutVariantId));
    for (const [i, v] of kept.entries()) {
      await db.update(workoutVariants).set({ position: i, updatedAt: new Date() }).where(eq(workoutVariants.id, v.workoutVariantId));
      await syncVariantTags(db, v.workoutVariantId, v.variantIds);
      const wanted = v.blocks.filter((b) => blocks.some((x) => x.id === b.workoutBlockId && x.variantId === v.workoutVariantId));
      for (const [j, b] of wanted.entries()) await db.update(workoutBlocks).set({ position: j, section: b.section, name: b.name }).where(eq(workoutBlocks.id, b.workoutBlockId));
    }
    await refreshWorkoutCaches(db, [ownerId]);
    await publishWorkout(db, ownerId, by);
    return null;
  }
  if (kind === 'program') {
    // The structure as the version had it: its days (kept by id) with their rutinas; the details are live and stay.
    const s = detail.snapshot as ProgramRevisionSnapshot;
    const days = await db.select().from(programDays).where(eq(programDays.programId, ownerId));
    const keep = new Set(s.days.map((d) => d.dayId));
    const gone = days.filter((d) => !keep.has(d.id)).map((d) => d.id);
    if (gone.length) await db.delete(programDays).where(inArray(programDays.id, gone));
    const liveWorkouts = new Set((await db.select({ id: workouts.id }).from(workouts).where(isNull(workouts.deletedAt))).map((w) => w.id));
    for (const d of s.days) {
      const values = { position: d.position, week: d.week, isRestDay: d.isRestDay, workoutId: d.workoutId && liveWorkouts.has(d.workoutId) ? d.workoutId : null };
      if (days.some((x) => x.id === d.dayId)) await db.update(programDays).set(values).where(eq(programDays.id, d.dayId));
      else await db.insert(programDays).values({ id: d.dayId, programId: ownerId, ...values });
    }
    await publishProgram(db, ownerId, by);
    return null;
  }
  const s = detail.snapshot as SkillRevisionSnapshot;
  const own = s.thumbnailAssetId ? { thumbnailAssetId: s.thumbnailAssetId, thumbnailCrop: s.thumbnailCrop } : {};
  await db
    .update(skills)
    .set({
      name: s.name,
      description: s.description,
      difficulty: s.difficulty,
      ...own,
      posterAssetId: s.posterAssetId,
      trailerAssetId: s.trailerAssetId,
      posterCrop: s.posterCrop,
      updatedAt: new Date(),
    })
    .where(eq(skills.id, ownerId));
  const levels = await db.select().from(skillLevels).where(eq(skillLevels.skillId, ownerId));
  // A level goes back to the rutina it had, with its goals, while that rutina still exists.
  const live = new Set((await db.select({ id: workouts.id }).from(workouts).where(and(inArray(workouts.id, s.levels.map((l) => l.workoutId)), isNull(workouts.deletedAt)))).map((w) => w.id));
  for (const l of await withOutsideGoals(db, ownerId, s.levels)) {
    if (!levels.some((x) => x.id === l.levelId)) continue;
    await db
      .update(skillLevels)
      .set({ position: l.position, name: l.name, ...(live.has(l.workoutId) ? { workoutId: l.workoutId, unlockGoals: l.unlockGoals } : {}) })
      .where(eq(skillLevels.id, l.levelId));
  }
  await publishSkill(db, ownerId, by);
  return null;
}

revisionsRoute.openapi(
  createRoute({
    method: 'post',
    path: '/{kind}/{ownerId}/{revisionId}/restore',
    tags: ['revisions'],
    request: { params: revParam },
    responses: {
      200: { description: 'Versión nueva publicada a partir de esta', content: { 'application/json': { schema: revisionListSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
      409: { description: 'No se pudo restaurar', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { kind, ownerId, revisionId } = c.req.valid('param');
    const problem = await restoreFrom(db, kind, ownerId, revisionId, c.get('user')?.id ?? null);
    if (problem) return c.json({ error: problem }, 409);
    return c.json((await listRevisions(db, kind, ownerId))!, 200);
  },
);

// Members on an older revision → the live one (all of them), with a preview first.
revisionsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/{kind}/{ownerId}/{revisionId}/move-preview',
    tags: ['revisions'],
    request: { params: revParam },
    responses: {
      200: { description: 'Qué pasaría al pasarlos a la versión en vivo', content: { 'application/json': { schema: movePreviewSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const { kind, ownerId, revisionId } = c.req.valid('param');
    if (kind !== 'program' && kind !== 'skill') return c.json({ error: 'No encontrado' }, 404);
    const preview = await movePreview(c.get('db'), kind, ownerId, revisionId);
    if (!preview) return c.json({ error: 'No encontrado' }, 404);
    return c.json(preview, 200);
  },
);

revisionsRoute.openapi(
  createRoute({
    method: 'post',
    path: '/{kind}/{ownerId}/{revisionId}/move',
    tags: ['revisions'],
    request: { params: revParam },
    responses: {
      200: { description: 'Miembros pasados a la versión en vivo', content: { 'application/json': { schema: moveResultSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const { kind, ownerId, revisionId } = c.req.valid('param');
    if (kind !== 'program' && kind !== 'skill') return c.json({ error: 'No encontrado' }, 404);
    const result = await moveMembers(c.get('db'), kind, ownerId, revisionId);
    if (!result) return c.json({ error: 'No encontrado' }, 404);
    return c.json(result, 200);
  },
);

revisionsRoute.openapi(
  createRoute({
    method: 'delete',
    path: '/{kind}/{ownerId}/{revisionId}',
    tags: ['revisions'],
    request: { params: revParam, body: { content: { 'application/json': { schema: deleteRevisionSchema } } } },
    responses: {
      200: { description: 'En la papelera', content: { 'application/json': { schema: revisionListSchema } } },
      400: { description: 'Confirmación incorrecta', content: { 'application/json': { schema: errorSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
      409: { description: 'Es la versión en vivo', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { kind, ownerId, revisionId } = c.req.valid('param');
    const r = await deleteRevision(db, kind, ownerId, revisionId, c.req.valid('json'));
    if ('error' in r) return c.json({ error: r.error }, r.status);
    return c.json((await listRevisions(db, kind, ownerId))!, 200);
  },
);

revisionsRoute.openapi(
  createRoute({
    method: 'post',
    path: '/{kind}/{ownerId}/{revisionId}/recover',
    tags: ['revisions'],
    request: { params: revParam },
    responses: {
      200: { description: 'Recuperada', content: { 'application/json': { schema: revisionListSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { kind, ownerId, revisionId } = c.req.valid('param');
    if (!(await restoreRevision(db, kind, ownerId, revisionId))) return c.json({ error: 'No encontrado' }, 404);
    return c.json((await listRevisions(db, kind, ownerId))!, 200);
  },
);
