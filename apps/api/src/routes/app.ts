import { and, count, desc, eq, gte, inArray, isNull, or, sql, type AnyColumn } from 'drizzle-orm';
import {
  activityEvents,
  equipment,
  exerciseEquipment,
  exercises,
  muscles,
  profiles,
  programDays,
  programs,
  setResults,
  skillLevels,
  skillProgress,
  skills,
  verification,
  workoutBlocks,
  workoutItems,
  workoutLogs,
  workoutMuscles,
  workouts,
} from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { sendEmailCode } from '@dmtx/auth';
import { MUSCLE_ZONE, MUSCLE_ZONE_ALIASES, MUSCLE_ZONE_LABEL, createWorkoutLogSchema, trackActivitySchema, updateProfileSchema } from '@dmtx/schemas';
import type { MuscleZone, SkillGoal } from '@dmtx/schemas';
import { FULL_BODY_ZONES } from '@dmtx/core';
import { createApp } from '../lib/openapi';
import { nestBlocks, type Nested } from './workouts';
import { tagsForExercises } from './taxonomy';
import { resolveMediaUrls } from '../lib/media';
import type { ResolvedMedia } from '../lib/media';
import { resolveEntitlement } from '../lib/entitlement';
import { requireAccess, requireUser } from '../middleware/auth';
import type { Env } from '../env';

type WorkoutRow = typeof workouts.$inferSelect;
type ProgramRow = typeof programs.$inferSelect;
type SkillRow = typeof skills.$inferSelect;
type ExerciseRow = typeof exercises.$inferSelect;

const url = (m: Map<string, ResolvedMedia>, id: string | null): string | null =>
  id ? (m.get(id)?.url ?? null) : null;
const duration = (m: Map<string, ResolvedMedia>, id: string | null): number | null =>
  id ? (m.get(id)?.durationSeconds ?? null) : null;

const mins = (seconds: number | null): number | null =>
  seconds ? Math.max(1, Math.round(seconds / 60)) : null;

/** "AMRAP · 18 min" style row subtitle. */
function workoutMeta(w: WorkoutRow): string {
  const parts: string[] = [];
  if (w.isGuided && w.format) parts.push(w.format.toUpperCase());
  if (w.hasVideo) parts.push('Video');
  const m = mins(w.estimatedDurationSeconds);
  if (m) parts.push(`${m} min`);
  return parts.join(' · ');
}

function workoutCard(w: WorkoutRow, thumb: string | null) {
  return {
    id: w.id,
    kind: 'workout' as const,
    slug: w.slug,
    name: w.name,
    format: w.format,
    difficulty: w.difficulty,
    durationSeconds: w.estimatedDurationSeconds,
    thumbnailUrl: thumb,
    tag: 'RUTINA',
    ratio: '16/9',
    meta: workoutMeta(w),
    progressPct: 0,
  };
}

function programCard(p: ProgramRow, thumb: string | null, dayCount: number) {
  const weeks = Math.ceil(dayCount / 7);
  return {
    id: p.id,
    kind: 'program' as const,
    slug: p.slug,
    name: p.name,
    difficulty: p.difficulty,
    durationDays: dayCount,
    weeks,
    thumbnailUrl: thumb,
    tag: 'PROGRAMA',
    ratio: '2/3',
    meta: weeks ? `${weeks} sem` : '',
    progressPct: 0,
  };
}

function skillCard(s: SkillRow, thumb: string | null, levels: number, unlocked = 1) {
  return {
    id: s.id,
    kind: 'skill' as const,
    slug: s.slug,
    name: s.name,
    difficulty: s.difficulty,
    levelCount: levels,
    thumbnailUrl: thumb,
    tag: 'HABILIDAD',
    ratio: '1/1',
    meta: levels ? `${levels} nivel${levels === 1 ? '' : 'es'}` : '',
    // Levels passed (the current one is in progress): 2 of 5 unlocked → 1 done.
    progressPct: levels > 1 ? Math.round(((unlocked - 1) / levels) * 100) : 0,
  };
}

// --- Skill goals: the user's best marks and what they unlock ------------------

type Marks = { reps: number; seconds: number; distance: number; loads: { kg: number; reps: number }[] };
/** One logged session's best marks per exercise. */
type Session = Map<string, Marks>;

/**
 * The user's sessions of each of these workouts (a skill level's rutina), each
 * with its best mark per exercise. A level's goals count only when they are all
 * met in one session of the level's own rutina.
 */
async function levelSessions(db: Database, userId: string, workoutIds: string[]): Promise<Map<string, Session[]>> {
  const out = new Map<string, Session[]>();
  if (!workoutIds.length) return out;
  const rows = await db
    .select({
      logId: workoutLogs.id,
      workoutId: workoutLogs.workoutId,
      exerciseId: setResults.exerciseId,
      reps: setResults.reps,
      seconds: setResults.seconds,
      distance: setResults.distanceMeters,
      loadKg: setResults.loadKg,
    })
    .from(setResults)
    .innerJoin(workoutLogs, eq(workoutLogs.id, setResults.workoutLogId))
    .where(and(eq(workoutLogs.userId, userId), inArray(workoutLogs.workoutId, workoutIds)));
  const byLog = new Map<string, { workoutId: string; session: Session }>();
  for (const r of rows) {
    if (!r.exerciseId || !r.workoutId) continue;
    const log = byLog.get(r.logId) ?? { workoutId: r.workoutId, session: new Map() };
    byLog.set(r.logId, log);
    const m = log.session.get(r.exerciseId) ?? { reps: 0, seconds: 0, distance: 0, loads: [] };
    if (r.reps) m.reps = Math.max(m.reps, r.reps);
    if (r.seconds) m.seconds = Math.max(m.seconds, r.seconds);
    if (r.distance) m.distance = Math.max(m.distance, r.distance);
    if (r.loadKg) m.loads.push({ kg: r.loadKg, reps: r.reps ?? 1 });
    log.session.set(r.exerciseId, m);
  }
  for (const { workoutId, session } of byLog.values()) out.set(workoutId, [...(out.get(workoutId) ?? []), session]);
  return out;
}

