import { createRoute, z } from '@hono/zod-openapi';
import { and, count, desc, eq, ilike, inArray, isNotNull, isNull } from 'drizzle-orm';
import { reusableBlocks, skills, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import {
  createReusableBlockSchema,
  paginated,
  paginationQuerySchema,
  reusableBlockSchema,
  updateReusableBlockSchema,
} from '@dmtx/schemas';
import { createApp } from '../lib/openapi';
import { requireAdmin } from '../middleware/auth';

const errorSchema = z.object({ error: z.string() });
const idParam = z.object({ id: z.uuid() });

type Row = typeof reusableBlocks.$inferSelect;
const serialize = (r: Row) => ({
  id: r.id,
  name: r.name,
  text: r.text,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

/** A text as the lines that matter: no blank lines, no indentation, no case (a pasted fragment is indented to its place). */
const linesOf = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim().replace(/\s+/g, ' ').toLowerCase())
    .filter(Boolean);
/** Whether `hay` holds `needle`'s lines one after another. */
const holds = (hay: string[], needle: string[]) => {
  if (!needle.length || needle.length > hay.length) return false;
  for (let i = 0; i + needle.length <= hay.length; i += 1) if (needle.every((l, k) => hay[i + k] === l)) return true;
  return false;
};

/**
 * Where each fragment is used: the rutinas (a version counts for its rutina) and the skills (by a level) whose
 * written text still holds the fragment's lines as they are.
 */
async function fragmentUsage(db: Database, rows: Row[]) {
  const out = new Map<string, { workouts: { id: string; name: string }[]; skills: { id: string; name: string }[] }>();
  if (!rows.length) return out;
  const texts = await db
    .select({ id: workouts.id, name: workouts.name, sourceText: workouts.sourceText, ownerSkillId: workouts.ownerSkillId, variantOfId: workouts.variantOfId })
    .from(workouts)
    .where(and(isNull(workouts.deletedAt), isNotNull(workouts.sourceText)));
  const ownerIds = [...new Set(texts.map((t) => t.ownerSkillId).filter((x): x is string => !!x))];
  const skillNames = new Map(
    ownerIds.length ? (await db.select({ id: skills.id, name: skills.name }).from(skills).where(inArray(skills.id, ownerIds))).map((s) => [s.id, s.name]) : [],
  );
  const nameOf = new Map(texts.map((t) => [t.id, t.name]));
  const parsed = texts.map((t) => ({ ...t, lines: linesOf(t.sourceText ?? '') }));
  for (const r of rows) {
    const needle = linesOf(r.text);
    const ws = new Map<string, string>();
    const sk = new Map<string, string>();
    for (const t of parsed) {
      if (!holds(t.lines, needle)) continue;
      if (t.ownerSkillId) sk.set(t.ownerSkillId, skillNames.get(t.ownerSkillId) ?? 'Skill');
      else {
        const id = t.variantOfId ?? t.id;
        ws.set(id, nameOf.get(id) ?? t.name);
      }
    }
    out.set(r.id, {
      workouts: [...ws].map(([id, name]) => ({ id, name })),
      skills: [...sk].map(([id, name]) => ({ id, name })),
    });
  }
  return out;
}

export const reusableBlocksRoute = createApp();
reusableBlocksRoute.use('*', requireAdmin);

reusableBlocksRoute.openapi(
  createRoute({
    method: 'get',
    path: '/',
    tags: ['reusable-blocks'],
    request: { query: paginationQuerySchema },
    responses: {
      200: {
        description: 'Bloques reutilizables',
        content: { 'application/json': { schema: paginated(reusableBlockSchema) } },
      },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { page, pageSize, search } = c.req.valid('query');
    const where = and(search ? ilike(reusableBlocks.name, `%${search}%`) : undefined);
    const [rows, [totals]] = await Promise.all([
      db
        .select()
        .from(reusableBlocks)
        .where(where)
        .orderBy(desc(reusableBlocks.updatedAt))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      db.select({ value: count() }).from(reusableBlocks).where(where),
    ]);
    const usage = await fragmentUsage(db, rows);
    return c.json({ data: rows.map((r) => ({ ...serialize(r), usedIn: usage.get(r.id) })), total: totals?.value ?? 0, page, pageSize }, 200);
  },
);

reusableBlocksRoute.openapi(
  createRoute({
    method: 'post',
    path: '/',
    tags: ['reusable-blocks'],
    request: { body: { content: { 'application/json': { schema: createReusableBlockSchema } } } },
    responses: {
      201: { description: 'Bloque creado', content: { 'application/json': { schema: reusableBlockSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const input = c.req.valid('json');
    const [row] = await db.insert(reusableBlocks).values(input).returning();
    if (!row) throw new Error('No se pudo crear el bloque');
    return c.json(serialize(row), 201);
  },
);

reusableBlocksRoute.openapi(
  createRoute({
    method: 'get',
    path: '/{id}',
    tags: ['reusable-blocks'],
    request: { params: idParam },
    responses: {
      200: { description: 'Bloque', content: { 'application/json': { schema: reusableBlockSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const [row] = await db.select().from(reusableBlocks).where(eq(reusableBlocks.id, id));
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.json(serialize(row), 200);
  },
);

reusableBlocksRoute.openapi(
  createRoute({
    method: 'patch',
    path: '/{id}',
    tags: ['reusable-blocks'],
    request: {
      params: idParam,
      body: { content: { 'application/json': { schema: updateReusableBlockSchema } } },
    },
    responses: {
      200: { description: 'Bloque actualizado', content: { 'application/json': { schema: reusableBlockSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const input = c.req.valid('json');
    const [row] = await db
      .update(reusableBlocks)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.text !== undefined ? { text: input.text } : {}),
      })
      .where(eq(reusableBlocks.id, id))
      .returning();
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.json(serialize(row), 200);
  },
);

reusableBlocksRoute.openapi(
  createRoute({
    method: 'delete',
    path: '/{id}',
    tags: ['reusable-blocks'],
    request: { params: idParam },
    responses: {
      204: { description: 'Bloque eliminado' },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { id } = c.req.valid('param');
    const [row] = await db
      .delete(reusableBlocks)
      .where(eq(reusableBlocks.id, id))
      .returning({ id: reusableBlocks.id });
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.body(null, 204);
  },
);
