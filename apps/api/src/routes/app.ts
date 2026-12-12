import { z } from '@hono/zod-openapi';
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, or, sql, type AnyColumn } from 'drizzle-orm';
import {
  activityEvents,
  equipment,
  exerciseAlternatives,
  exerciseEquipment,
  exercises,
  muscles,
  profiles,
  programDays,
  programEnrollments,
  contentLikes,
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
import { MUSCLE_ZONE, MUSCLE_ZONE_ALIASES, MUSCLE_ZONE_LABEL, createWorkoutLogSchema, setResultInputSchema, trackActivitySchema, updateProfileSchema } from '@dmtx/schemas';
import type { ActivityLevel, CoverCrop, Difficulty, MuscleZone, SkillGoal } from '@dmtx/schemas';
import { FULL_BODY_ZONES } from '@dmtx/core';
import { createApp } from '../lib/openapi';
import { nestBlocks, type Nested } from './workouts';
import { tagsForExercises } from './taxonomy';
import { resolveMediaUrls } from '../lib/media';
import type { ResolvedMedia } from '../lib/media';
import { resolveEntitlement } from '../lib/entitlement';
import { REPORT_TIME_ZONE } from '../lib/activity-rollup';
import { requireAccess, requireMember, requireUser } from '../middleware/auth';
import type { Env } from '../env';

type WorkoutRow = typeof workouts.$inferSelect;
type ProgramRow = typeof programs.$inferSelect;
type SkillRow = typeof skills.$inferSelect;
type ExerciseRow = typeof exercises.$inferSelect;

const url = (m: Map<string, ResolvedMedia>, id: string | null): string | null =>
  id ? (m.get(id)?.url ?? null) : null;
const duration = (m: Map<string, ResolvedMedia>, id: string | null): number | null =>
  id ? (m.get(id)?.durationSeconds ?? null) : null;
const aspect = (m: Map<string, ResolvedMedia>, id: string | null): number | null =>
  id ? (m.get(id)?.aspect ?? null) : null;
/** The app shows the video's subtitles (they are turned on in the library). */
const captions = (m: Map<string, ResolvedMedia>, id: string | null): boolean => (id ? (m.get(id)?.captions ?? false) : false);

/**
 * A cover's image framed as the admin set it: Cloudflare trims the original to
 * that part before resizing (`trim=top;right;bottom;left`, fractions). The
 * app's own `w=` rewrite keeps the trim.
 */
const cover = (m: Map<string, ResolvedMedia>, id: string | null, crop: CoverCrop | null | undefined): string | null => {
  const u = url(m, id);
  if (!u || !crop) return u;
  const f = (n: number) => Math.max(0, Math.min(1, n)).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  const trim = `trim=${f(crop.y)};${f(1 - crop.x - crop.w)};${f(1 - crop.y - crop.h)};${f(crop.x)}`;
  return u.replace(/\/([^/]*)$/, `/${trim},$1`);
};

/** The class video whose frame stands in for a rutina's missing cover: the main section's, else the warm-up's or the stretch's. */
const coverVideoId = (w: Pick<WorkoutRow, 'thumbnailAssetId' | 'videoAssetId' | 'segmentVideos' | 'warmupVideoAssetId' | 'cooldownVideoAssetId'>): string | null =>
  w.thumbnailAssetId ? null : (w.videoAssetId ?? Object.values(w.segmentVideos ?? {})[0] ?? w.warmupVideoAssetId ?? w.cooldownVideoAssetId);

/**
 * A rutina's covers: the ones the admin set, else a frame of its class video
 * (Stream's, taken one second in). The frame stands in for the horizontal
 * cover (rows and cards always have something) and, when the video is
 * vertical, for the vertical one too, so the rutina screen frames it upright.
 * That frame's link carries the video's playback token, so only a member with
 * access gets it.
 */
const workoutCovers = (m: Map<string, ResolvedMedia>, w: WorkoutRow, access: boolean): Covers => {
  const own = coversOf(m, w);
  if (!access) return own;
  const video = coverVideoId(w);
  const frame = video ? (m.get(video)?.poster ?? null) : null;
  if (!video || !frame) return own;
  const vertical = (m.get(video)?.aspect ?? 1) < 1;
  return { thumbnailUrl: own.thumbnailUrl ?? frame, posterUrl: own.posterUrl ?? (vertical ? frame : null) };
};
const workoutCover = (m: Map<string, ResolvedMedia>, w: WorkoutRow, access: boolean): string | null =>
  workoutCovers(m, w, access).thumbnailUrl;
/** What to resolve for a program's days' covers. */
const dayCoverIds = (days: { workout: WorkoutRow | null }[], access: boolean): (string | null)[] =>
  days.map((d) => (d.workout ? (d.workout.thumbnailAssetId ?? (access ? coverVideoId(d.workout) : null)) : null));

/** A piece's two covers: the horizontal (16:9) one and the optional vertical (9:16) one, each as framed. */
type Covers = { thumbnailUrl: string | null; posterUrl: string | null };
type CoverFields = { thumbnailAssetId: string | null; posterAssetId: string | null; thumbnailCrop: CoverCrop | null; posterCrop: CoverCrop | null };
const coversOf = (m: Map<string, ResolvedMedia>, r: CoverFields): Covers => ({
  thumbnailUrl: cover(m, r.thumbnailAssetId, r.thumbnailCrop),
  posterUrl: cover(m, r.posterAssetId, r.posterCrop),
});

const mins = (seconds: number | null): number | null =>
  seconds ? Math.max(1, Math.round(seconds / 60)) : null;

/** The format as the app names it (the acronyms stay; the rest in Spanish). */
const FORMAT_LABEL: Record<string, string> = {
  amrap: 'AMRAP',
  emom: 'EMOM',
  tabata: 'Tabata',
  for_time: 'For Time',
  chipper: 'Chipper',
  strength: 'Fuerza',
  circuit: 'Circuito',
};

/** "AMRAP · 18 min" style row subtitle. */
function workoutMeta(w: WorkoutRow): string {
  const parts: string[] = [];
  if (w.isGuided && w.format) parts.push(FORMAT_LABEL[w.format] ?? w.format.toUpperCase());
  if (w.hasVideo) parts.push('Video');
  const m = mins(w.estimatedDurationSeconds);
  if (m) parts.push(`${m} min`);
  return parts.join(' · ');
}

function workoutCard(w: WorkoutRow, covers: Covers) {
  return {
    id: w.id,
    kind: 'workout' as const,
    slug: w.slug,
    name: w.name,
    format: w.format,
    difficulty: w.difficulty,
    durationSeconds: w.estimatedDurationSeconds,
    ...covers,
    tag: 'RUTINA',
    meta: workoutMeta(w),
    progressPct: 0,
  };
}

function programCard(p: ProgramRow, covers: Covers, dayCount: number, weeks: number) {
  return {
    id: p.id,
    kind: 'program' as const,
    slug: p.slug,
    name: p.name,
    difficulty: p.difficulty,
    durationDays: dayCount,
    weeks,
    ...covers,
    tag: 'PROGRAMA',
    meta: weeks ? `${weeks} sem` : '',
    progressPct: 0,
  };
}

function skillCard(s: SkillRow, covers: Covers, levels: number, unlocked = 1) {
  return {
    id: s.id,
    kind: 'skill' as const,
    slug: s.slug,
    name: s.name,
    difficulty: s.difficulty,
    levelCount: levels,
    ...covers,
    tag: 'SKILL',
    meta: levels ? `${levels} nivel${levels === 1 ? '' : 'es'}` : '',
    // Levels passed (the current one is in progress): 2 of 5 unlocked → 1 done.
    progressPct: levels > 1 ? Math.round(((unlocked - 1) / levels) * 100) : 0,
  };
}

// --- Skill goals: the user's best marks and what they unlock ------------------

type Marks = { reps: number; seconds: number; distance: number; loads: { kg: number; reps: number }[] };
/** One logged session's best marks per exercise. */
type Session = Map<string, Marks>;
/** A logged session: its marks, and the block (and version of it) it was — blocks are done and logged apart. */
type Logged = { id: string; marks: Session; segmentIndex: number | null; variant: string | null };

/** The user's sessions of each of these workouts, each with its best mark per exercise and the block it was. */
async function levelSessions(db: Database, userId: string, workoutIds: string[]): Promise<Map<string, Logged[]>> {
  const out = new Map<string, Logged[]>();
  if (!workoutIds.length) return out;
  const rows = await db
    .select({
      logId: workoutLogs.id,
      workoutId: workoutLogs.workoutId,
      segmentIndex: workoutLogs.segmentIndex,
      variant: workoutLogs.segmentVariant,
      exerciseId: setResults.exerciseId,
      reps: setResults.reps,
      seconds: setResults.seconds,
      distance: setResults.distanceMeters,
      loadKg: setResults.loadKg,
    })
    .from(setResults)
    .innerJoin(workoutLogs, eq(workoutLogs.id, setResults.workoutLogId))
    .where(and(eq(workoutLogs.userId, userId), inArray(workoutLogs.workoutId, workoutIds)));
  const byLog = new Map<string, { workoutId: string; logged: Logged }>();
  for (const r of rows) {
    if (!r.exerciseId || !r.workoutId) continue;
    const log = byLog.get(r.logId) ?? { workoutId: r.workoutId, logged: { id: r.logId, marks: new Map(), segmentIndex: r.segmentIndex ?? null, variant: r.variant ?? null } };
    byLog.set(r.logId, log);
    const m = log.logged.marks.get(r.exerciseId) ?? { reps: 0, seconds: 0, distance: 0, loads: [] };
    if (r.reps) m.reps = Math.max(m.reps, r.reps);
    if (r.seconds) m.seconds = Math.max(m.seconds, r.seconds);
    if (r.distance) m.distance = Math.max(m.distance, r.distance);
    if (r.loadKg) m.loads.push({ kg: r.loadKg, reps: r.reps ?? 1 });
    log.logged.marks.set(r.exerciseId, m);
  }
  for (const { workoutId, logged } of byLog.values()) out.set(workoutId, [...(out.get(workoutId) ?? []), logged]);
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

/** Where a goal belongs: its block (-1 on a rutina of one block) and the version of it (a version has its own goals). */
const goalPlace = (g: SkillGoal) => `${g.segmentIndex ?? -1}|${g.segmentVariant ?? ''}`;

/**
 * The goals by block and version: each group is met in a session of that very block and version (any day). A
 * goal with no block (a rutina of one block, no versions) counts every session of the rutina.
 */
function goalGroups(goals: SkillGoal[], sessions: Logged[]) {
  const places = [...new Set(goals.map(goalPlace))];
  return places.map((place) => {
    const mine = goals.filter((g) => goalPlace(g) === place);
    const index = mine[0]!.segmentIndex ?? -1;
    const variant = mine[0]!.segmentVariant ?? null;
    return { place, goals: mine, sessions: sessions.filter((s) => (index < 0 || s.segmentIndex === index) && (s.variant ?? null) === variant) };
  });
}

/** Whether every block has a session in which all of its goals were met. */
const goalsPassed = (goals: SkillGoal[], sessions: Logged[]) =>
  goals.length > 0 && goalGroups(goals, sessions).every((grp) => grp.sessions.some((s) => grp.goals.every((g) => goalMet(g, s.marks))));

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

/** Each goal with the user's best towards it: from their best session of its block. */
function goalsProgress(goals: SkillGoal[], sessions: Logged[]): (SkillGoal & { best: number | null; met: boolean })[] {
  const shownOf = new Map<string, Session | undefined>();
  for (const grp of goalGroups(goals, sessions)) shownOf.set(grp.place, bestSession(grp.goals, grp.sessions.map((s) => s.marks)));
  return goals.map((g) => {
    const shown = shownOf.get(goalPlace(g));
    return { ...g, best: bestFor(g, shown), met: goalMet(g, shown) };
  });
}

/**
 * The goals this session reached for the first time (none of the user's other sessions of that block had):
 * the app celebrates them in the summary. A level's goals, or the rutina's own.
 */
async function goalsReached(db: Database, userId: string, workoutId: string, logId: string): Promise<SkillGoal[]> {
  const [w] = await db.select({ goals: workouts.goals }).from(workouts).where(eq(workouts.id, workoutId)).limit(1);
  const [lvl] = await db.select({ goals: skillLevels.unlockGoals }).from(skillLevels).where(eq(skillLevels.workoutId, workoutId)).limit(1);
  const goals = lvl ? (lvl.goals ?? []) : (w?.goals ?? []);
  if (!goals.length) return [];
  const sessions = (await levelSessions(db, userId, [workoutId])).get(workoutId) ?? [];
  const now = sessions.find((s) => s.id === logId);
  if (!now) return [];
  const out: SkillGoal[] = [];
  for (const grp of goalGroups(goals, sessions)) {
    if (!grp.sessions.includes(now)) continue;
    for (const g of grp.goals) {
      if (goalMet(g, now.marks) && !grp.sessions.some((s) => s !== now && goalMet(g, s.marks))) out.push(g);
    }
  }
  return out;
}

/**
 * For a skill level's rutina: the level's goals with the user's best towards
 * them (from their best session of each block), and whether it is the last level.
 */
async function levelGoalsOf(
  db: Database,
  userId: string,
  w: { id: string; ownerSkillId: string | null; listed: boolean },
): Promise<{ goals: (SkillGoal & { best: number | null; met: boolean })[]; lastLevel: boolean } | null> {
  if (!w.ownerSkillId || w.listed) return null;
  const lvls = await db
    .select({ workoutId: skillLevels.workoutId, unlockGoals: skillLevels.unlockGoals })
    .from(skillLevels)
    .where(eq(skillLevels.skillId, w.ownerSkillId))
    .orderBy(skillLevels.position);
  const at = lvls.findIndex((l) => l.workoutId === w.id);
  if (at < 0) return null;
  const goals = lvls[at]!.unlockGoals ?? [];
  const sessions = await levelSessions(db, userId, [w.id]);
  return { goals: goalsProgress(goals, sessions.get(w.id) ?? []), lastLevel: at === lvls.length - 1 };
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
/** What a session just opened: the skill and the level now reachable (the app shows it after the summary). */
type LevelUnlocked = { skillId: string; skillName: string; level: { position: number; name: string; workoutId: string } };

async function advanceSkills(db: Database, userId: string, workoutId: string): Promise<LevelUnlocked | null> {
  const levels = await db
    .select({ level: skillLevels, skillName: skills.name })
    .from(skillLevels)
    .innerJoin(skills, eq(skills.id, skillLevels.skillId))
    .where(and(eq(skills.status, 'published'), isNull(skills.deletedAt)))
    .orderBy(skillLevels.skillId, skillLevels.position);
  const bySkill = new Map<string, { name: string; levels: (typeof levels)[number]['level'][] }>();
  for (const { level, skillName } of levels) {
    const s = bySkill.get(level.skillId) ?? { name: skillName, levels: [] };
    s.levels.push(level);
    bySkill.set(level.skillId, s);
  }
  let opened: LevelUnlocked | null = null;
  for (const [skillId, { name, levels: lvls }] of bySkill) {
    if (!lvls.some((l) => l.workoutId === workoutId)) continue;
    let unlocked = await unlockedLevels(db, userId, skillId);
    const sessions = await levelSessions(db, userId, lvls.map((l) => l.workoutId));
    let advanced = false;
    while (unlocked < lvls.length) {
      const current = lvls[unlocked - 1]!;
      if (!goalsPassed(current.unlockGoals ?? [], sessions.get(current.workoutId) ?? [])) break;
      unlocked += 1;
      advanced = true;
    }
    if (!advanced) continue;
    await db
      .insert(skillProgress)
      .values({ userId, skillId, unlockedLevels: unlocked })
      .onConflictDoUpdate({ target: [skillProgress.userId, skillProgress.skillId], set: { unlockedLevels: unlocked, updatedAt: new Date() } });
    const l = lvls[unlocked - 1]!;
    opened = { skillId, skillName: name, level: { position: l.position, name: l.name, workoutId: l.workoutId } };
  }
  return opened;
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
  /** Also the rutinas a program or a skill holds (its days, its levels), each card saying whose it is. */
  withOwned?: boolean;
  q?: string;
  types: Array<'workout' | 'program' | 'skill'>;
  limit: number;
  /** Only rutinas whose exercises need that equipment (slug). */
  equipment?: string;
  /** Only rutinas with a video class / only rutinas the app can guide (both may be set). */
  video?: boolean;
  guided?: boolean;
  /** Only content of these levels (none: any). */
  levels?: Difficulty[];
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

/** What a rutina counts for: itself when it is in the catalog, else the program it was written in or the skill that owns it. */
const targetOf = (w: { id: string; ownerProgramId: string | null; ownerSkillId: string | null; listed: boolean }) =>
  w.listed ? `workout:${w.id}` : w.ownerProgramId ? `program:${w.ownerProgramId}` : w.ownerSkillId ? `skill:${w.ownerSkillId}` : `workout:${w.id}`;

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
      .selectDistinct({ id: workouts.id, ownerProgramId: workouts.ownerProgramId, ownerSkillId: workouts.ownerSkillId, listed: workouts.listed })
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

/** Whose a rutina is, when a program (one of its days) or a skill (one of its levels) holds it. */
type PartOf = { kind: 'program' | 'skill'; id: string; name: string; label: string | null };

async function ownersOf(
  db: Database,
  rows: { id: string; ownerProgramId: string | null; ownerSkillId: string | null; listed: boolean }[],
): Promise<Map<string, PartOf>> {
  const out = new Map<string, PartOf>();
  const programIds = [...new Set(rows.map((r) => r.ownerProgramId).filter((x): x is string => !!x))];
  const skillIds = [...new Set(rows.map((r) => r.ownerSkillId).filter((x): x is string => !!x))];
  if (!programIds.length && !skillIds.length) return out;
  const ids = rows.map((r) => r.id);
  const [ps, ss, days, levels] = await Promise.all([
    programIds.length ? db.select({ id: programs.id, name: programs.name }).from(programs).where(inArray(programs.id, programIds)) : [],
    skillIds.length ? db.select({ id: skills.id, name: skills.name }).from(skills).where(inArray(skills.id, skillIds)) : [],
    programIds.length
      ? db.select({ workoutId: programDays.workoutId, position: programDays.position, week: programDays.week }).from(programDays).where(inArray(programDays.workoutId, ids))
      : [],
    skillIds.length
      ? db.select({ workoutId: skillLevels.workoutId, position: skillLevels.position, name: skillLevels.name }).from(skillLevels).where(inArray(skillLevels.workoutId, ids))
      : [],
  ]);
  for (const r of rows) {
    if (r.listed) continue;
    if (r.ownerProgramId) {
      const p = ps.find((x) => x.id === r.ownerProgramId);
      const d = days.find((x) => x.workoutId === r.id);
      if (p) out.set(r.id, { kind: 'program', id: p.id, name: p.name, label: d ? `Semana ${d.week + 1}` : null });
    } else if (r.ownerSkillId) {
      const sk = ss.find((x) => x.id === r.ownerSkillId);
      const l = levels.find((x) => x.workoutId === r.id);
      if (sk) out.set(r.id, { kind: 'skill', id: sk.id, name: sk.name, label: l ? (l.name || `Nivel ${l.position + 1}`) : null });
    }
  }
  return out;
}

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
              f.withOwned ? undefined : and(eq(workouts.listed, true)),
              byTags ? inArray(workouts.id, byTags) : undefined,
              rank ? inArray(workouts.id, rank.workout.slice(0, f.limit)) : undefined,
              f.video ? eq(workouts.hasVideo, true) : undefined,
              f.guided ? eq(workouts.isGuided, true) : undefined,
              matchesText(workouts.name, workouts.id, byText?.workout),
              f.levels?.length ? inArray(workouts.difficulty, f.levels) : undefined,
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
              f.levels?.length ? inArray(programs.difficulty, f.levels) : undefined,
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
              f.levels?.length ? inArray(skills.difficulty, f.levels) : undefined,
            ),
          )
          .orderBy(desc(skills.createdAt))
          .limit(f.limit)
      : Promise.resolve([] as SkillRow[]),
  ]);

  const wTags = await workoutTags(db, wRows.map((w) => w.id));
  const owners = await ownersOf(db, wRows);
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
        .select({ programId: programDays.programId, value: count(), weeks: sql<number>`max(${programDays.week}) + 1`.mapWith(Number) })
        .from(programDays)
        .where(inArray(programDays.programId, pRows.map((p) => p.id)))
        .groupBy(programDays.programId)
    : [];
  const dayCountBy = new Map(dayCounts.map((r) => [r.programId, r.value]));
  const weekCountBy = new Map(dayCounts.map((r) => [r.programId, r.weeks]));

  const media = await resolveMediaUrls(db, env, [
    ...[...wRows, ...pRows, ...sRows].flatMap((r) => [r.thumbnailAssetId, r.posterAssetId]),
  ]);

  return {
    workouts: inRank(wRows, rank?.workout).map((w) => ({
      ...workoutCard(w, coversOf(media, w)),
      ...(wTags.get(w.id) ?? { muscles: [], equipment: [] }),
      partOf: owners.get(w.id) ?? null,
    })),
    programs: inRank(pRows, rank?.program).map((p) => programCard(p, coversOf(media, p), dayCountBy.get(p.id) ?? 0, weekCountBy.get(p.id) ?? 0)),
    skills: inRank(sRows, rank?.skill).map((s) => skillCard(s, coversOf(media, s), levelCountBy.get(s.id) ?? 0, unlockedBy.get(s.id) ?? 1)),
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

// The catalog (home, search, the detail of a rutina, program or skill) is open
// to members without a subscription, so they can see what they would get: a
// rutina then comes without its videos and exercises, and following a program
// or saving a session needs an active entitlement.
appRoute.use('/home', requireMember);
type ContentType = 'workout' | 'program' | 'skill';
type Catalog = Awaited<ReturnType<typeof loadCatalog>>;

/**
 * The rows of the home or a search. Rutinas go as horizontal cards; programs and
 * skills as tall posters when every one in the row has its vertical cover (a row
 * mixing shapes looks broken), otherwise horizontal too.
 */
function rowsOf(cat: Catalog) {
  const shape = (items: Covers[]) => (items.length > 0 && items.every((i) => i.posterUrl) ? 'poster' : 'row');
  return [
    { title: 'Rutinas', layout: 'row', items: cat.workouts },
    { title: 'Programas', layout: shape(cat.programs), items: cat.programs },
    { title: 'Skills', layout: shape(cat.skills), items: cat.skills },
  ].filter((r) => r.items.length > 0);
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

const yearsSince = (isoDate: string | null) =>
  isoDate ? (Date.now() - new Date(`${isoDate}T00:00:00Z`).getTime()) / (365.25 * 86_400_000) : null;
const ACTIVITY_STEP: Record<ActivityLevel, number> = { sedentary: 0, light: 1, moderate: 2, active: 3, very_active: 4 };
/** The difficulty that suits each activity level. */
const DIFFICULTY_STEP: Record<Difficulty, number> = { beginner: 0, intermediate: 1, advanced: 2 };
const fitFor = (a: ActivityLevel) => (ACTIVITY_STEP[a] <= 1 ? 0 : ACTIVITY_STEP[a] === 2 ? 1 : 2);

/**
 * What to put on top of the home for a member when nothing is featured: what
 * people like them (same gender, a similar age and activity level) trained
 * most in the last weeks, leaning to what works the zones the member trains
 * and to the difficulty their activity level suits. Something they did in the
 * last two weeks is left for something new. A new member with no history gets
 * the most popular among people like them; with no one to learn from, the
 * difficulty and recency decide.
 */
async function recommendedPiece(db: Database, userId: string): Promise<{ type: ContentType; id: string } | null> {
  const since = (days: number) => new Date(Date.now() - days * 86_400_000);
  const [[me], logs, mine, pieces, zones] = await Promise.all([
    db
      .select({ gender: profiles.gender, dateOfBirth: profiles.dateOfBirth, activityLevel: profiles.activityLevel })
      .from(profiles)
      .where(eq(profiles.userId, userId))
      .limit(1),
    // Everyone's finished sessions of live content, with who trained.
    db
      .select({
        id: workouts.id,
        ownerProgramId: workouts.ownerProgramId,
        ownerSkillId: workouts.ownerSkillId,
        listed: workouts.listed,
        gender: profiles.gender,
        dateOfBirth: profiles.dateOfBirth,
        activityLevel: profiles.activityLevel,
        n: count(),
      })
      .from(workoutLogs)
      .innerJoin(workouts, eq(workouts.id, workoutLogs.workoutId))
      .leftJoin(profiles, eq(profiles.userId, workoutLogs.userId))
      .where(and(gte(workoutLogs.createdAt, since(60)), isNotNull(workoutLogs.completedAt), sql`${workoutLogs.userId} <> ${userId}`, liveWorkout))
      .groupBy(workouts.id, workouts.ownerProgramId, workouts.ownerSkillId, workouts.listed, profiles.gender, profiles.dateOfBirth, profiles.activityLevel),
    // The member's own sessions: what they like, and what they did lately.
    db
      .select({ id: workouts.id, ownerProgramId: workouts.ownerProgramId, ownerSkillId: workouts.ownerSkillId, listed: workouts.listed, at: workoutLogs.createdAt })
      .from(workoutLogs)
      .innerJoin(workouts, eq(workouts.id, workoutLogs.workoutId))
      .where(and(eq(workoutLogs.userId, userId), gte(workoutLogs.createdAt, since(90)))),
    // Every published piece someone could be shown, with its difficulty and age.
    Promise.all([
      db
        .select({ id: workouts.id, difficulty: workouts.difficulty, createdAt: workouts.createdAt })
        .from(workouts)
        .where(and(liveWorkout, eq(workouts.listed, true))),
      db
        .select({ id: programs.id, difficulty: programs.difficulty, createdAt: programs.createdAt })
        .from(programs)
        .where(and(eq(programs.status, 'published'), isNull(programs.deletedAt))),
      db
        .select({ id: skills.id, difficulty: skills.difficulty, createdAt: skills.createdAt })
        .from(skills)
        .where(and(eq(skills.status, 'published'), isNull(skills.deletedAt))),
    ]),
    // The zones each piece works as primary.
    db
      .selectDistinct({ id: workouts.id, ownerProgramId: workouts.ownerProgramId, ownerSkillId: workouts.ownerSkillId, listed: workouts.listed, zone: muscles.zone })
      .from(workoutMuscles)
      .innerJoin(workouts, eq(workouts.id, workoutMuscles.workoutId))
      .innerJoin(muscles, eq(muscles.id, workoutMuscles.muscleId))
      .where(and(eq(workoutMuscles.role, 'primary'), liveWorkout)),
  ]);

  const zonesOf = new Map<string, Set<string>>();
  for (const r of zones) if (r.zone) zonesOf.set(targetOf(r), (zonesOf.get(targetOf(r)) ?? new Set()).add(r.zone));

  // How much each zone shows up in what the member trains.
  const taste = new Map<string, number>();
  const recent = new Set<string>();
  for (const r of mine) {
    const key = targetOf(r);
    if (r.at >= since(14)) recent.add(key);
    for (const z of zonesOf.get(key) ?? []) taste.set(z, (taste.get(z) ?? 0) + 1);
  }
  const tasteTotal = [...taste.values()].reduce((a, b) => a + b, 0);

  // Each session counts more the more its member is like this one.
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

  const [wp, pp, sp] = pieces;
  const candidates = [
    ...wp.map((r) => ({ type: 'workout' as const, ...r })),
    ...pp.map((r) => ({ type: 'program' as const, ...r })),
    ...sp.map((r) => ({ type: 'skill' as const, ...r })),
  ];
  const suits = me?.activityLevel ? fitFor(me.activityLevel) : null;
  const scored = candidates
    .filter((c) => !recent.has(`${c.type}:${c.id}`))
    .map((c) => {
      const key = `${c.type}:${c.id}`;
      let score = 1 + (popularity.get(key) ?? 0);
      if (suits !== null && c.difficulty) score *= [1.5, 0.8, 0.4][Math.abs(DIFFICULTY_STEP[c.difficulty] - suits)]!;
      if (tasteTotal) {
        const share = [...(zonesOf.get(key) ?? [])].reduce((a, z) => a + (taste.get(z) ?? 0), 0) / tasteTotal;
        score *= 1 + share;
      }
      return { ...c, score };
    })
    .sort((a, b) => b.score - a.score || b.createdAt.getTime() - a.createdAt.getTime());
  return scored[0] ? { type: scored[0].type, id: scored[0].id } : null;
}

/** The home's top spot: the featured piece, or one picked for this member. */
async function heroFor(db: Database, env: Env, userId: string) {
  const featured = await featuredPiece(db);
  const piece = featured ?? (await recommendedPiece(db, userId));
  if (!piece) return null;
  const ranked: Ranked = { workout: [], program: [], skill: [], [piece.type]: [piece.id] };
  const cat = await loadCatalog(db, env, { userId, types: [piece.type], limit: 1, ranked });
  const card = cat.workouts[0] ?? cat.programs[0] ?? cat.skills[0];
  return card ? { ...card, label: featured ? 'Destacado' : 'Para ti', liked: await isLiked(db, userId, piece.type, piece.id) } : null;
}

appRoute.use('/browse', requireMember);
appRoute.use('/workouts/*', requireMember);
appRoute.use('/programs/*', requireMember);
appRoute.use('/skills/*', requireMember);
appRoute.use('/logs', requireAccess);
appRoute.use('/activity', requireAccess);
appRoute.use('/my-program', requireAccess);

// --- Likes -------------------------------------------------------------------

/** What a member liked, latest first. */
const likesOf = (db: Database, userId: string) =>
  db.select().from(contentLikes).where(eq(contentLikes.userId, userId)).orderBy(desc(contentLikes.createdAt)).limit(200);

const isLiked = async (db: Database, userId: string, kind: ContentType, contentId: string) =>
  (
    await db
      .select({ id: contentLikes.contentId })
      .from(contentLikes)
      .where(and(eq(contentLikes.userId, userId), eq(contentLikes.kind, kind), eq(contentLikes.contentId, contentId)))
      .limit(1)
  ).length > 0;

/** The cards of some content, in the order given (each type is loaded apart). */
async function cardsInOrder(db: Database, env: Env, userId: string, order: { kind: ContentType; id: string }[], limit: number) {
  const ranked: Ranked = { workout: [], program: [], skill: [] };
  for (const o of order) ranked[o.kind].push(o.id);
  const cat = await loadCatalog(db, env, { userId, types: ['workout', 'program', 'skill'], limit, ranked, withOwned: true });
  const all = [...cat.workouts, ...cat.programs, ...cat.skills];
  return order.map((o) => all.find((card) => card.kind === o.kind && card.id === o.id)).filter((card) => !!card);
}

/**
 * «Te puede gustar»: what works the same muscles as what the member liked
 * (a program or a skill works what its rutinas work), the liked ones left
 * out; the types take turns. Null until they like something.
 */
async function youMayLike(db: Database, env: Env, userId: string) {
  const likes = await likesOf(db, userId);
  if (!likes.length) return null;
  const idsOf = (k: ContentType) => likes.filter((l) => l.kind === k).map((l) => l.contentId);
  const owners = [
    idsOf('workout').length ? inArray(workouts.id, idsOf('workout')) : undefined,
    idsOf('program').length ? inArray(workouts.ownerProgramId, idsOf('program')) : undefined,
    idsOf('skill').length ? inArray(workouts.ownerSkillId, idsOf('skill')) : undefined,
  ].filter((x) => x !== undefined);
  const worked = await db
    .select({ slug: muscles.slug, role: workoutMuscles.role })
    .from(workoutMuscles)
    .innerJoin(workouts, eq(workouts.id, workoutMuscles.workoutId))
    .innerJoin(muscles, eq(muscles.id, workoutMuscles.muscleId))
    .where(and(isNull(workouts.deletedAt), or(...owners)));
  // The muscles they lean to: primary counts double.
  const weight = new Map<string, number>();
  for (const w of worked) weight.set(w.slug, (weight.get(w.slug) ?? 0) + (w.role === 'primary' ? 2 : 1));
  const top = [...weight].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([slug]) => slug);
  if (!top.length) return null;

  const ranked = await rankByMuscles(db, { zones: [], muscles: top, fullBody: false });
  const liked = new Set(likes.map((l) => `${l.kind}:${l.contentId}`));
  const queue = (k: ContentType) => ranked[k].filter((id) => !liked.has(`${k}:${id}`)).map((id) => ({ kind: k, id }));
  const lanes = [queue('workout'), queue('program'), queue('skill')];
  const order: { kind: ContentType; id: string }[] = [];
  for (let i = 0; order.length < 12 && lanes.some((l) => l.length > i); i += 1) for (const l of lanes) if (l[i]) order.push(l[i]!);
  const items = await cardsInOrder(db, env, userId, order.slice(0, 12), 12);
  return items.length ? { title: 'Te puede gustar', layout: 'row', items } : null;
}

appRoute.use('/likes', requireMember);
appRoute.use('/likes/*', requireMember);

// GET /api/app/likes — everything the member liked, latest first, in one row of cards.
appRoute.get('/likes', async (c) => {
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const likes = await likesOf(db, userId);
  const items = await cardsInOrder(db, c.env, userId, likes.map((l) => ({ kind: l.kind, id: l.contentId })), 200);
  return c.json({ items });
});

const likeKind = (k: string): ContentType | null => (k === 'workout' || k === 'program' || k === 'skill' ? k : null);

// PUT /api/app/likes/:kind/:id — like it. DELETE — unlike it.
appRoute.put('/likes/:kind/:id', async (c) => {
  const kind = likeKind(c.req.param('kind'));
  const contentId = c.req.param('id');
  if (!kind || !z.uuid().safeParse(contentId).success) return c.json({ error: 'Datos inválidos' }, 400);
  await c.get('db').insert(contentLikes).values({ userId: c.get('user')!.id, kind, contentId }).onConflictDoNothing();
  return c.json({ liked: true });
});
appRoute.delete('/likes/:kind/:id', async (c) => {
  const kind = likeKind(c.req.param('kind'));
  if (!kind) return c.json({ error: 'Datos inválidos' }, 400);
  await c
    .get('db')
    .delete(contentLikes)
    .where(and(eq(contentLikes.userId, c.get('user')!.id), eq(contentLikes.kind, kind), eq(contentLikes.contentId, c.req.param('id'))));
  return c.json({ liked: false });
});

// GET /api/app/home — hero + curated rows (first «Te puede gustar», once they liked something).
appRoute.get('/home', async (c) => {
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const [cat, hero, forYou] = await Promise.all([
    loadCatalog(db, c.env, { userId, types: ['workout', 'program', 'skill'], limit: 12 }),
    heroFor(db, c.env, userId),
    youMayLike(db, c.env, userId),
  ]);
  return c.json({ hero, rows: [...(forYou ? [forYou] : []), ...rowsOf(cat)] });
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
      .where(and(liveWorkout, eq(workouts.listed, true))),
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
  const list = (k: string) => (c.req.query(k) ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const zones = list('zones').filter((z): z is MuscleZone => (MUSCLE_ZONE as readonly string[]).includes(z));
  const muscleSlugs = list('muscles');
  const fullBody = c.req.query('fullBody') === '1';
  const equipmentSlug = c.req.query('equipment')?.trim() || undefined;
  const video = c.req.query('video') === '1';
  const guided = c.req.query('guided') === '1';
  const levels = list('levels').filter((l): l is Difficulty => l in DIFFICULTY_STEP);
  // `type` is one kind or several, comma separated; none is all of them.
  const asked = list('type').filter((t): t is 'workout' | 'program' | 'skill' => t === 'workout' || t === 'program' || t === 'skill');
  const types: Array<'workout' | 'program' | 'skill'> =
    asked.length
      ? asked
      : equipmentSlug || video || guided
        ? ['workout']
        : ['workout', 'program', 'skill'];

  const db = c.get('db');
  const ranked = zones.length || muscleSlugs.length || fullBody ? await rankByMuscles(db, { zones, muscles: muscleSlugs, fullBody }) : undefined;
  const cat = await loadCatalog(db, c.env, { userId: c.get('user')!.id, q, types, limit: 30, equipment: equipmentSlug, video, guided, levels, ranked });
  // Kept after answering: the member never waits for it.
  if ((q && q.length >= 2) || zones.length || muscleSlugs.length || fullBody || equipmentSlug || video || guided) {
    const results = cat.workouts.length + cat.programs.length + cat.skills.length;
    c.executionCtx.waitUntil(
      recordSearch(db, c.get('user')!.id, q, { zones, muscleSlugs, equipmentSlug, fullBody, video, guided }, results),
    );
  }

  return c.json({ rows: rowsOf(cat) });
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
        .select({ id: workouts.id, label: workouts.variantLabel, hasVideo: workouts.hasVideo, isGuided: workouts.isGuided })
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

  const usedIds = [...new Set(items.map((it) => it.exerciseId).filter((id): id is string => Boolean(id)))];
  const [tags, worked] = await Promise.all([tagsForExercises(db, usedIds), workoutTags(db, [w.id])]);
  // What a member may do instead of each exercise (the admin's alternatives, in order).
  const altLinks = usedIds.length
    ? await db
        .select({ exerciseId: exerciseAlternatives.exerciseId, alternativeId: exerciseAlternatives.alternativeId })
        .from(exerciseAlternatives)
        .where(inArray(exerciseAlternatives.exerciseId, usedIds))
        .orderBy(exerciseAlternatives.position)
    : [];
  const exIds = [...new Set([...usedIds, ...altLinks.map((a) => a.alternativeId)])];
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

  // The user's most recent sessions of this rutina: the last one overall (for AMRAP "última vez"),
  // and the last one of each segment (the rutina screen checks the segments done).
  const recentLogs = await db
    .select({
      id: workoutLogs.id,
      segmentIndex: workoutLogs.segmentIndex,
      segmentLabel: workoutLogs.segmentLabel,
      segmentVariant: workoutLogs.segmentVariant,
      programDayId: workoutLogs.programDayId,
      roundsCompleted: workoutLogs.roundsCompleted,
      totalVolume: workoutLogs.totalVolume,
      durationSeconds: workoutLogs.durationSeconds,
      startedAt: workoutLogs.startedAt,
      completedAt: workoutLogs.completedAt,
      notes: workoutLogs.notes,
    })
    .from(workoutLogs)
    .where(and(eq(workoutLogs.userId, c.get('user')!.id), eq(workoutLogs.workoutId, w.id)))
    .orderBy(desc(workoutLogs.createdAt))
    .limit(60);
  const lastLog = recentLogs[0];
  const lastBySegment = new Map<number | null, (typeof recentLogs)[number]>();
  for (const l of recentLogs) if (!lastBySegment.has(l.segmentIndex)) lastBySegment.set(l.segmentIndex, l);
  const logJson = (l: (typeof recentLogs)[number]) => ({
    id: l.id,
    segmentIndex: l.segmentIndex,
    segmentLabel: l.segmentLabel,
    segmentVariant: l.segmentVariant,
    programDayId: l.programDayId,
    roundsCompleted: l.roundsCompleted,
    totalVolume: l.totalVolume,
    durationSeconds: l.durationSeconds,
    startedAt: l.startedAt ? l.startedAt.toISOString() : null,
    completedAt: l.completedAt ? l.completedAt.toISOString() : null,
    notes: l.notes,
  });
  // The segments of the main section («== Fuerza ==»), in order: the pieces the member does and logs one at
  // a time. A segment, or a version of one, may be a video class (`segmentVideos`, keyed «N» for the block's
  // own text and «N:Versión» for a version), with or without written work.
  const segVideos = w.segmentVideos ?? {};
  const segments = segmentsOf(blocks);
  for (const k of Object.keys(segVideos)) {
    const { index, variant } = segmentVideoKey(k);
    let s = segments.find((x) => x.index === index);
    if (!s) {
      s = { index, label: null, base: false, variants: [] };
      segments.push(s);
    }
    if (variant) {
      if (!s.variants.includes(variant)) s.variants.push(variant);
    } else s.base = true;
  }
  segments.sort((a, b) => a.index - b.index);
  const segVideoJson = (id: string | null) =>
    id
      ? {
          url: video(id),
          durationSeconds: duration(media, id),
          aspect: aspect(media, id),
          captions: !locked && captions(media, id),
          pending: !locked && !url(media, id),
        }
      : null;

  const media = await resolveMediaUrls(db, c.env, [
    w.thumbnailAssetId,
    w.posterAssetId,
    w.videoAssetId,
    ...Object.values(segVideos),
    w.warmupVideoAssetId,
    w.cooldownVideoAssetId,
    ...exRows.map((e) => e.demoVideoAssetId),
    ...exRows.map((e) => e.thumbnailAssetId),
  ]);

  const playerExercise = (e: ExerciseRow) => ({
    id: e.id,
    name: e.name,
    description: e.description,
    cues: e.cues,
    defaultTempo: e.defaultTempo ?? null,
    demoVideoUrl: url(media, e.demoVideoAssetId),
    demoVideoAspect: aspect(media, e.demoVideoAssetId),
    thumbnailUrl: url(media, e.thumbnailAssetId),
    lastResult: lastBy.get(e.id) ?? null,
  });

  const itemsByBlock = new Map<string, typeof items>();
  for (const it of items) {
    const arr = itemsByBlock.get(it.blockId) ?? [];
    arr.push(it);
    itemsByBlock.set(it.blockId, arr);
  }

  // Without a subscription the rutina shows what it is, not how to do it.
  const locked = !c.get('access');
  const video = (id: string | null) => (locked ? null : url(media, id));

  return c.json({
    id: w.id,
    slug: w.slug,
    name: w.name,
    description: w.description,
    locked,
    hasVideo: w.hasVideo,
    isGuided: w.isGuided,
    format: w.format,
    difficulty: w.difficulty,
    estimatedDurationSeconds: w.estimatedDurationSeconds,
    // The vertical (9:16) cover, when there is one (or the frame of a vertical class video): the screen's top shows it cut square.
    ...workoutCovers(media, w, !locked),
    // Each section may be a video: the signed HLS manifest the app streams (and downloads for offline use).
    videoUrl: video(w.videoAssetId),
    warmupVideoUrl: video(w.warmupVideoAssetId),
    cooldownVideoUrl: video(w.cooldownVideoAssetId),
    // The admin attached a video that is still uploading or processing.
    videoPending:
      !locked && [w.videoAssetId, w.warmupVideoAssetId, w.cooldownVideoAssetId, ...Object.values(segVideos)].some((id) => !!id && !url(media, id)),
    videoDurationSeconds: duration(media, w.videoAssetId),
    warmupVideoDurationSeconds: duration(media, w.warmupVideoAssetId),
    cooldownVideoDurationSeconds: duration(media, w.cooldownVideoAssetId),
    // Width over height of each video: a vertical one is framed (and goes fullscreen) upright.
    videoAspect: aspect(media, w.videoAssetId),
    warmupVideoAspect: aspect(media, w.warmupVideoAssetId),
    cooldownVideoAspect: aspect(media, w.cooldownVideoAssetId),
    videoCaptions: !locked && captions(media, w.videoAssetId),
    warmupVideoCaptions: !locked && captions(media, w.warmupVideoAssetId),
    cooldownVideoCaptions: !locked && captions(media, w.cooldownVideoAssetId),
    // The player builds each part's timing from its block; nothing at this level.
    formatConfig: null,
    scoringGoal: w.scoringGoal ?? null,
    variantOfId: w.variantOfId,
    variantLabel: w.variantLabel,
    variants: variantRows.map((v) => ({ id: v.id, label: v.label ?? '', hasVideo: v.hasVideo, isGuided: v.isGuided })),
    // What it works (primary first), stored on save: also set by hand on a rutina that is only a video.
    muscles: worked.get(w.id)?.muscles ?? [],
    bodyParts: await bodyPartsOf(db, w.id),
    equipment: tags.equipment.map((t) => t.name),
    liked: await isLiked(db, c.get('user')!.id, 'workout', w.id),
    // The program or skill that holds it (its day / its level), to link back to; a level brings its goals.
    partOf: await (async () => {
      const owner = (await ownersOf(db, [w])).get(w.id);
      if (!owner) return null;
      return owner.kind === 'skill' ? { ...owner, ...(await levelGoalsOf(db, c.get('user')!.id, w)) } : owner;
    })(),
    // Its «Objetivo»: the marks to work towards, each with the user's best from a session of its block.
    goals: w.goals?.length ? goalsProgress(w.goals, (await levelSessions(db, c.get('user')!.id, [w.id])).get(w.id) ?? []) : [],
    lastLog: lastLog ? logJson(lastLog) : null,
    // The segments («== Fuerza ==») with their video class when they have one (`video`: the block's own text's;
    // `variantVideos`: each version's, by name), and the user's last session of each.
    segments: segments.map((s) => ({
      ...s,
      video: segVideoJson(segVideos[String(s.index)] ?? null),
      variantVideos: Object.fromEntries(
        s.variants.flatMap((v) => {
          const id = segVideos[`${s.index}:${v}`];
          return id ? [[v, segVideoJson(id)]] : [];
        }),
      ),
    })),
    lastLogs: [...lastBySegment.values()].map(logJson),
    blocks: (locked ? [] : nestBlocks(blocks)).map(function tree(b: Nested<AppBlockRow>): AppBlockOut {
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
      segmentIndex: b.segmentIndex,
      segmentLabel: b.segmentLabel,
      segmentVariant: b.segmentVariant,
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
                ...playerExercise(ex),
                alternatives: altLinks
                  .filter((a) => a.exerciseId === ex.id)
                  .map((a) => exBy.get(a.alternativeId))
                  .filter((e): e is ExerciseRow => !!e && !e.deletedAt && !e.archivedAt)
                  .map(playerExercise),
              }
            : null,
        };
      }),
    };
  }
});

