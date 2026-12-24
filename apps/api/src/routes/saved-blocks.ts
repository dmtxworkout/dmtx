import { createRoute, z } from '@hono/zod-openapi';
import { and, count, desc, eq, ilike, isNull } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { savedBlocks } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import {
  createSavedBlockSchema,
  paginated,
  paginationQuerySchema,
  savedBlockListItemSchema,
  savedBlockSchema,
  updateSavedBlockSchema,
} from '@dmtx/schemas';
import { createApp } from '../lib/openapi';
import { contentValues, missingVideosMessage, refreshWorkoutCaches, replaceGroups, savedBlockUsage, serializeSavedBlocks, workoutsLinking } from '../lib/blocks';
import { onlyGoalMessage, refreshLevelGoals } from '../lib/levels';
import { publishSavedBlock } from '../lib/revisions';
import { syncSavedBlockTags, syncWorkoutMuscles } from '../lib/workout-muscles';
import { requireAdmin } from '../middleware/auth';

const errorSchema = z.object({ error: z.string() });
const idParam = z.object({ id: z.uuid() });

/**
 * Saved blocks («Bloques guardados»): blocks shared by many rutinas through a
 * link. Saving one rewrites its own groups only and publishes a revision of
 * the saved block; the rutinas linking it see the change at once (their
 * caches and muscles are refreshed in the background).
 */
export const savedBlocksRoute = createApp();
savedBlocksRoute.use('*', requireAdmin);

async function one(db: Database, id: string) {
  const [row] = await db.select().from(savedBlocks).where(and(eq(savedBlocks.id, id), isNull(savedBlocks.deletedAt))).limit(1);
  return row ?? null;
}

