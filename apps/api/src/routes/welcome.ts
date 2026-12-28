import { createRoute } from '@hono/zod-openapi';
import { welcomeSchema } from '@dmtx/schemas';
import { createApp } from '../lib/openapi';
import { getWelcome, saveWelcome } from '../lib/welcome';
import { requireAdmin } from '../middleware/auth';

/** The app's welcome screen, as the portal edits it (the app reads it at `/api/app/welcome`, without a session). */
export const welcomeRoute = createApp();
welcomeRoute.use('*', requireAdmin);

welcomeRoute.openapi(
  createRoute({
    method: 'get',
    path: '/',
    tags: ['welcome'],
    responses: { 200: { description: 'Pantalla de bienvenida', content: { 'application/json': { schema: welcomeSchema } } } },
  }),
  async (c) => c.json(await getWelcome(c.get('db')), 200),
);

welcomeRoute.openapi(
  createRoute({
    method: 'put',
    path: '/',
    tags: ['welcome'],
    request: { body: { content: { 'application/json': { schema: welcomeSchema } } } },
    responses: { 200: { description: 'Guardada', content: { 'application/json': { schema: welcomeSchema } } } },
  }),
  async (c) => {
    await saveWelcome(c.get('db'), c.req.valid('json'));
    return c.json(await getWelcome(c.get('db')), 200);
  },
);