/** A program's days in order, each with its rutina (null on a rest day). */
async function programDaysOf(db: Database, programId: string) {
  return db
    .select({ day: programDays, workout: workouts })
    .from(programDays)
    .leftJoin(workouts, eq(workouts.id, programDays.workoutId))
    .where(eq(programDays.programId, programId))
    .orderBy(programDays.position);
}
type ProgramDayRows = Awaited<ReturnType<typeof programDaysOf>>;
/** How many weeks the program has (its days carry them, 0-based). */
const weekCount = (days: ProgramDayRows) => (days.length ? Math.max(...days.map((d) => d.day.week)) + 1 : 0);

/** The member's running program, if any. */
async function runningEnrollment(db: Database, userId: string) {
  const [e] = await db
    .select()
    .from(programEnrollments)
    .where(and(eq(programEnrollments.userId, userId), isNull(programEnrollments.endedAt)))
    .limit(1);
  return e ?? null;
}

/** The smallest and largest of some numbers (null when there are none). */
function range(values: number[]): { min: number; max: number } | null {
  return values.length ? { min: Math.min(...values), max: Math.max(...values) } : null;
}

/** A day's progress: done once every segment of its rutina was trained from it («2 de 3» meanwhile). */
export interface DayProgress {
  done: boolean;
  segments: number;
  segmentsDone: number;
}

