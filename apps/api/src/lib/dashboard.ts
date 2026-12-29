import { sql } from 'drizzle-orm';
import type { Database } from '@dmtx/db';
import { REPORT_TIME_ZONE } from './activity-rollup';
import { discountOf } from './invoices';

/*
 * The numbers of the portal's Panel, straight from the billing, account and
 * training tables. A «subscriber» is someone who has paid: their episode counts
 * from its first paid invoice (a trial becomes paid in the same row) until it
 * ends; one whose renewal is being retried still counts. Revenue is what was
 * collected less what was given back, on the day it was paid. Admins' own
 * accounts and sessions are left out. Days are Ecuador's.
 */

const DAY_MS = 86_400_000;
const MAX_DAYS = 366 * 3;
export type Bucket = 'day' | 'week' | 'month';

const parse = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(parse(d) + n * DAY_MS);
/** A real day («2026-02-31» is none). */
const isDay = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s)) && iso(parse(s)) === s;

/** The period asked for, up to today; the last 30 days when it makes no sense. */
export function periodOf(from: string | undefined, to: string | undefined) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date());
  const end = isDay(to) && to < today ? to : today;
  const start = isDay(from) && from <= end && (parse(end) - parse(from)) / DAY_MS < MAX_DAYS ? from : addDays(end, -29);
  const days = (parse(end) - parse(start)) / DAY_MS + 1;
  return { from: start, to: end, days, previousFrom: addDays(start, -days), previousTo: addDays(start, -1) };
}

/** The period in days, weeks (from Monday) or calendar months; the first and last may be cut short. */
function bucketsOf(from: string, to: string, days: number): { bucket: Bucket; parts: { from: string; to: string }[] } {
  const bucket: Bucket = days <= 31 ? 'day' : days <= 184 ? 'week' : 'month';
  const parts: { from: string; to: string }[] = [];
  for (let at = from; at <= to; ) {
    const d = new Date(parse(at));
    const last =
      bucket === 'day'
        ? at
        : bucket === 'week'
          ? addDays(at, (7 - d.getUTCDay()) % 7)
          : iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
    const end = last < to ? last : to;
    parts.push({ from: at, to: end });
    at = addDays(end, 1);
  }
  return { bucket, parts };
}

/** How many times a year each period is charged, for the monthly estimate. */
const PER_YEAR: Record<string, number> = { day: 365, week: 365 / 7, month: 12, year: 1 };

type Period = ReturnType<typeof periodOf>;
const dayOf = (column: string) => sql`(${sql.raw(column)} at time zone ${REPORT_TIME_ZONE})::date`;

/** Conditions on a column's day: in the period or the one before it, and in the period itself. */
export const daysIn = (p: Period) => ({
  within: (column: string) => sql`${dayOf(column)} between ${p.previousFrom}::date and ${p.to}::date`,
  current: (column: string) => sql`${dayOf(column)} >= ${p.from}::date`,
});

/** Money and subscribers, in the period, before it and part by part: the Panel and the «Ingresos» report read the same. */
export async function trendOf(db: Database, p: Period) {
  const { within } = daysIn(p);
  const episodes = sql`
    select s.id, ${dayOf('min(i.paid_at)')} as joined, ${dayOf('s.ended_at')} as left_on
    from subscriptions s join invoices i on i.subscription_id = s.id and i.paid_at is not null
    group by s.id`;
  const [money, base, moves] = await Promise.all([
    db.execute<{ day: string; net: number; refunded: number; charges: number }>(sql`
      select ${dayOf('paid_at')}::text as day, sum(amount_paid - amount_refunded)::int as net, sum(amount_refunded)::int as refunded, count(*)::int as charges
      from invoices where paid_at is not null and amount_paid > 0 and ${within('paid_at')} group by 1`),
    db.execute<{ n: number }>(sql`
      select count(*)::int as n from (${episodes}) e where joined < ${p.from}::date and (left_on is null or left_on >= ${p.from}::date)`),
    db.execute<{ day: string; joined: number; left: number }>(sql`
      select day::text, sum(j)::int as joined, sum(l)::int as left from (
        select joined as day, 1 as j, 0 as l from (${episodes}) a
        union all select left_on, 0, 1 from (${episodes}) b where left_on is not null
      ) m where day between ${p.previousFrom}::date and ${p.to}::date group by 1`),
  ]);
  const sum = <T extends { day: string }>(rows: T[], key: keyof T, from: string, to: string) =>
    rows.reduce((n, r) => (r.day >= from && r.day <= to ? n + Number(r[key]) : n), 0);
  const { bucket, parts } = bucketsOf(p.from, p.to, p.days);
  const atStart = base.rows[0]?.n ?? 0;
  let subscribers = atStart;
  const series = parts.map((b) => {
    const joined = sum(moves.rows, 'joined', b.from, b.to);
    const left = sum(moves.rows, 'left', b.from, b.to);
    subscribers += joined - left;
    return { ...b, revenue: sum(money.rows, 'net', b.from, b.to), charges: sum(money.rows, 'charges', b.from, b.to), subscribers, joined, left };
  });
  const before = { joined: sum(moves.rows, 'joined', p.previousFrom, p.previousTo), left: sum(moves.rows, 'left', p.previousFrom, p.previousTo) };
  return {
    bucket,
    series,
    revenue: {
      total: sum(money.rows, 'net', p.from, p.to),
      previous: sum(money.rows, 'net', p.previousFrom, p.previousTo),
      refunded: sum(money.rows, 'refunded', p.from, p.to),
      charges: sum(money.rows, 'charges', p.from, p.to),
    },
    subscribers: { total: subscribers, atStart, joined: sum(moves.rows, 'joined', p.from, p.to), left: sum(moves.rows, 'left', p.from, p.to) },
    before: { ...before, atStart: atStart - before.joined + before.left },
  };
}

