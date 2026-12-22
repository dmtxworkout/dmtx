// Invoices (docs/billing.md): one per period that comes due — the first charge,
// each renewal — issued before the card is charged, numbered in order within
// its year, with its lines, the discount and the total. The charge attempts
// against it are `payments`; the one that goes through pays it.
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { invoiceCounters, invoiceLines, invoices, payments, user } from '@dmtx/db';
import type { subscriptions } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { addInterval, type Plan } from './billing';

export type Invoice = typeof invoices.$inferSelect;
export type InvoiceLine = typeof invoiceLines.$inferSelect;
export type Payment = typeof payments.$inferSelect;
type Sub = typeof subscriptions.$inferSelect;

/** The next number of the year, `2026-000001`: the counter row is bumped atomically. */
export async function nextInvoiceNumber(db: Database, at: Date): Promise<string> {
  const year = at.getUTCFullYear();
  const [row] = await db
    .insert(invoiceCounters)
    .values({ year, last: 1 })
    .onConflictDoUpdate({ target: invoiceCounters.year, set: { last: sql`${invoiceCounters.last} + 1` } })
    .returning({ last: invoiceCounters.last });
  return `${year}-${String(row!.last).padStart(6, '0')}`;
}

/** The plan's period as a line reads: «Suscripción DMTX · Mensual», «… · Cada 3 meses». */
export function periodDescription(unit: string, count: number): string {
  const one = { day: 'Diario', week: 'Semanal', month: 'Mensual', year: 'Anual' }[unit] ?? 'Mensual';
  const many = { day: 'días', week: 'semanas', month: 'meses', year: 'años' }[unit] ?? 'meses';
  return `Suscripción DMTX · ${count > 1 ? `Cada ${count} ${many}` : one}`;
}

/** What a discount takes off a price. */
export function discountOf(unitAmount: number, type: string | null, value: number | null): number {
  if (!type || !value) return 0;
  const off = type === 'percent' ? Math.round((unitAmount * value) / 100) : value;
  return Math.min(unitAmount, Math.max(0, off));
}

export interface IssueInput {
  key: string;
  userId: string;
  subscriptionId: string | null;
  currency: string;
  unitAmount: number;
  discountAmount: number;
  intervalUnit: string;
  intervalCount: number;
  periodStart: Date;
  periodEnd: Date;
  now: Date;
}

/**
 * The invoice for a period: the one already issued under `key`, else a new one,
 * open, with its line and the member's name and email as they are now. Two
 * callers at once (the run and a webhook, the page and a retry) get the same row.
 */
export async function issueInvoice(db: Database, input: IssueInput): Promise<Invoice> {
  const [existing] = await db.select().from(invoices).where(eq(invoices.key, input.key)).limit(1);
  if (existing) return existing;
  const [u] = await db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, input.userId)).limit(1);
  const number = await nextInvoiceNumber(db, input.now);
  const total = Math.max(0, input.unitAmount - input.discountAmount);
  const [row] = await db
    .insert(invoices)
    .values({
      number,
      key: input.key,
      userId: input.userId,
      subscriptionId: input.subscriptionId,
      status: 'open',
      currency: input.currency,
      subtotal: input.unitAmount,
      discountAmount: input.discountAmount,
      taxAmount: 0,
      total,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      issuedAt: input.now,
      billingName: u?.name ?? null,
      billingEmail: u?.email ?? null,
    })
    .onConflictDoNothing()
    .returning();
  if (!row) {
    // Lost the race: the other caller's invoice stands (the number drawn here goes unused).
    const [theirs] = await db.select().from(invoices).where(eq(invoices.key, input.key)).limit(1);
    return theirs!;
  }
  await db.insert(invoiceLines).values({
    invoiceId: row.id,
    position: 0,
    kind: 'subscription',
    description: periodDescription(input.intervalUnit, input.intervalCount),
    quantity: 1,
    unitAmount: input.unitAmount,
    amount: input.unitAmount,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
  });
  return row;
}

/** The invoice for a subscription's next period (issued if it is not yet). */
export async function invoiceForPeriod(db: Database, s: Sub, period: { start: Date; end: Date }, now: Date): Promise<Invoice> {
  return issueInvoice(db, {
    key: `${s.id}:${period.start.toISOString()}`,
    userId: s.userId,
    subscriptionId: s.id,
    currency: s.currency,
    unitAmount: s.unitAmount,
    discountAmount: discountOf(s.unitAmount, s.discountType, s.discountValue),
    intervalUnit: s.intervalUnit,
    intervalCount: s.intervalCount,
    periodStart: period.start,
    periodEnd: period.end,
    now,
  });
}

/** The period one interval long from `start`. */
export const periodFrom = (start: Date, unit: string, count: number) => ({ start, end: addInterval(start, unit as Plan['intervalUnit'], count) });