function programDaysJson(days: ProgramDayRows, media: Map<string, ResolvedMedia>, access: boolean, progress?: Map<string, DayProgress>) {
  return days.map(({ day: d, workout: w }) => {
    const p = progress?.get(d.id);
    return {
      id: d.id,
      position: d.position,
      week: d.week + 1,
      isRestDay: d.isRestDay,
      workout: w ? workoutSummary(w, workoutCover(media, w, access)) : null,
      ...(progress ? { done: p?.done ?? false, segments: p?.segments ?? 1, segmentsDone: p?.segmentsDone ?? 0 } : {}),
    };
  });
}

/**
 * The segments («bloques») of a rutina's main section, in order: distinct `segmentIndex` of its
 * top blocks, with their names and the versions written for them («Escalada», «RX»; `base` says
 * whether the block has text of its own besides its versions).
 */
export function segmentsOf(
  blocks: { section: string; parentBlockId: string | null; segmentIndex: number; segmentLabel: string | null; segmentVariant: string | null }[],
) {
  const out = new Map<number, { label: string | null; base: boolean; variants: string[] }>();
  for (const b of blocks) {
    if (b.section !== 'main' || b.parentBlockId) continue;
    const s = out.get(b.segmentIndex) ?? { label: b.segmentLabel, base: false, variants: [] };
    if (b.segmentVariant) {
      if (!s.variants.includes(b.segmentVariant)) s.variants.push(b.segmentVariant);
    } else s.base = true;
    out.set(b.segmentIndex, s);
  }
  return [...out.entries()].sort((a, b) => a[0] - b[0]).map(([index, s]) => ({ index, ...s }));
}