/** The best the user did towards a goal in a session, in the goal's own metric (null = not tried). */
function bestFor(goal: SkillGoal, session: Session | undefined): number | null {
  const m = session?.get(goal.exerciseId);
  if (!m) return null;
  switch (goal.metric) {
    case 'reps':
      return m.reps || null;
    case 'time_seconds':
      return m.seconds || null;
    case 'distance_meters':
      return m.distance || null;
    case 'load_kg': {
      const eligible = m.loads.filter((l) => l.reps >= (goal.reps ?? 1));
      return eligible.length ? Math.max(...eligible.map((l) => l.kg)) : null;
    }
  }
}

const goalMet = (goal: SkillGoal, session: Session | undefined) => (bestFor(goal, session) ?? 0) >= goal.value;

/** A session in which every goal of the level was met, if any. */
const passingSession = (goals: SkillGoal[], sessions: Session[]) =>
  goals.length ? sessions.find((s) => goals.every((g) => goalMet(g, s))) : undefined;

/**
 * The session to show the user's progress from: the passing one, else the one
 * that met the most goals (then got closest to the rest).
 */
function bestSession(goals: SkillGoal[], sessions: Session[]): Session | undefined {
  const score = (s: Session) =>
    goals.reduce((n, g) => n + (goalMet(g, s) ? 1000 : Math.min(1, (bestFor(g, s) ?? 0) / g.value)), 0);
  let best: Session | undefined;
  for (const s of sessions) if (!best || score(s) > score(best)) best = s;
  return best;
}

/** Levels of a skill the user has unlocked (1 = only the first). */
async function unlockedLevels(db: Database, userId: string, skillId: string): Promise<number> {
  const [row] = await db
    .select({ n: skillProgress.unlockedLevels })
    .from(skillProgress)
    .where(and(eq(skillProgress.userId, userId), eq(skillProgress.skillId, skillId)))
    .limit(1);
  return row?.n ?? 1;
}

/**
 * After a session of a skill level's rutina: while the user's current level has
 * a session in which all its goals were met, the next one unlocks.
 */
async function advanceSkills(db: Database, userId: string, workoutId: string) {
  const levels = await db
    .select({ level: skillLevels })
    .from(skillLevels)
    .innerJoin(skills, eq(skills.id, skillLevels.skillId))
    .where(and(eq(skills.status, 'published'), isNull(skills.deletedAt)))
    .orderBy(skillLevels.skillId, skillLevels.position);
  const bySkill = new Map<string, (typeof levels)[number]['level'][]>();
  for (const { level } of levels) bySkill.set(level.skillId, [...(bySkill.get(level.skillId) ?? []), level]);
  for (const [skillId, lvls] of bySkill) {
    if (!lvls.some((l) => l.workoutId === workoutId)) continue;
    let unlocked = await unlockedLevels(db, userId, skillId);
    const sessions = await levelSessions(db, userId, lvls.map((l) => l.workoutId));
    let advanced = false;
    while (unlocked < lvls.length) {
      const current = lvls[unlocked - 1]!;
      if (!passingSession(current.unlockGoals, sessions.get(current.workoutId) ?? [])) break;
      unlocked += 1;
      advanced = true;
    }
    if (!advanced) continue;
    await db
      .insert(skillProgress)
      .values({ userId, skillId, unlockedLevels: unlocked })
      .onConflictDoUpdate({ target: [skillProgress.userId, skillProgress.skillId], set: { unlockedLevels: unlocked, updatedAt: new Date() } });
  }
}

/** Compact workout reference embedded in program days / skill levels. */
function workoutSummary(w: WorkoutRow, thumb: string | null) {
  return {
    id: w.id,
    slug: w.slug,
    name: w.name,
    hasVideo: w.hasVideo,
    isGuided: w.isGuided,
    format: w.format,
    difficulty: w.difficulty,
    durationSeconds: w.estimatedDurationSeconds,
    thumbnailUrl: thumb,
    meta: workoutMeta(w),
  };
}

interface CatalogFilter {
  /** Whose progress the skill cards show. */
  userId?: string;
  q?: string;
  types: Array<'workout' | 'program' | 'skill'>;
  limit: number;
  /** Only rutinas whose exercises need that equipment (slug). */
  equipment?: string;
  /** Only rutinas with a video class / only rutinas the app can guide (both may be set). */
  video?: boolean;
  guided?: boolean;
  /**
   * Content ranked by what it works (zones / muscles / «Cuerpo completo»):
   * only these ids, best first. Built by `rankByMuscles`.
   */
  ranked?: Ranked;
}

type Tags = { muscles: string[]; equipment: string[] };

/**
 * The tags of each rutina: the muscles it works (stored on save, primary
 * first) and the equipment its exercises need. One query each for a whole
 * page of rutinas.
 */
async function workoutTags(db: Database, workoutIds: string[]): Promise<Map<string, Tags>> {
  const out = new Map<string, Tags>();
  if (!workoutIds.length) return out;
  const [g, e] = await Promise.all([
    db
      .select({ workoutId: workoutMuscles.workoutId, name: muscles.name, position: muscles.position, role: workoutMuscles.role })
      .from(workoutMuscles)
      .innerJoin(muscles, eq(muscles.id, workoutMuscles.muscleId))
      .where(inArray(workoutMuscles.workoutId, workoutIds)),
    db
      .selectDistinct({ workoutId: workoutBlocks.workoutId, name: equipment.name, position: equipment.position })
      .from(workoutItems)
      .innerJoin(workoutBlocks, eq(workoutBlocks.id, workoutItems.blockId))
      .innerJoin(exerciseEquipment, eq(exerciseEquipment.exerciseId, workoutItems.exerciseId))
      .innerJoin(equipment, eq(equipment.id, exerciseEquipment.equipmentId))
      .where(inArray(workoutBlocks.workoutId, workoutIds)),
  ]);
  const tags = (id: string) => out.get(id) ?? (out.set(id, { muscles: [], equipment: [] }), out.get(id)!);
  const sorted = <T extends { position: number; name: string }>(xs: T[]) =>
    [...xs].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  for (const r of [...sorted(g.filter((r) => r.role === 'primary')), ...sorted(g.filter((r) => r.role !== 'primary'))])
    tags(r.workoutId).muscles.push(r.name);
  for (const r of sorted(e)) tags(r.workoutId).equipment.push(r.name);
  return out;
}

