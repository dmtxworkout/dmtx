import { and, count, eq, inArray, isNotNull, sql, type SQL } from 'drizzle-orm';
import { activityEvents, profiles, programDays, programEnrollments, programRevisions, programs, setResults, skillLevels, skillProgress, skills, workoutLogs, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { REPORT_TIME_ZONE } from './activity-rollup';
import { dayProgressOf, revisionDaysOf } from './program-progress';
import { picksFor, rankedOf, type ContentType } from './recommendations';
import { visibleEnrollment } from './revisions';
import { tagsOfVariants } from './variants';

const unique = <T,>(xs: (T | null | undefined)[]) => [...new Set(xs.filter((x): x is T => x != null))];
const iso = (v: string | Date) => new Date(v).toISOString();
const newest = (dates: (string | null)[]) => dates.reduce<string | null>((a, d) => (d && (!a || new Date(d) > new Date(a)) ? d : a), null);

const LOG_AT = sql`coalesce(${workoutLogs.completedAt}, ${workoutLogs.createdAt})`;
const MINUTES = sql<number>`coalesce(round(sum(${workoutLogs.durationSeconds}) / 60.0), 0)::int`;

/** What the app's home shows this member: its top spot, then «Te puede gustar», each with why. */
async function loadRecommendations(db: Database, userId: string) {
  const { hero, forYou } = await picksFor(db, userId);
  const shown = [...(hero ? [{ ...hero, top: true }] : []), ...forYou.map((p) => ({ ...p, top: false }))];
  const ids = rankedOf(shown.map((x) => x.key));
  const names = await Promise.all(
    ([[workouts, ids.workout], [programs, ids.program], [skills, ids.skill]] as const).map(([table, wanted]) =>
      wanted.length ? db.select({ id: table.id, name: table.name }).from(table).where(inArray(table.id, wanted)) : [],
    ),
  );
  const nameOf = new Map(names.flat().map((n) => [n.id, n.name]));
  return shown.flatMap(({ key, why, top }) => {
    const [type, id] = key.split(':') as [ContentType, string];
    const name = nameOf.get(id);
    return name ? [{ type, id, name, why, top }] : [];
  });
}

export type ContentLink = { type: 'workout' | 'program' | 'skill'; id: string };

/** Where each of these opens in the portal, for those that still exist: a rutina written in a skill opens its skill. */
async function linksOf(db: Database, ids: string[]): Promise<Map<string, ContentLink>> {
  if (!ids.length) return new Map();
  const list = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
  const { rows } = await db.execute<{ id: string; type: ContentLink['type']; opens: string }>(sql`
    select w.id, case when w.owner_skill_id is null then 'workout' else 'skill' end as type, coalesce(w.owner_skill_id, w.id) as opens
      from workouts w left join skills s on s.id = w.owner_skill_id
      where w.deleted_at is null and s.deleted_at is null and w.id in (${list})
    union all select id, 'program', id from programs where deleted_at is null and id in (${list})
    union all select id, 'skill', id from skills where deleted_at is null and id in (${list})`);
  return new Map(rows.map((r) => [r.id, { type: r.type, id: r.opens }]));
}

/**
 * What the admin's user page sums up about a member. The database does the adding
 * up, so it's exact however long their history is: sessions come from workout_logs,
 * skill levels from skill_progress, what the app recommends them from the same place as its home (recommendations.ts). A
 * program's days count as they do in the app; a skill counts as done through the
 * sessions of its rutinas. The history
 * itself is paged: loadUserHistory.
 */
export async function loadUserActivity(db: Database, userId: string) {
  const [[summary], [lastEvent], [profile], progress, byRutina] = await Promise.all([
    db
      .select({
        sessions: count(),
        sessions30d: sql<number>`count(*) filter (where ${LOG_AT} > now() - interval '30 days')::int`,
        minutes: MINUTES,
        lastAt: sql<string | null>`max(${LOG_AT})`,
      })
      .from(workoutLogs)
      .where(and(eq(workoutLogs.userId, userId), isNotNull(workoutLogs.completedAt))),
    db.select({ at: sql<string | null>`max(${activityEvents.createdAt})` }).from(activityEvents).where(eq(activityEvents.userId, userId)),
    db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1),
    db.select().from(skillProgress).where(eq(skillProgress.userId, userId)),
    db
      .select({
        id: workoutLogs.workoutId,
        sessions: count(),
        lastAt: sql<string>`max(${LOG_AT})`,
      })
      .from(workoutLogs)
      .where(and(eq(workoutLogs.userId, userId), isNotNull(workoutLogs.completedAt), isNotNull(workoutLogs.workoutId)))
      .groupBy(workoutLogs.workoutId),
  ]);

  // Each rutina done.
  const logged = byRutina.filter((r): r is typeof r & { id: string } => r.id != null);
  const loggedIds = logged.map((r) => r.id);
  const membersOf = new Map<string, string[]>(loggedIds.map((id) => [id, [id]]));
  const doneIds = [...membersOf.keys()];
  const sessionsOf = (workoutIds: string[]) => {
    const ids = new Set(workoutIds.flatMap((id) => membersOf.get(id) ?? []));
    const rows = logged.filter((r) => ids.has(r.id));
    return { sessions: rows.reduce((n, r) => n + r.sessions, 0), lastAt: newest(rows.map((r) => r.lastAt)) };
  };

  // Programs: those they follow or followed. One of whose rutinas they only trained («Solo esta rutina») is not theirs.
  const [enrolled, byDay] = await Promise.all([
    db
      .select({ programId: programEnrollments.programId, startDate: programEnrollments.startDate, endedAt: programEnrollments.endedAt, snapshot: programRevisions.snapshot })
      .from(programEnrollments)
      .innerJoin(programRevisions, eq(programRevisions.id, programEnrollments.programRevisionId))
      .where(and(eq(programEnrollments.userId, userId), visibleEnrollment))
      // The one that is running first, then the latest.
      .orderBy(sql`${programEnrollments.endedAt} desc nulls first`),
    db
      .select({ dayId: workoutLogs.programDayId, programId: programDays.programId, sessions: count(), lastAt: sql<string>`max(${workoutLogs.completedAt})` })
      .from(workoutLogs)
      .leftJoin(programDays, eq(programDays.id, workoutLogs.programDayId))
      .where(and(eq(workoutLogs.userId, userId), isNotNull(workoutLogs.completedAt), isNotNull(workoutLogs.programDayId)))
      .groupBy(workoutLogs.programDayId, programDays.programId),
  ]);
  const programIds = unique(enrolled.map((e) => e.programId));
  const programRows = programIds.length ? await db.select({ id: programs.id, name: programs.name }).from(programs).where(inArray(programs.id, programIds)) : [];
  const programList = (
    await Promise.all(
      programRows.map(async (p) => {
        const following = enrolled.find((e) => e.programId === p.id)!;
        const days = await revisionDaysOf(db, following.snapshot);
        const progress = await dayProgressOf(db, userId, following.startDate, days);
        const training = days.filter((d) => d.workout && !d.day.isRestDay);
        const ids = new Set(days.map((d) => d.day.id));
        const mine = byDay.filter((d) => d.programId === p.id || ids.has(d.dayId!));
        const lastAt = newest(mine.map((d) => d.lastAt));
        return {
          id: p.id,
          name: p.name,
          sessions: mine.reduce((n, d) => n + d.sessions, 0),
          daysDone: training.filter((d) => progress.get(d.day.id)?.done).length,
          daysTotal: training.length,
          /** They stopped following it. */
          left: !!following.endedAt,
          lastAt: lastAt ? iso(lastAt) : null,
        };
      }),
    )
  ).sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? ''));

  // Skills: those started, by a level unlocked or a session on a level's rutina.
  const skillHits = doneIds.length
    ? // Only a rutina written in the skill says so: a linked one may have been done on its own or in a program.
      await db.selectDistinct({ id: skillLevels.skillId }).from(skillLevels).innerJoin(workouts, and(eq(workouts.id, skillLevels.workoutId), eq(workouts.ownerSkillId, skillLevels.skillId))).where(inArray(skillLevels.workoutId, doneIds))
    : [];
  const hitIds = skillHits.map((s) => s.id);
  const skillIds = unique([...hitIds, ...progress.map((p) => p.skillId)]);
  const [skillRows, levelRows] = skillIds.length
    ? await Promise.all([
        db.select({ id: skills.id, name: skills.name }).from(skills).where(inArray(skills.id, skillIds)),
        db.select({ skillId: skillLevels.skillId, workoutId: skillLevels.workoutId }).from(skillLevels).where(inArray(skillLevels.skillId, skillIds)),
      ])
    : [[], []];
  const skillList = skillRows
    .map((s) => {
      const levels = levelRows.filter((l) => l.skillId === s.id);
      const mine = progress.find((p) => p.skillId === s.id);
      const { sessions, lastAt } = sessionsOf(levels.map((l) => l.workoutId));
      return {
        id: s.id,
        name: s.name,
        sessions,
        level: Math.max(1, (mine?.unlockedLevelIds ?? []).length),
        levels: levels.length,
        completed: !!mine?.completedAt,
        lastAt: lastAt ? iso(lastAt) : null,
      };
    })
    .sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? ''));

  const recommended = await loadRecommendations(db, userId);
  const links = await linksOf(db, unique([...programIds, ...skillIds]));
  const withLink = <T extends { id: string }>(x: T) => ({ ...x, link: links.get(x.id) ?? null });

  const lastActive = newest([summary?.lastAt ?? null, lastEvent?.at ?? null]);

  return {
    summary: {
      sessions: summary?.sessions ?? 0,
      sessions30d: summary?.sessions30d ?? 0,
      minutes: summary?.minutes ?? 0,
      lastActiveAt: lastActive ? iso(lastActive) : null,
      lastSessionAt: summary?.lastAt ? iso(summary.lastAt) : null,
    },
    profile: {
      gender: profile?.gender ?? null,
      dateOfBirth: profile?.dateOfBirth ?? null,
      heightCm: profile?.heightCm ?? null,
      weightKg: profile?.weightKg ?? null,
      activityLevel: profile?.activityLevel ?? null,
    },
    programs: programList.map(withLink),
    skills: skillList.map(withLink),
    recommended,
  };
}