/** A charge went through: the invoice is paid (once; a second caller changes nothing). */
export async function markInvoicePaid(db: Database, invoiceId: string, intentId: string | null, amount: number, now: Date, subscriptionId?: string) {
  await db
    .update(invoices)
    .set({
      status: 'paid',
      amountPaid: amount,
      paidAt: now,
      closedAt: now,
      stripePaymentIntentId: intentId,
      ...(subscriptionId ? { subscriptionId } : {}),
      updatedAt: now,
    })
    .where(and(eq(invoices.id, invoiceId), inArray(invoices.status, ['open'])));
}

/** Nobody will pay it: void (nothing was owed) or uncollectible (given up after the retries). */
export async function closeInvoice(db: Database, invoiceId: string, status: 'void' | 'uncollectible', now: Date) {
  await db.update(invoices).set({ status, closedAt: now, updatedAt: now }).where(and(eq(invoices.id, invoiceId), eq(invoices.status, 'open')));
}

/** The attempt still with Stripe for this invoice, if any. */
export async function pendingAttempt(db: Database, invoiceId: string): Promise<Payment | undefined> {
  const [row] = await db.select().from(payments).where(and(eq(payments.invoiceId, invoiceId), eq(payments.status, 'pending'))).limit(1);
  return row;
}

/** Record one attempt against an invoice (the same key twice changes nothing: the first record stands). */
export async function recordAttempt(
  db: Database,
  input: {
    invoice: Invoice;
    attempt: number;
    intentId: string | null;
    status: Payment['status'];
    failureCode?: string | null;
    failureReason?: string | null;
    now: Date;
  },
): Promise<void> {
  await db
    .insert(payments)
    .values({
      userId: input.invoice.userId,
      invoiceId: input.invoice.id,
      subscriptionId: input.invoice.subscriptionId,
      stripePaymentIntentId: input.intentId,
      amount: input.invoice.total,
      currency: input.invoice.currency,
      status: input.status,
      attempt: input.attempt,
      idempotencyKey: `${input.invoice.key}:${input.attempt}`,
      failureCode: input.failureCode ?? null,
      failureReason: input.failureReason ?? null,
      chargedAt: input.status === 'succeeded' ? input.now : null,
    })
    .onConflictDoNothing();
  if (input.intentId) await db.update(invoices).set({ stripePaymentIntentId: input.intentId, updatedAt: input.now }).where(eq(invoices.id, input.invoice.id));
}

/** An invoice as the admin and the member see it, with its lines and attempts. */
export interface InvoiceView {
  id: string;
  number: string;
  status: Invoice['status'];
  currency: string;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  amountPaid: number;
  amountRefunded: number;
  periodStart: string | null;
  periodEnd: string | null;
  issuedAt: string;
  paidAt: string | null;
  closedAt: string | null;
  billingName: string | null;
  billingEmail: string | null;
  subscriptionId: string | null;
  lines: { id: string; kind: InvoiceLine['kind']; description: string; quantity: number; unitAmount: number; amount: number; periodStart: string | null; periodEnd: string | null }[];
  attempts: { id: string; attempt: number; status: Payment['status']; amount: number; failureCode: string | null; failureReason: string | null; chargedAt: string | null; createdAt: string }[];
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** These invoices with their lines and attempts, in the order given. */
export async function invoiceViews(db: Database, rows: Invoice[]): Promise<InvoiceView[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [lines, attempts] = await Promise.all([
    db.select().from(invoiceLines).where(inArray(invoiceLines.invoiceId, ids)).orderBy(invoiceLines.position),
    db.select().from(payments).where(inArray(payments.invoiceId, ids)).orderBy(desc(payments.attempt), desc(payments.createdAt)),
  ]);
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    status: r.status,
    currency: r.currency,
    subtotal: r.subtotal,
    discountAmount: r.discountAmount,
    taxAmount: r.taxAmount,
    total: r.total,
    amountPaid: r.amountPaid,
    amountRefunded: r.amountRefunded,
    periodStart: iso(r.periodStart),
    periodEnd: iso(r.periodEnd),
    issuedAt: r.issuedAt.toISOString(),
    paidAt: iso(r.paidAt),
    closedAt: iso(r.closedAt),
    billingName: r.billingName,
    billingEmail: r.billingEmail,
    subscriptionId: r.subscriptionId,
    lines: lines
      .filter((l) => l.invoiceId === r.id)
      .map((l) => ({ id: l.id, kind: l.kind, description: l.description, quantity: l.quantity, unitAmount: l.unitAmount, amount: l.amount, periodStart: iso(l.periodStart), periodEnd: iso(l.periodEnd) })),
    attempts: attempts
      .filter((p) => p.invoiceId === r.id)
      .map((p) => ({ id: p.id, attempt: p.attempt, status: p.status, amount: p.amount, failureCode: p.failureCode, failureReason: p.failureReason, chargedAt: iso(p.chargedAt), createdAt: p.createdAt.toISOString() })),
  }));
}
