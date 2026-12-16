import { createRoute, z } from '@hono/zod-openapi';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { programDays, programVariants, programs, savedBlocks, skillLevels, skills, workoutBlocks, workouts } from '@dmtx/db';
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
import { contentFromText, refreshWorkoutCaches, replaceGroups, workoutsLinking } from '../lib/blocks';
import { syncSavedBlockTags, syncWorkoutMuscles } from '../lib/workout-muscles';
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
    return c.json(detail, 200);
  },
);

/**
 * «Restaurar»: publish a new revision that copies an old one. A block takes
 * back its text, video and goals; a rutina its details and block order (blocks
 * it no longer has are left out); a program its details and days (days it no
 * longer has are recreated); a skill its details and level order and goals.
 */
async function restoreFrom(db: Database, kind: RevisionKind, ownerId: string, revisionId: string, by: string | null): Promise<boolean> {
  const detail = await revisionDetail(db, kind, ownerId, revisionId);
  if (!detail) return false;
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
      if (!b || b.savedBlockId) return false;
      await db.update(workoutBlocks).set({ ...values, name: snap.name }).where(eq(workoutBlocks.id, ownerId));
      await replaceGroups(db, { workoutBlockId: ownerId }, content.groups);
      await refreshWorkoutCaches(db, [b.workoutId]);
      await syncWorkoutMuscles(db, [b.workoutId]);
      const [w] = await db.select({ status: workouts.status }).from(workouts).where(eq(workouts.id, b.workoutId)).limit(1);
      if (w?.status === 'published') await publishWorkout(db, b.workoutId, by);
      return true;
    }
    await db.update(savedBlocks).set({ ...values, name: snap.name ?? undefined }).where(eq(savedBlocks.id, ownerId));
    await replaceGroups(db, { savedBlockId: ownerId }, content.groups);
    await syncSavedBlockTags(db, ownerId);
    await publishSavedBlock(db, ownerId, by);
    const linking = await workoutsLinking(db, [ownerId]);
    await refreshWorkoutCaches(db, linking);
    await syncWorkoutMuscles(db, linking);
    return true;
  }
  if (kind === 'workout') {
    const s = detail.snapshot as WorkoutRevisionSnapshot;
    await db
      .update(workouts)
      .set({
        name: s.name,
        description: s.description,
        difficulty: s.difficulty,
        variant: s.variant,
        thumbnailAssetId: s.thumbnailAssetId,
        posterAssetId: s.posterAssetId,
        thumbnailCrop: s.thumbnailCrop,
        posterCrop: s.posterCrop,
        updatedAt: new Date(),
      })
      .where(eq(workouts.id, ownerId));
    const blocks = await db.select().from(workoutBlocks).where(and(eq(workoutBlocks.workoutId, ownerId), isNull(workoutBlocks.deletedAt)));
    const wanted = s.blocks.filter((b) => blocks.some((x) => x.id === b.workoutBlockId));
    for (const [i, b] of wanted.entries()) await db.update(workoutBlocks).set({ position: i, section: b.section, name: b.name }).where(eq(workoutBlocks.id, b.workoutBlockId));
    await refreshWorkoutCaches(db, [ownerId]);
    await publishWorkout(db, ownerId, by);
    return true;
  }
  if (kind === 'program') {
    const s = detail.snapshot as ProgramRevisionSnapshot;
    await db
      .update(programs)
      .set({
        name: s.name,
        description: s.description,
        difficulty: s.difficulty,
        startAnyDay: s.startAnyDay,
        thumbnailAssetId: s.thumbnailAssetId,
        posterAssetId: s.posterAssetId,
        trailerAssetId: s.trailerAssetId,
        thumbnailCrop: s.thumbnailCrop,
        posterCrop: s.posterCrop,
        updatedAt: new Date(),
      })
      .where(eq(programs.id, ownerId));
    // The variants as the version had them (matched by value: a row per «Gym» / «Casa»), then each one's days.
    const variants = await db.select().from(programVariants).where(eq(programVariants.programId, ownerId));
    const variantIdOf = new Map<string, string>();
    for (const [i, v] of s.variants.entries()) {
      const current = variants.find((x) => x.variant === v.variant);
      if (current) {
        await db.update(programVariants).set({ position: i, updatedAt: new Date() }).where(eq(programVariants.id, current.id));
        variantIdOf.set(v.variant, current.id);
      } else {
        const [row] = await db.insert(programVariants).values({ programId: ownerId, variant: v.variant, position: i }).returning({ id: programVariants.id });
        variantIdOf.set(v.variant, row!.id);
      }
    }
    const goneVariants = variants.filter((x) => !variantIdOf.has(x.variant)).map((x) => x.id);
    if (goneVariants.length) await db.delete(programVariants).where(inArray(programVariants.id, goneVariants));
    const days = await db.select().from(programDays).where(eq(programDays.programId, ownerId));
    const snapDays = s.variants.flatMap((v) => v.days.map((d) => ({ ...d, variantId: variantIdOf.get(v.variant)! })));
    const keep = new Set(snapDays.map((d) => d.dayId));
    const gone = days.filter((d) => !keep.has(d.id)).map((d) => d.id);
    if (gone.length) await db.delete(programDays).where(inArray(programDays.id, gone));
    const liveWorkouts = new Set((await db.select({ id: workouts.id }).from(workouts).where(isNull(workouts.deletedAt))).map((w) => w.id));
    for (const d of snapDays) {
      const values = { variantId: d.variantId, position: d.position, week: d.week, isRestDay: d.isRestDay, workoutId: d.workoutId && liveWorkouts.has(d.workoutId) ? d.workoutId : null };
      if (days.some((x) => x.id === d.dayId)) await db.update(programDays).set(values).where(eq(programDays.id, d.dayId));
      else await db.insert(programDays).values({ id: d.dayId, programId: ownerId, ...values });
    }
    await publishProgram(db, ownerId, by);
    return true;
  }
  const s = detail.snapshot as SkillRevisionSnapshot;
  await db
    .update(skills)
    .set({
      name: s.name,
      description: s.description,
      difficulty: s.difficulty,
      thumbnailAssetId: s.thumbnailAssetId,
      posterAssetId: s.posterAssetId,
      trailerAssetId: s.trailerAssetId,
      thumbnailCrop: s.thumbnailCrop,
      posterCrop: s.posterCrop,
      updatedAt: new Date(),
    })
    .where(eq(skills.id, ownerId));
  const levels = await db.select().from(skillLevels).where(eq(skillLevels.skillId, ownerId));
  for (const l of s.levels) {
    if (!levels.some((x) => x.id === l.levelId)) continue;
    await db.update(skillLevels).set({ position: l.position, name: l.name, unlockGoals: l.unlockGoals }).where(eq(skillLevels.id, l.levelId));
  }
  await publishSkill(db, ownerId, by);
  return true;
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
    const ok = await restoreFrom(db, kind, ownerId, revisionId, c.get('user')?.id ?? null);
    if (!ok) return c.json({ error: 'No se pudo restaurar esta versión.' }, 409);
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
