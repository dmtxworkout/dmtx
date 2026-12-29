import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  activityLevelEnum,
  billingIntervalUnitEnum,
  bodyFigureEnum,
  discountDurationEnum,
  discountTypeEnum,
  genderEnum,
  invoiceLineKindEnum,
  invoiceStatusEnum,
  paymentStatusEnum,
  primaryId,
  subscriptionKindEnum,
  subscriptionStatusEnum,
  timestamps,
} from './_shared';
import { mediaAssets } from './media';
import { user } from './auth';

/** App-owned profile (1:1 with the Better Auth user). */
export const profiles = pgTable('profiles', {
  id: primaryId(),
  userId: text()
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: 'cascade' }),
  displayName: text(),
  avatarAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  locale: text().notNull().default('es'),
  dateOfBirth: date(),
  gender: genderEnum(),
  heightCm: integer(),
  weightKg: real(),
  activityLevel: activityLevelEnum(),
  bodyFigure: bodyFigureEnum(),
  stripeCustomerId: text().unique(),
  onboardingCompletedAt: timestamp({ withTimezone: true }),
  ...timestamps,
});

/**
 * The plans a new subscriber chooses from (monthly, yearly…), set in the admin.
 * A subscription copies the price when it starts, so a change here applies to
 * the next ones; who's already paying keeps theirs.
 */
export const plans = pgTable('plans', {
  id: primaryId(),
  name: text().notNull(),
  amountCents: integer().notNull(),
  currency: text().notNull().default('usd'),
  intervalUnit: billingIntervalUnitEnum().notNull().default('month'),
  intervalCount: integer().notNull().default(1),
  // Offered to new subscribers.
  active: boolean().notNull().default(true),
  ...timestamps,
});

/** What goes for every plan (one row, id `default`): the free trial starts with the account, before a plan is chosen. */
export const planSettings = pgTable('plan_settings', {
  id: text('id').primaryKey().default('default'),
  trialDays: integer().notNull().default(7),
  ...timestamps,
});

/** Reusable coupon that can be applied to a subscription or a segment. */
export const discounts = pgTable('discounts', {
  id: primaryId(),
  code: text().notNull().unique(),
  type: discountTypeEnum().notNull(),
  // percent: 0-100; fixed: minor units (cents)
  value: integer().notNull(),
  duration: discountDurationEnum().notNull().default('forever'),
  validUntil: timestamp({ withTimezone: true }),
  maxRedemptions: integer(),
  redemptions: integer().notNull().default(0),
  ...timestamps,
});

/**
 * Our own billing record (self-managed billing; Stripe is only the payment
 * rail). The daily cron scans `nextChargeDate`.
 *
 * A row is one subscription "episode" and `kind` says what it is: a `trial`
 * (free with an end — the sign-up trial, or one the admin gives; a card added
 * during it is charged when it ends and the row becomes `paid` in place), a
 * `paid` one, or `free` for good. A user accumulates episodes over time
 * (resubscribe, a free grant…); only one may be "live" (non-terminal) at a
 * time — enforced by the partial unique index below. Terminal rows are kept as
 * history. What was billed lives in `invoices` (one per period) and the charge
 * attempts against each in `payments`.
 */
export const subscriptions = pgTable(
  'subscriptions',
  {
  id: primaryId(),
  userId: text()
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  kind: subscriptionKindEnum().notNull().default('paid'),
  // The plan it was taken with; the price below is its own copy.
  planId: uuid().references(() => plans.id, { onDelete: 'set null' }),
  stripeCustomerId: text().notNull(),
  defaultPaymentMethodId: text(),
  // The saved card, to show (never charged from here; Stripe holds it).
  cardBrand: text(),
  cardLast4: text(),
  cardExpMonth: integer(),
  cardExpYear: integer(),
  // custom per-user price
  unitAmount: integer().notNull(), // minor units (cents)
  currency: text().notNull().default('usd'),
  intervalUnit: billingIntervalUnitEnum().notNull().default('month'),
  intervalCount: integer().notNull().default(1),
  // inline discount snapshot (or reference a reusable coupon)
  discountId: uuid().references(() => discounts.id, { onDelete: 'set null' }),
  discountType: discountTypeEnum(),
  discountValue: integer(),
  status: subscriptionStatusEnum().notNull().default('active'),
  currentPeriodStart: timestamp({ withTimezone: true }),
  currentPeriodEnd: timestamp({ withTimezone: true }),
  nextChargeDate: date(),
  failedAttempts: integer().notNull().default(0),
  cancelAtPeriodEnd: boolean().notNull().default(false),
  canceledAt: timestamp({ withTimezone: true }),
  // When the episode became terminal (canceled or expired).
  endedAt: timestamp({ withTimezone: true }),
  startedAt: timestamp({ withTimezone: true }),
  trialEnd: timestamp({ withTimezone: true }),
  ...timestamps,
  },
  (t) => [
    index('subscriptions_user_idx').on(t.userId),
    // At most one live (non-terminal) subscription per user; history rows are
    // free to accumulate.
    uniqueIndex('subscriptions_one_live_per_user')
      .on(t.userId)
      .where(sql`${t.status} in ('active', 'trialing', 'past_due', 'paused')`),
  ],
);