/** What lights up on the drawn body for a rutina; a part some muscle works as primary counts as primary. */
async function bodyPartsOf(db: Database, workoutId: string) {
  const rows = await db
    .select({ role: workoutMuscles.role, bodyPart: muscles.bodyPart })
    .from(workoutMuscles)
    .innerJoin(muscles, eq(muscles.id, workoutMuscles.muscleId))
    .where(eq(workoutMuscles.workoutId, workoutId));
  const parts = (role?: string) => rows.filter((r) => !role || r.role === role).flatMap((r) => (r.bodyPart ? [r.bodyPart] : []));
  const primary = new Set(parts('primary'));
  const secondary = new Set(parts().filter((p) => !primary.has(p)));
  return { primary: [...primary], secondary: [...secondary] };
}

/** Ids of rutinas needing an equipment slug. */
async function workoutIdsByTags(db: Database, f: { equipment?: string }): Promise<string[] | null> {
  if (f.equipment) {
    const rows = await db
      .selectDistinct({ workoutId: workoutBlocks.workoutId })
      .from(workoutItems)
      .innerJoin(workoutBlocks, eq(workoutBlocks.id, workoutItems.blockId))
      .innerJoin(exerciseEquipment, eq(exerciseEquipment.exerciseId, workoutItems.exerciseId))
      .innerJoin(equipment, eq(equipment.id, exerciseEquipment.equipmentId))
      .where(eq(equipment.slug, f.equipment));
    return rows.map((r) => r.workoutId);
  }
  return null;
}

// --- Browsing by what content works -------------------------------------------

/** Content ids in rank order, per type. */
type Ranked = Record<'workout' | 'program' | 'skill', string[]>;

/** Live rutinas, standalone or owned by a program / skill (their status follows the owner's). */
const liveWorkout = and(eq(workouts.status, 'published'), isNull(workouts.deletedAt), isNull(workouts.variantOfId));

/** What a rutina counts for: itself, or the program / skill that owns it. */
const targetOf = (w: { id: string; ownerProgramId: string | null; ownerSkillId: string | null }) =>
  w.ownerProgramId ? `program:${w.ownerProgramId}` : w.ownerSkillId ? `skill:${w.ownerSkillId}` : `workout:${w.id}`;

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Whether a word of `term` starts with `q`: «isquios» but not «tibial» finds «isquiotibiales». */
const startsWord = (term: string, q: string) => ` ${fold(term)}`.includes(` ${fold(q)}`);

/**
 * The content working what free text names: a muscle or a zone, by its name or
 * any of its other names («abdomen» is Core, «isquios» is Femorales), ignoring
 * accents and case. A hint, merged with the name match by the caller.
 */
async function contentWorkingText(db: Database, q: string): Promise<Ranked> {
  const zones = MUSCLE_ZONE.filter((z) => [MUSCLE_ZONE_LABEL[z], ...MUSCLE_ZONE_ALIASES[z]].some((t) => startsWord(t, q)));
  const all = await db.select({ id: muscles.id, name: muscles.name, aliases: muscles.aliases, zone: muscles.zone }).from(muscles);
  const ids = all
    .filter((m) => [m.name, ...m.aliases].some((t) => startsWord(t, q)) || (m.zone && zones.includes(m.zone)))
    .map((m) => m.id);
  const found = { workout: new Set<string>(), program: new Set<string>(), skill: new Set<string>() };
  if (ids.length) {
    const rows = await db
      .selectDistinct({ id: workouts.id, ownerProgramId: workouts.ownerProgramId, ownerSkillId: workouts.ownerSkillId })
      .from(workoutMuscles)
      .innerJoin(workouts, eq(workouts.id, workoutMuscles.workoutId))
      .where(and(liveWorkout, inArray(workoutMuscles.muscleId, ids)));
    for (const r of rows) {
      const [type, id] = targetOf(r).split(':') as ['workout' | 'program' | 'skill', string];
      found[type].add(id);
    }
  }
  return { workout: [...found.workout], program: [...found.program], skill: [...found.skill] };
}

/**
 * Rank rutinas, programs and skills by what they work. Each asked zone or
 * muscle is one criterion; content that meets more of them comes first («Brazos
 * + Espalda»: those working both, then those working one), then the one that
 * works them more (primary over secondary). A program or a skill works what its
 * rutinas work. `fullBody` keeps only content working four zones or more.
 * One indexed query on `workout_muscles` (plus one for «Cuerpo completo»).
 */
async function rankByMuscles(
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
      .select({ id: workouts.id, ownerProgramId: workouts.ownerProgramId, ownerSkillId: workouts.ownerSkillId, muscleId: workoutMuscles.muscleId })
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
  const out: Ranked = { workout: [], program: [], skill: [] };
  for (const [k] of order) {
    const [type, id] = k.split(':') as ['workout' | 'program' | 'skill', string];
    out[type].push(id);
  }
  return out;
}

/** Rows in the ranked order (the query returns them in any order). */
const inRank = <T extends { id: string }>(rows: T[], ids: string[] | undefined) =>
  ids ? [...rows].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) : rows;

