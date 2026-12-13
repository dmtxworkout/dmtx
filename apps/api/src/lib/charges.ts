// The daily charge run (docs/billing.md, «The charge loop»): every live
// subscription whose `next_charge_date` has come is charged with its saved card
// — the first charge when a trial with a card ends, then each renewal. A failed
// charge is retried 1, 3, 5 and 7 days after the first failure (access stays
// while it retries: a week to sort the card out); when the fourth retry fails
// too, the subscription is canceled.
import { and, eq, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import type Stripe from 'stripe';
import { Resend } from 'resend';
import { payments, subscriptions, user } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import type { Env } from '../env';
import { addInterval, stripeOf, type Plan } from './billing';

type Sub = typeof subscriptions.$inferSelect;

/** Days after the first failure to try again; past the last one, canceled. */
const RETRY_DAYS = [1, 3, 5, 7];
const DAY_MS = 86_400_000;
const day = (d: Date) => d.toISOString().slice(0, 10);

export interface ChargeRunResult {
  due: number;
  charged: number;
  failed: number;
  canceled: number;
  ended: number;
  /** Stripe is still processing them: looked at again tomorrow (and settled by the webhook meanwhile). */
  pending: number;
}

/** Charge everything due today (or before). Safe to run more than once a day. */
export async function chargeDue(db: Database, env: Env, now = new Date()): Promise<ChargeRunResult> {
  const due = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        inArray(subscriptions.status, ['trialing', 'active', 'past_due']),
        isNotNull(subscriptions.nextChargeDate),
        lte(subscriptions.nextChargeDate, day(now)),
        isNotNull(subscriptions.defaultPaymentMethodId),
        sql`${subscriptions.unitAmount} > 0`,
      ),
    )
    .limit(500);

  const result: ChargeRunResult = { due: due.length, charged: 0, failed: 0, canceled: 0, ended: 0, pending: 0 };
  // A few at a time: Stripe's rate limit and the Worker's limits. A Queue takes
  // over when there are more than one run can handle (docs/billing.md).
  for (let i = 0; i < due.length; i += 5) {
    const outcomes = await Promise.all(due.slice(i, i + 5).map((s) => chargeOne(db, env, s, now).catch((e) => (console.error('charge', s.id, e), 'error' as const))));
    for (const o of outcomes) if (o !== 'error' && o !== 'waiting') result[o] += 1;
  }
  return result;
}

/** Charge one subscription now (a member with a pending charge just changed the card). */
export async function chargeNow(db: Database, env: Env, subscriptionId: string) {
  const [s] = await db.select().from(subscriptions).where(eq(subscriptions.id, subscriptionId)).limit(1);
  if (!s) return 'error' as const;
  return chargeOne(db, env, s, new Date());
}

/** The period a charge pays for: from the trial's end, or from where the last paid one ended. */
function periodOf(s: Sub, now: Date) {
  const start = s.currentPeriodEnd ?? s.trialEnd ?? now;
  return { start, end: addInterval(start, s.intervalUnit as Plan['intervalUnit'], s.intervalCount) };
}

function amountOf(s: Sub): number {
  if (!s.discountType || !s.discountValue) return s.unitAmount;
  const off = s.discountType === 'percent' ? Math.round((s.unitAmount * s.discountValue) / 100) : s.discountValue;
  return Math.max(0, s.unitAmount - off);
}

type Outcome = 'charged' | 'failed' | 'canceled' | 'ended' | 'waiting' | 'pending';