/** `session`: finished or not; `partial`: only those left half-way; `missed`: the searches that found nothing. */
export const HISTORY_TYPES = ['all', 'session', 'partial', 'view', 'start', 'search', 'missed'] as const;
export type HistoryType = (typeof HISTORY_TYPES)[number];
export const HISTORY_CONTENT = ['program', 'skill', 'workout', 'exercise'] as const;
export type HistoryContent = { type: (typeof HISTORY_CONTENT)[number]; id: string };
export interface HistoryFilters {
  type: HistoryType;
  /** Only what has to do with it: a program and a skill bring their own rutinas along. */
  content: HistoryContent | null;
  /** Days of Ecuador, both included. */
  from: string | null;
  to: string | null;
}

const EVENT_KINDS: Record<Exclude<HistoryType, 'all' | 'session' | 'partial'>, string[]> = {
  view: ['view_workout', 'view_program', 'view_skill'],
  start: ['start_workout'],
  search: ['search'],
  missed: ['search'],
};
const EVENT_CONTENT: Record<string, ContentLink['type']> = { view_workout: 'workout', start_workout: 'workout', view_program: 'program', view_skill: 'skill' };

type HistoryRow = {
  id: string;
  kind: string;
  title: string | null;
  completed: boolean | null;
  content_id: string | null;
  block: string | null;
  origin: 'program' | 'skill' | null;
  origin_name: string | null;
  seconds: number | null;
  query: string | null;
  filters: string[] | null;
  results: number | null;
  at: string;
};

