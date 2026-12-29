import { and, desc, eq, gte, ilike, inArray, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { invoices, payments, plans, profiles, subscriptions, user } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { LIVE_SUBSCRIPTION_STATUS, planInputSchema, trialDaysSchema, updateProfileSchema } from '@dmtx/schemas';
import type { Env } from '../env';
import { createApp } from '../lib/openapi';
import { resolveEntitlement } from '../lib/entitlement';
import { HISTORY_CONTENT, HISTORY_TYPES, loadHistoryContent, loadUserActivity, loadUserHistory, loadUserSession, type HistoryContent } from '../lib/user-activity';
import { requireAdmin } from '../middleware/auth';
import { getTrialDays, plansWithSubscribers, saveTrialDays } from '../lib/billing';
import { chargeDue } from '../lib/charges';
import { invoiceViews } from '../lib/invoices';

const DAY_MS = 86_400_000;
const LIVE = [...LIVE_SUBSCRIPTION_STATUS];
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** The compact subscription "card" shape shared by the list + detail. */
const subCard = (s: {
  status: string;
  kind: 'trial' | 'paid' | 'free';
  unitAmount: number;
  currency: string;
  intervalUnit: string;
  intervalCount: number;
  trialEnd: Date | null;
  currentPeriodEnd: Date | null;
  nextChargeDate: string | null;
  startedAt: Date | null;
}) => ({
  status: s.status,
  kind: s.kind,
  unitAmount: s.unitAmount,
  currency: s.currency,
  intervalUnit: s.intervalUnit,
  intervalCount: s.intervalCount,
  trialEnd: iso(s.trialEnd),
  currentPeriodEnd: iso(s.currentPeriodEnd),
  nextChargeDate: s.nextChargeDate ?? null,
  startedAt: iso(s.startedAt),
});

/** End the user's current live episode (keeps the row as history). */
async function terminateLive(db: Database, userId: string, status: 'expired' | 'canceled', now: Date) {
  await db
    .update(subscriptions)
    .set({
      status,
      endedAt: now,
      ...(status === 'canceled' ? { canceledAt: now, cancelAtPeriodEnd: true } : {}),
    })
    .where(and(eq(subscriptions.userId, userId), inArray(subscriptions.status, LIVE)));
}

export const subscriptionsRoute = createApp();
subscriptionsRoute.use('*', requireAdmin);

/** POST /api/subscriptions/charge-due — run today's charges now (the daily cron does it by itself). */
subscriptionsRoute.post('/charge-due', async (c) => c.json(await chargeDue(c.get('db'), c.env)));

const INVOICE_FILTERS = ['paid', 'open', 'void', 'uncollectible', 'refunded'] as const;

/**
 * GET /api/subscriptions/invoices?status=&before= — what members were billed,
 * newest first (50 a page; `before` is the last row's issuedAt), each with its
 * attempts and who it was for, and this month's numbers.
 */
subscriptionsRoute.get('/invoices', async (c) => {
  const db = c.get('db');
  const status = c.req.query('status');
  const before = c.req.query('before');
  const filter = (INVOICE_FILTERS as readonly string[]).includes(status ?? '') ? (status as (typeof INVOICE_FILTERS)[number]) : null;
  const where = and(
    filter === 'refunded' ? sql`${invoices.amountRefunded} > 0` : filter ? eq(invoices.status, filter) : undefined,
    before && !Number.isNaN(Date.parse(before)) ? lt(invoices.issuedAt, new Date(before)) : undefined,
  );
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const [rows, [month], [failed], [subs]] = await Promise.all([
    db
      .select({ invoice: invoices, name: user.name, email: user.email })
      .from(invoices)
      .innerJoin(user, eq(user.id, invoices.userId))
      .where(where)
      .orderBy(desc(invoices.issuedAt))
      .limit(51),
    db
      .select({
        revenue: sql<number>`coalesce(sum(${invoices.amountPaid}) filter (where ${invoices.paidAt} >= ${monthStart}), 0)::int`,
        refunded: sql<number>`coalesce(sum(${invoices.amountRefunded}) filter (where ${invoices.updatedAt} >= ${monthStart}), 0)::int`,
        open: sql<number>`count(*) filter (where ${invoices.status} = 'open')::int`,
      })
      .from(invoices),
    db
      .select({ n: sql<number>`count(*) filter (where ${payments.status} in ('failed', 'requires_action'))::int` })
      .from(payments)
      .where(gte(payments.createdAt, monthStart)),
    db
      .select({
        paying: sql<number>`count(*) filter (where ${subscriptions.status} = 'active' and ${subscriptions.kind} = 'paid')::int`,
        pastDue: sql<number>`count(*) filter (where ${subscriptions.status} = 'past_due')::int`,
        trialWithCard: sql<number>`count(*) filter (where ${subscriptions.status} = 'trialing' and ${subscriptions.defaultPaymentMethodId} is not null)::int`,
      })
      .from(subscriptions),
  ]);
  const page = rows.slice(0, 50);
  const views = await invoiceViews(db, page.map((r) => r.invoice));
  return c.json({
    data: views.map((v, i) => ({ ...v, userId: page[i]!.invoice.userId, name: page[i]!.name, email: page[i]!.email })),
    hasMore: rows.length > 50,
    month: { revenue: month!.revenue, refunded: month!.refunded, failed: failed!.n, open: month!.open, from: monthStart.toISOString() },
    subscribers: subs!,
  });
});

/** GET /api/subscriptions/users/:id/invoices — one member's invoices, newest first, with their attempts. */
subscriptionsRoute.get('/users/:id/invoices', async (c) => {
  const db = c.get('db');
  const rows = await db.select().from(invoices).where(eq(invoices.userId, c.req.param('id'))).orderBy(desc(invoices.issuedAt)).limit(100);
  return c.json({ data: await invoiceViews(db, rows) });
});

const plansView = async (db: Database, env: Env) => {
  const [list, trialDays] = await Promise.all([plansWithSubscribers(db), getTrialDays(db, env)]);
  return { plans: list, trialDays };
};
const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

/** GET /api/subscriptions/plans — every plan with its subscribers, and the days of the free trial. The changes below answer the same. */
subscriptionsRoute.get('/plans', async (c) => c.json(await plansView(c.get('db'), c.env)));

/** POST /api/subscriptions/plans — a new plan. */
subscriptionsRoute.post('/plans', async (c) => {
  const body = planInputSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: body.error.issues[0]?.message ?? 'Revisa el plan' }, 400);
  await c.get('db').insert(plans).values(body.data);
  return c.json(await plansView(c.get('db'), c.env), 201);
});

