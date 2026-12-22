// Self-managed billing (docs/billing.md): our DB owns the price and the
// schedule; Stripe only keeps the card and moves the money.
import { and, eq, inArray, isNull } from 'drizzle-orm';
import Stripe from 'stripe';
import { payments, planSettings, profiles, subscriptions, user } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { LIVE_SUBSCRIPTION_STATUS } from '@dmtx/schemas';
import type { Env } from '../env';
import { closeInvoice, issueInvoice, markInvoicePaid, pendingAttempt, recordAttempt } from './invoices';

const LIVE = [...LIVE_SUBSCRIPTION_STATUS];

export interface Plan {
  amountCents: number;
  currency: string;
  intervalUnit: 'day' | 'week' | 'month' | 'year';
  intervalCount: number;
  trialDays: number;
}

export function stripeOf(env: Env): Stripe {
  if (!env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY no está configurada');
  // Workers have fetch, not Node's http.
  return new Stripe(env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient() });
}

/** The plan new subscribers get: the admin's, else the env defaults until one is saved. */
export async function getPlan(db: Database, env: Env): Promise<Plan> {
  const [row] = await db.select().from(planSettings).where(eq(planSettings.id, 'default')).limit(1);
  if (row) {
    return {
      amountCents: row.amountCents,
      currency: row.currency,
      intervalUnit: row.intervalUnit,
      intervalCount: row.intervalCount,
      trialDays: row.trialDays,
    };
  }
  const trial = Number(env.TRIAL_DAYS ?? '7');
  return {
    amountCents: Number(env.DEFAULT_PLAN_AMOUNT_CENTS ?? '0') || 0,
    currency: 'usd',
    intervalUnit: 'month',
    intervalCount: 1,
    trialDays: Number.isFinite(trial) && trial > 0 ? Math.floor(trial) : 7,
  };
}

export async function savePlan(db: Database, plan: Plan) {
  await db
    .insert(planSettings)
    .values({ id: 'default', ...plan })
    .onConflictDoUpdate({ target: planSettings.id, set: { ...plan, updatedAt: new Date() } });
}