/** Load published content of the requested types as display cards. */
async function loadCatalog(db: Database, env: Env, f: CatalogFilter) {
  const wantWorkouts = f.types.includes('workout');
  const wantPrograms = f.types.includes('program');
  const wantSkills = f.types.includes('skill');
  const like = f.q ? `%${f.q}%` : undefined;
  // The equipment filter narrows rutinas to a set of ids; free text also
  // matches what content works ("glúteos" finds everything that works them).
  const byTags = wantWorkouts ? await workoutIdsByTags(db, { equipment: f.equipment }) : null;
  const byText = f.q ? await contentWorkingText(db, f.q) : null;
  const matchesText = (name: AnyColumn, id: AnyColumn, ids: string[] = []) => {
    if (!like) return undefined;
    const byName = sql`unaccent(${name}) ilike unaccent(${like})`;
    return ids.length ? or(byName, inArray(id, ids)) : byName;
  };
  const rank = f.ranked;
  const noneByTags = (byTags !== null && byTags.length === 0) || (rank !== undefined && rank.workout.length === 0);

  const [wRows, pRows, sRows] = await Promise.all([
    wantWorkouts && !noneByTags
      ? db
          .select()
          .from(workouts)
          .where(
            and(
              eq(workouts.status, 'published'),
              isNull(workouts.deletedAt),
              isNull(workouts.variantOfId),
              isNull(workouts.ownerSkillId), isNull(workouts.ownerProgramId),
              byTags ? inArray(workouts.id, byTags) : undefined,
              rank ? inArray(workouts.id, rank.workout.slice(0, f.limit)) : undefined,
              f.video ? eq(workouts.hasVideo, true) : undefined,
              f.guided ? eq(workouts.isGuided, true) : undefined,
              matchesText(workouts.name, workouts.id, byText?.workout),
            ),
          )
          .orderBy(desc(workouts.createdAt))
          .limit(f.limit)
      : Promise.resolve([] as WorkoutRow[]),
    wantPrograms && (!rank || rank.program.length)
      ? db
          .select()
          .from(programs)
          .where(
            and(
              eq(programs.status, 'published'),
              isNull(programs.deletedAt),
              rank ? inArray(programs.id, rank.program.slice(0, f.limit)) : undefined,
              matchesText(programs.name, programs.id, byText?.program),
            ),
          )
          .orderBy(desc(programs.createdAt))
          .limit(f.limit)
      : Promise.resolve([] as ProgramRow[]),
    wantSkills && (!rank || rank.skill.length)
      ? db
          .select()
          .from(skills)
          .where(
            and(
              eq(skills.status, 'published'),
              isNull(skills.deletedAt),
              rank ? inArray(skills.id, rank.skill.slice(0, f.limit)) : undefined,
              matchesText(skills.name, skills.id, byText?.skill),
            ),
          )
          .orderBy(desc(skills.createdAt))
          .limit(f.limit)
      : Promise.resolve([] as SkillRow[]),
  ]);

  const wTags = await workoutTags(db, wRows.map((w) => w.id));
  const skillIds = sRows.map((s) => s.id);
  const levelCounts = skillIds.length
    ? await db
        .select({ skillId: skillLevels.skillId, n: count() })
        .from(skillLevels)
        .where(inArray(skillLevels.skillId, skillIds))
        .groupBy(skillLevels.skillId)
    : [];
  const levelCountBy = new Map(levelCounts.map((r) => [r.skillId, Number(r.n)]));
  const progressRows =
    skillIds.length && f.userId
      ? await db
          .select({ skillId: skillProgress.skillId, n: skillProgress.unlockedLevels })
          .from(skillProgress)
          .where(and(eq(skillProgress.userId, f.userId), inArray(skillProgress.skillId, skillIds)))
      : [];
  const unlockedBy = new Map(progressRows.map((r) => [r.skillId, r.n]));

  const dayCounts = pRows.length
    ? await db
        .select({ programId: programDays.programId, value: count() })
        .from(programDays)
        .where(inArray(programDays.programId, pRows.map((p) => p.id)))
        .groupBy(programDays.programId)
    : [];
  const dayCountBy = new Map(dayCounts.map((r) => [r.programId, r.value]));

  const media = await resolveMediaUrls(db, env, [
    ...wRows.map((w) => w.thumbnailAssetId),
    ...pRows.map((p) => p.thumbnailAssetId),
    ...sRows.map((s) => s.thumbnailAssetId),
  ]);

  return {
    workouts: inRank(wRows, rank?.workout).map((w) => ({
      ...workoutCard(w, url(media, w.thumbnailAssetId)),
      ...(wTags.get(w.id) ?? { muscles: [], equipment: [] }),
    })),
    programs: inRank(pRows, rank?.program).map((p) => programCard(p, url(media, p.thumbnailAssetId), dayCountBy.get(p.id) ?? 0)),
    skills: inRank(sRows, rank?.skill).map((s) => skillCard(s, url(media, s.thumbnailAssetId), levelCountBy.get(s.id) ?? 0, unlockedBy.get(s.id) ?? 1)),
  };
}

// How long before another email code can be sent: keeps an inbox from being flooded.
const EMAIL_CODE_GAP_MS = 3 * 60_000;
// Reopening the same content soon after is one visit, not two.
const VISIT_GAP_MS = 30 * 60_000;
// Typing «abd», «abdo», «abdomen» in a row is one search: the last text stands.
const SEARCH_GAP_MS = 30_000;

/** Keeps what a member searched for. Never gets in the way of the results. */
async function recordSearch(
  db: Database,
  userId: string,
  query: string | undefined,
  picked: { zones: MuscleZone[]; muscleSlugs: string[]; equipmentSlug?: string; fullBody: boolean; video: boolean; guided: boolean },
  results: number,
) {
  try {
    const text = (query ?? '').toLowerCase();
    const [muscleNames, equipmentNames] = await Promise.all([
      picked.muscleSlugs.length ? db.select({ name: muscles.name }).from(muscles).where(inArray(muscles.slug, picked.muscleSlugs)) : [],
      picked.equipmentSlug ? db.select({ name: equipment.name }).from(equipment).where(eq(equipment.slug, picked.equipmentSlug)) : [],
    ]);
    const filters = [
      ...picked.zones.map((z) => MUSCLE_ZONE_LABEL[z]),
      ...muscleNames.map((m) => m.name),
      ...(picked.fullBody ? ['Cuerpo completo'] : []),
      ...equipmentNames.map((e) => e.name),
      ...(picked.video ? ['Con video'] : []),
      ...(picked.guided ? ['Guiada'] : []),
    ];
    const [last] = await db
      .select()
      .from(activityEvents)
      .where(and(eq(activityEvents.userId, userId), eq(activityEvents.kind, 'search'), gte(activityEvents.createdAt, new Date(Date.now() - SEARCH_GAP_MS))))
      .orderBy(desc(activityEvents.createdAt))
      .limit(1);
    const before = last?.query ?? '';
    if (last && (text.startsWith(before) || before.startsWith(text)) && (last.filters ?? []).join() === filters.join()) {
      await db.update(activityEvents).set({ query: text || null, results, createdAt: new Date() }).where(eq(activityEvents.id, last.id));
    } else {
      await db.insert(activityEvents).values({ userId, kind: 'search', query: text || null, filters, results });
    }
  } catch (e) {
    console.error('Search not recorded:', e);
  }
}