savedBlocksRoute.openapi(
  createRoute({
    method: 'get',
    path: '/',
    tags: ['saved-blocks'],
    request: { query: paginationQuerySchema },
    responses: {
      200: { description: 'Bloques guardados', content: { 'application/json': { schema: paginated(savedBlockListItemSchema) } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { page, pageSize, search } = c.req.valid('query');
    const where = and(isNull(savedBlocks.deletedAt), search ? ilike(savedBlocks.name, `%${search}%`) : undefined);
    const [rows, [totals]] = await Promise.all([
      db.select().from(savedBlocks).where(where).orderBy(desc(savedBlocks.updatedAt)).limit(pageSize).offset((page - 1) * pageSize),
      db.select({ value: count() }).from(savedBlocks).where(where),
    ]);
    const data = (await serializeSavedBlocks(db, rows, false)).map(({ groups: _groups, ...rest }) => rest);
    return c.json({ data, total: totals?.value ?? 0, page, pageSize }, 200);
  },
);

savedBlocksRoute.openapi(
  createRoute({
    method: 'get',
    path: '/{id}',
    tags: ['saved-blocks'],
    request: { params: idParam },
    responses: {
      200: { description: 'Bloque guardado', content: { 'application/json': { schema: savedBlockSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const row = await one(db, c.req.valid('param').id);
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.json((await serializeSavedBlocks(db, [row], true))[0]!, 200);
  },
);

savedBlocksRoute.openapi(
  createRoute({
    method: 'post',
    path: '/',
    tags: ['saved-blocks'],
    request: { body: { content: { 'application/json': { schema: createSavedBlockSchema } } } },
    responses: {
      201: { description: 'Creado', content: { 'application/json': { schema: savedBlockSchema } } },
      400: { description: 'Video ausente', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const input = c.req.valid('json');
    const missing = await missingVideosMessage(db, [{ label: input.name, videoAssetId: input.videoAssetId }]);
    if (missing) return c.json({ error: missing }, 400);
    const content = await contentValues(db, input);
    const [row] = await db
      .insert(savedBlocks)
      .values({
        name: input.name,
        sourceText: content.sourceText,
        videoAssetId: content.videoAssetId,
        goals: content.goals,
        format: content.format,
        durationSeconds: content.durationSeconds,
        hasVideo: content.hasVideo,
        isGuided: content.isGuided,
      })
      .returning();
    if (!row) throw new Error('No se pudo crear el bloque guardado');
    await replaceGroups(db, { savedBlockId: row.id }, content.groups);
    await syncSavedBlockTags(db, row.id);
    await publishSavedBlock(db, row.id, c.get('user')?.id ?? null);
    const fresh = await one(db, row.id);
    return c.json((await serializeSavedBlocks(db, [fresh ?? row], true))[0]!, 201);
  },
);

savedBlocksRoute.openapi(
  createRoute({
    method: 'patch',
    path: '/{id}',
    tags: ['saved-blocks'],
    request: { params: idParam, body: { content: { 'application/json': { schema: updateSavedBlockSchema } } } },
    responses: {
      200: { description: 'Actualizado', content: { 'application/json': { schema: savedBlockSchema } } },
      400: { description: 'Video ausente, o el único objetivo de un nivel', content: { 'application/json': { schema: errorSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const input = c.req.valid('json');
    const now = await one(db, id);
    if (!now) return c.json({ error: 'No encontrado' }, 404);
    const linking = await workoutsLinking(db, [id]);
    const set: PgUpdateSetSource<typeof savedBlocks> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name;
    // Content travels whole: the text, its groups, the goals and the video (the editor always sends them together).
    const hasContent = input.groups !== undefined || input.sourceText !== undefined || input.videoAssetId !== undefined || input.goals !== undefined;
    if (hasContent) {
      const videoAssetId = input.videoAssetId !== undefined ? input.videoAssetId : now.videoAssetId;
      const missing = await missingVideosMessage(db, [{ label: input.name ?? now.name, videoAssetId }]);
      if (missing) return c.json({ error: missing }, 400);
      const content = await contentValues(db, {
        sourceText: input.sourceText !== undefined ? input.sourceText : now.sourceText,
        format: input.format !== undefined ? input.format : now.format,
        groups: input.groups ?? [],
        videoAssetId,
        goals: input.goals ?? now.goals,
      });
      if (now.goals.length && !content.goals.length) {
        const goalless = await onlyGoalMessage(db, linking, (b) => b.savedBlockId === id);
        if (goalless) return c.json({ error: `No se puede guardar. ${goalless}` }, 400);
      }
      set.sourceText = content.sourceText;
      set.videoAssetId = content.videoAssetId;
      set.goals = content.goals;
      set.format = content.format;
      set.durationSeconds = content.durationSeconds;
      set.hasVideo = content.hasVideo;
      set.isGuided = content.isGuided;
      if (input.groups !== undefined) await replaceGroups(db, { savedBlockId: id }, content.groups);
    }
    await db.update(savedBlocks).set(set).where(eq(savedBlocks.id, id));
    if (input.groups !== undefined) await syncSavedBlockTags(db, id);
    await publishSavedBlock(db, id, c.get('user')?.id ?? null);
    // The skill levels it counts for ask for its goals as they are now.
    if (hasContent) await refreshLevelGoals(db, linking);
    // One write here; the rutinas linking it read the groups through the link. Only their caches and muscles
    // (a small fan-out) are brought up to date, after answering.
    if (linking.length) {
      c.executionCtx.waitUntil(
        (async () => {
          await refreshWorkoutCaches(db, linking);
          // Each rutina counts the block by its own section there (only its main blocks work muscles).
          if (input.groups !== undefined) await syncWorkoutMuscles(db, linking);
        })(),
      );
    }
    const fresh = await one(db, id);
    return c.json((await serializeSavedBlocks(db, [fresh ?? now], true))[0]!, 200);
  },
);

savedBlocksRoute.openapi(
  createRoute({
    method: 'delete',
    path: '/{id}',
    tags: ['saved-blocks'],
    request: { params: idParam },
    responses: {
      204: { description: 'Eliminado' },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
      409: { description: 'En uso', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    // The rutinas still there: one deleted no longer holds it.
    const uses = (await savedBlockUsage(db, [id])).get(id)!.workouts.length;
    if (uses > 0) {
      return c.json({ error: `No se puede eliminar: ${uses} rutina${uses === 1 ? ' lo usa' : 's lo usan'}. Desvincúlalo ahí primero.` }, 409);
    }
    const [row] = await db
      .update(savedBlocks)
      .set({ deletedAt: new Date() })
      .where(and(eq(savedBlocks.id, id), isNull(savedBlocks.deletedAt)))
      .returning({ id: savedBlocks.id });
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.body(null, 204);
  },
);