/** Today's paying subscribers by plan; `renewing` are the ones who will be charged again (not those who asked to stop), and `monthly` what they come to a month. */
export async function payingOf(db: Database) {
  const { rows } = await db.execute<{
    plan_id: string | null;
    unit_amount: number;
    interval_unit: string;
    interval_count: number;
    discount_type: 'percent' | 'fixed' | null;
    discount_value: number | null;
    n: number;
    renewing: number;
  }>(sql`
    select plan_id, unit_amount, interval_unit, interval_count, discount_type, discount_value, count(*)::int as n,
           count(*) filter (where not cancel_at_period_end)::int as renewing
    from subscriptions where kind = 'paid' and status in ('active', 'past_due')
    group by 1, 2, 3, 4, 5, 6`);
  return rows.map((r) => ({
    planId: r.plan_id,
    subscribers: r.n,
    renewing: r.renewing,
    monthly: r.renewing * (((r.unit_amount - discountOf(r.unit_amount, r.discount_type, r.discount_value)) * (PER_YEAR[r.interval_unit] ?? 12)) / r.interval_count / 12),
  }));
}

export async function dashboardOf(db: Database, askedFrom?: string, askedTo?: string) {
  const p = periodOf(askedFrom, askedTo);
  const { within, current } = daysIn(p);
  // One session is one person doing one rutina on one day (the log has a row per block).
  const sessions = sql`
    select l.user_id, l.workout_id, l.workout_name, ${dayOf('coalesce(l.completed_at, l.created_at)')} as day
    from workout_logs l join "user" u on u.id = l.user_id
    where u.role <> 'admin' and ${within('coalesce(l.completed_at, l.created_at)')}
    group by 1, 2, 3, 4`;

  const [trend, paying, accounts, training, trained, trials] = await Promise.all([
    trendOf(db, p),
    payingOf(db),
    db.execute<{ now: number; before: number }>(sql`
      select count(*) filter (where ${current('created_at')})::int as now, count(*) filter (where not ${current('created_at')})::int as before
      from "user" where role <> 'admin' and ${within('created_at')}`),
    db.execute<{ people: number; before: number; sessions: number }>(sql`
      select count(distinct user_id) filter (where day >= ${p.from}::date)::int as people,
             count(distinct user_id) filter (where day < ${p.from}::date)::int as before,
             count(*) filter (where day >= ${p.from}::date)::int as sessions
      from (${sessions}) s`),
    db.execute<{ id: string | null; name: string; skill_id: string | null; sessions: number; people: number }>(sql`
      select w.id, coalesce(w.name, max(s.workout_name)) as name, w.owner_skill_id as skill_id, count(*)::int as sessions, count(distinct s.user_id)::int as people
      from (${sessions}) s left join workouts w on w.id = s.workout_id and w.deleted_at is null
      where s.day >= ${p.from}::date
      group by w.id, case when w.id is null then s.workout_name end
      order by 4 desc, 5 desc, 2 limit 6`),
    db.execute<{ n: number; with_card: number }>(sql`
      select count(*)::int as n, count(default_payment_method_id)::int as with_card
      from subscriptions s join "user" u on u.id = s.user_id where s.status = 'trialing' and u.role <> 'admin'`),
  ]);

  return {
    from: p.from,
    to: p.to,
    previousFrom: p.previousFrom,
    previousTo: p.previousTo,
    bucket: trend.bucket,
    /** `monthly` is what today's subscribers come to a month. */
    revenue: { ...trend.revenue, monthly: Math.round(paying.reduce((n, r) => n + r.monthly, 0)) },
    subscribers: trend.subscribers,
    accounts: { total: accounts.rows[0]?.now ?? 0, previous: accounts.rows[0]?.before ?? 0 },
    trials: { total: trials.rows[0]?.n ?? 0, withCard: trials.rows[0]?.with_card ?? 0 },
    training: { people: training.rows[0]?.people ?? 0, previous: training.rows[0]?.before ?? 0, sessions: training.rows[0]?.sessions ?? 0 },
    series: trend.series,
    trained: trained.rows.map((r) => ({ workoutId: r.id, skillId: r.skill_id, name: r.name, sessions: r.sessions, people: r.people })),
  };
}