const profileDto = (p: typeof profiles.$inferSelect | undefined) => ({
  gender: p?.gender ?? null,
  dateOfBirth: p?.dateOfBirth ?? null,
  heightCm: p?.heightCm ?? null,
  weightKg: p?.weightKg ?? null,
  activityLevel: p?.activityLevel ?? null,
  bodyFigure: p?.bodyFigure ?? null,
  onboardingCompletedAt: p?.onboardingCompletedAt?.toISOString() ?? null,
});

export const appRoute = createApp();

// GET /api/app/me — session user + entitlement (does not require access).
appRoute.use('/me', requireUser);
appRoute.use('/me/*', requireUser);
appRoute.get('/me', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const [entitlement, [profile]] = await Promise.all([
    resolveEntitlement(db, c.env, user.id),
    db.select().from(profiles).where(eq(profiles.userId, user.id)).limit(1),
  ]);
  return c.json({
    user: { id: user.id, email: user.email, name: user.name, image: user.image ?? null, emailVerified: Boolean(user.emailVerified) },
    entitlement,
    profile: profileDto(profile),
  });
});

// POST /api/app/me/email-code — emails the signed-in member the code that proves
// their address, and says so when it couldn't go out. A code just sent is left
// alone, so reopening the app can't flood an inbox: 429, and that one still works.
// Both answers say how many seconds until another can go (`resendIn`, Retry-After).
appRoute.post('/me/email-code', async (c) => {
  const user = c.get('user')!;
  if (user.emailVerified) return c.json({ error: 'Tu correo ya está verificado' }, 409);
  const email = user.email.toLowerCase();
  const db = c.get('db');
  const identifier = `email-verification-otp-${email}`;
  const [last] = await db
    .select({ updatedAt: verification.updatedAt })
    .from(verification)
    .where(eq(verification.identifier, identifier))
    .limit(1);
  const wait = last ? EMAIL_CODE_GAP_MS - (Date.now() - last.updatedAt.getTime()) : 0;
  if (wait > 0) {
    const resendIn = Math.ceil(wait / 1000);
    c.header('Retry-After', String(resendIn));
    return c.json({ error: 'Ya te enviamos un código hace un momento', code: 'email_code_recent', resendIn }, 429);
  }
  try {
    await sendEmailCode(c.env, email);
  } catch (e) {
    console.error('Email code not delivered:', e);
    // It never arrived: this mustn't count as sent, and a retry goes right out.
    await db.delete(verification).where(eq(verification.identifier, identifier));
    return c.json({ error: 'No pudimos enviar el código', code: 'email_not_sent' }, 502);
  }
  return c.json({ sent: true, resendIn: EMAIL_CODE_GAP_MS / 1000 });
});

// PATCH /api/app/me/profile — what the member told us about themselves. The
// sign-up questions are done once all of it is there.
appRoute.patch('/me/profile', async (c) => {
  const userId = c.get('user')!.id;
  const db = c.get('db');
  const parsed = updateProfileSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data).length === 0) return c.json({ error: 'Datos inválidos' }, 400);

  const [saved] = await db
    .insert(profiles)
    .values({ userId, ...parsed.data })
    .onConflictDoUpdate({ target: profiles.userId, set: { ...parsed.data, updatedAt: new Date() } })
    .returning();
  const complete = saved!.gender && saved!.dateOfBirth && saved!.heightCm && saved!.weightKg && saved!.activityLevel;
  if (!complete || saved!.onboardingCompletedAt) return c.json(profileDto(saved));
  const [done] = await db.update(profiles).set({ onboardingCompletedAt: new Date() }).where(eq(profiles.userId, userId)).returning();
  return c.json(profileDto(done));
});

// Everything below requires an active entitlement.
appRoute.use('/home', requireAccess);
appRoute.use('/browse', requireAccess);
appRoute.use('/workouts/*', requireAccess);
appRoute.use('/programs/*', requireAccess);
appRoute.use('/skills/*', requireAccess);
appRoute.use('/logs', requireAccess);
appRoute.use('/activity', requireAccess);

// GET /api/app/home — hero + curated rows.
appRoute.get('/home', async (c) => {
  const db = c.get('db');
  const cat = await loadCatalog(db, c.env, {
    userId: c.get('user')!.id,
    types: ['workout', 'program', 'skill'],
    limit: 12,
  });

  const rows = [
    { title: 'Rutinas', layout: 'row', items: cat.workouts },
    { title: 'Programas', layout: 'poster', items: cat.programs },
    { title: 'Habilidades', layout: 'square', items: cat.skills },
  ].filter((r) => r.items.length > 0);

  const hero = cat.workouts[0] ?? cat.programs[0] ?? cat.skills[0] ?? null;
  return c.json({ hero, rows });
});