/**
 * The exercises of the sessions of `l`: those it has marks of or, when it kept none
 * (a video class), those of its block as it is now.
 */
const blockExercises = sql`
  select i.exercise_id from workout_blocks b
  join block_groups g on g.workout_block_id = b.id or g.saved_block_id = b.saved_block_id
  join block_items i on i.group_id = g.id
  where b.id = l.workout_block_id and i.exercise_id is not null
    and not exists (select 1 from set_results m where m.workout_log_id = l.id)`;
const sessionExercises = sql`(select r.exercise_id from set_results r where r.workout_log_id = l.id union ${blockExercises})`;

/** Everything a member did that passes the filters, unordered; null when nothing can. */
function historyRows(userId: string, { type, content, from, to }: HistoryFilters): SQL | null {
  const owner = content?.type === 'program' ? sql`owner_program_id` : sql`owner_skill_id`;
  const within = (at: SQL) => sql`
    ${from ? sql`and ${at} >= (${from}::date)::timestamp at time zone ${REPORT_TIME_ZONE}` : sql``}
    ${to ? sql`and ${at} < (${to}::date + 1)::timestamp at time zone ${REPORT_TIME_ZONE}` : sql``}`;
  const parts: SQL[] = [];
  const sessionsOnly = type === 'session' || type === 'partial';
  if (type === 'all' || sessionsOnly) {
    const about = !content
      ? sql``
      : content.type === 'exercise'
        ? sql`and ${content.id}::uuid in ${sessionExercises}`
        : content.type === 'workout'
          ? sql`and l.workout_id = ${content.id}::uuid`
          : sql`and (${content.type === 'program' ? sql`d.program_id = ${content.id}::uuid or` : sql``} l.workout_id in (select id from workouts where ${owner} = ${content.id}::uuid))`;
    parts.push(sql`
      select l.id, 'session' as kind, l.workout_name as title, l.completed_at is not null as completed, l.workout_id as content_id, l.block_name as block,
             case when p.id is not null then 'program' when k.id is not null then 'skill' end as origin, coalesce(p.name, k.name) as origin_name,
             l.duration_seconds as seconds, null::text as query, null::jsonb as filters, null::int as results,
             coalesce(l.completed_at, l.created_at) as at
      from workout_logs l
      left join program_days d on d.id = l.program_day_id
      left join workouts w on w.id = l.workout_id
      -- The program of the day it was trained from, else whose the rutina is.
      left join programs p on p.id = coalesce(d.program_id, w.owner_program_id)
      left join skills k on k.id = w.owner_skill_id
      where l.user_id = ${userId} ${type === 'partial' ? sql`and l.completed_at is null` : sql``} ${about} ${within(sql`coalesce(l.completed_at, l.created_at)`)}`);
  }
  // An exercise is only known from the sessions.
  if (!sessionsOnly && content?.type !== 'exercise') {
    const kinds = type === 'all' ? null : EVENT_KINDS[type];
    const about = !content
      ? sql``
      : content.type === 'workout'
        ? sql`and e.content_id = ${content.id}::uuid`
        : sql`and (e.content_id = ${content.id}::uuid ${content.type === 'program' ? sql`or d.program_id = ${content.id}::uuid` : sql``} or e.content_id in (select id from workouts where ${owner} = ${content.id}::uuid))`;
    parts.push(sql`
      select e.id, e.kind::text as kind, e.content_name as title, null::boolean as completed, e.content_id, e.block_name as block,
             case when p.id is not null then 'program' when k.id is not null then 'skill' end as origin, coalesce(p.name, k.name) as origin_name,
             null::int as seconds, e.query, e.filters, e.results, e.created_at as at
      from activity_events e
      -- Of a start: whose it was, as a session's.
      left join program_days d on d.id = e.program_day_id
      left join workouts w on w.id = e.content_id and e.kind = 'start_workout'
      left join programs p on p.id = coalesce(d.program_id, w.owner_program_id)
      left join skills k on k.id = w.owner_skill_id
      where e.user_id = ${userId}
      ${kinds ? sql`and e.kind::text in (${sql.join(kinds.map((k) => sql`${k}`), sql`, `)})` : sql``}
      ${type === 'missed' ? sql`and coalesce(e.results, 0) = 0` : sql``}
      ${about} ${within(sql`e.created_at`)}`);
  }
  return parts.length ? sql.join(parts, sql` union all `) : null;
}

