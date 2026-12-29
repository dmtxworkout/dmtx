import { sql } from 'drizzle-orm';
import { activityDaily } from '@dmtx/db';
import { createApp } from '../lib/openapi';
import { REPORT_TIME_ZONE, rollupActivity } from '../lib/activity-rollup';
import { dashboardOf, pendingOf } from '../lib/dashboard';
import { chargesOf, revenueOf } from '../lib/revenue';
import { requireAdmin } from '../middleware/auth';

const TOP = 20;

export const reportsRoute = createApp();
reportsRoute.use('*', requireAdmin);

/** GET /api/reports/dashboard?from=2026-12-01&to=2026-12-28 — the Panel's numbers in that period, next to the one just before it. */
reportsRoute.get('/dashboard', async (c) => c.json(await dashboardOf(c.get('db'), c.req.query('from'), c.req.query('to'))));

/** GET /api/reports/revenue?from&to — the «Ingresos» report: the period's money by plan and kind of charge, who cancels and what was refused. */
reportsRoute.get('/revenue', async (c) => c.json(await revenueOf(c.get('db'), c.req.query('from'), c.req.query('to'))));

/** GET /api/reports/revenue/charges?from&to — each charge collected in the period, for the CSV. */
reportsRoute.get('/revenue/charges', async (c) => c.json(await chargesOf(c.get('db'), c.req.query('from'), c.req.query('to'))));

/** GET /api/reports/pending — what needs the admin's attention now, and what is not published yet. */
reportsRoute.get('/pending', async (c) => c.json(await pendingOf(c.get('db'))));

type Row = { metric: string; key: string; label: string; total: number; people: number };

/** GET /api/reports/activity?days=7|30|90 — what everyone searches, opens and trains, from the daily summary. */
reportsRoute.get('/activity', async (c) => {
  const db = c.get('db');
  const days = [7, 30, 90].includes(Number(c.req.query('days'))) ? Number(c.req.query('days')) : 30;
  const [{ rows }, [fresh]] = await Promise.all([
    db.execute<Row>(sql`
      with period as (select (now() at time zone ${REPORT_TIME_ZONE})::date - ${days}::int as after),
      ranked as (
        select metric, key, (array_agg(label order by day desc))[1] as label, sum(count)::int as total,
               row_number() over (partition by metric order by sum(count) desc, key) as rank
        from activity_daily, period
        where day > period.after
        group by metric, key
      )
      select r.metric, r.key, r.label, r.total, count(distinct u.user_id)::int as people
      from ranked r
      left join activity_daily_users u on u.metric = r.metric and u.key = r.key and u.day > (select after from period)
      where r.rank <= ${TOP}
      group by r.metric, r.key, r.label, r.total
      order by r.metric, r.total desc, r.key`),
    db.select({ at: sql<string | null>`max(${activityDaily.updatedAt})` }).from(activityDaily),
  ]);
  const of = (...metrics: string[]) => rows.filter((r) => metrics.includes(r.metric));
  const item = (r: Row) => ({ key: r.key, label: r.label, total: r.total, people: r.people });
  return c.json({
    days,
    updatedAt: fresh?.at ? new Date(fresh.at).toISOString() : null,
    searches: of('search').map(item),
    emptySearches: of('search_empty').map(item),
    filters: of('filter').map(item),
    opened: of('view_workout', 'view_program', 'view_skill')
      .map((r) => ({ ...item(r), type: r.metric === 'view_program' ? ('program' as const) : r.metric === 'view_skill' ? ('skill' as const) : ('workout' as const) }))
      .sort((a, b) => b.total - a.total)
      .slice(0, TOP),
    trained: of('session').map(item),
  });
});

/** POST /api/reports/activity/refresh — adds up the latest now instead of waiting for tonight. */
reportsRoute.post('/activity/refresh', async (c) => {
  await rollupActivity(c.get('db'));
  return c.json({ ok: true });
});