// GET /api/app/filters — what the app can browse by: the body zones with their
// muscles, and the equipment, only those some published content actually has;
// and whether any of it is «Cuerpo completo».
appRoute.get('/filters', async (c) => {
  const db = c.get('db');
  const [g, e, fb] = await Promise.all([
    db
      .selectDistinct({ slug: muscles.slug, name: muscles.name, zone: muscles.zone, position: muscles.position })
      .from(workoutMuscles)
      .innerJoin(workouts, eq(workouts.id, workoutMuscles.workoutId))
      .innerJoin(muscles, eq(muscles.id, workoutMuscles.muscleId))
      .where(liveWorkout),
    db
      .selectDistinct({ slug: equipment.slug, name: equipment.name, position: equipment.position })
      .from(workoutItems)
      .innerJoin(workoutBlocks, eq(workoutBlocks.id, workoutItems.blockId))
      .innerJoin(workouts, eq(workouts.id, workoutBlocks.workoutId))
      .innerJoin(exerciseEquipment, eq(exerciseEquipment.exerciseId, workoutItems.exerciseId))
      .innerJoin(equipment, eq(equipment.id, exerciseEquipment.equipmentId))
      .where(and(liveWorkout, isNull(workouts.ownerSkillId), isNull(workouts.ownerProgramId))),
    db.select({ id: workouts.id }).from(workouts).where(and(liveWorkout, eq(workouts.fullBody, true))).limit(1),
  ]);
  const sorted = <T extends { slug: string; name: string; position: number }>(xs: T[]) =>
    [...xs].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name)).map(({ slug, name }) => ({ slug, name }));
  const zones = MUSCLE_ZONE.map((zone) => ({ zone, name: MUSCLE_ZONE_LABEL[zone], muscles: sorted(g.filter((m) => m.zone === zone)) })).filter(
    (z) => z.muscles.length,
  );
  return c.json({ zones, fullBody: fb.length > 0, equipment: sorted(e) });
});