async function chargeOne(db: Database, env: Env, s: Sub, now: Date): Promise<Outcome> {
  // Canceled by the member: it ends when the paid time (or the trial) does, nothing charged.
  if (s.cancelAtPeriodEnd) {
    const until = s.currentPeriodEnd ?? s.trialEnd;
    if (until && until > now) return 'waiting'; // later today: tomorrow's run ends it
    await db.update(subscriptions).set({ status: 'canceled', endedAt: now, nextChargeDate: null }).where(eq(subscriptions.id, s.id));
    return 'ended';
  }

  const period = periodOf(s, now);
  const amount = amountOf(s);
  const attempt = s.failedAttempts + 1;
  const key = `${s.id}:${period.start.toISOString()}:${attempt}`;

  // This period already paid (a run that died after charging): just catch up.
  const [paid] = await db
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.subscriptionId, s.id), eq(payments.periodStart, period.start), eq(payments.status, 'succeeded')))
    .limit(1);
  if (paid) {
    await advance(db, s, period);
    return 'charged';
  }

  const [u] = await db.select({ email: user.email, name: user.name }).from(user).where(eq(user.id, s.userId)).limit(1);
  const stripe = stripeOf(env);

  // A charge for this period is still with Stripe («processing»): never a second
  // one. Ask how it went; the webhook usually settles it before we get here.
  const [inFlight] = await db
    .select({ id: payments.id, intentId: payments.stripePaymentIntentId })
    .from(payments)
    .where(and(eq(payments.subscriptionId, s.id), eq(payments.periodStart, period.start), eq(payments.status, 'pending')))
    .limit(1);
  if (inFlight?.intentId) {
    const pi = await stripe.paymentIntents.retrieve(inFlight.intentId);
    if (pi.status === 'succeeded') {
      await db.update(payments).set({ status: 'succeeded', chargedAt: now }).where(eq(payments.id, inFlight.id));
      await advance(db, s, period);
      return 'charged';
    }
    if (pi.status === 'processing') {
      await lookAgainTomorrow(db, s, now);
      return 'pending';
    }
    // Did not go through after all: the failure path, as if it had been refused at once.
    await db
      .update(payments)
      .set({ status: 'failed', failureCode: pi.last_payment_error?.decline_code ?? pi.last_payment_error?.code ?? pi.status, failureReason: pi.last_payment_error?.message ?? null })
      .where(eq(payments.id, inFlight.id));
    return scheduleRetry(db, env, s, u, now, false);
  }

  let intent: Stripe.PaymentIntent | null = null;
  let failure: Stripe.errors.StripeError | null = null;
  try {
    intent = await stripe.paymentIntents.create(
      {
        amount,
        currency: s.currency,
        customer: s.stripeCustomerId,
        payment_method: s.defaultPaymentMethodId!,
        off_session: true,
        confirm: true,
        description: 'Suscripción DMTX',
        receipt_email: u?.email,
        metadata: { userId: s.userId, subscriptionId: s.id, purpose: 'renewal' },
      },
      { idempotencyKey: key },
    );
  } catch (e) {
    failure = e as Stripe.errors.StripeError;
  }

  if (intent?.status === 'succeeded') {
    await db
      .insert(payments)
      .values({
        userId: s.userId,
        subscriptionId: s.id,
        stripePaymentIntentId: intent.id,
        amount,
        currency: s.currency,
        status: 'succeeded',
        discountAmount: s.unitAmount - amount,
        periodStart: period.start,
        periodEnd: period.end,
        attempt,
        idempotencyKey: key,
        chargedAt: now,
      })
      .onConflictDoNothing();
    await advance(db, s, period);
    return 'charged';
  }

  // Still with Stripe (rare with cards): neither paid nor refused yet. Kept as
  // pending, nothing counted against the member; the webhook settles it, and
  // tomorrow's run asks again if it hasn't.
  if (intent?.status === 'processing') {
    await db
      .insert(payments)
      .values({
        userId: s.userId,
        subscriptionId: s.id,
        stripePaymentIntentId: intent.id,
        amount,
        currency: s.currency,
        status: 'pending',
        discountAmount: s.unitAmount - amount,
        periodStart: period.start,
        periodEnd: period.end,
        attempt,
        idempotencyKey: key,
      })
      .onConflictDoNothing();
    await lookAgainTomorrow(db, s, now);
    return 'pending';
  }

  // Declined, needs the bank's confirmation, or didn't go through.
  const requiresAction = failure?.code === 'authentication_required' || intent?.status === 'requires_action';
  await db
    .insert(payments)
    .values({
      userId: s.userId,
      subscriptionId: s.id,
      stripePaymentIntentId: intent?.id ?? (failure?.raw as { payment_intent?: { id?: string } } | undefined)?.payment_intent?.id ?? null,
      amount,
      currency: s.currency,
      status: requiresAction ? 'requires_action' : 'failed',
      discountAmount: s.unitAmount - amount,
      periodStart: period.start,
      periodEnd: period.end,
      attempt,
      idempotencyKey: key,
      failureCode: failure?.decline_code ?? failure?.code ?? intent?.status ?? null,
      failureReason: failure?.message ?? null,
    })
    .onConflictDoNothing();
  return scheduleRetry(db, env, s, u, now, requiresAction);
}

/** A charge is in flight: the run comes back to it tomorrow (status and attempts untouched). */
async function lookAgainTomorrow(db: Database, s: Sub, now: Date) {
  await db
    .update(subscriptions)
    .set({ nextChargeDate: day(new Date(now.getTime() + DAY_MS)) })
    .where(eq(subscriptions.id, s.id));
}

/**
 * A charge was refused: the subscription goes (or stays) past due and the next
 * retry is scheduled, 1, 3, 5 and 7 days after the first failure, with an email
 * each time; when the last one fails too, it's canceled.
 */
async function scheduleRetry(
  db: Database,
  env: Env,
  s: Sub,
  u: { email: string; name: string } | undefined,
  now: Date,
  requiresAction: boolean,
): Promise<'failed' | 'canceled'> {
  const attempt = s.failedAttempts + 1;
  const retryIn = RETRY_DAYS[s.failedAttempts];
  if (retryIn === undefined) {
    await db
      .update(subscriptions)
      .set({ status: 'canceled', failedAttempts: attempt, canceledAt: now, endedAt: now, nextChargeDate: null })
      .where(eq(subscriptions.id, s.id));
    if (u) await notify(env, u, 'canceled');
    return 'canceled';
  }
  // Retries count from the first failure: +1, +3, +5 days.
  const firstFailure = s.failedAttempts === 0 ? now : new Date(now.getTime() - (RETRY_DAYS[s.failedAttempts - 1] ?? 0) * DAY_MS);
  await db
    .update(subscriptions)
    .set({ status: 'past_due', failedAttempts: attempt, nextChargeDate: day(new Date(firstFailure.getTime() + retryIn * DAY_MS)) })
    .where(eq(subscriptions.id, s.id));
  if (u) await notify(env, u, requiresAction ? 'action' : 'failed');
  return 'failed';
}