const NAMES = 3;
const DRAFTS = 6;
/** Enough to tell a new one from the ones already seen. */
const IDS = 200;

/**
 * What waits for the admin now, whatever the period: charges the bank refused,
 * people about to lose access, content the app shows incomplete; and what is
 * not published yet, last touched first.
 */
export async function pendingOf(db: Database) {
  const [{ rows: attention }, { rows: plans }, { rows: drafts }] = await Promise.all([
    db.execute<{ key: string; count: number; ids: string[]; examples: { kind: string; id: string; name: string; at: string | null }[] }>(sql`
      with found as (
        select 'past_due' as key, 'user' as kind, u.id::text as id, coalesce(nullif(u.name, ''), u.email) as name, s.next_charge_date::timestamptz as at
          from subscriptions s join "user" u on u.id = s.user_id where s.status = 'past_due'
        union all
        select 'leaving', 'user', u.id, coalesce(nullif(u.name, ''), u.email), s.current_period_end
          from subscriptions s join "user" u on u.id = s.user_id
          where s.kind = 'paid' and s.status = 'active' and s.cancel_at_period_end
        union all
        select 'trials_ending', 'user', u.id, coalesce(nullif(u.name, ''), u.email), s.trial_end
          from subscriptions s join "user" u on u.id = s.user_id
          where s.status = 'trialing' and s.default_payment_method_id is null and u.role <> 'admin'
            and s.trial_end between now() and now() + interval '3 days'
        union all
        select 'failed_media', 'media', id::text, name, created_at from media_assets where processing_status = 'failed' and deleted_at is null
        union all
        select distinct 'empty_days', 'program', p.id::text, p.name, p.updated_at
          from programs p join program_days d on d.program_id = p.id
          where p.status = 'published' and p.deleted_at is null and not d.is_rest_day and d.workout_id is null
        union all
        select 'no_cover_program', 'program', id::text, name, updated_at from programs where status = 'published' and deleted_at is null and thumbnail_asset_id is null
        union all
        select 'no_cover_skill', 'skill', id::text, name, updated_at from skills where status = 'published' and deleted_at is null and thumbnail_asset_id is null
        union all
        select 'no_cover_workout', 'workout', id::text, name, updated_at from workouts
          where status = 'published' and deleted_at is null and thumbnail_asset_id is null and listed and owner_skill_id is null
        union all
        select 'no_video', 'exercise', id::text, name, updated_at from exercises where deleted_at is null and archived_at is null and demo_video_asset_id is null
        union all
        select 'no_muscles', 'exercise', e.id::text, e.name, e.updated_at from exercises e
          where e.deleted_at is null and e.archived_at is null and not exists (select 1 from exercise_muscles m where m.exercise_id = e.id)
      )
      select key, count(*)::int as count,
             to_jsonb((array_agg(id order by at desc, name))[1:${sql.raw(String(IDS))}]) as ids,
             to_jsonb((array_agg(jsonb_build_object('kind', kind, 'id', id, 'name', name, 'at', at) order by at, name))[1:${sql.raw(String(NAMES))}]) as examples
      from found group by key`),
    db.execute<{ n: number }>(sql`select count(*)::int as n from plans where active`),
    db.execute<{ kind: 'workout' | 'program' | 'skill'; id: string; draft_id: string | null; name: string; version: string | null; at: string; total: number }>(sql`
      select *, count(*) over ()::int as total from (
        select 'workout' as kind, id, null::uuid as draft_id, name, null as version, updated_at as at from workouts
          where status = 'draft' and deleted_at is null and owner_skill_id is null and (listed or owner_program_id is null)
        union all select 'program', id, null, name, null, updated_at from programs where status = 'draft' and deleted_at is null
        union all select 'skill', id, null, name, null, updated_at from skills where status = 'draft' and deleted_at is null
        union all select 'workout', w.id, d.id, w.name, d.name, d.updated_at from workout_drafts d join workouts w on w.id = d.workout_id
          where w.status <> 'draft' and w.deleted_at is null and w.owner_skill_id is null
        union all select 'program', p.id, d.id, p.name, d.name, d.updated_at from program_drafts d join programs p on p.id = d.program_id where p.status <> 'draft' and p.deleted_at is null
        union all select 'skill', s.id, d.id, s.name, d.name, d.updated_at from skill_drafts d join skills s on s.id = d.skill_id where s.status <> 'draft' and s.deleted_at is null
      ) x order by at desc limit ${DRAFTS}`),
  ]);

  if (!plans[0]?.n) attention.push({ key: 'no_plans', count: 1, ids: ['no_plans'], examples: [] });
  return {
    attention,
    drafts: drafts.map((d) => ({ kind: d.kind, id: d.id, draftId: d.draft_id, name: d.name, version: d.version, updatedAt: new Date(d.at).toISOString() })),
    draftsTotal: drafts[0]?.total ?? 0,
  };
}