/** How many segments each rutina has (1 when it has none written, or is only a video). */
async function segmentCounts(db: Database, workoutIds: string[]): Promise<Map<string, number>> {
  if (!workoutIds.length) return new Map();
  const rows = await db
    .selectDistinct({ workoutId: workoutBlocks.workoutId, segmentIndex: workoutBlocks.segmentIndex })
    .from(workoutBlocks)
    .where(and(inArray(workoutBlocks.workoutId, workoutIds), eq(workoutBlocks.section, 'main'), isNull(workoutBlocks.parentBlockId)));
  const seen = new Map<string, Set<number>>();
  for (const r of rows) seen.set(r.workoutId, (seen.get(r.workoutId) ?? new Set()).add(r.segmentIndex));
  // A segment that is only a video class has no blocks: it counts from the rutina's `segmentVideos`.
  const withVideos = await db
    .select({ id: workouts.id, segmentVideos: workouts.segmentVideos })
    .from(workouts)
    .where(and(inArray(workouts.id, workoutIds), isNotNull(workouts.segmentVideos)));
  for (const w of withVideos) for (const k of Object.keys(w.segmentVideos ?? {})) seen.set(w.id, (seen.get(w.id) ?? new Set()).add(segmentVideoKey(k).index));
  return new Map([...seen.entries()].map(([id, s]) => [id, s.size]));
}