/**
 * A renewal's outcome arriving from Stripe (the webhook): the same as the run
 * would do on seeing it, so a charge that was still processing lands — the
 * period advances, or the refusal goes into the retries. For a charge the run
 * already settled, only the details are kept.
 */
export async function settleRenewal(db: Database, env: Env, pi: Stripe.PaymentIntent) {
  const [row] = await db.select().from(payments).where(eq(payments.stripePaymentIntentId, pi.id)).limit(1);
  if (!row) return;
  const now = new Date();
  if (pi.status === 'succeeded') {
    if (row.status === 'succeeded') return;
    await db.update(payments).set({ status: 'succeeded', chargedAt: now, failureCode: null, failureReason: null }).where(eq(payments.id, row.id));
    if (!row.subscriptionId || !row.periodStart || !row.periodEnd) return;
    const [s] = await db.select().from(subscriptions).where(eq(subscriptions.id, row.subscriptionId)).limit(1);
    // The run has not seen it paid yet: move on to the period it pays for.
    if (s && (!s.currentPeriodEnd || s.currentPeriodEnd < row.periodEnd)) await advance(db, s, { start: row.periodStart, end: row.periodEnd });
    return;
  }
  const details = {
    failureCode: pi.last_payment_error?.decline_code ?? pi.last_payment_error?.code ?? pi.status,
    failureReason: pi.last_payment_error?.message ?? null,
  };
  // Refused at once: the run already took it from here.
  if (row.status !== 'pending') {
    await db.update(payments).set(details).where(eq(payments.id, row.id));
    return;
  }
  const requiresAction = pi.status === 'requires_action';
  await db.update(payments).set({ status: requiresAction ? 'requires_action' : 'failed', ...details }).where(eq(payments.id, row.id));
  if (!row.subscriptionId) return;
  const [s] = await db.select().from(subscriptions).where(eq(subscriptions.id, row.subscriptionId)).limit(1);
  if (!s || !['trialing', 'active', 'past_due'].includes(s.status)) return;
  const [u] = await db.select({ email: user.email, name: user.name }).from(user).where(eq(user.id, s.userId)).limit(1);
  await scheduleRetry(db, env, s, u, now, requiresAction);
}

/** Paid: the subscription moves on to the next period. */
async function advance(db: Database, s: Sub, period: { start: Date; end: Date }) {
  await db
    .update(subscriptions)
    .set({
      status: 'active',
      currentPeriodStart: period.start,
      currentPeriodEnd: period.end,
      nextChargeDate: day(period.end),
      failedAttempts: 0,
    })
    .where(eq(subscriptions.id, s.id));
}

const WHERE = 'abre la app de DMTX y entra a Perfil → Suscripción → Tarjeta y pago';

async function notify(env: Env, u: { email: string; name: string }, what: 'failed' | 'action' | 'canceled') {
  if (!env.RESEND_API_KEY) return;
  const subject = {
    failed: 'No pudimos cobrar tu suscripción de DMTX',
    action: 'Tu banco pide confirmar el pago de DMTX',
    canceled: 'Tu suscripción de DMTX se canceló',
  }[what];
  const body = {
    failed: `<p>Intentamos cobrar tu suscripción y la tarjeta fue rechazada. Lo volveremos a intentar varias veces durante la próxima semana; mientras tanto sigues teniendo acceso. Si no se puede cobrar en ese tiempo, la suscripción se cancelará.</p><p>Para cambiar la tarjeta, ${WHERE}.</p>`,
    action: `<p>Tu banco pidió una verificación para cobrar tu suscripción y no pudimos completarla. Lo volveremos a intentar varias veces durante la próxima semana; mientras tanto sigues teniendo acceso. Si no se puede cobrar en ese tiempo, la suscripción se cancelará.</p><p>Para evitarlo, ${WHERE} y vuelve a guardar tu tarjeta.</p>`,
    canceled: `<p>No pudimos cobrar tu suscripción después de una semana de intentos, así que se canceló.</p><p>Para volver a suscribirte, ${WHERE}.</p>`,
  }[what];
  const { error } = await new Resend(env.RESEND_API_KEY).emails.send({
    from: env.EMAIL_FROM ?? 'DMTX <no-reply@dmtxworkout.com>',
    to: u.email,
    subject,
    html: `<p>Hola ${(u.name ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!)},</p>${body}`,
  });
  if (error) console.error('billing email', what, error);
}