// GET /api/app/browse?q=&type=&zones=arms,back&muscles=biceps&fullBody=1&equipment=&video=1&guided=1
// Search / browse published content. `zones` (body zones) and `muscles`
// (slugs) rank rutinas, programs and skills by how many of them they work;
// `fullBody` keeps those working four zones or more. `equipment`, `video` and
// `guided` only apply to rutinas.
appRoute.get('/browse', async (c) => {
  const q = c.req.query('q')?.trim() || undefined;
  const type = c.req.query('type');
  const list = (k: string) => (c.req.query(k) ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const zones = list('zones').filter((z): z is MuscleZone => (MUSCLE_ZONE as readonly string[]).includes(z));
  const muscleSlugs = list('muscles');
  const fullBody = c.req.query('fullBody') === '1';
  const equipmentSlug = c.req.query('equipment')?.trim() || undefined;
  const video = c.req.query('video') === '1';
  const guided = c.req.query('guided') === '1';
  const types: Array<'workout' | 'program' | 'skill'> =
    type === 'workout' || type === 'program' || type === 'skill'
      ? [type]
      : equipmentSlug || video || guided
        ? ['workout']
        : ['workout', 'program', 'skill'];

  const db = c.get('db');
  const ranked = zones.length || muscleSlugs.length || fullBody ? await rankByMuscles(db, { zones, muscles: muscleSlugs, fullBody }) : undefined;
  const cat = await loadCatalog(db, c.env, { userId: c.get('user')!.id, q, types, limit: 30, equipment: equipmentSlug, video, guided, ranked });
  // Kept after answering: the member never waits for it.
  if ((q && q.length >= 2) || zones.length || muscleSlugs.length || fullBody || equipmentSlug || video || guided) {
    const results = cat.workouts.length + cat.programs.length + cat.skills.length;
    c.executionCtx.waitUntil(
      recordSearch(db, c.get('user')!.id, q, { zones, muscleSlugs, equipmentSlug, fullBody, video, guided }, results),
    );
  }

  const rows = [
    { title: 'Rutinas', layout: 'row', items: cat.workouts },
    { title: 'Programas', layout: 'poster', items: cat.programs },
    { title: 'Habilidades', layout: 'square', items: cat.skills },
  ].filter((r) => r.items.length > 0);
  return c.json({ rows });
});

// GET /api/app/workouts/:id — full rutina for the player.
appRoute.get('/workouts/:id', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const [w] = await db
    .select()
    .from(workouts)
    .where(and(eq(workouts.id, id), eq(workouts.status, 'published'), isNull(workouts.deletedAt)))
    .limit(1);
  if (!w) return c.json({ error: 'No encontrado' }, 404);

  // Variants of a base rutina (RX / Escalada / …) so the app can offer a level.
  const variantRows = w.variantOfId
    ? []
    : await db
        .select({ id: workouts.id, label: workouts.variantLabel })
        .from(workouts)
        .where(
          and(eq(workouts.variantOfId, w.id), eq(workouts.status, 'published'), isNull(workouts.deletedAt)),
        )
        .orderBy(workouts.createdAt);

  const blocks = await db
    .select()
    .from(workoutBlocks)
    .where(eq(workoutBlocks.workoutId, w.id))
    .orderBy(workoutBlocks.position);
  const blockIds = blocks.map((b) => b.id);
  const items = blockIds.length
    ? await db
        .select()
        .from(workoutItems)
        .where(inArray(workoutItems.blockId, blockIds))
        .orderBy(workoutItems.position)
    : [];

  const exIds = [...new Set(items.map((it) => it.exerciseId).filter((id): id is string => Boolean(id)))];
  const [tags, worked] = await Promise.all([tagsForExercises(db, exIds), workoutTags(db, [w.id])]);
  const exRows = exIds.length
    ? await db.select().from(exercises).where(inArray(exercises.id, exIds))
    : [];
  const exBy = new Map<string, ExerciseRow>(exRows.map((e) => [e.id, e]));

  // Each exercise's most recent logged result for this user ("beat your last").
  const lastRows = exIds.length
    ? await db
        .select({
          exerciseId: setResults.exerciseId,
          reps: setResults.reps,
          seconds: setResults.seconds,
          distanceMeters: setResults.distanceMeters,
          loadKg: setResults.loadKg,
        })
        .from(setResults)
        .innerJoin(workoutLogs, eq(setResults.workoutLogId, workoutLogs.id))
        .where(and(eq(workoutLogs.userId, c.get('user')!.id), inArray(setResults.exerciseId, exIds)))
        .orderBy(desc(setResults.createdAt))
        .limit(500)
    : [];
  const lastBy = new Map<string, { reps: number | null; seconds: number | null; distanceMeters: number | null; loadKg: number | null }>();
  for (const r of lastRows) {
    if (r.exerciseId && !lastBy.has(r.exerciseId)) {
      lastBy.set(r.exerciseId, {
        reps: r.reps,
        seconds: r.seconds,
        distanceMeters: r.distanceMeters,
        loadKg: r.loadKg,
      });
    }
  }

  // Most recent session of this rutina by the user (for AMRAP "última vez").
  const [lastLog] = await db
    .select({
      roundsCompleted: workoutLogs.roundsCompleted,
      totalVolume: workoutLogs.totalVolume,
      durationSeconds: workoutLogs.durationSeconds,
      completedAt: workoutLogs.completedAt,
    })
    .from(workoutLogs)
    .where(and(eq(workoutLogs.userId, c.get('user')!.id), eq(workoutLogs.workoutId, w.id)))
    .orderBy(desc(workoutLogs.createdAt))
    .limit(1);

  const media = await resolveMediaUrls(db, c.env, [
    w.thumbnailAssetId,
    w.videoAssetId,
    w.warmupVideoAssetId,
    w.cooldownVideoAssetId,
    ...exRows.map((e) => e.demoVideoAssetId),
    ...exRows.map((e) => e.thumbnailAssetId),
  ]);

  const itemsByBlock = new Map<string, typeof items>();
  for (const it of items) {
    const arr = itemsByBlock.get(it.blockId) ?? [];
    arr.push(it);
    itemsByBlock.set(it.blockId, arr);
  }

  return c.json({
    id: w.id,
    slug: w.slug,
    name: w.name,
    description: w.description,
    hasVideo: w.hasVideo,
    isGuided: w.isGuided,
    format: w.format,
    difficulty: w.difficulty,
    estimatedDurationSeconds: w.estimatedDurationSeconds,
    thumbnailUrl: url(media, w.thumbnailAssetId),
    // Each section may be a video: the signed HLS manifest the app streams (and downloads for offline use).
    videoUrl: url(media, w.videoAssetId),
    warmupVideoUrl: url(media, w.warmupVideoAssetId),
    cooldownVideoUrl: url(media, w.cooldownVideoAssetId),
    // The admin attached a video that is still uploading or processing.
    videoPending: [w.videoAssetId, w.warmupVideoAssetId, w.cooldownVideoAssetId].some((id) => !!id && !url(media, id)),
    videoDurationSeconds: duration(media, w.videoAssetId),
    warmupVideoDurationSeconds: duration(media, w.warmupVideoAssetId),
    cooldownVideoDurationSeconds: duration(media, w.cooldownVideoAssetId),
    // The player builds each part's timing from its block; nothing at this level.
    formatConfig: null,
    scoringGoal: w.scoringGoal ?? null,
    variantOfId: w.variantOfId,
    variantLabel: w.variantLabel,
    variants: variantRows.map((v) => ({ id: v.id, label: v.label ?? '' })),
    // What it works (primary first), stored on save: also set by hand on a rutina that is only a video.
    muscles: worked.get(w.id)?.muscles ?? [],
    bodyParts: await bodyPartsOf(db, w.id),
    equipment: tags.equipment.map((t) => t.name),
    lastLog: lastLog
      ? {
          roundsCompleted: lastLog.roundsCompleted,
          totalVolume: lastLog.totalVolume,
          durationSeconds: lastLog.durationSeconds,
          completedAt: lastLog.completedAt ? lastLog.completedAt.toISOString() : null,
        }
      : null,
    blocks: nestBlocks(blocks).map(function tree(b: Nested<AppBlockRow>): AppBlockOut {
      return { ...appBlock(b), blocks: b.blocks.map(tree) };
    }),
  });

  type AppBlockRow = (typeof blocks)[number];
  type AppBlockOut = ReturnType<typeof appBlock> & { blocks: AppBlockOut[] };
  function appBlock(b: AppBlockRow) {
    return {
      id: b.id,
      kind: b.kind,
      section: b.section,
      type: b.type,
      label: b.label,
      rounds: b.rounds,
      notes: b.notes,
      format: b.format ?? null,
      formatConfig: b.formatConfig ?? null,
      items: (itemsByBlock.get(b.id) ?? []).map((it) => {
        const ex = it.exerciseId ? exBy.get(it.exerciseId) : undefined;
        return {
          id: it.id,
          kind: it.kind,
          exerciseId: it.exerciseId,
          measure: it.measure ?? null,
          sets: it.sets,
          reps: it.reps,
          workSeconds: it.workSeconds,
          distanceMeters: it.distanceMeters,
          restBetweenSeconds: it.restBetweenSeconds,
          tempoOverride: it.tempoOverride ?? null,
          loadPrescription: it.loadPrescription ?? null,
          perSide: it.perSide,
          intervalIndex: it.intervalIndex,
          notes: it.notes,
          exercise: ex
            ? {
                id: ex.id,
                name: ex.name,
                description: ex.description,
                cues: ex.cues,
                defaultTempo: ex.defaultTempo ?? null,
                demoVideoUrl: url(media, ex.demoVideoAssetId),
                thumbnailUrl: url(media, ex.thumbnailAssetId),
                lastResult: lastBy.get(ex.id) ?? null,
              }
            : null,
        };
      }),
    };
  }
});

// GET /api/app/programs/:id — full program: its days in order, each with its
// rutina (opened with the rutina screen) or marked as rest.
appRoute.get('/programs/:id', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const [p] = await db
    .select()
    .from(programs)
    .where(and(eq(programs.id, id), eq(programs.status, 'published'), isNull(programs.deletedAt)))
    .limit(1);
  if (!p) return c.json({ error: 'No encontrado' }, 404);

  const days = await db
    .select({ day: programDays, workout: workouts })
    .from(programDays)
    .leftJoin(workouts, eq(workouts.id, programDays.workoutId))
    .where(eq(programDays.programId, p.id))
    .orderBy(programDays.position);

  const media = await resolveMediaUrls(db, c.env, [p.thumbnailAssetId, ...days.map((d) => d.workout?.thumbnailAssetId ?? null)]);
  const weeks = Math.ceil(days.length / 7);
  return c.json({
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description,
    difficulty: p.difficulty,
    durationDays: days.length,
    weeks,
    thumbnailUrl: url(media, p.thumbnailAssetId),
    days: days.map(({ day: d, workout: w }) => ({
      id: d.id,
      position: d.position,
      week: Math.floor(d.position / 7) + 1,
      isRestDay: d.isRestDay,
      workout: w ? workoutSummary(w, url(media, w.thumbnailAssetId)) : null,
    })),
  });
});

