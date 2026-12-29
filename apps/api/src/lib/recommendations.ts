import { and, count, desc, eq, gte, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { activityEvents, contentLikes, muscles, profiles, programEnrollments, programs, skillProgress, skills, workoutLogs, workoutMuscles, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { MUSCLE_ZONE, MUSCLE_ZONE_ALIASES, MUSCLE_ZONE_LABEL } from '@dmtx/schemas';
import type { ActivityLevel, Difficulty, MuscleZone } from '@dmtx/schemas';
import { FULL_BODY_ZONES, recommend, type MemberSignals, type Piece, type Recommendations, type Why } from '@dmtx/core';
import { visibleEnrollment, visibleProgress } from './revisions';

// What the app's home picks for a member, the same for the app and for the admin's page of a member.

export type ContentType = 'workout' | 'program' | 'skill';

/** Content ids in rank order, per type. */
export type Ranked = Record<'workout' | 'program' | 'skill', string[]>;

/** `kind:id` keys, apart by kind and in the same order. */
export function rankedOf(keys: string[]): Ranked {
  const out: Ranked = { workout: [], program: [], skill: [] };
  for (const k of keys) {
    const [type, id] = k.split(':') as [ContentType, string];
    out[type].push(id);
  }
  return out;
}

/** Live rutinas, standalone or owned by a program / skill (their status follows the owner's). */
export const liveWorkout = and(eq(workouts.status, 'published'), isNull(workouts.deletedAt));

/** What a rutina counts for: itself when it is in the catalog, else the program it was written in or the skill that owns it. */
export const targetOf = (w: { id: string; ownerProgramId: string | null; ownerSkillId: string | null; listed: boolean }) =>
  w.listed ? `workout:${w.id}` : w.ownerProgramId ? `program:${w.ownerProgramId}` : w.ownerSkillId ? `skill:${w.ownerSkillId}` : `workout:${w.id}`;

/**
 * Rank rutinas, programs and skills by what they work. Each asked zone or
 * muscle is one criterion; content that meets more of them comes first («Brazos
 * + Espalda»: those working both, then those working one), then the one that
 * works them more (primary over secondary). A program or a skill works what its
 * rutinas work. `fullBody` keeps only content working four zones or more.
 * One indexed query on `workout_muscles` (plus one for «Cuerpo completo»).
 */
export async function rankByMuscles(
  db: Database,
  f: { zones: MuscleZone[]; muscles: string[]; fullBody: boolean },
): Promise<Ranked> {
  const all = await db.select({ id: muscles.id, slug: muscles.slug, zone: muscles.zone }).from(muscles);
  // Each criterion → the muscle ids that meet it.
  const criteria: Set<string>[] = [
    ...f.zones.map((z) => new Set(all.filter((m) => m.zone === z).map((m) => m.id))),
    ...f.muscles.map((slug) => new Set(all.filter((m) => m.slug === slug).map((m) => m.id))),
  ].filter((c) => c.size);
  const asked = [...new Set(criteria.flatMap((c) => [...c]))];

  const score = new Map<string, { met: Set<number>; primary: number }>();
  if (asked.length) {
    const rows = await db
      .select({
        id: workouts.id,
        ownerProgramId: workouts.ownerProgramId,
        ownerSkillId: workouts.ownerSkillId,
        listed: workouts.listed,
        muscleId: workoutMuscles.muscleId,
        role: workoutMuscles.role,
      })
      .from(workoutMuscles)
      .innerJoin(workouts, eq(workouts.id, workoutMuscles.workoutId))
      .where(and(inArray(workoutMuscles.muscleId, asked), liveWorkout));
    for (const r of rows) {
      const key = targetOf(r);
      const s = score.get(key) ?? { met: new Set<number>(), primary: 0 };
      criteria.forEach((c, i) => c.has(r.muscleId) && s.met.add(i));
      if (r.role === 'primary') s.primary += 1;
      score.set(key, s);
    }
  }

  let keep: Set<string> | null = null;
  if (f.fullBody) {
    const zoneOf = new Map(all.map((m) => [m.id, m.zone]));
    const rows = await db
      .select({ id: workouts.id, ownerProgramId: workouts.ownerProgramId, ownerSkillId: workouts.ownerSkillId, listed: workouts.listed, muscleId: workoutMuscles.muscleId })
      .from(workoutMuscles)
      .innerJoin(workouts, eq(workouts.id, workoutMuscles.workoutId))
      .where(and(eq(workoutMuscles.role, 'primary'), liveWorkout));
    const zones = new Map<string, Set<MuscleZone>>();
    for (const r of rows) {
      const z = zoneOf.get(r.muscleId);
      if (!z) continue;
      const key = targetOf(r);
      zones.set(key, (zones.get(key) ?? new Set()).add(z));
    }
    keep = new Set([...zones].filter(([, z]) => z.size >= FULL_BODY_ZONES).map(([k]) => k));
    // «Cuerpo completo» alone: every full-body piece, ranked by how much it covers.
    if (!asked.length) for (const k of keep) score.set(k, { met: new Set(), primary: zones.get(k)!.size });
  }

  const order = [...score]
    .filter(([k]) => !keep || keep.has(k))
    .sort(([, a], [, b]) => b.met.size - a.met.size || b.primary - a.primary);
  return rankedOf(order.map(([k]) => k));
}

/** The piece an admin featured last, if any is published. */
async function featuredPiece(db: Database): Promise<{ type: ContentType; id: string } | null> {
  const [w, p, s] = await Promise.all([
    db
      .select({ id: workouts.id, at: workouts.featuredAt })
      .from(workouts)
      .where(and(liveWorkout, isNotNull(workouts.featuredAt), eq(workouts.listed, true)))
      .orderBy(desc(workouts.featuredAt))
      .limit(1),
    db
      .select({ id: programs.id, at: programs.featuredAt })
      .from(programs)
      .where(and(eq(programs.status, 'published'), isNull(programs.deletedAt), isNotNull(programs.featuredAt)))
      .orderBy(desc(programs.featuredAt))
      .limit(1),
    db
      .select({ id: skills.id, at: skills.featuredAt })
      .from(skills)
      .where(and(eq(skills.status, 'published'), isNull(skills.deletedAt), isNotNull(skills.featuredAt)))
      .orderBy(desc(skills.featuredAt))
      .limit(1),
  ]);
  const all = [
    ...w.map((r) => ({ type: 'workout' as const, ...r })),
    ...p.map((r) => ({ type: 'program' as const, ...r })),
    ...s.map((r) => ({ type: 'skill' as const, ...r })),
  ].sort((a, b) => b.at!.getTime() - a.at!.getTime());
  return all[0] ? { type: all[0].type, id: all[0].id } : null;
}

const PERSONAL = new Set<Why>(['halfway', 'opened', 'searched', 'seen', 'liked', 'trained']);

const yearsSince = (isoDate: string | null) =>
  isoDate ? (Date.now() - new Date(`${isoDate}T00:00:00Z`).getTime()) / (365.25 * 86_400_000) : null;
const ACTIVITY_STEP: Record<ActivityLevel, number> = { sedentary: 0, light: 1, moderate: 2, active: 3, very_active: 4 };
/** The difficulty that suits each activity level. */
export const DIFFICULTY_STEP: Record<Difficulty, number> = { beginner: 0, intermediate: 1, advanced: 2 };
const fitFor = (a: ActivityLevel) => (ACTIVITY_STEP[a] <= 1 ? 0 : ACTIVITY_STEP[a] === 2 ? 1 : 2);

/** What a member liked, latest first. */
export const likesOf = (db: Database, userId: string) =>
  db.select().from(contentLikes).where(eq(contentLikes.userId, userId)).orderBy(desc(contentLikes.createdAt)).limit(200);

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Whether a word of `term` starts with `q`: «isquios» but not «tibial» finds «isquiotibiales». */
export const startsWord = (term: string, q: string) => ` ${fold(term)}`.includes(` ${fold(q)}`);

const DAY_MS = 86_400_000;
const daysAgo = (at: Date | string) => (Date.now() - new Date(at).getTime()) / DAY_MS;

/**
 * What a member does in the app, as the scoring takes it (`@dmtx/core`,
 * recommend.ts), and every published piece: their sessions, what they opened,
 * started, liked and searched for in the last 90 days, the programs and skills
 * they follow, and what people like them (gender, age, activity) trained in the
 * last 60. All at once: the home waits for it.
 */
async function signalsOf(db: Database, userId: string, inProgress: string | null): Promise<{ pieces: Piece[]; signals: MemberSignals }> {
  const since = (days: number) => new Date(Date.now() - days * DAY_MS);
  const owner = { id: workouts.id, ownerProgramId: workouts.ownerProgramId, ownerSkillId: workouts.ownerSkillId, listed: workouts.listed };
  const [[me], logs, mine, events, searches, likes, programsOf, skillsOf, wp, pp, sp, zones, allMuscles, [playing]] = await Promise.all([
    db.select({ gender: profiles.gender, dateOfBirth: profiles.dateOfBirth, activityLevel: profiles.activityLevel }).from(profiles).where(eq(profiles.userId, userId)).limit(1),
    // Everyone's finished sessions of live content, with who trained.
    db
      .select({ ...owner, gender: profiles.gender, dateOfBirth: profiles.dateOfBirth, activityLevel: profiles.activityLevel, n: count() })
      .from(workoutLogs)
      .innerJoin(workouts, eq(workouts.id, workoutLogs.workoutId))
      .leftJoin(profiles, eq(profiles.userId, workoutLogs.userId))
      .where(and(gte(workoutLogs.createdAt, since(60)), isNotNull(workoutLogs.completedAt), sql`${workoutLogs.userId} <> ${userId}`, liveWorkout))
      .groupBy(workouts.id, workouts.ownerProgramId, workouts.ownerSkillId, workouts.listed, profiles.gender, profiles.dateOfBirth, profiles.activityLevel),
    // Their own sessions, finished or left half-way.
    db
      .select({ ...owner, at: workoutLogs.createdAt, completedAt: workoutLogs.completedAt })
      .from(workoutLogs)
      .innerJoin(workouts, eq(workouts.id, workoutLogs.workoutId))
      .where(and(eq(workoutLogs.userId, userId), gte(workoutLogs.createdAt, since(90)))),
    // What they opened and started.
    db
      .select({ kind: activityEvents.kind, contentId: activityEvents.contentId, ...owner, times: count(), lastAt: sql<string>`max(${activityEvents.createdAt})` })
      .from(activityEvents)
      .leftJoin(workouts, eq(workouts.id, activityEvents.contentId))
      .where(and(eq(activityEvents.userId, userId), isNotNull(activityEvents.contentId), gte(activityEvents.createdAt, since(90))))
      .groupBy(activityEvents.kind, activityEvents.contentId, workouts.id, workouts.ownerProgramId, workouts.ownerSkillId, workouts.listed),
    db
      .select({ query: activityEvents.query, filters: activityEvents.filters, at: activityEvents.createdAt })
      .from(activityEvents)
      .where(and(eq(activityEvents.userId, userId), eq(activityEvents.kind, 'search'), gte(activityEvents.createdAt, since(90))))
      .orderBy(desc(activityEvents.createdAt))
      .limit(30),
    db
      .select({ kind: contentLikes.kind, contentId: contentLikes.contentId, ...owner })
      .from(contentLikes)
      .leftJoin(workouts, eq(workouts.id, contentLikes.contentId))
      .where(eq(contentLikes.userId, userId))
      .orderBy(desc(contentLikes.createdAt))
      .limit(200),
    db.select({ id: programEnrollments.programId, endedAt: programEnrollments.endedAt }).from(programEnrollments).where(and(eq(programEnrollments.userId, userId), visibleEnrollment)),
    db.select({ id: skillProgress.skillId, endedAt: skillProgress.completedAt }).from(skillProgress).where(and(eq(skillProgress.userId, userId), visibleProgress)),
    // Every published piece someone could be shown.
    db.select({ id: workouts.id, name: workouts.name, difficulty: workouts.difficulty, createdAt: workouts.createdAt }).from(workouts).where(and(liveWorkout, eq(workouts.listed, true))),
    db
      .select({ id: programs.id, name: programs.name, difficulty: programs.difficulty, createdAt: programs.createdAt })
      .from(programs)
      .where(and(eq(programs.status, 'published'), isNull(programs.deletedAt))),
    db
      .select({ id: skills.id, name: skills.name, difficulty: skills.difficulty, createdAt: skills.createdAt })
      .from(skills)
      .where(and(eq(skills.status, 'published'), isNull(skills.deletedAt))),
    // The zones each piece works as primary.
    db
      .selectDistinct({ ...owner, zone: muscles.zone })
      .from(workoutMuscles)
      .innerJoin(workouts, eq(workouts.id, workoutMuscles.workoutId))
      .innerJoin(muscles, eq(muscles.id, workoutMuscles.muscleId))
      .where(and(eq(workoutMuscles.role, 'primary'), liveWorkout)),
    db.select({ name: muscles.name, aliases: muscles.aliases, zone: muscles.zone }).from(muscles),
    inProgress ? db.select(owner).from(workouts).where(eq(workouts.id, inProgress)).limit(1) : [],
  ]);

  const zonesOf = new Map<string, Set<string>>();
  for (const r of zones) if (r.zone) zonesOf.set(targetOf(r), (zonesOf.get(targetOf(r)) ?? new Set()).add(r.zone));
  const named = [...wp.map((r) => ({ kind: 'workout' as const, ...r })), ...pp.map((r) => ({ kind: 'program' as const, ...r })), ...sp.map((r) => ({ kind: 'skill' as const, ...r }))].map((r) => ({
    key: `${r.kind}:${r.id}`,
    ...r,
  }));
  const pieces: Piece[] = named.map((r) => ({
    key: r.key,
    kind: r.kind,
    difficulty: r.difficulty ? DIFFICULTY_STEP[r.difficulty] : null,
    ageDays: daysAgo(r.createdAt),
    zones: [...(zonesOf.get(r.key) ?? [])],
  }));

  // An event or a like of a rutina counts for what the rutina is of.
  type OfRutina = { id: string | null; ownerProgramId: string | null; ownerSkillId: string | null; listed: boolean | null };
  const keyOf = (kind: ContentType, id: string, w: OfRutina) => (kind === 'workout' && w.id ? targetOf({ id: w.id, ownerProgramId: w.ownerProgramId, ownerSkillId: w.ownerSkillId, listed: !!w.listed }) : `${kind}:${id}`);

  const lastDone = new Map<string, number>();
  const lastStart = new Map<string, number>();
  const later = (m: Map<string, number>, key: string, ago: number) => m.set(key, Math.min(ago, m.get(key) ?? Infinity));
  for (const l of mine) later(l.completedAt ? lastDone : lastStart, targetOf(l), daysAgo(l.completedAt ?? l.at));
  const opened = new Map<string, { times: number; daysAgo: number }>();
  for (const e of events) {
    if (e.kind === 'search') continue;
    const key = keyOf(e.kind === 'view_program' ? 'program' : e.kind === 'view_skill' ? 'skill' : 'workout', e.contentId!, e);
    const ago = daysAgo(e.lastAt);
    if (e.kind === 'start_workout') later(lastStart, key, ago);
    else {
      const o = opened.get(key);
      opened.set(key, { times: (o?.times ?? 0) + e.times, daysAgo: Math.min(ago, o?.daysAgo ?? Infinity) });
    }
  }
  // Started a while ago (it may be going on right now) and not finished since.
  const IN_PROGRESS = 3 / 24;
  const halfway = [...lastStart].filter(([key, ago]) => ago > IN_PROGRESS && (lastDone.get(key) ?? Infinity) > ago);

  // What was searched for: the zones its words and filters name, and the pieces.
  const searchedZones: MemberSignals['searchedZones'] = [];
  const searched: MemberSignals['searched'] = [];
  for (const s of searches) {
    const ago = daysAgo(s.at);
    const q = s.query && s.query.length >= 3 ? s.query : null;
    const filters = new Set(s.filters ?? []);
    const found = new Set<string>();
    for (const z of MUSCLE_ZONE) if (filters.has(MUSCLE_ZONE_LABEL[z]) || (q && [MUSCLE_ZONE_LABEL[z], ...MUSCLE_ZONE_ALIASES[z]].some((t) => startsWord(t, q)))) found.add(z);
    for (const m of allMuscles) if (m.zone && (filters.has(m.name) || (q && [m.name, ...m.aliases].some((t) => startsWord(t, q))))) found.add(m.zone);
    for (const zone of found) searchedZones.push({ zone, daysAgo: ago });
    if (q) for (const p of named) if (startsWord(p.name, q)) searched.push({ key: p.key, daysAgo: ago });
  }

  // Each session of the others counts more the more its member is like this one.
  const myAge = yearsSince(me?.dateOfBirth ?? null);
  const popularity = new Map<string, number>();
  for (const r of logs) {
    let weight = 1;
    if (me?.gender && r.gender === me.gender) weight *= 3;
    const age = yearsSince(r.dateOfBirth);
    if (myAge !== null && age !== null && Math.abs(age - myAge) <= 7) weight *= 2;
    if (me?.activityLevel && r.activityLevel && Math.abs(ACTIVITY_STEP[r.activityLevel] - ACTIVITY_STEP[me.activityLevel]) <= 1) weight *= 2;
    const key = targetOf(r);
    popularity.set(key, (popularity.get(key) ?? 0) + weight * Number(r.n));
  }

  const follows = [...programsOf.map((p) => ({ key: `program:${p.id}`, ended: !!p.endedAt })), ...skillsOf.map((k) => ({ key: `skill:${k.id}`, ended: !!k.endedAt }))];
  return {
    pieces,
    signals: {
      trained: mine.flatMap((l) => (l.completedAt ? [{ key: targetOf(l), daysAgo: daysAgo(l.completedAt) }] : [])),
      liked: likes.map((l) => keyOf(l.kind, l.contentId, l)),
      halfway: halfway.map(([key, ago]) => ({ key, daysAgo: ago })),
      opened: [...opened].map(([key, o]) => ({ key, ...o })),
      searchedZones,
      searched,
      following: follows.filter((f) => !f.ended).map((f) => f.key),
      followed: follows.filter((f) => f.ended).map((f) => f.key),
      popularity,
      inProgress: playing ? targetOf(playing) : null,
      level: me?.activityLevel ? fitFor(me.activityLevel) : null,
    },
  };
}

export interface Picks extends Omit<Recommendations, 'hero'> {
  /** The top spot: what an admin featured, the same for everyone, or the first pick for this member. */
  hero: { key: string; why: Why | 'featured' } | null;
  liked: Set<string>;
}

/** What the app puts in front of a member; the same all day while they do nothing new. `inProgress`: the rutina half-way on their phone. */
export async function picksFor(db: Database, userId: string, inProgress: string | null = null): Promise<Picks> {
  const [featured, { pieces, signals }] = await Promise.all([featuredPiece(db), signalsOf(db, userId, inProgress)]);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date());
  const r = recommend(pieces, signals, `${userId}:${today}`);
  const liked = new Set(signals.liked);
  if (!featured) return { ...r, liked };
  // Under a featured piece, what would have been on top leads «Te puede gustar» (when it is about them).
  const key = `${featured.type}:${featured.id}`;
  const own = r.hero && PERSONAL.has(r.hero.why) && !signals.following.includes(r.hero.key) ? [r.hero] : [];
  return { ...r, hero: { key, why: 'featured' }, forYou: [...own, ...r.forYou].filter((p) => p.key !== key), liked };
}