/** PATCH /api/subscriptions/plans/:id — applies to the next subscribers, not to who's paying. */
subscriptionsRoute.patch('/plans/:id', async (c) => {
  const id = c.req.param('id');
  const body = planInputSchema.partial().safeParse(await c.req.json().catch(() => null));
  if (!body.success || !isId(id)) return c.json({ error: body.error?.issues[0]?.message ?? 'Revisa el plan' }, 400);
  const [row] = await c.get('db').update(plans).set({ ...body.data, updatedAt: new Date() }).where(eq(plans.id, id)).returning({ id: plans.id });
  if (!row) return c.json({ error: 'Ese plan ya no existe' }, 404);
  return c.json(await plansView(c.get('db'), c.env));
});

/** DELETE /api/subscriptions/plans/:id — who has it keeps their price and goes on. */
subscriptionsRoute.delete('/plans/:id', async (c) => {
  const id = c.req.param('id');
  if (isId(id)) await c.get('db').delete(plans).where(eq(plans.id, id));
  return c.json(await plansView(c.get('db'), c.env));
});

/** PUT /api/subscriptions/trial-days — for the accounts made from now on. */
subscriptionsRoute.put('/trial-days', async (c) => {
  const body = trialDaysSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'Los días de prueba van de 0 a 90' }, 400);
  await saveTrialDays(c.get('db'), body.data.trialDays);
  return c.json(await plansView(c.get('db'), c.env));
});