/** A `segment_videos` key: «2» is block 2's own class, «2:Escalada» the class of its version «Escalada». */
export function segmentVideoKey(key: string): { index: number; variant: string | null } {
  const at = key.indexOf(':');
  return at < 0 ? { index: Number(key), variant: null } : { index: Number(key.slice(0, at)), variant: key.slice(at + 1) || null };
}

// GET /api/app/programs/:id — full program: its trailer, what a week asks
// (rutinas per week, minutes per rutina), its days in order, each with its
// rutina (opened with the rutina screen) or marked as rest, and whether the
// member is following it (or another one).
appRoute.get('/programs/:id', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const [p] = await db
    .select()
    .from(programs)
    .where(and(eq(programs.id, id), eq(programs.status, 'published'), isNull(programs.deletedAt)))
    .limit(1);
  if (!p) return c.json({ error: 'No encontrado' }, 404);

  const days = await programDaysOf(db, p.id);
  const media = await resolveMediaUrls(db, c.env, [p.thumbnailAssetId, p.posterAssetId, p.trailerAssetId, ...dayCoverIds(days, !!c.get('access'))]);
  const weeks = weekCount(days);
  const perWeek = Array.from({ length: weeks }, (_, wk) => days.filter((d) => d.day.week === wk && d.workout && !d.day.isRestDay).length);
  const minutes = days.map((d) => mins(d.workout?.estimatedDurationSeconds ?? null)).filter((m): m is number => m !== null);

  const running = await runningEnrollment(db, c.get('user')!.id);
  let enrollment: { startDate: string; startPosition: number } | null = null;
  let otherProgram: string | null = null;
  if (running?.programId === p.id) enrollment = { startDate: running.startDate, startPosition: running.startPosition };
  else if (running) {
    const [other] = await db.select({ name: programs.name }).from(programs).where(eq(programs.id, running.programId)).limit(1);
    otherProgram = other?.name ?? null;
  }

  return c.json({
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description,
    difficulty: p.difficulty,
    durationDays: days.length,
    weeks,
    thumbnailUrl: cover(media, p.thumbnailAssetId, p.thumbnailCrop),
    posterUrl: cover(media, p.posterAssetId, p.posterCrop),
    trailerUrl: url(media, p.trailerAssetId),
    trailerPosterUrl: p.trailerAssetId ? (media.get(p.trailerAssetId)?.poster ?? null) : null,
    trailerAspect: aspect(media, p.trailerAssetId),
    trailerCaptions: captions(media, p.trailerAssetId),
    startAnyDay: p.startAnyDay,
    workoutsPerWeek: range(perWeek.filter((n) => n > 0)),
    minutesPerWorkout: range(minutes),
    locked: !c.get('access'),
    liked: await isLiked(db, c.get('user')!.id, 'program', p.id),
    enrollment,
    otherProgram,
    days: programDaysJson(days, media, !!c.get('access')),
  });
});

