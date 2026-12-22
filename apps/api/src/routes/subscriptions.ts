import { and, desc, eq, gte, ilike, inArray, lt, or, sql } from 'drizzle-orm';
import { payments, profiles, subscriptions, user } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { LIVE_SUBSCRIPTION_STATUS, updateProfileSchema } from '@dmtx/schemas';
import { createApp } from '../lib/openapi';
import { resolveEntitlement } from '../lib/entitlement';
import { HISTORY_TYPES, loadUserActivity, loadUserHistory, type HistoryType } from '../lib/user-activity';
import { requireAdmin } from '../middleware/auth';
import { getPlan, savePlan } from '../lib/billing';
import { chargeDue } from '../lib/charges';
import { BILLING_INTERVAL_UNIT } from '@dmtx/schemas';
import { z } from 'zod';

const DAY_MS = 86_400_000;
const LIVE = [...LIVE_SUBSCRIPTION_STATUS];
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** The compact subscription "card" shape shared by the list + detail. */
const subCard = (s: {
  status: string;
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
  comp: s.unitAmount === 0,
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

const parseHistoryCursor = (raw: string) => {
  const cut = raw.lastIndexOf('|');
  const at = raw.slice(0, cut);
  const id = raw.slice(cut + 1);
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?[+-]\d{2}$/.test(at) && /^[0-9a-f-]{36}$/i.test(id) ? { at, id } : null;
};

export const subscriptionsRoute = createApp();
subscriptionsRoute.use('*', requireAdmin);

/** POST /api/subscriptions/charge-due — run today's charges now (the daily cron does it by itself). */
subscriptionsRoute.post('/charge-due', async (c) => c.json(await chargeDue(c.get('db'), c.env)));

const paymentRow = {
  id: payments.id,
  userId: payments.userId,
  amount: payments.amount,
  currency: payments.currency,
  status: payments.status,
  attempt: payments.attempt,
  failureReason: payments.failureReason,
  periodStart: payments.periodStart,
  periodEnd: payments.periodEnd,
  createdAt: payments.createdAt,
};
const paymentDto = <T extends { periodStart: Date | null; periodEnd: Date | null; createdAt: Date }>(p: T) => ({
  ...p,
  periodStart: iso(p.periodStart),
  periodEnd: iso(p.periodEnd),
  createdAt: p.createdAt.toISOString(),
});

/**
 * GET /api/subscriptions/payments?status=&before= — every charge attempt, newest
 * first (50 a page; `before` is the last row's createdAt), with who it was for,
 * and this month's numbers.
 */
subscriptionsRoute.get('/payments', async (c) => {
  const db = c.get('db');
  const status = c.req.query('status');
  const before = c.req.query('before');
  const where = and(
    status && ['succeeded', 'failed', 'requires_action', 'refunded', 'pending'].includes(status)
      ? eq(payments.status, status as 'succeeded')
      : undefined,
    before && !Number.isNaN(Date.parse(before)) ? lt(payments.createdAt, new Date(before)) : undefined,
  );
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const [rows, [month], [subs]] = await Promise.all([
    db
      .select({ ...paymentRow, name: user.name, email: user.email })
      .from(payments)
      .innerJoin(user, eq(user.id, payments.userId))
      .where(where)
      .orderBy(desc(payments.createdAt))
      .limit(51),
    db
      .select({
        revenue: sql<number>`coalesce(sum(${payments.amount}) filter (where ${payments.status} = 'succeeded'), 0)::int`,
        refunded: sql<number>`coalesce(sum(${payments.amount}) filter (where ${payments.status} = 'refunded'), 0)::int`,
        failed: sql<number>`count(*) filter (where ${payments.status} in ('failed', 'requires_action'))::int`,
      })
      .from(payments)
      .where(gte(payments.createdAt, monthStart)),
    db
      .select({
        paying: sql<number>`count(*) filter (where ${subscriptions.status} = 'active' and ${subscriptions.unitAmount} > 0)::int`,
        pastDue: sql<number>`count(*) filter (where ${subscriptions.status} = 'past_due')::int`,
        trialWithCard: sql<number>`count(*) filter (where ${subscriptions.status} = 'trialing' and ${subscriptions.defaultPaymentMethodId} is not null)::int`,
      })
      .from(subscriptions),
  ]);
  return c.json({
    data: rows.slice(0, 50).map((r) => ({ ...paymentDto(r), name: r.name, email: r.email })),
    hasMore: rows.length > 50,
    month: { ...month!, from: monthStart.toISOString() },
    subscribers: subs!,
  });
});

/** GET /api/subscriptions/users/:id/payments — one member's charges, newest first. */
subscriptionsRoute.get('/users/:id/payments', async (c) => {
  const rows = await c
    .get('db')
    .select(paymentRow)
    .from(payments)
    .where(eq(payments.userId, c.req.param('id')))
    .orderBy(desc(payments.createdAt))
    .limit(100);
  return c.json({ data: rows.map(paymentDto) });
});

/** GET /api/subscriptions/plan — the plan new subscribers get. */
subscriptionsRoute.get('/plan', async (c) => c.json(await getPlan(c.get('db'), c.env)));

const planBody = z.object({
  amountCents: z.number().int().min(50).max(1_000_000),
  currency: z.enum(['usd']),
  intervalUnit: z.enum(BILLING_INTERVAL_UNIT),
  intervalCount: z.number().int().min(1).max(12),
  trialDays: z.number().int().min(0).max(90),
});

/** PATCH /api/subscriptions/plan — set it; applies to the next subscribers, not to who's paying. */
subscriptionsRoute.patch('/plan', async (c) => {
  const body = planBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'Revisa el precio y los días de prueba' }, 400);
  await savePlan(c.get('db'), body.data);
  return c.json(await getPlan(c.get('db'), c.env));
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
      comp: s.unitAmount === 0,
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

/** GET /api/subscriptions/users/:id/activity/history?type=&cursor=&limit= — one page of it all, newest first. */
subscriptionsRoute.get('/users/:id/activity/history', async (c) => {
  const type = c.req.query('type') ?? 'all';
  if (!(HISTORY_TYPES as readonly string[]).includes(type)) return c.json({ error: 'Tipo inválido' }, 400);
  const raw = c.req.query('cursor');
  const cursor = raw ? parseHistoryCursor(raw) : null;
  if (raw && !cursor) return c.json({ error: 'Cursor inválido' }, 400);
  const limit = Math.min(100, Math.max(1, Number(c.req.query('limit')) || 50));
  return c.json(await loadUserHistory(c.get('db'), c.req.param('id'), { type: type as HistoryType, cursor, limit }));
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
 * POST /api/subscriptions/:userId/grant — comp a user free access.
 * Body: { days?: number|null, until?: string|null }. `until` (ISO date) wins;
 * otherwise `days`; both omitted = indefinite.
 */
subscriptionsRoute.post('/:userId/grant', async (c) => {
  const db = c.get('db');
  const userId = c.req.param('userId');
  const body = (await c.req.json<{ days?: number | null; until?: string | null }>().catch(() => ({}))) as {
    days?: number | null;
    until?: string | null;
  };
  const days = typeof body.days === 'number' && body.days > 0 ? Math.floor(body.days) : null;

  const [exists] = await db.select({ id: user.id }).from(user).where(eq(user.id, userId)).limit(1);
  if (!exists) return c.json({ error: 'Usuario no encontrado' }, 404);

  const now = new Date();
  let end: Date | null = null;
  if (body.until) {
    const d = new Date(body.until);
    if (!Number.isNaN(d.getTime())) end = d;
  } else if (days) {
    end = new Date(now.getTime() + days * DAY_MS);
  }
  // End the current episode, then start a fresh comp episode (keeps history).
  await terminateLive(db, userId, 'expired', now);
  await db.insert(subscriptions).values({
    userId,
    stripeCustomerId: '',
    unitAmount: 0,
    status: 'active',
    currentPeriodStart: now,
    currentPeriodEnd: end,
    startedAt: now,
  });

  return c.json({ ok: true, entitlement: await resolveEntitlement(db, c.env, userId) });
});

/**
 * POST /api/subscriptions/:userId/trial — (re)start a free trial of `days` days.
 * Body: { days: number } (defaults to 7).
 */
subscriptionsRoute.post('/:userId/trial', async (c) => {
  const db = c.get('db');
  const userId = c.req.param('userId');
  const body = (await c.req.json<{ days?: number }>().catch(() => ({}))) as { days?: number };
  const days = typeof body.days === 'number' && body.days > 0 ? Math.floor(body.days) : 7;

  const [exists] = await db.select({ id: user.id }).from(user).where(eq(user.id, userId)).limit(1);
  if (!exists) return c.json({ error: 'Usuario no encontrado' }, 404);

  const now = new Date();
  const trialEnd = new Date(now.getTime() + days * DAY_MS);
  await terminateLive(db, userId, 'expired', now);
  await db
    .insert(subscriptions)
    .values({ userId, stripeCustomerId: '', unitAmount: 0, status: 'trialing', trialEnd, startedAt: now });

  return c.json({ ok: true, entitlement: await resolveEntitlement(db, c.env, userId) });
});

/** POST /api/subscriptions/:userId/revoke — cancel the live episode (kept as history). */
subscriptionsRoute.post('/:userId/revoke', async (c) => {
  const db = c.get('db');
  const userId = c.req.param('userId');
  await terminateLive(db, userId, 'canceled', new Date());
  return c.json({ ok: true, entitlement: await resolveEntitlement(db, c.env, userId) });
});