/**
 * What a member was billed: one invoice per period that came due (the first
 * charge, each renewal), numbered in order within its year (`2026-000001`), with
 * its lines, the discount and the total, the period it covers, and the billing
 * name and email as they were. Basis for all revenue reporting (by `paidAt`).
 * `key` is what makes a period's invoice unique (`<subscription>:<periodStart>`,
 * or `subscribe-<setupIntent>` for a first charge before the subscription row
 * exists).
 */
export const invoices = pgTable(
  'invoices',
  {
    id: primaryId(),
    number: text().notNull().unique(),
    key: text().notNull().unique(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    subscriptionId: uuid().references(() => subscriptions.id, { onDelete: 'set null' }),
    status: invoiceStatusEnum().notNull().default('open'),
    currency: text().notNull().default('usd'),
    // Minor units: the lines' sum, what came off it, tax (none yet), what is owed, what was collected and given back.
    subtotal: integer().notNull(),
    discountAmount: integer().notNull().default(0),
    taxAmount: integer().notNull().default(0),
    total: integer().notNull(),
    amountPaid: integer().notNull().default(0),
    amountRefunded: integer().notNull().default(0),
    periodStart: timestamp({ withTimezone: true }),
    periodEnd: timestamp({ withTimezone: true }),
    issuedAt: timestamp({ withTimezone: true }).notNull(),
    paidAt: timestamp({ withTimezone: true }),
    closedAt: timestamp({ withTimezone: true }),
    billingName: text(),
    billingEmail: text(),
    // The charge that paid it (or the last one tried).
    stripePaymentIntentId: text(),
    ...timestamps,
  },
  (t) => [index('invoices_user_idx').on(t.userId, t.issuedAt), index('invoices_subscription_idx').on(t.subscriptionId)],
);

/** An invoice's lines: today one, the plan's period; prorations and adjustments when they come. */
export const invoiceLines = pgTable('invoice_lines', {
  id: primaryId(),
  invoiceId: uuid()
    .notNull()
    .references(() => invoices.id, { onDelete: 'cascade' }),
  position: integer().notNull().default(0),
  kind: invoiceLineKindEnum().notNull().default('subscription'),
  description: text().notNull(),
  quantity: integer().notNull().default(1),
  unitAmount: integer().notNull(),
  amount: integer().notNull(),
  periodStart: timestamp({ withTimezone: true }),
  periodEnd: timestamp({ withTimezone: true }),
});

/** The last invoice number given out each year (`2026-000001`, `2026-000002`…). */
export const invoiceCounters = pgTable('invoice_counters', {
  year: integer().primaryKey(),
  last: integer().notNull().default(0),
});

/** Ledger: one row per charge attempt against an invoice (the retries of a refused renewal are attempts 2, 3…). */
export const payments = pgTable('payments', {
  id: primaryId(),
  userId: text()
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  invoiceId: uuid().references(() => invoices.id, { onDelete: 'cascade' }),
  subscriptionId: uuid().references(() => subscriptions.id, { onDelete: 'set null' }),
  stripePaymentIntentId: text(),
  amount: integer().notNull(), // minor units, what was asked of the card
  currency: text().notNull().default('usd'),
  status: paymentStatusEnum().notNull().default('pending'),
  attempt: integer().notNull().default(1),
  // Stripe's idempotency key for this attempt: `${invoice.key}:${attempt}`.
  idempotencyKey: text().notNull().unique(),
  failureCode: text(),
  failureReason: text(),
  chargedAt: timestamp({ withTimezone: true }),
  ...timestamps,
});

/** Processed Stripe webhook events, for idempotent handling. */
export const webhookEvents = pgTable('webhook_events', {
  id: text('id').primaryKey(), // Stripe event.id
  type: text(),
  processedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
});