// GET /api/app/skills/:id — full skill with levels.
appRoute.get('/skills/:id', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const [s] = await db
    .select()
    .from(skills)
    .where(and(eq(skills.id, id), eq(skills.status, 'published'), isNull(skills.deletedAt)))
    .limit(1);
  if (!s) return c.json({ error: 'No encontrado' }, 404);

  const levels = await db
    .select()
    .from(skillLevels)
    .where(eq(skillLevels.skillId, s.id))
    .orderBy(skillLevels.position);

  const workoutIds = [...new Set(levels.map((l) => l.workoutId))];
  const wRows = workoutIds.length
    ? await db.select().from(workouts).where(inArray(workouts.id, workoutIds))
    : [];
  const wBy = new Map<string, WorkoutRow>(wRows.map((w) => [w.id, w]));

  const media = await resolveMediaUrls(db, c.env, [
    s.thumbnailAssetId,
    ...levels.map((l) => l.thumbnailAssetId),
    ...wRows.map((w) => w.thumbnailAssetId),
  ]);
  const userId = c.get('user')!.id;
  const unlocked = await unlockedLevels(db, userId, s.id);
  const sessions = await levelSessions(db, userId, levels.map((l) => l.workoutId));

  return c.json({
    id: s.id,
    slug: s.slug,
    name: s.name,
    description: s.description,
    difficulty: s.difficulty,
    thumbnailUrl: url(media, s.thumbnailAssetId),
    unlockedLevels: unlocked,
    levels: levels.map((l, i) => {
      const w = wBy.get(l.workoutId);
      const goals = l.unlockGoals ?? [];
      const shown = bestSession(goals, sessions.get(l.workoutId) ?? []);
      return {
        id: l.id,
        position: l.position,
        name: l.name,
        description: l.description,
        // Goals carry the user's marks from their best session of this level so the app can show "7 de 10".
        unlockGoals: goals.map((g) => ({ ...g, best: bestFor(g, shown), met: goalMet(g, shown) })),
        locked: i >= unlocked,
        completed: i < unlocked - 1,
        thumbnailUrl: url(media, l.thumbnailAssetId),
        workout: w ? workoutSummary(w, url(media, w.thumbnailAssetId)) : null,
      };
    }),
  });
});

// POST /api/app/logs — save a completed workout session.
appRoute.post('/logs', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const parsed = createWorkoutLogSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Datos inválidos' }, 400);
  const input = parsed.data;

  const [log] = await db
    .insert(workoutLogs)
    .values({
      userId: user.id,
      workoutId: input.workoutId,
      workoutName: input.workoutName,
      format: input.format ?? null,
      mode: input.mode ?? null,
      startedAt: input.startedAt ? new Date(input.startedAt) : null,
      completedAt: input.completedAt ? new Date(input.completedAt) : null,
      durationSeconds: input.durationSeconds ?? null,
      roundsCompleted: input.roundsCompleted ?? null,
      totalVolume: input.totalVolume ?? null,
      notes: input.notes ?? null,
    })
    .returning({ id: workoutLogs.id });
  if (!log) return c.json({ error: 'No se pudo guardar' }, 500);

  if (input.results.length) {
    await db.insert(setResults).values(
      input.results.map((r, i) => ({
        workoutLogId: log.id,
        exerciseId: r.exerciseId,
        exerciseName: r.exerciseName,
        position: r.position ?? i,
        round: r.round ?? null,
        setNumber: r.setNumber ?? null,
        measure: r.measure ?? null,
        reps: r.reps ?? null,
        seconds: r.seconds ?? null,
        distanceMeters: r.distanceMeters ?? null,
        loadKg: r.loadKg != null ? Math.round(r.loadKg) : null,
      })),
    );
    if (input.workoutId) await advanceSkills(db, user.id, input.workoutId);
  }

  return c.json({ id: log.id }, 201);
});

// POST /api/app/activity — the member opened a rutina, program or skill, or started training.
appRoute.post('/activity', async (c) => {
  const userId = c.get('user')!.id;
  const db = c.get('db');
  const parsed = trackActivitySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Datos inválidos' }, 400);
  const { kind, contentId } = parsed.data;

  const [recent] = await db
    .select({ id: activityEvents.id })
    .from(activityEvents)
    .where(
      and(
        eq(activityEvents.userId, userId),
        eq(activityEvents.kind, kind),
        eq(activityEvents.contentId, contentId),
        gte(activityEvents.createdAt, new Date(Date.now() - VISIT_GAP_MS)),
      ),
    )
    .limit(1);
  if (recent) return c.json({ ok: true });

  const table = kind === 'view_program' ? programs : kind === 'view_skill' ? skills : workouts;
  const [content] = await db.select({ name: table.name }).from(table).where(eq(table.id, contentId)).limit(1);
  if (!content) return c.json({ error: 'No encontrado' }, 404);
  await db.insert(activityEvents).values({ userId, kind, contentId, contentName: content.name });
  return c.json({ ok: true }, 201);
});

// GET /api/app/logs — recent sessions for the current user.
appRoute.get('/logs', async (c) => {
  const db = c.get('db');
  const rows = await db
    .select()
    .from(workoutLogs)
    .where(eq(workoutLogs.userId, c.get('user')!.id))
    .orderBy(desc(workoutLogs.createdAt))
    .limit(30);
  return c.json({
    data: rows.map((l) => ({
      id: l.id,
      workoutId: l.workoutId,
      workoutName: l.workoutName,
      format: l.format,
      mode: l.mode,
      durationSeconds: l.durationSeconds,
      roundsCompleted: l.roundsCompleted,
      totalVolume: l.totalVolume,
      completedAt: l.completedAt ? l.completedAt.toISOString() : null,
      createdAt: l.createdAt.toISOString(),
    })),
  });
});
