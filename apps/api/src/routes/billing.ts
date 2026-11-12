// The member's own billing, from the subscription page on the web (signed in
// through the app's handoff, packages/auth/src/web-handoff.ts).
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { subscriptions } from '@dmtx/db';
import { LIVE_SUBSCRIPTION_STATUS } from '@dmtx/schemas';
import { createApp } from '../lib/openapi';
import { resolveEntitlement } from '../lib/entitlement';
import { createSetupIntent, getPlan, subscribeWithSetupIntent } from '../lib/billing';
import { requireUser } from '../middleware/auth';

export const billingRoute = createApp();
billingRoute.use('*', requireUser);

/** GET /api/app/me/billing — what the page shows: the price, the trial, the saved card. */
billingRoute.get('/', async (c) => {
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const [entitlement, plan, [live]] = await Promise.all([
    resolveEntitlement(db, c.env, userId),
    getPlan(db, c.env),
    db
      .select()
      .from(subscriptions)
      .where(and(eq(subscriptions.userId, userId), inArray(subscriptions.status, [...LIVE_SUBSCRIPTION_STATUS])))
      .limit(1),
  ]);
  // Who's paying sees their own price; everyone else, the plan's.
  const paying = live?.defaultPaymentMethodId && live.unitAmount > 0;
  return c.json({
    price: paying
      ? { amountCents: live.unitAmount, currency: live.currency, intervalUnit: live.intervalUnit, intervalCount: live.intervalCount }
      : { amountCents: plan.amountCents, currency: plan.currency, intervalUnit: plan.intervalUnit, intervalCount: plan.intervalCount },
    trialEndsAt: entitlement.source === 'trial' ? entitlement.trialEndsAt : null,
    subscribed: Boolean(paying),
    card: live?.cardLast4
      ? { brand: live.cardBrand, last4: live.cardLast4, expMonth: live.cardExpMonth, expYear: live.cardExpYear }
      : null,
  });
});

/** POST /api/app/me/billing/setup-intent — a SetupIntent for Stripe's card form. */
billingRoute.post('/setup-intent', async (c) => {
  const clientSecret = await createSetupIntent(c.get('db'), c.env, c.get('user')!.id);
  return c.json({ clientSecret });
});

/** POST /api/app/me/billing/subscribe — the card is confirmed: keep it and subscribe. */
billingRoute.post('/subscribe', async (c) => {
  const body = z.object({ setupIntentId: z.string().startsWith('seti_') }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'Falta la tarjeta' }, 400);
  const result = await subscribeWithSetupIntent(c.get('db'), c.env, c.get('user')!.id, body.data.setupIntentId);
  if (result.kind === 'failed') return c.json({ error: result.message, result }, 402);
  return c.json({ result });
});
