import { desc, eq } from 'drizzle-orm';
import { subscriptions } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { LIVE_SUBSCRIPTION_STATUS } from '@dmtx/schemas';
import type { Env } from '../env';
import { getPlan } from './billing';

const LIVE = new Set<string>(LIVE_SUBSCRIPTION_STATUS);

export type EntitlementSource = 'trial' | 'subscription' | 'grant' | 'none';

export interface Entitlement {
  /** Whether the user may access paid content right now. */
  active: boolean;
  status: string;
  source: EntitlementSource;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  /** When this episode (trial, subscription or grant) began. */
  startedAt: string | null;
  /** What a paid subscription costs and when it charges next; null otherwise. */
  plan: {
    amountCents: number;
    currency: string;
    intervalUnit: string;
    intervalCount: number;
    nextChargeDate: string | null;
    cancelAtPeriodEnd: boolean;
  } | null;
}

const DAY_MS = 86_400_000;


/**
 * Resolve a user's access entitlement.
 *
 * Product model: subscriptions are sold on the web only. Every account gets a
 * free trial (the plan's trial days, set in the admin); when the trial lapses,
 * paid access must be purchased on the web. Admins can comp a free grant by
 * writing an `active` subscription with `unitAmount = 0`.
 *
 * The trial is provisioned lazily the first time we see a user with no
 * subscription row, so signing up (in the app or on the web) immediately grants
 * access for the trial window. Idempotent via the unique `user_id` constraint.
 */
export async function resolveEntitlement(
  db: Database,
  env: Env,
  userId: string,
): Promise<Entitlement> {
  // A user accumulates subscription "episodes" over time; only one may be live
  // (non-terminal). Newest first so the fallback picks the latest episode.
  const rows = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId))
    .orderBy(desc(subscriptions.startedAt), desc(subscriptions.createdAt));

  // First-ever access → lazily provision the free trial. Idempotent: the
  // partial unique "one live per user" index rejects a concurrent second trial.
  if (rows.length === 0) {
    const now = new Date();
    const plan = await getPlan(db, env);
    const trialEnd = new Date(now.getTime() + plan.trialDays * DAY_MS);
    const inserted = await db
      .insert(subscriptions)
      .values({
        userId,
        kind: 'trial',
        stripeCustomerId: '',
        // The price is set when they subscribe (from the plan then).
        unitAmount: 0,
        status: 'trialing',
        trialEnd,
        startedAt: now,
      })
      .onConflictDoNothing()
      .returning();
    rows.push(
      inserted[0] ??
        (
          await db
            .select()
            .from(subscriptions)
            .where(eq(subscriptions.userId, userId))
            .orderBy(desc(subscriptions.startedAt))
            .limit(1)
        )[0]!,
    );
  }

  // The live episode drives entitlement; else fall back to the most recent
  // (terminal) episode so `status`/`trialEndsAt` still describe what lapsed.
  const sub = rows.find((r) => LIVE.has(r.status)) ?? rows[0];
  if (!sub) {
    return {
      active: false,
      status: 'none',
      source: 'none',
      trialEndsAt: null,
      currentPeriodEnd: null,
      startedAt: null,
      plan: null,
    };
  }

  const now = Date.now();
  const trialEndsAt = sub.trialEnd ? sub.trialEnd.getTime() : null;
  const periodEnd = sub.currentPeriodEnd ? sub.currentPeriodEnd.getTime() : null;

  let active = false;
  let source: EntitlementSource = 'none';
  // Subscribed and renewing: covered past its dates until the day's charge run.
  // Canceled ones (cancelAtPeriodEnd) last exactly until their dates.
  const paid = Boolean(sub.defaultPaymentMethodId) && sub.unitAmount > 0 && !sub.cancelAtPeriodEnd;
  if (sub.status === 'trialing' && trialEndsAt !== null && (trialEndsAt > now || paid)) {
    // A trial with a card stays open past its end until the day's charge runs.
    active = true;
    source = 'trial';
  } else if (sub.status === 'active' && (paid || periodEnd === null || periodEnd > now)) {
    // A paid subscription lasts until the charge run renews or ends it; a grant until its date.
    active = true;
    source = sub.kind === 'free' ? 'grant' : 'subscription';
  } else if (sub.status === 'past_due' && paid) {
    // Access stays while a failed charge is retried (charges.ts).
    active = true;
    source = 'subscription';
  }

  return {
    active,
    status: sub.status,
    source,
    trialEndsAt: sub.trialEnd ? sub.trialEnd.toISOString() : null,
    currentPeriodEnd: sub.currentPeriodEnd ? sub.currentPeriodEnd.toISOString() : null,
    startedAt: (sub.startedAt ?? sub.createdAt)?.toISOString() ?? null,
    // Subscribed (a card on file and a price): during the trial too, with the first charge ahead.
    plan:
      sub.defaultPaymentMethodId && sub.unitAmount > 0
        ? {
            amountCents: sub.unitAmount,
            currency: sub.currency,
            intervalUnit: sub.intervalUnit,
            intervalCount: sub.intervalCount,
            nextChargeDate: sub.nextChargeDate ?? null,
            cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
          }
        : null,
  };
}