/** One page of what a member did, newest first, and how much there is in all. */
export async function loadUserHistory(db: Database, userId: string, { page, limit, ...filters }: HistoryFilters & { page: number; limit: number }) {
  const all = historyRows(userId, filters);
  if (!all) return { items: [], total: 0 };
  const [{ rows }, { rows: counted }] = await Promise.all([
    db.execute<HistoryRow>(sql`
      select * from (${all}) activity
      order by at desc, id desc
      limit ${limit} offset ${(page - 1) * limit}`),
    db.execute<{ total: number }>(sql`select count(*)::int as total from (${all}) activity`),
  ]);
  const links = await linksOf(db, unique(rows.map((r) => r.content_id)));

  return {
    items: rows.map((r) => ({
      id: r.id,
      type: r.kind === 'session' ? ('session' as const) : r.kind === 'search' ? ('search' as const) : r.kind === 'start_workout' ? ('start' as const) : ('view' as const),
      title: r.title,
      completed: r.completed,
      about: r.kind === 'session' ? ('workout' as const) : (EVENT_CONTENT[r.kind] ?? null),
      link: (r.content_id && links.get(r.content_id)) || null,
      block: r.block,
      origin: r.origin && r.origin_name ? { type: r.origin, name: r.origin_name } : null,
      minutes: r.seconds ? Math.max(1, Math.round(r.seconds / 60)) : null,
      query: r.query,
      filters: r.filters ?? [],
      results: r.results ?? 0,
      at: iso(r.at),
    })),
    total: counted[0]?.total ?? 0,
  };
}