/** GET /api/subscriptions/users?search= — members + their access status. */
subscriptionsRoute.get('/users', async (c) => {
  const db = c.get('db');
  const search = c.req.query('search')?.trim();
  const where = search
    ? or(ilike(user.email, `%${search}%`), ilike(user.name, `%${search}%`))
    : undefined;
  // Each user's most recent episode (live or terminal) — so canceled/expired
  // subscriptions still show up instead of vanishing.
  const latest = db
    .selectDistinctOn([subscriptions.userId], {
      userId: subscriptions.userId,
      status: subscriptions.status,
      kind: subscriptions.kind,
      unitAmount: subscriptions.unitAmount,
      currency: subscriptions.currency,
      intervalUnit: subscriptions.intervalUnit,
      intervalCount: subscriptions.intervalCount,
      trialEnd: subscriptions.trialEnd,
      currentPeriodEnd: subscriptions.currentPeriodEnd,
      nextChargeDate: subscriptions.nextChargeDate,
      startedAt: subscriptions.startedAt,
    })
    .from(subscriptions)
    .orderBy(subscriptions.userId, desc(subscriptions.startedAt), desc(subscriptions.createdAt))
    .as('latest');
  const rows = await db
    .select({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt,
      status: latest.status,
      kind: latest.kind,
      unitAmount: latest.unitAmount,
      currency: latest.currency,
      intervalUnit: latest.intervalUnit,
      intervalCount: latest.intervalCount,
      trialEnd: latest.trialEnd,
      currentPeriodEnd: latest.currentPeriodEnd,
      nextChargeDate: latest.nextChargeDate,
      startedAt: latest.startedAt,
    })
    .from(user)
    .leftJoin(latest, eq(latest.userId, user.id))
    .where(where)
    .orderBy(desc(user.createdAt))
    .limit(100);
  return c.json({
    data: rows.map((r) => ({
      id: r.id,
      email: r.email,
      name: r.name,
      role: r.role,
      createdAt: r.createdAt.toISOString(),
      subscription:
        r.status && r.unitAmount !== null
          ? subCard({
              status: r.status,
              kind: r.kind!,
              unitAmount: r.unitAmount,
              currency: r.currency!,
              intervalUnit: r.intervalUnit!,
              intervalCount: r.intervalCount!,
              trialEnd: r.trialEnd,
              currentPeriodEnd: r.currentPeriodEnd,
              nextChargeDate: r.nextChargeDate,
              startedAt: r.startedAt,
            })
          : null,
    })),
  });
});

/** GET /api/subscriptions/users/:id — one member, their live access + history. */
subscriptionsRoute.get('/users/:id', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const [u] = await db
    .select({ id: user.id, email: user.email, name: user.name, role: user.role, createdAt: user.createdAt })
    .from(user)
    .where(eq(user.id, id))
    .limit(1);
  if (!u) return c.json({ error: 'Usuario no encontrado' }, 404);

  const subs = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, id))
    .orderBy(desc(subscriptions.startedAt), desc(subscriptions.createdAt));
  const live = subs.find((s) => (LIVE as string[]).includes(s.status)) ?? null;
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, id)).limit(1);

  return c.json({
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    createdAt: u.createdAt.toISOString(),
    // What the member told the app about themselves (the admin can correct it).
    profile: {
      gender: profile?.gender ?? null,
      dateOfBirth: profile?.dateOfBirth ?? null,
      heightCm: profile?.heightCm ?? null,
      weightKg: profile?.weightKg ?? null,
      activityLevel: profile?.activityLevel ?? null,
    },
    subscription: live ? subCard(live) : null,
    history: subs.map((s) => ({
      id: s.id,
      status: s.status,
      kind: s.kind,
      unitAmount: s.unitAmount,
      currency: s.currency,
      intervalUnit: s.intervalUnit,
      intervalCount: s.intervalCount,
      trialEnd: iso(s.trialEnd),
      currentPeriodStart: iso(s.currentPeriodStart),
      currentPeriodEnd: iso(s.currentPeriodEnd),
      startedAt: iso(s.startedAt),
      endedAt: iso(s.endedAt),
      canceledAt: iso(s.canceledAt),
    })),
  });
});

/** GET /api/subscriptions/users/:id/activity — what a member did and what interests them, summed up. */
subscriptionsRoute.get('/users/:id/activity', async (c) => {
  return c.json(await loadUserActivity(c.get('db'), c.req.param('id')));
});

/** GET /api/subscriptions/users/:id/activity/sessions/:logId — one of their sessions, with what they did in it. */
subscriptionsRoute.get('/users/:id/activity/sessions/:logId', async (c) => {
  const logId = z.uuid().safeParse(c.req.param('logId'));
  const session = logId.success ? await loadUserSession(c.get('db'), c.req.param('id'), logId.data) : null;
  return session ? c.json(session) : c.json({ error: 'No encontrado' }, 404);
});

/** GET /api/subscriptions/users/:id/activity/content — what is in their history, to filter it by. */
subscriptionsRoute.get('/users/:id/activity/content', async (c) => {
  return c.json({ data: await loadHistoryContent(c.get('db'), c.req.param('id')) });
});