const startProgramSchema = z.object({
  /** The member's calendar day the program starts on. */
  startDate: z.iso.date(),
  /** The program day that falls on it (0 = day 1). */
  startPosition: z.number().int().min(0).default(0),
});

// POST /api/app/programs/:id/start — follow a program from a date, from day 1
// or (when the program allows it) from another day. Ends the running one.
appRoute.post('/programs/:id/start', requireAccess, async (c) => {
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const parsed = startProgramSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Datos inválidos' }, 400);
  const [p] = await db
    .select({ id: programs.id, startAnyDay: programs.startAnyDay })
    .from(programs)
    .where(and(eq(programs.id, c.req.param('id')), eq(programs.status, 'published'), isNull(programs.deletedAt)))
    .limit(1);
  if (!p) return c.json({ error: 'No encontrado' }, 404);
  const [{ value: dayCount } = { value: 0 }] = await db.select({ value: count() }).from(programDays).where(eq(programDays.programId, p.id));
  const startPosition = p.startAnyDay ? Math.min(parsed.data.startPosition, Math.max(0, dayCount - 1)) : 0;

  await db
    .update(programEnrollments)
    .set({ endedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(programEnrollments.userId, userId), isNull(programEnrollments.endedAt)));
  await db.insert(programEnrollments).values({ userId, programId: p.id, startDate: parsed.data.startDate, startPosition });
  return c.json({ ok: true }, 201);
});