/** `from` moved forward one billing interval. */
export function addInterval(from: Date, unit: Plan['intervalUnit'], count: number): Date {
  const d = new Date(from);
  if (unit === 'day') d.setUTCDate(d.getUTCDate() + count);
  else if (unit === 'week') d.setUTCDate(d.getUTCDate() + 7 * count);
  else if (unit === 'month') d.setUTCMonth(d.getUTCMonth() + count);
  else d.setUTCFullYear(d.getUTCFullYear() + count);
  return d;
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/** The member's Stripe customer, made the first time (kept on their profile). */
export async function customerFor(db: Database, stripe: Stripe, userId: string): Promise<string> {
  const [p] = await db.select({ customer: profiles.stripeCustomerId }).from(profiles).where(eq(profiles.userId, userId)).limit(1);
  if (p?.customer) return p.customer;
  const [u] = await db.select({ email: user.email, name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
  if (!u) throw new Error('Usuario no encontrado');
  const created = await stripe.customers.create(
    { email: u.email, name: u.name, metadata: { userId } },
    { idempotencyKey: `customer-${userId}` },
  );
  // Two requests at once: the first to write wins, the other's customer is unused.
  const [won] = await db
    .update(profiles)
    .set({ stripeCustomerId: created.id })
    .where(and(eq(profiles.userId, userId), isNull(profiles.stripeCustomerId)))
    .returning({ customer: profiles.stripeCustomerId });
  if (won?.customer) return won.customer;
  const [again] = await db.select({ customer: profiles.stripeCustomerId }).from(profiles).where(eq(profiles.userId, userId)).limit(1);
  return again?.customer ?? created.id;
}

/** A SetupIntent to save a card for later charges (the page confirms it with Stripe's form). */
export async function createSetupIntent(db: Database, env: Env, userId: string) {
  const stripe = stripeOf(env);
  const customer = await customerFor(db, stripe, userId);
  const si = await stripe.setupIntents.create({
    customer,
    usage: 'off_session',
    allowed_payment_method_types: ['card'],
    metadata: { userId, purpose: 'subscription' },
  });
  return si.client_secret!;
}

export type SubscribeResult =
  | { kind: 'trial'; firstChargeDate: string }
  | { kind: 'charged'; periodEnd: string }
  | { kind: 'card-updated' }
  /** The first charge is still with Stripe: the webhook finishes subscribing when it lands. */
  | { kind: 'processing' }
  | { kind: 'failed'; message: string };

/**
 * After the page confirmed the SetupIntent: keep the card and subscribe.
 * - In the free trial: nothing is charged; the first charge is when it ends.
 * - Already paying: only the card changes.
 * - Otherwise (no trial left, or a lapsed one): the first period is charged now.
 * Safe to call twice for the same SetupIntent (the webhook backs the page up).
 */
export async function subscribeWithSetupIntent(db: Database, env: Env, userId: string, setupIntentId: string): Promise<SubscribeResult> {
  const stripe = stripeOf(env);
  const si = await stripe.setupIntents.retrieve(setupIntentId, { expand: ['payment_method'] });
  if (si.status !== 'succeeded' || si.metadata?.userId !== userId) return { kind: 'failed', message: 'No pudimos confirmar la tarjeta.' };
  const customer = typeof si.customer === 'string' ? si.customer : si.customer?.id;
  const pm = si.payment_method as Stripe.PaymentMethod | null;
  if (!customer || !pm || pm.type !== 'card' || !pm.card) return { kind: 'failed', message: 'Solo aceptamos tarjetas.' };

  await stripe.customers.update(customer, { invoice_settings: { default_payment_method: pm.id } });
  const card = {
    stripeCustomerId: customer,
    defaultPaymentMethodId: pm.id,
    cardBrand: pm.card.brand,
    cardLast4: pm.card.last4,
    cardExpMonth: pm.card.exp_month,
    cardExpYear: pm.card.exp_year,
  };

  const now = new Date();
  const [live] = await db
    .select()
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, userId), inArray(subscriptions.status, LIVE)))
    .limit(1);

  // This very card is already in place: the page and the webhook both got here.
  if (live?.defaultPaymentMethodId === pm.id) {
    return live.status === 'trialing' && live.trialEnd && live.trialEnd > now
      ? { kind: 'trial', firstChargeDate: live.trialEnd.toISOString() }
      : live.currentPeriodEnd && live.status === 'active'
        ? { kind: 'charged', periodEnd: live.currentPeriodEnd.toISOString() }
        : { kind: 'card-updated' };
  }

  // Paying already, subscribed during the trial, or a charge pending: a new card,
  // nothing else here (the route retries a pending charge right away).
  if (live?.defaultPaymentMethodId && ['active', 'trialing', 'past_due'].includes(live.status) && live.unitAmount > 0) {
    await db.update(subscriptions).set(card).where(eq(subscriptions.id, live.id));
    return { kind: 'card-updated' };
  }

  const plan = await getPlan(db, env);
  if (plan.amountCents <= 0) return { kind: 'failed', message: 'El plan todavía no tiene precio.' };
  const price = {
    unitAmount: plan.amountCents,
    currency: plan.currency,
    intervalUnit: plan.intervalUnit,
    intervalCount: plan.intervalCount,
  };

  // In the free trial: keep the card, charge when it ends.
  if (live?.status === 'trialing' && live.trialEnd && live.trialEnd > now) {
    await db
      .update(subscriptions)
      .set({ ...card, ...price, nextChargeDate: day(live.trialEnd), cancelAtPeriodEnd: false })
      .where(eq(subscriptions.id, live.id));
    return { kind: 'trial', firstChargeDate: live.trialEnd.toISOString() };
  }

  // No trial left: the first period now. Its invoice is issued first (under the
  // SetupIntent's key, so the page asking again and the webhook find the same
  // one), then the card is charged.
  const periodEnd = addInterval(now, plan.intervalUnit, plan.intervalCount);
  const invoice = await issueInvoice(db, {
    key: `subscribe-${setupIntentId}`,
    userId,
    subscriptionId: null,
    currency: plan.currency,
    unitAmount: plan.amountCents,
    discountAmount: 0,
    intervalUnit: plan.intervalUnit,
    intervalCount: plan.intervalCount,
    periodStart: now,
    periodEnd,
    now,
  });
  // Refused before: that invoice is closed; a new card means a new SetupIntent and a new one.
  if (invoice.status === 'void' || invoice.status === 'uncollectible') return { kind: 'failed', message: 'El cobro no se completó. Prueba de nuevo o usa otra tarjeta.' };
  const period = { start: invoice.periodStart ?? now, end: invoice.periodEnd ?? periodEnd };
  let intent: Stripe.PaymentIntent;
  // The charge for this card is already with Stripe («processing», rare with
  // cards): ask how it went rather than charge again. The webhook for its
  // outcome and the page asking again both land here.
  const inFlight = invoice.status === 'open' ? await pendingAttempt(db, invoice.id) : undefined;
  if (invoice.status === 'paid') {
    intent = { id: invoice.stripePaymentIntentId ?? '', status: 'succeeded' } as Stripe.PaymentIntent;
  } else if (inFlight?.stripePaymentIntentId) {
    intent = await stripe.paymentIntents.retrieve(inFlight.stripePaymentIntentId);
    if (intent.status === 'processing') return { kind: 'processing' };
    if (intent.status !== 'succeeded') {
      await db
        .update(payments)
        .set({
          status: 'failed',
          failureCode: intent.last_payment_error?.decline_code ?? intent.last_payment_error?.code ?? intent.status,
          failureReason: intent.last_payment_error?.message ?? null,
        })
        .where(eq(payments.id, inFlight.id));
      await closeInvoice(db, invoice.id, 'void', now);
      return { kind: 'failed', message: 'El cobro no se completó. Prueba de nuevo o usa otra tarjeta.' };
    }
    await db.update(payments).set({ status: 'succeeded', chargedAt: now }).where(eq(payments.id, inFlight.id));
  } else {
    try {
      intent = await stripe.paymentIntents.create(
        {
          amount: invoice.total,
          currency: invoice.currency,
          customer,
          payment_method: pm.id,
          off_session: true,
          confirm: true,
          description: `Suscripción DMTX · Factura ${invoice.number}`,
          // `setupIntentId`: the webhook comes back here with it should the charge finish later.
          metadata: { userId, purpose: 'subscription', setupIntentId, invoiceId: invoice.id },
        },
        { idempotencyKey: `${invoice.key}:1` },
      );
    } catch (e) {
      const err = e as Stripe.errors.StripeError;
      await recordAttempt(db, {
        invoice,
        attempt: 1,
        intentId: (err.raw as { payment_intent?: { id?: string } } | undefined)?.payment_intent?.id ?? null,
        status: err.code === 'authentication_required' ? 'requires_action' : 'failed',
        failureCode: err.decline_code ?? err.code ?? null,
        failureReason: err.message,
        now,
      });
      // Nothing is owed: the member is not subscribed.
      await closeInvoice(db, invoice.id, 'void', now);
      return {
        kind: 'failed',
        message:
          err.code === 'authentication_required'
            ? 'Tu banco pidió una verificación. Intenta de nuevo o usa otra tarjeta.'
            : 'La tarjeta fue rechazada. Prueba con otra.',
      };
    }
    // Neither paid nor refused yet: kept as pending; the webhook finishes this when it lands.
    if (intent.status === 'processing') {
      await recordAttempt(db, { invoice, attempt: 1, intentId: intent.id, status: 'pending', now });
      return { kind: 'processing' };
    }
    if (intent.status !== 'succeeded') {
      await recordAttempt(db, { invoice, attempt: 1, intentId: intent.id, status: 'failed', failureCode: intent.status, now });
      await closeInvoice(db, invoice.id, 'void', now);
      return { kind: 'failed', message: 'El cobro no se completó. Intenta de nuevo.' };
    }
    await recordAttempt(db, { invoice, attempt: 1, intentId: intent.id, status: 'succeeded', now });
  }

  // A lapsed episode (expired trial, past due) ends; the paid one begins. Should
  // the other caller (page or webhook) have just done it, the one-live-per-user
  // index turns this away and theirs stands (Stripe's idempotency key made it one charge).
  if (live) await db.update(subscriptions).set({ status: 'expired', endedAt: now }).where(eq(subscriptions.id, live.id));
  let sub: { id: string } | undefined;
  try {
    [sub] = await db
      .insert(subscriptions)
      .values({
        userId,
        kind: 'paid',
        ...card,
        ...price,
        status: 'active',
        startedAt: now,
        currentPeriodStart: period.start,
        currentPeriodEnd: period.end,
        nextChargeDate: day(period.end),
      })
      .returning({ id: subscriptions.id });
  } catch (e) {
    if (!String((e as { cause?: unknown }).cause ?? e).includes('subscriptions_one_live_per_user')) throw e;
    return { kind: 'charged', periodEnd: period.end.toISOString() };
  }
  // The invoice and its attempt now belong to the subscription they opened.
  await markInvoicePaid(db, invoice.id, intent.id, invoice.total, now, sub!.id);
  await db.update(payments).set({ subscriptionId: sub!.id }).where(eq(payments.invoiceId, invoice.id));
  return { kind: 'charged', periodEnd: period.end.toISOString() };
}