/** Everything they did, a page at a time, newest first. `content` is `program:<id>`, `skill:`, `workout:` or `exercise:`; `from` and `to` are days of Ecuador. */
const historyQuerySchema = z.object({
  type: z.enum(HISTORY_TYPES).default('all'),
  content: z
    .string()
    .regex(new RegExp(`^(${HISTORY_CONTENT.join('|')}):[0-9a-f-]{36}$`, 'i'))
    .transform((s) => ({ type: s.split(':')[0], id: s.split(':')[1] }) as HistoryContent)
    .optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
subscriptionsRoute.get('/users/:id/activity/history', async (c) => {
  const q = historyQuerySchema.safeParse(c.req.query());
  if (!q.success) return c.json({ error: 'Filtro inválido' }, 400);
  const { content = null, from = null, to = null, ...rest } = q.data;
  return c.json(await loadUserHistory(c.get('db'), c.req.param('id'), { ...rest, content, from, to }));
});

/**
 * PATCH /api/subscriptions/users/:id — the admin edits a member's account (name,
 * email) and what they told the app about themselves (`profile`: birth date,
 * gender, weight, height, activity; the same rules as the app's own form).
 */
const adminUserPatchSchema = z.object({
  name: z.string().trim().min(1).optional(),
  email: z.email().trim().toLowerCase().optional(),
  profile: updateProfileSchema.optional(),
});
subscriptionsRoute.patch('/users/:id', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const parsed = adminUserPatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Datos inválidos' }, 400);
  const body = parsed.data;
  const set: Partial<typeof user.$inferInsert> = { updatedAt: new Date() };
  if (body.name) set.name = body.name;
  if (body.email) set.email = body.email;
  try {
    const [updated] = await db.update(user).set(set).where(eq(user.id, id)).returning({ id: user.id });
    if (!updated) return c.json({ error: 'Usuario no encontrado' }, 404);
  } catch {
    return c.json({ error: 'Ese correo ya está en uso' }, 409);
  }
  if (body.profile && Object.keys(body.profile).length) {
    await db
      .insert(profiles)
      .values({ userId: id, ...body.profile })
      .onConflictDoUpdate({ target: profiles.userId, set: { ...body.profile, updatedAt: new Date() } });
  }
  return c.json({ ok: true });
});

/**
 * POST /api/subscriptions/:userId/trial — free until a date: a trial, the same
 * as the sign-up one (the app offers to subscribe; a card added during it is
 * charged when it ends). Body: { days?: number, until?: string }; `until` wins,
 * else `days`, else the plan's trial days.
 */
subscriptionsRoute.post('/:userId/trial', async (c) => {
  const db = c.get('db');
  const userId = c.req.param('userId');
  const body = (await c.req.json<{ days?: number; until?: string | null }>().catch(() => ({}))) as { days?: number; until?: string | null };
  const [exists] = await db.select({ id: user.id }).from(user).where(eq(user.id, userId)).limit(1);
  if (!exists) return c.json({ error: 'Usuario no encontrado' }, 404);

  const now = new Date();
  let trialEnd: Date | null = null;
  if (body.until) {
    const d = new Date(body.until);
    if (!Number.isNaN(d.getTime()) && d > now) trialEnd = d;
  }
  if (!trialEnd) {
    const days = typeof body.days === 'number' && body.days > 0 ? Math.floor(body.days) : await getTrialDays(db, c.env);
    trialEnd = new Date(now.getTime() + days * DAY_MS);
  }
  // End the current episode, then start the trial (keeps history).
  await terminateLive(db, userId, 'expired', now);
  await db.insert(subscriptions).values({ userId, kind: 'trial', stripeCustomerId: '', unitAmount: 0, status: 'trialing', trialEnd, startedAt: now });
  return c.json({ ok: true, entitlement: await resolveEntitlement(db, c.env, userId) });
});

/** POST /api/subscriptions/:userId/grant — free for good: never charged, no end. */
subscriptionsRoute.post('/:userId/grant', async (c) => {
  const db = c.get('db');
  const userId = c.req.param('userId');
  const [exists] = await db.select({ id: user.id }).from(user).where(eq(user.id, userId)).limit(1);
  if (!exists) return c.json({ error: 'Usuario no encontrado' }, 404);
  const now = new Date();
  await terminateLive(db, userId, 'expired', now);
  await db.insert(subscriptions).values({ userId, kind: 'free', stripeCustomerId: '', unitAmount: 0, status: 'active', currentPeriodStart: now, currentPeriodEnd: null, startedAt: now });
  return c.json({ ok: true, entitlement: await resolveEntitlement(db, c.env, userId) });
});

/** POST /api/subscriptions/:userId/revoke — cancel the live episode (kept as history). */
subscriptionsRoute.post('/:userId/revoke', async (c) => {
  const db = c.get('db');
  const userId = c.req.param('userId');
  await terminateLive(db, userId, 'canceled', new Date());
  return c.json({ ok: true, entitlement: await resolveEntitlement(db, c.env, userId) });
});