// POST /api/app/programs/:id/leave — stop following it.
appRoute.post('/programs/:id/leave', requireAccess, async (c) => {
  const db = c.get('db');
  await db
    .update(programEnrollments)
    .set({ endedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(programEnrollments.userId, c.get('user')!.id),
        eq(programEnrollments.programId, c.req.param('id')),
        isNull(programEnrollments.endedAt),
      ),
    );
  return c.json({ ok: true });
});

// GET /api/app/my-program — the program the member is following: when it
// started, from which day, and each day (with its week) with whether its rutina
// was done (logged on or after the start date, Ecuador time). There are no
// dates: the member does the days in order, whenever they want; the next one is
// the first not done. `null` when following none.
appRoute.get('/my-program', async (c) => {
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const running = await runningEnrollment(db, userId);
  if (!running) return c.json({ program: null });
  const [p] = await db.select().from(programs).where(and(eq(programs.id, running.programId), isNull(programs.deletedAt))).limit(1);
  if (!p) return c.json({ program: null });

  const days = await programDaysOf(db, p.id);
  const workoutIds = days.map((d) => d.workout?.id).filter((x): x is string => Boolean(x));
  // A day is done once every segment of its rutina was trained from it since the start (a session
  // without a segment, a rutina with one, counts as the whole). A session saved without its day
  // (older app builds) counts for every day with that rutina.
  const logged = workoutIds.length
    ? await db
        .selectDistinct({ workoutId: workoutLogs.workoutId, programDayId: workoutLogs.programDayId, programDayRemoved: workoutLogs.programDayRemoved, segmentIndex: workoutLogs.segmentIndex })
        .from(workoutLogs)
        .where(
          and(
            eq(workoutLogs.userId, userId),
            inArray(workoutLogs.workoutId, workoutIds),
            sql`(coalesce(${workoutLogs.completedAt}, ${workoutLogs.createdAt}) at time zone ${REPORT_TIME_ZONE})::date >= ${running.startDate}::date`,
          ),
        )
    : [];
  const counts = await segmentCounts(db, workoutIds);
  const doneWorkouts = new Set(logged.filter((l) => !l.programDayId && !l.programDayRemoved && l.segmentIndex == null).map((l) => l.workoutId));
  const progress = new Map<string, DayProgress>();
  for (const d of days) {
    const total = d.workout ? (counts.get(d.workout.id) ?? 1) : 1;
    const mine = logged.filter((l) => l.programDayId === d.day.id);
    const whole = mine.some((l) => l.segmentIndex == null) || (d.workout ? doneWorkouts.has(d.workout.id) : false);
    const segmentsDone = whole ? total : new Set(mine.map((l) => l.segmentIndex)).size;
    progress.set(d.day.id, { done: segmentsDone >= total, segments: total, segmentsDone: Math.min(total, segmentsDone) });
  }
  const media = await resolveMediaUrls(db, c.env, [p.thumbnailAssetId, ...dayCoverIds(days, !!c.get('access'))]);
  return c.json({
    program: {
      id: p.id,
      name: p.name,
      thumbnailUrl: cover(media, p.thumbnailAssetId, p.thumbnailCrop),
      weeks: weekCount(days),
      startDate: running.startDate,
      startPosition: running.startPosition,
      days: programDaysJson(days, media, !!c.get('access'), progress),
    },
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
    s.posterAssetId,
    s.trailerAssetId,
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
    thumbnailUrl: cover(media, s.thumbnailAssetId, s.thumbnailCrop),
    posterUrl: cover(media, s.posterAssetId, s.posterCrop),
    trailerUrl: url(media, s.trailerAssetId),
    trailerPosterUrl: s.trailerAssetId ? (media.get(s.trailerAssetId)?.poster ?? null) : null,
    trailerAspect: aspect(media, s.trailerAssetId),
    trailerCaptions: captions(media, s.trailerAssetId),
    locked: !c.get('access'),
    liked: await isLiked(db, userId, 'skill', s.id),
    unlockedLevels: unlocked,
    levels: levels.map((l, i) => {
      const w = wBy.get(l.workoutId);
      const goals = l.unlockGoals ?? [];
      return {
        id: l.id,
        position: l.position,
        name: l.name,
        description: l.description,
        // Goals carry the user's marks from their best session of this level so the app can show "7 de 10".
        unlockGoals: goalsProgress(goals, sessions.get(l.workoutId) ?? []),
        locked: i >= unlocked,
        completed: i < unlocked - 1,
        thumbnailUrl: url(media, l.thumbnailAssetId),
        workout: w ? workoutSummary(w, cover(media, w.thumbnailAssetId, w.thumbnailCrop)) : null,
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

  // The app sends a session again when it was saved offline and the answer
  // never came back: the same rutina started and finished at the same moments
  // is that session, kept once.
  if (input.startedAt && input.completedAt) {
    const [same] = await db
      .select({ id: workoutLogs.id })
      .from(workoutLogs)
      .where(
        and(
          eq(workoutLogs.userId, user.id),
          eq(workoutLogs.workoutId, input.workoutId),
          eq(workoutLogs.startedAt, new Date(input.startedAt)),
          eq(workoutLogs.completedAt, new Date(input.completedAt)),
        ),
      )
      .limit(1);
    if (same) return c.json({ id: same.id, unlocked: null }, 201);
  }

  let unlocked: LevelUnlocked | null = null;
  let reached: SkillGoal[] = [];
  const [log] = await db
    .insert(workoutLogs)
    .values({
      userId: user.id,
      workoutId: input.workoutId,
      programDayId: input.programDayId ?? null,
      workoutName: input.workoutName,
      segmentIndex: input.segmentIndex ?? null,
      segmentLabel: input.segmentLabel ?? null,
      segmentVariant: input.segmentVariant ?? null,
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
        // Kept to the hundredth: entered in pounds, it must come back as the same pounds (135 lb is 61.23 kg).
        loadKg: r.loadKg != null ? Math.round(r.loadKg * 100) / 100 : null,
      })),
    );
    if (input.workoutId) {
      unlocked = await advanceSkills(db, user.id, input.workoutId);
      reached = await goalsReached(db, user.id, input.workoutId, log.id);
    }
  }

  // With what the session opened (a skill level) and the goals it reached first, for the screens after the summary.
  return c.json({ id: log.id, unlocked, goalsReached: reached }, 201);
});

const editLogSchema = z.object({
  startedAt: z.iso.datetime().nullish(),
  completedAt: z.iso.datetime().nullish(),
  durationSeconds: z.number().int().nonnegative().nullish(),
  notes: z.string().max(2000).nullish(),
  /** Given, the session's marks are replaced by these. */
  results: z.array(setResultInputSchema).optional(),
});

// PATCH /api/app/logs/:id — correct when a session happened, how long it took, its note, its marks (one's own).
appRoute.patch('/logs/:id', async (c) => {
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const parsed = editLogSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Datos inválidos' }, 400);
  const b = parsed.data;
  const [row] = await db
    .update(workoutLogs)
    .set({
      ...(b.startedAt !== undefined ? { startedAt: b.startedAt ? new Date(b.startedAt) : null } : {}),
      ...(b.completedAt !== undefined ? { completedAt: b.completedAt ? new Date(b.completedAt) : null } : {}),
      ...(b.durationSeconds !== undefined ? { durationSeconds: b.durationSeconds ?? null } : {}),
      ...(b.notes !== undefined ? { notes: b.notes ?? null } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(workoutLogs.id, c.req.param('id')), eq(workoutLogs.userId, userId)))
    .returning({ id: workoutLogs.id, workoutId: workoutLogs.workoutId });
  if (!row) return c.json({ error: 'No encontrado' }, 404);
  // New marks replace the old ones; the skills are looked at again (a level may open, or the
  // session may stop being the one that opened it: what is open stays open).
  let unlocked: LevelUnlocked | null = null;
  let reached: SkillGoal[] = [];
  if (b.results) {
    await db.delete(setResults).where(eq(setResults.workoutLogId, row.id));
    if (b.results.length) {
      await db.insert(setResults).values(
        b.results.map((r, i) => ({
          workoutLogId: row.id,
          exerciseId: r.exerciseId,
          exerciseName: r.exerciseName,
          position: r.position ?? i,
          round: r.round ?? null,
          setNumber: r.setNumber ?? null,
          measure: r.measure ?? null,
          reps: r.reps ?? null,
          seconds: r.seconds ?? null,
          distanceMeters: r.distanceMeters ?? null,
          // Kept to the hundredth: entered in pounds, it must come back as the same pounds (135 lb is 61.23 kg).
          loadKg: r.loadKg != null ? Math.round(r.loadKg * 100) / 100 : null,
        })),
      );
    }
    if (row.workoutId) {
      unlocked = await advanceSkills(db, userId, row.workoutId);
      reached = await goalsReached(db, userId, row.workoutId, row.id);
    }
  }
  return c.json({ id: row.id, unlocked, goalsReached: reached });
});

// DELETE /api/app/logs/:id — a session that shouldn't be there (marked by mistake); its marks go with it.
appRoute.delete('/logs/:id', async (c) => {
  const db = c.get('db');
  const [row] = await db
    .delete(workoutLogs)
    .where(and(eq(workoutLogs.id, c.req.param('id')), eq(workoutLogs.userId, c.get('user')!.id)))
    .returning({ id: workoutLogs.id });
  if (!row) return c.json({ error: 'No encontrado' }, 404);
  return c.body(null, 204);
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
// GET /api/app/logs — the member's latest sessions; `?workoutId=` those of one rutina, with their marks (to look at and correct).
appRoute.get('/logs', async (c) => {
  const db = c.get('db');
  const workoutId = c.req.query('workoutId');
  const rows = await db
    .select()
    .from(workoutLogs)
    .where(and(eq(workoutLogs.userId, c.get('user')!.id), workoutId ? eq(workoutLogs.workoutId, workoutId) : undefined))
    .orderBy(desc(workoutLogs.startedAt), desc(workoutLogs.createdAt))
    .limit(workoutId ? 100 : 30);
  const marks = workoutId && rows.length
    ? await db
        .select()
        .from(setResults)
        .where(inArray(setResults.workoutLogId, rows.map((r) => r.id)))
        .orderBy(setResults.position)
    : [];
  return c.json({
    data: rows.map((l) => ({
      id: l.id,
      workoutId: l.workoutId,
      workoutName: l.workoutName,
      segmentIndex: l.segmentIndex,
      segmentLabel: l.segmentLabel,
      segmentVariant: l.segmentVariant,
      programDayId: l.programDayId,
      format: l.format,
      mode: l.mode,
      durationSeconds: l.durationSeconds,
      roundsCompleted: l.roundsCompleted,
      totalVolume: l.totalVolume,
      notes: l.notes,
      startedAt: l.startedAt ? l.startedAt.toISOString() : null,
      completedAt: l.completedAt ? l.completedAt.toISOString() : null,
      createdAt: l.createdAt.toISOString(),
      results: marks
        .filter((m) => m.workoutLogId === l.id)
        .map((m) => ({
          exerciseId: m.exerciseId,
          exerciseName: m.exerciseName,
          position: m.position,
          round: m.round,
          setNumber: m.setNumber,
          measure: m.measure,
          reps: m.reps,
          seconds: m.seconds,
          distanceMeters: m.distanceMeters,
          loadKg: m.loadKg,
        })),
    })),
  });
});