/** What a member's history can be narrowed to: the programs, skills, rutinas and exercises that are in it. */
export async function loadHistoryContent(db: Database, userId: string) {
  const { rows } = await db.execute<{ type: HistoryContent['type']; id: string; name: string }>(sql`
    with mine as (
      select workout_id as id, workout_name as name, coalesce(completed_at, created_at) as at from workout_logs where user_id = ${userId} and workout_id is not null
      union all
      select content_id, content_name, created_at from activity_events where user_id = ${userId} and content_id is not null
    ),
    owned as (select w.id, w.owner_program_id, w.owner_skill_id from workouts w where w.id in (select id from mine))
    select 'program' as type, id, name from programs
      where id in (select id from mine union select owner_program_id from owned
        union select d.program_id from workout_logs l join program_days d on d.id = l.program_day_id where l.user_id = ${userId}
        union select d.program_id from activity_events e join program_days d on d.id = e.program_day_id where e.user_id = ${userId})
    union all
    select 'skill', id, name from skills where id in (select id from mine union select owner_skill_id from owned)
    union all
    -- By the name it had last: a skill's level carries its skill's.
    select 'workout', m.id, (array_agg(m.name order by m.at desc))[1] from mine m join owned o on o.id = m.id group by m.id
    union all
    select 'exercise', e.id, e.name from exercises e
      where e.id in (select x.exercise_id from workout_logs l cross join lateral ${sessionExercises} x where l.user_id = ${userId})
    order by name`);
  return rows;
}

/** One session of a member with its marks, in the order they were made; null when it isn't theirs. */
export async function loadUserSession(db: Database, userId: string, id: string) {
  const [l] = await db
    .select({ log: workoutLogs, program: programs.name, skill: skills.name })
    .from(workoutLogs)
    .leftJoin(programDays, eq(programDays.id, workoutLogs.programDayId))
    .leftJoin(workouts, eq(workouts.id, workoutLogs.workoutId))
    .leftJoin(programs, eq(programs.id, sql`coalesce(${programDays.programId}, ${workouts.ownerProgramId})`))
    .leftJoin(skills, eq(skills.id, workouts.ownerSkillId))
    .where(and(eq(workoutLogs.id, id), eq(workoutLogs.userId, userId)))
    .limit(1);
  if (!l) return null;
  const { log } = l;
  const [marks, links, tags] = await Promise.all([
    db.select().from(setResults).where(eq(setResults.workoutLogId, log.id)).orderBy(setResults.position),
    linksOf(db, unique([log.workoutId])),
    tagsOfVariants(db, unique([log.workoutVariantId])),
  ]);
  return {
    id: log.id,
    title: log.workoutName,
    completed: log.completedAt !== null,
    at: iso(log.completedAt ?? log.createdAt),
    startedAt: log.startedAt ? iso(log.startedAt) : null,
    link: (log.workoutId && links.get(log.workoutId)) || null,
    block: log.blockName,
    origin: l.program ? { type: 'program' as const, name: l.program } : l.skill ? { type: 'skill' as const, name: l.skill } : null,
    variant: (tags.get(log.workoutVariantId ?? '') ?? []).map((t) => t.name).join(', ') || null,
    mode: log.mode,
    format: log.format,
    seconds: log.durationSeconds,
    rounds: log.roundsCompleted,
    volumeKg: log.totalVolume,
    notes: log.notes,
    marks: marks.map((m) => ({
      id: m.id,
      // The same exercise may be on two lines of the block.
      line: m.blockItemId ?? m.exerciseId ?? m.exerciseName,
      exercise: m.exerciseName,
      round: m.round,
      set: m.setNumber,
      reps: m.reps,
      seconds: m.seconds,
      meters: m.distanceMeters,
      loadKg: m.loadKg,
    })),
  };
}
