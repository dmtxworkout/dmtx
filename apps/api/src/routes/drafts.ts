import { createRoute, z } from '@hono/zod-openapi';
import { createDraftSchema, draftKindSchema, draftListSchema, draftRefSchema, draftSchema, updateDraftSchema } from '@dmtx/schemas';
import { createApp } from '../lib/openapi';
import { createDraft, deleteDraft, getDraft, listDrafts, ownerExists, parsePayload, updateDraft } from '../lib/drafts';
import { rutinasOfDraft } from '../lib/held-rutinas';
import { requireAdmin } from '../middleware/auth';

const errorSchema = z.object({ error: z.string() });
const ownerParam = z.object({ kind: draftKindSchema, ownerId: z.uuid() });
const draftParam = ownerParam.extend({ draftId: z.uuid() });

/**
 * The versions in progress of a program, rutina or skill:
 * `/api/drafts/:kind/:ownerId`. List, create (a copy of what the builder
 * shows, named «Versión N»), read one with its payload, save into it, delete.
 * Publishing goes through the entity's PATCH with `draftId`.
 */
export const draftsRoute = createApp();
draftsRoute.use('*', requireAdmin);

draftsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/{kind}/{ownerId}',
    tags: ['drafts'],
    request: { params: ownerParam },
    responses: {
      200: { description: 'Las versiones en curso', content: { 'application/json': { schema: draftListSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { kind, ownerId } = c.req.valid('param');
    if (!(await ownerExists(db, kind, ownerId))) return c.json({ error: 'No encontrado' }, 404);
    return c.json({ kind, drafts: await listDrafts(db, kind, ownerId) }, 200);
  },
);

draftsRoute.openapi(
  createRoute({
    method: 'post',
    path: '/{kind}/{ownerId}',
    tags: ['drafts'],
    request: { params: ownerParam, body: { content: { 'application/json': { schema: createDraftSchema } } } },
    responses: {
      201: { description: 'Versión creada', content: { 'application/json': { schema: draftRefSchema } } },
      400: { description: 'Contenido inválido', content: { 'application/json': { schema: errorSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
      409: { description: 'Tope de versiones', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { kind, ownerId } = c.req.valid('param');
    const input = c.req.valid('json');
    if (!(await ownerExists(db, kind, ownerId))) return c.json({ error: 'No encontrado' }, 404);
    const payload = parsePayload(kind, input.payload);
    if (!payload) return c.json({ error: 'El contenido no corresponde a este tipo.' }, 400);
    const r = await createDraft(db, kind, ownerId, { name: input.name, payload }, c.get('user')?.id ?? null);
    if (!r.ok) return c.json({ error: r.error }, 409);
    return c.json(r.draft, 201);
  },
);

draftsRoute.openapi(
  createRoute({
    method: 'get',
    path: '/{kind}/{ownerId}/{draftId}',
    tags: ['drafts'],
    request: { params: draftParam },
    responses: {
      200: { description: 'La versión con su contenido', content: { 'application/json': { schema: draftSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { kind, ownerId, draftId } = c.req.valid('param');
    const d = await getDraft(db, kind, ownerId, draftId);
    if (!d) return c.json({ error: 'No encontrado' }, 404);
    return c.json({ ...d, rutinas: await rutinasOfDraft(db, kind, ownerId, d.payload) }, 200);
  },
);

draftsRoute.openapi(
  createRoute({
    method: 'put',
    path: '/{kind}/{ownerId}/{draftId}',
    tags: ['drafts'],
    request: { params: draftParam, body: { content: { 'application/json': { schema: updateDraftSchema } } } },
    responses: {
      200: { description: 'Versión guardada', content: { 'application/json': { schema: draftRefSchema } } },
      400: { description: 'Contenido inválido', content: { 'application/json': { schema: errorSchema } } },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { kind, ownerId, draftId } = c.req.valid('param');
    const input = c.req.valid('json');
    const payload = input.payload === undefined ? undefined : parsePayload(kind, input.payload);
    if (payload === null) return c.json({ error: 'El contenido no corresponde a este tipo.' }, 400);
    const d = await updateDraft(db, kind, ownerId, draftId, { name: input.name, payload }, c.get('user')?.id ?? null);
    if (!d) return c.json({ error: 'No encontrado' }, 404);
    return c.json(d, 200);
  },
);

draftsRoute.openapi(
  createRoute({
    method: 'delete',
    path: '/{kind}/{ownerId}/{draftId}',
    tags: ['drafts'],
    request: { params: draftParam },
    responses: {
      204: { description: 'Versión eliminada' },
      404: { description: 'No encontrado', content: { 'application/json': { schema: errorSchema } } },
    },
  }),
  async (c) => {
    const db = c.get('db');
    const { kind, ownerId, draftId } = c.req.valid('param');
    if (!(await deleteDraft(db, kind, ownerId, draftId))) return c.json({ error: 'No encontrado' }, 404);
    return c.body(null, 204);
  },
);
