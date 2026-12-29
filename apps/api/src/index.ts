import { cors } from 'hono/cors';
import { createAuth } from '@dmtx/auth';
import { createDb } from '@dmtx/db';
import { createApp } from './lib/openapi';
import { requireAdmin, withSession } from './middleware/auth';
import { exercisesRoute } from './routes/exercises';
import { mediaRoute } from './routes/media';
import { workoutsRoute } from './routes/workouts';
import { savedBlocksRoute } from './routes/saved-blocks';
import { revisionsRoute } from './routes/revisions';
import { draftsRoute } from './routes/drafts';
import { taxonomyRoute } from './routes/taxonomy';
import { programsRoute } from './routes/programs';
import { skillsRoute } from './routes/skills';
import { subscriptionsRoute } from './routes/subscriptions';
import { appRoute } from './routes/app';
import { welcomeRoute } from './routes/welcome';
import { brandRoute, fontFilesRoute } from './routes/brand';
import { webhooksRoute } from './routes/webhooks';
import { billingRoute } from './routes/billing';
import { filesRoute } from './routes/files';
import { reportsRoute } from './routes/reports';
import { rollupActivity } from './lib/activity-rollup';
import { chargeDue } from './lib/charges';
import { purgeRevisions } from './lib/revisions';
import type { Env } from './env';

const app = createApp();
// An unexpected error reaches an admin as JSON with its message (the UI shows
// it), and the log keeps the stack; anyone else gets a generic line, since the
// message may describe the inside (a query, a table). An id that is not a UUID
// makes Postgres throw (22P02): that is the client's mistake, a 400.
app.onError((err, c) => {
  console.error(err);
  const pg = (err as { cause?: { code?: unknown } }).cause ?? (err as { code?: unknown });
  if (pg.code === '22P02') return c.json({ error: 'Identificador inválido' }, 400);
  const admin = (c.get('user')?.role ?? '').split(',').some((r) => r.trim() === 'admin');
  return c.json({ error: admin && err instanceof Error ? err.message : 'Error inesperado' }, 500);
});

// CORS — credentials require an explicit origin (never "*").
app.use('*', (c, next) =>
  cors({
    origin: c.env.ADMIN_ORIGIN ?? 'http://localhost:3001',
    credentials: true,
    allowHeaders: ['Content-Type', 'Authorization'],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  })(c, next),
);

// Per-request Drizzle client (no module-scope singletons on Workers).
app.use('*', async (c, next) => {
  c.set('db', createDb(c.env.DATABASE_URL));
  await next();
});

// Better Auth handles all of /api/auth/* (public — before the session/admin gate).
app.on(['GET', 'POST'], '/api/auth/*', (c) => createAuth(c.env).handler(c.req.raw));

// Inbound webhooks (Cloudflare Stream): verified by signature, no session.
app.route('/api/webhooks', webhooksRoute);

// Public, permanent links to library files («Copiar enlace»): view only, no session.
app.route('/archivos', filesRoute);
// The brand's typefaces, uploaded or of the catalog: the app draws with them before anyone signs in.
app.route('/fuentes', fontFilesRoute);

// Resolve the session for the rest of the API surface.
app.use('/api/*', withSession);

app.get('/health', (c) => c.json({ ok: true, service: 'dmtx-api' }));

app.route('/api/exercises', exercisesRoute);
app.route('/api/media', mediaRoute);
app.route('/api/workouts', workoutsRoute);
app.route('/api/saved-blocks', savedBlocksRoute);
app.route('/api/revisions', revisionsRoute);
app.route('/api/drafts', draftsRoute);
app.route('/api/taxonomy', taxonomyRoute);
app.route('/api/programs', programsRoute);
app.route('/api/skills', skillsRoute);
app.route('/api/subscriptions', subscriptionsRoute);
app.route('/api/reports', reportsRoute);
app.route('/api/welcome', welcomeRoute);
app.route('/api/brand', brandRoute);
// The member's billing (the subscription page on the web).
app.route('/api/app/me/billing', billingRoute);
// Consumer / mobile-app API (read published content, entitlement-gated).
app.route('/api/app', appRoute);

// OpenAPI document (reference for @dmtx/api-client): admins only.
app.use('/doc', withSession, requireAdmin);
app.doc('/doc', {
  openapi: '3.0.0',
  info: { title: 'DMTX API', version: '0.0.0', description: 'Admin API para DMTX' },
});

/** Must match the second cron in wrangler.toml: 14:00 UTC, morning in the Americas. */
const CHARGE_CRON = '0 14 * * *';
/** The third cron: purge the revisions that have been in the trash for 30 days, with what belongs only to them. */
const PURGE_CRON = '30 5 * * *';

export default {
  fetch: app.fetch,
  // Daily (wrangler.toml [triggers]): the reports' rollup, the subscription charges, and the revisions' trash.
  scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    const db = createDb(env.DATABASE_URL);
    if (event.cron === CHARGE_CRON) {
      ctx.waitUntil(chargeDue(db, env).then((r) => console.log('charges', r)));
    } else if (event.cron === PURGE_CRON) {
      ctx.waitUntil(purgeRevisions(db).then((r) => console.log('purged revisions', r)));
    } else {
      ctx.waitUntil(rollupActivity(db));
    }
  },
};
