// The member's own billing, from the subscription pages on the web (signed in
// through the app's handoff, packages/auth/src/web-handoff.ts): /pagar to
// subscribe, /cuenta to see it, change the card, cancel or resume.
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { invoices, subscriptions } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { LIVE_SUBSCRIPTION_STATUS } from '@dmtx/schemas';
import { createApp } from '../lib/openapi';
import { resolveEntitlement } from '../lib/entitlement';
import { choosePlan, createSetupIntent, offeredPlans, subscribeWithSetupIntent } from '../lib/billing';
import { chargeNow } from '../lib/charges';
import { requireUser } from '../middleware/auth';

export const billingRoute = createApp();
billingRoute.use('*', requireUser);

const liveOf = async (db: Database, userId: string) =>
  (
    await db
      .select()
      .from(subscriptions)
      .where(and(eq(subscriptions.userId, userId), inArray(subscriptions.status, [...LIVE_SUBSCRIPTION_STATUS])))
      .limit(1)
  )[0];

/** GET /api/app/me/billing — the price (or the plans to choose from), the trial, the saved card, what's next and the charges so far. */
billingRoute.get('/', async (c) => {
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const [entitlement, plans, live, history] = await Promise.all([
    resolveEntitlement(db, c.env, userId),
    offeredPlans(db),
    liveOf(db, userId),
    db
      .select()
      .from(invoices)
      .where(and(eq(invoices.userId, userId), inArray(invoices.status, ['paid', 'open', 'uncollectible'])))
      .orderBy(desc(invoices.issuedAt))
      .limit(24),
  ]);
  // Who's subscribed sees their own price; everyone else, the plans.
  const subscribed = Boolean(live?.defaultPaymentMethodId && live.unitAmount > 0);
  return c.json({
    price: subscribed
      ? { amountCents: live!.unitAmount, currency: live!.currency, intervalUnit: live!.intervalUnit, intervalCount: live!.intervalCount }
      : null,
    plans: subscribed ? [] : plans,
    trialEndsAt: entitlement.source === 'trial' ? entitlement.trialEndsAt : null,
    subscribed,
    status: live?.status ?? null,
    nextChargeDate: subscribed && !live!.cancelAtPeriodEnd ? live!.nextChargeDate : null,
    // Canceled: when access ends (the trial's end, or the paid period's).
    endsAt: subscribed && live!.cancelAtPeriodEnd ? (live!.currentPeriodEnd ?? live!.trialEnd)?.toISOString() ?? null : null,
    card: live?.cardLast4
      ? { brand: live.cardBrand, last4: live.cardLast4, expMonth: live.cardExpMonth, expYear: live.cardExpYear }
      : null,
    // What they were billed: paid ones, one being retried, one given up on (a refused first charge is not a bill).
    invoices: history.map((i) => ({
      id: i.id,
      number: i.number,
      status: i.status,
      total: i.total,
      amountRefunded: i.amountRefunded,
      currency: i.currency,
      issuedAt: i.issuedAt.toISOString(),
      paidAt: i.paidAt?.toISOString() ?? null,
      periodStart: i.periodStart?.toISOString() ?? null,
      periodEnd: i.periodEnd?.toISOString() ?? null,
    })),
  });
});

/** POST /api/app/me/billing/setup-intent — a SetupIntent for Stripe's card form. */
billingRoute.post('/setup-intent', async (c) => {
  const clientSecret = await createSetupIntent(c.get('db'), c.env, c.get('user')!.id);
  return c.json({ clientSecret });
});

/** PUT /api/app/me/billing/setup-intent/:id/plan — the plan it is for, set just before the card is confirmed. */
billingRoute.put('/setup-intent/:id/plan', async (c) => {
  const body = z.object({ planId: z.uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'Elige un plan' }, 400);
  const ok = await choosePlan(c.get('db'), c.env, c.get('user')!.id, c.req.param('id'), body.data.planId);
  return ok ? c.json({ ok: true }) : c.json({ error: 'Ese plan ya no está disponible. Elige otro.' }, 409);
});

/** POST /api/app/me/billing/subscribe — the card is confirmed: keep it and subscribe. */
billingRoute.post('/subscribe', async (c) => {
  const body = z.object({ setupIntentId: z.string().startsWith('seti_') }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'Falta la tarjeta' }, 400);
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const result = await subscribeWithSetupIntent(db, c.env, userId, body.data.setupIntentId);
  if (result.kind === 'failed') return c.json({ error: result.message, result }, 402);
  // A charge was pending: try it now with the new card.
  const live = await liveOf(db, userId);
  if (result.kind === 'card-updated' && live?.status === 'past_due') {
    const outcome = await chargeNow(db, c.env, live.id);
    if (outcome !== 'charged') {
      return c.json({ error: 'Guardamos la tarjeta, pero el cobro pendiente no pasó. Prueba con otra.', result }, 402);
    }
  }
  return c.json({ result });
});

/**
 * POST /api/app/me/billing/cancel — stop renewing: access lasts until the paid
 * period (or the trial) ends, then the daily run ends it without charging.
 * POST /api/app/me/billing/resume — changed their mind before then.
 */
for (const [path, cancel] of [['/cancel', true], ['/resume', false]] as const) {
  billingRoute.post(path, async (c) => {
    const db = c.get('db');
    const live = await liveOf(db, c.get('user')!.id);
    if (!live?.defaultPaymentMethodId || live.unitAmount <= 0) return c.json({ error: 'No tienes una suscripción para cambiar' }, 409);
    await db
      .update(subscriptions)
      .set({ cancelAtPeriodEnd: cancel, canceledAt: cancel ? new Date() : null })
      .where(eq(subscriptions.id, live.id));
    return c.json({ ok: true });
  });
}
