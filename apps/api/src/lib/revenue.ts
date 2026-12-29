import { sql } from 'drizzle-orm';
import type { Database } from '@dmtx/db';
import { daysIn, payingOf, periodOf, trendOf } from './dashboard';

/*
 * «Reportes → Ingresos»: the Panel's money (the same figures, `trendOf`) looked
 * into: by plan, first charges against renewals, how many cancel, and what the
 * bank refused. And the charges themselves, for the CSV.
 */

export async function revenueOf(db: Database, askedFrom?: string, askedTo?: string) {
  const p = periodOf(askedFrom, askedTo);
  const { within, current } = daysIn(p);
  const [trend, paying, { rows: charged }, { rows: plans }, { rows: refused }] = await Promise.all([
    trendOf(db, p),
    payingOf(db),
    // A first charge is the first one paid in its subscription; coming back later is a first one again.
    db.execute<{ plan_id: string | null; first: boolean; net: number; charges: number }>(sql`
      select s.plan_id, i.nth = 1 as first, sum(i.amount_paid - i.amount_refunded)::int as net, count(*)::int as charges
      from (
        select *, row_number() over (partition by coalesce(subscription_id::text, id::text) order by paid_at, id) as nth
        from invoices where paid_at is not null and amount_paid > 0
      ) i left join subscriptions s on s.id = i.subscription_id
      where ${within('i.paid_at')} and ${current('i.paid_at')}
      group by 1, 2`),
    db.execute<{ id: string; name: string; amount_cents: number; interval_unit: string; interval_count: number; active: boolean }>(sql`
      select id, name, amount_cents, interval_unit, interval_count, active from plans order by active desc, amount_cents`),
    // Invoices the bank refused at least once in these days, and what became of them.
    db.execute<{ now: boolean; n: number; recovered: number; retrying: number; owed: number }>(sql`
      select now, count(*)::int as n, count(*) filter (where paid_at is not null)::int as recovered,
             count(*) filter (where status = 'open')::int as retrying, coalesce(sum(total) filter (where status = 'open'), 0)::int as owed
      from (
        select i.id, i.status, i.paid_at, i.total, ${current('y.created_at')} as now
        from payments y join invoices i on i.id = y.invoice_id
        where y.status = 'failed' and ${within('y.created_at')} group by 1, 2, 3, 4, 5
      ) r group by 1`),
  ]);

  const total = <T,>(rows: T[], of: (r: T) => number) => rows.reduce((n, r) => n + of(r), 0);
  const byPlan = (id: string | null) => {
    const money = charged.filter((r) => r.plan_id === id);
    const now = paying.filter((r) => r.planId === id);
    return {
      revenue: total(money, (r) => r.net),
      charges: total(money, (r) => r.charges),
      subscribers: total(now, (r) => r.subscribers),
      monthly: Math.round(total(now, (r) => r.monthly)),
    };
  };
  const byKind = (first: boolean) => {
    const rows = charged.filter((r) => r.first === first);
    return { revenue: total(rows, (r) => r.net), charges: total(rows, (r) => r.charges) };
  };
  const now = refused.find((r) => r.now);
  return {
    from: p.from,
    to: p.to,
    previousFrom: p.previousFrom,
    previousTo: p.previousTo,
    bucket: trend.bucket,
    series: trend.series,
    revenue: trend.revenue,
    /** Today, whatever the period. */
    monthly: { total: Math.round(total(paying, (r) => r.monthly)), subscribers: total(paying, (r) => r.renewing) },
    subscribers: trend.subscribers,
    previousSubscribers: trend.before,
    refused: { total: now?.n ?? 0, previous: refused.find((r) => !r.now)?.n ?? 0, recovered: now?.recovered ?? 0, retrying: now?.retrying ?? 0, owed: now?.owed ?? 0 },
    first: byKind(true),
    renewals: byKind(false),
    plans: [
      ...plans.map((r) => ({ id: r.id as string | null, name: r.name as string | null, amount: r.amount_cents, intervalUnit: r.interval_unit, intervalCount: r.interval_count, active: r.active, ...byPlan(r.id) })),
      // Taken with a plan deleted since.
      { id: null, name: null, amount: 0, intervalUnit: 'month', intervalCount: 1, active: false, ...byPlan(null) },
    ].filter((r) => r.active || r.charges > 0 || r.subscribers > 0),
  };
}

/** Every charge collected in the period, oldest first. */
export async function chargesOf(db: Database, askedFrom?: string, askedTo?: string) {
  const p = periodOf(askedFrom, askedTo);
  const { within, current } = daysIn(p);
  const { rows } = await db.execute<{
    number: string;
    paid_at: string;
    name: string | null;
    email: string | null;
    plan: string | null;
    period_start: string | null;
    period_end: string | null;
    subtotal: number;
    discount: number;
    paid: number;
    refunded: number;
    currency: string;
  }>(sql`
    select i.number, i.paid_at, i.billing_name as name, i.billing_email as email,
           coalesce(p.name, (select l.description from invoice_lines l where l.invoice_id = i.id order by l.position limit 1)) as plan,
           i.period_start, i.period_end, i.subtotal, i.discount_amount as discount, i.amount_paid as paid, i.amount_refunded as refunded, i.currency
    from invoices i left join subscriptions s on s.id = i.subscription_id left join plans p on p.id = s.plan_id
    where i.paid_at is not null and i.amount_paid > 0 and ${within('i.paid_at')} and ${current('i.paid_at')}
    order by i.paid_at, i.number`);
  const iso = (at: string | null) => (at ? new Date(at).toISOString() : null);
  return {
    from: p.from,
    to: p.to,
    charges: rows.map((r) => ({
      number: r.number,
      paidAt: iso(r.paid_at)!,
      name: r.name,
      email: r.email,
      plan: r.plan,
      periodStart: iso(r.period_start),
      periodEnd: iso(r.period_end),
      subtotal: r.subtotal,
      discount: r.discount,
      paid: r.paid,
      refunded: r.refunded,
      currency: r.currency,
    })),
  };
}
