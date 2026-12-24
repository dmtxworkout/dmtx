import { z } from '@hono/zod-openapi';
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, or, sql, type AnyColumn } from 'drizzle-orm';
import {
  activityEvents,
  blockGroups,
  blockItems,
  blockRevisions,
  equipment,
  exerciseAlternatives,
  exerciseEquipment,
  exercises,
  muscles,
  profiles,
  programDays,
  programEnrollments,
  programRevisions,
  contentLikes,
  programs,
  savedBlocks,
  setResults,
  skillLevels,
  skillProgress,
  skillRevisions,
  skills,
  variants as variantsTable,
  verification,
  workoutBlocks,
  workoutLogs,
  workoutMuscles,
  workoutVariantTags,
  workoutVariants,
  workouts,
} from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { sendEmailCode } from '@dmtx/auth';
import { MUSCLE_ZONE, MUSCLE_ZONE_ALIASES, MUSCLE_ZONE_LABEL, createWorkoutLogSchema, type setResultInputSchema, trackActivitySchema, updateProfileSchema, updateWorkoutLogSchema } from '@dmtx/schemas';
import type { ActivityLevel, BlockGroup, CoverCrop, Difficulty, MuscleZone, ProgramRevisionSnapshot, SkillGoal, SkillRevisionSnapshot, VariantRef } from '@dmtx/schemas';
import { FULL_BODY_ZONES } from '@dmtx/core';
import { createApp } from '../lib/openapi';
import { exerciseIdsOf, groupsByOwner } from '../lib/blocks';
import { withOutsideGoals } from '../lib/levels';
import { tagsOfVariants, tagsOfWorkouts, variantRowsOf } from '../lib/variants';
import { moveMembers, movePreview, visibleEnrollment, visibleLog, visibleProgress } from '../lib/revisions';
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

/**
 * A rutina's covers: the ones the admin set, else a frame of its class video
 * (Stream's, taken one second in). The frame stands in for the horizontal
 * cover (rows and cards always have something) and, when the video is
 * vertical, for the vertical one too, so the rutina screen frames it upright.
 * That frame's link carries the video's playback token, so only a member with
 * access gets it.
 */
const workoutCovers = (m: Map<string, ResolvedMedia>, w: WorkoutRow, access: boolean, firstVideo: string | null): Covers => {
  const own = coversOf(m, w);
  if (!access || w.thumbnailAssetId) return own;
  const video = firstVideo;
  const frame = video ? (m.get(video)?.poster ?? null) : null;
  if (!video || !frame) return own;
  const vertical = (m.get(video)?.aspect ?? 1) < 1;
  return { thumbnailUrl: own.thumbnailUrl ?? frame, posterUrl: own.posterUrl ?? (vertical ? frame : null) };
};
const workoutCover = (m: Map<string, ResolvedMedia>, w: WorkoutRow, access: boolean, firstVideo: string | null): string | null =>
  workoutCovers(m, w, access, firstVideo).thumbnailUrl;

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

function workoutCard(w: WorkoutRow, covers: Covers, tags: VariantRef[]) {
  return {
    id: w.id,
    kind: 'workout' as const,
    slug: w.slug,
    name: w.name,
    format: w.format,
    difficulty: w.difficulty,
    /** Where it is done («Gym», «Casa»…): the tags of its variants, each once. */
    tags,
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
    progressPct: levels ? Math.min(100, Math.round(((unlocked - 1) / levels) * 100)) : 0,
  };
}

// --- Skill goals: the user's best marks and what they unlock ------------------

type Marks = { reps: number; seconds: number; distance: number; loads: { kg: number; reps: number }[] };
/** One logged session's best marks per exercise. */
type Session = Map<string, Marks>;
/** A logged session: its marks and the block it was (blocks are done and logged apart). */
type Logged = { id: string; marks: Session; workoutBlockId: string | null };

/** The user's visible sessions of each of these rutinas, each with its best mark per exercise and the block it was. */
async function levelSessions(db: Database, userId: string, workoutIds: string[]): Promise<Map<string, Logged[]>> {
  const out = new Map<string, Logged[]>();
  if (!workoutIds.length) return out;
  const rows = await db
    .select({
      logId: workoutLogs.id,
      workoutId: workoutLogs.workoutId,
      workoutBlockId: workoutLogs.workoutBlockId,
      exerciseId: setResults.exerciseId,
      reps: setResults.reps,
      seconds: setResults.seconds,
      distance: setResults.distanceMeters,
      loadKg: setResults.loadKg,
    })
    .from(setResults)
    .innerJoin(workoutLogs, eq(workoutLogs.id, setResults.workoutLogId))
    // A session left half-way opens nothing.
    .where(and(eq(workoutLogs.userId, userId), inArray(workoutLogs.workoutId, workoutIds), isNotNull(workoutLogs.completedAt), visibleLog));
  const byLog = new Map<string, { workoutId: string; logged: Logged }>();
  for (const r of rows) {
    if (!r.exerciseId || !r.workoutId) continue;
    const log = byLog.get(r.logId) ?? { workoutId: r.workoutId, logged: { id: r.logId, marks: new Map(), workoutBlockId: r.workoutBlockId } };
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

/**
 * The goals by block: each group is met in a session of that very block (any
 * day). A goal with no block (an older goal) counts every session of the rutina.
 */
function goalGroups(goals: SkillGoal[], sessions: Logged[]) {
  const places = [...new Set(goals.map((g) => g.workoutBlockId ?? ''))];
  return places.map((place) => ({
    place,
    goals: goals.filter((g) => (g.workoutBlockId ?? '') === place),
    sessions: place ? sessions.filter((s) => s.workoutBlockId === place) : sessions,
  }));
}

/** The goals by variant of the rutina (one group when it has a single one: they are not stamped then). */
const goalsByVariant = (goals: SkillGoal[]) => [...new Set(goals.map((g) => g.workoutVariantId ?? ''))].map((v) => goals.filter((g) => (g.workoutVariantId ?? '') === v));

/** Whether, in one variant of the rutina, every block with goals has a session in which all of them were met. */
const goalsPassed = (goals: SkillGoal[], sessions: Logged[]) =>
  goalsByVariant(goals).some((gs) => goalGroups(gs, sessions).every((grp) => grp.sessions.some((s) => grp.goals.every((g) => goalMet(g, s.marks)))));

/**
 * The session to show the user's progress from: the passing one, else the one
 * that met the most goals (then got closest to the rest).
 */
function bestSession(goals: SkillGoal[], sessions: Session[]): Session | undefined {
  const score = (s: Session) => goals.reduce((n, g) => n + (goalMet(g, s) ? 1000 : Math.min(1, (bestFor(g, s) ?? 0) / g.value)), 0);
  let best: Session | undefined;
  for (const s of sessions) if (!best || score(s) > score(best)) best = s;
  return best;
}

/** Each goal with the user's best towards it: from their best session of its block. */
function goalsProgress(goals: SkillGoal[], sessions: Logged[]): (SkillGoal & { best: number | null; met: boolean })[] {
  const shownOf = new Map<string, Session | undefined>();
  for (const grp of goalGroups(goals, sessions)) shownOf.set(grp.place, bestSession(grp.goals, grp.sessions.map((s) => s.marks)));
  return goals.map((g) => {
    const shown = shownOf.get(g.workoutBlockId ?? '');
    return { ...g, best: bestFor(g, shown), met: goalMet(g, shown) };
  });
}

/** A level's goals to show: those of one variant, the one the member is furthest along with (the first until they start). */
function goalsShown(goals: SkillGoal[], sessions: Logged[]) {
  const score = (gs: ReturnType<typeof goalsProgress>) => gs.reduce((n, g) => n + (g.met ? 1 : Math.min(1, (g.best ?? 0) / g.value) / 2), 0) / gs.length;
  const each = goalsByVariant(goals).map((gs) => goalsProgress(gs, sessions));
  return each.reduce((best, gs) => (score(gs) > score(best) ? gs : best), each[0] ?? []);
}

/** The goals of a rutina: its blocks' own goals (a linked block's are its saved block's), each with its block. */
async function workoutGoals(db: Database, workoutId: string): Promise<SkillGoal[]> {
  const blocks = await db
    .select({ id: workoutBlocks.id, goals: workoutBlocks.goals, savedGoals: savedBlocks.goals })
    .from(workoutBlocks)
    .leftJoin(savedBlocks, eq(savedBlocks.id, workoutBlocks.savedBlockId))
    .where(and(eq(workoutBlocks.workoutId, workoutId), isNull(workoutBlocks.deletedAt)))
    .orderBy(workoutBlocks.position);
  return blocks.flatMap((b) => (b.savedGoals ?? b.goals ?? []).map((g) => ({ ...g, workoutBlockId: b.id })));
}

/**
 * The goals this session reached for the first time (none of the user's other sessions of that block had):
 * the app celebrates them in the summary. A level's goals (as pinned by the member's skill revision), or the rutina's own.
 */
async function goalsReached(db: Database, userId: string, workoutId: string, logId: string, skillId?: string | null): Promise<SkillGoal[]> {
  const level = await levelOfWorkout(db, userId, workoutId, skillId);
  const goals = level ? level.level.unlockGoals : await workoutGoals(db, workoutId);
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

// --- Skills: the member's revision, levels and progress -----------------------------

type SkillLevelSnap = SkillRevisionSnapshot['levels'][number];

/**
 * The levels a member follows of a skill: the ones of their revision when they
 * have progress on an older one (the structure and goals they were promised;
 * those edited outside the skill are always today's), else the live ones. With the member's unlocked level ids.
 */
async function memberSkill(db: Database, userId: string, skillId: string) {
  const [s] = await db.select().from(skills).where(and(eq(skills.id, skillId), isNull(skills.deletedAt))).limit(1);
  if (!s) return null;
  const [progress] = await db
    .select()
    .from(skillProgress)
    .where(and(eq(skillProgress.userId, userId), eq(skillProgress.skillId, skillId), visibleProgress))
    .limit(1);
  const revisionId = progress?.skillRevisionId ?? s.currentRevisionId;
  const [rev] = revisionId ? await db.select().from(skillRevisions).where(eq(skillRevisions.id, revisionId)).limit(1) : [];
  let levels: SkillLevelSnap[];
  if (rev && rev.id !== s.currentRevisionId) levels = await withOutsideGoals(db, skillId, rev.snapshot.levels);
  else {
    const live = await db.select().from(skillLevels).where(eq(skillLevels.skillId, skillId)).orderBy(skillLevels.position);
    levels = live.map((l) => ({ levelId: l.id, position: l.position, name: l.name, workoutId: l.workoutId, unlockGoals: l.unlockGoals ?? [] }));
  }
  const unlocked = new Set(progress?.unlockedLevelIds ?? []);
  if (levels[0]) unlocked.add(levels[0].levelId);
  return {
    skill: s,
    progress: progress ?? null,
    revision: rev ? { id: rev.id, number: rev.number } : null,
    outdated: !!progress && !!s.currentRevisionId && progress.skillRevisionId !== s.currentRevisionId,
    levels,
    unlocked,
  };
}

/**
 * The level (of the member's revision of the skill) a rutina is, with whether it is the last one. A rutina written in a
 * skill is that skill's; one linked by levels is a level only when it was opened from the skill (`skillId`).
 */
async function levelOfWorkout(db: Database, userId: string, workoutId: string, skillId?: string | null): Promise<{ skill: SkillRow; level: SkillLevelSnap; position: number; lastLevel: boolean } | null> {
  const id = skillId ?? (await db.select({ ownerSkillId: workouts.ownerSkillId }).from(workouts).where(eq(workouts.id, workoutId)).limit(1))[0]?.ownerSkillId;
  if (!id) return null;
  const ms = await memberSkill(db, userId, id);
  if (!ms) return null;
  const at = ms.levels.findIndex((l) => l.workoutId === workoutId);
  if (at < 0) return null;
  return { skill: ms.skill, level: ms.levels[at]!, position: at + 1, lastLevel: at === ms.levels.length - 1 };
}

/**
 * For a skill level's rutina: the level, and its goals with the user's best
 * towards them (from their best session of each block).
 */
async function levelGoalsOf(db: Database, userId: string, w: { id: string; ownerSkillId: string | null; listed: boolean }, skillId: string | null) {
  if (!skillId && (!w.ownerSkillId || w.listed)) return null;
  const level = await levelOfWorkout(db, userId, w.id, skillId);
  if (!level) return null;
  const sessions = await levelSessions(db, userId, [w.id]);
  return { ...level, goals: goalsProgress(level.level.unlockGoals, sessions.get(w.id) ?? []) };
}

/** Levels passed of a skill (the current one is in progress, unless the skill is completed), for the cards' progress. */
async function levelsPassed(db: Database, userId: string, skillIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!skillIds.length) return out;
  const rows = await db
    .select({ skillId: skillProgress.skillId, ids: skillProgress.unlockedLevelIds, completedAt: skillProgress.completedAt })
    .from(skillProgress)
    .where(and(eq(skillProgress.userId, userId), inArray(skillProgress.skillId, skillIds), visibleProgress));
  for (const r of rows) out.set(r.skillId, Math.max(0, (r.ids ?? []).length - (r.completedAt ? 0 : 1)));
  return out;
}

/** What a session just opened: the skill and the level now reachable (the app shows it after the summary). */
type LevelUnlocked = { skillId: string; skillName: string; level: { position: number; name: string; workoutId: string } };
/** The session met the last level's goals: the skill is done (the app celebrates it, once). */
type SkillCompleted = { skillId: string; skillName: string; levels: number };
/** What a session moved in the skills. */
type SkillAdvance = { unlocked: LevelUnlocked | null; completed: SkillCompleted | null };

/**
 * After a session of a rutina, the skills it is a level of move on: the one it
 * was written in, the one it was opened from (`skillId`), and those that link
 * it and the member already follows (a rutina done in a program does not start
 * a skill on its own). The first skill completed and the first level opened are
 * what the app celebrates.
 */
async function advanceSkills(db: Database, userId: string, workoutId: string, skillId?: string | null): Promise<SkillAdvance> {
  const [[w], linking] = await Promise.all([
    db.select({ ownerSkillId: workouts.ownerSkillId }).from(workouts).where(eq(workouts.id, workoutId)).limit(1),
    db
      .selectDistinct({ id: skillProgress.skillId })
      .from(skillProgress)
      .innerJoin(skillLevels, eq(skillLevels.skillId, skillProgress.skillId))
      .where(and(eq(skillProgress.userId, userId), eq(skillLevels.workoutId, workoutId))),
  ]);
  const ids = [...new Set([skillId, w?.ownerSkillId, ...linking.map((l) => l.id)].filter((x): x is string => !!x))];
  const out: SkillAdvance = { unlocked: null, completed: null };
  for (const id of ids) {
    const one = await advanceSkill(db, userId, id, workoutId);
    out.unlocked ??= one.unlocked;
    out.completed ??= one.completed;
  }
  return out;
}

/**
 * While a level the member has open has a session in which all its goals were
 * met, the next one unlocks; on the last level, the skill is completed (dated,
 * and never undone). Levels are kept by id; a member without progress
 * yet starts on the live revision.
 */
async function advanceSkill(db: Database, userId: string, skillId: string, workoutId: string): Promise<SkillAdvance> {
  const ms = await memberSkill(db, userId, skillId);
  if (!ms || ms.skill.status !== 'published' || !ms.revision || !ms.levels.some((l) => l.workoutId === workoutId)) return { unlocked: null, completed: null };
  const sessions = await levelSessions(db, userId, ms.levels.map((l) => l.workoutId));
  const unlocked = new Set(ms.unlocked);
  let opened: SkillLevelSnap | null = null;
  for (let i = 0; i < ms.levels.length - 1; i += 1) {
    const level = ms.levels[i]!;
    const next = ms.levels[i + 1]!;
    if (!unlocked.has(level.levelId) || unlocked.has(next.levelId)) continue;
    if (!goalsPassed(level.unlockGoals, sessions.get(level.workoutId) ?? [])) break;
    unlocked.add(next.levelId);
    opened = next;
  }
  const ids = ms.levels.map((l) => l.levelId).filter((id) => unlocked.has(id));
  const last = ms.levels.at(-1)!;
  const completed = !ms.progress?.completedAt && unlocked.has(last.levelId) && goalsPassed(last.unlockGoals, sessions.get(last.workoutId) ?? []);
  const completedAt = completed ? new Date() : (ms.progress?.completedAt ?? null);
  if (!ms.progress) {
    await db.insert(skillProgress).values({ userId, skillId, skillRevisionId: ms.revision.id, unlockedLevelIds: ids, completedAt }).onConflictDoNothing();
  } else if (completed || ids.length !== ms.progress.unlockedLevelIds.length) {
    await db.update(skillProgress).set({ unlockedLevelIds: ids, completedAt, updatedAt: new Date() }).where(eq(skillProgress.id, ms.progress.id));
  }
  return {
    unlocked: opened ? { skillId, skillName: ms.skill.name, level: { position: opened.position, name: opened.name, workoutId: opened.workoutId } } : null,
    completed: completed ? { skillId, skillName: ms.skill.name, levels: ms.levels.length } : null,
  };
}

/** A variant of a rutina as the app lists them: its tags and what its blocks add up to (the member picks one by its tags). */
type VariantSummary = { id: string; tags: VariantRef[]; format: WorkoutRow['format']; durationSeconds: number | null; hasVideo: boolean; isGuided: boolean };

/** The live variants of these rutinas, in order, with their tags. */
async function variantSummaries(db: Database, workoutIds: string[]): Promise<Map<string, VariantSummary[]>> {
  const rows = await variantRowsOf(db, workoutIds);
  const tags = await tagsOfVariants(db, [...rows.values()].flat().map((v) => v.id));
  return new Map([...rows].map(([workoutId, vs]) => [workoutId, vs.map((v) => ({ id: v.id, tags: tags.get(v.id) ?? [], format: v.format, durationSeconds: v.estimatedDurationSeconds, hasVideo: v.hasVideo, isGuided: v.isGuided }))]));
}

/** Compact workout reference embedded in program days / skill levels. */
function workoutSummary(w: WorkoutRow, thumb: string | null, variants: VariantSummary[] = []) {
  return {
    id: w.id,
    slug: w.slug,
    name: w.name,
    hasVideo: w.hasVideo,
    isGuided: w.isGuided,
    format: w.format,
    difficulty: w.difficulty,
    /** Its variants («Gym», «Casa»…), in order: on a program day the member picks the one for where they are. */
    variants,
    durationSeconds: w.estimatedDurationSeconds,
    thumbnailUrl: thumb,
    meta: workoutMeta(w),
  };
}

interface CatalogFilter {
  /** Whose progress the skill cards show. */
  userId?: string;
  /** Whether the member has access: without it no card carries a video frame (its link holds the playback token). */
  access: boolean;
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
  /** Only rutinas with a variant carrying this tag (its id), and programs with such a rutina on a day. */
  variant?: string;
  /**
   * Content ranked by what it works (zones / muscles / «Cuerpo completo»):
   * only these ids, best first. Built by `rankByMuscles`.
   */
  ranked?: Ranked;
}


type Tags = { muscles: string[]; equipment: string[] };

/** The live blocks of rutinas (own ids and linked saved block ids), for the equipment queries. */
async function blockOwnersOf(db: Database, workoutIds: string[]) {
  const rows = await db
    .select({ id: workoutBlocks.id, workoutId: workoutBlocks.workoutId, savedBlockId: workoutBlocks.savedBlockId })
    .from(workoutBlocks)
    .where(and(inArray(workoutBlocks.workoutId, workoutIds), isNull(workoutBlocks.deletedAt)));
  return rows;
}

/**
 * The tags of each rutina: the muscles it works (stored on save, primary
 * first) and the equipment its exercises need (its own blocks' and its saved
 * blocks'). A few queries for a whole page of rutinas.
 */
async function workoutTags(db: Database, workoutIds: string[]): Promise<Map<string, Tags>> {
  const out = new Map<string, Tags>();
  if (!workoutIds.length) return out;
  const blocks = await blockOwnersOf(db, workoutIds);
  const ownIds = blocks.filter((b) => !b.savedBlockId).map((b) => b.id);
  const savedIds = [...new Set(blocks.map((b) => b.savedBlockId).filter((x): x is string => !!x))];
  const [g, e] = await Promise.all([
    db
      .select({ workoutId: workoutMuscles.workoutId, name: muscles.name, position: muscles.position, role: workoutMuscles.role })
      .from(workoutMuscles)
      .innerJoin(muscles, eq(muscles.id, workoutMuscles.muscleId))
      .where(inArray(workoutMuscles.workoutId, workoutIds)),
    ownIds.length || savedIds.length
      ? db
          .selectDistinct({ workoutBlockId: blockGroups.workoutBlockId, savedBlockId: blockGroups.savedBlockId, name: equipment.name, position: equipment.position })
          .from(blockItems)
          .innerJoin(blockGroups, eq(blockGroups.id, blockItems.groupId))
          .innerJoin(exerciseEquipment, eq(exerciseEquipment.exerciseId, blockItems.exerciseId))
          .innerJoin(equipment, eq(equipment.id, exerciseEquipment.equipmentId))
          .where(or(ownIds.length ? inArray(blockGroups.workoutBlockId, ownIds) : undefined, savedIds.length ? inArray(blockGroups.savedBlockId, savedIds) : undefined))
      : Promise.resolve([]),
  ]);
  const tags = (id: string) => out.get(id) ?? (out.set(id, { muscles: [], equipment: [] }), out.get(id)!);
  const sorted = <T extends { position: number; name: string }>(xs: T[]) => [...xs].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  for (const r of [...sorted(g.filter((r) => r.role === 'primary')), ...sorted(g.filter((r) => r.role !== 'primary'))]) tags(r.workoutId).muscles.push(r.name);
  for (const r of sorted(e)) {
    for (const b of blocks.filter((b) => (r.workoutBlockId ? b.id === r.workoutBlockId : b.savedBlockId === r.savedBlockId))) {
      const t = tags(b.workoutId);
      if (!t.equipment.includes(r.name)) t.equipment.push(r.name);
    }
  }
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

/** Ids of rutinas needing an equipment slug (in their own blocks or through a saved block). */
async function workoutIdsByTags(db: Database, f: { equipment?: string }): Promise<string[] | null> {
  if (!f.equipment) return null;
  const rows = await db
    .selectDistinct({ workoutBlockId: blockGroups.workoutBlockId, savedBlockId: blockGroups.savedBlockId })
    .from(blockItems)
    .innerJoin(blockGroups, eq(blockGroups.id, blockItems.groupId))
    .innerJoin(exerciseEquipment, eq(exerciseEquipment.exerciseId, blockItems.exerciseId))
    .innerJoin(equipment, eq(equipment.id, exerciseEquipment.equipmentId))
    .where(eq(equipment.slug, f.equipment));
  const ownIds = rows.map((r) => r.workoutBlockId).filter((x): x is string => !!x);
  const savedIds = rows.map((r) => r.savedBlockId).filter((x): x is string => !!x);
  if (!ownIds.length && !savedIds.length) return [];
  const blocks = await db
    .selectDistinct({ id: workoutBlocks.workoutId })
    .from(workoutBlocks)
    .where(and(isNull(workoutBlocks.deletedAt), or(ownIds.length ? inArray(workoutBlocks.id, ownIds) : undefined, savedIds.length ? inArray(workoutBlocks.savedBlockId, savedIds) : undefined)));
  return blocks.map((b) => b.id);
}

/** The first class video of each rutina (its first block's with one, own or saved), the frame that stands in for a missing cover. */
async function firstVideoOf(db: Database, workoutIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!workoutIds.length) return out;
  const rows = await db
    .select({ workoutId: workoutBlocks.workoutId, position: workoutBlocks.position, video: sql<string | null>`coalesce(${savedBlocks.videoAssetId}, ${workoutBlocks.videoAssetId})` })
    .from(workoutBlocks)
    .leftJoin(savedBlocks, eq(savedBlocks.id, workoutBlocks.savedBlockId))
    .where(and(inArray(workoutBlocks.workoutId, workoutIds), isNull(workoutBlocks.deletedAt)))
    .orderBy(workoutBlocks.workoutId, workoutBlocks.position);
  for (const r of rows) if (r.video && !out.has(r.workoutId)) out.set(r.workoutId, r.video);
  return out;
}


// --- Browsing by what content works -------------------------------------------

/** Content ids in rank order, per type. */
type Ranked = Record<'workout' | 'program' | 'skill', string[]>;

/** Live rutinas, standalone or owned by a program / skill (their status follows the owner's). */
const liveWorkout = and(eq(workouts.status, 'published'), isNull(workouts.deletedAt));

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

/** Whose a rutina is, when a program (one of its days) or a skill (one of its levels, numbered from 1) holds it. */
type PartOf = { kind: 'program' | 'skill'; id: string; name: string; label: string | null; level?: number };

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
      if (sk) out.set(r.id, { kind: 'skill', id: sk.id, name: sk.name, label: l ? (l.name || `Nivel ${l.position + 1}`) : null, ...(l ? { level: l.position + 1 } : {}) });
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

  const [wRowsAll, pRows, sRows] = await Promise.all([
    wantWorkouts && !noneByTags
      ? db
          .select()
          .from(workouts)
          .where(
            and(
              eq(workouts.status, 'published'),
              isNull(workouts.deletedAt),
              f.withOwned ? undefined : and(eq(workouts.listed, true)),
              byTags ? inArray(workouts.id, byTags) : undefined,
              rank ? inArray(workouts.id, rank.workout.slice(0, f.limit)) : undefined,
              f.video ? eq(workouts.hasVideo, true) : undefined,
              f.guided ? eq(workouts.isGuided, true) : undefined,
              f.variant ? sql`exists (select 1 from ${workoutVariants} v join ${workoutVariantTags} t on t.workout_variant_id = v.id where v.workout_id = ${workouts.id} and v.deleted_at is null and t.variant_id = ${f.variant})` : undefined,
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
              f.variant
                ? sql`exists (select 1 from ${programDays} d join ${workoutVariants} v on v.workout_id = d.workout_id and v.deleted_at is null join ${workoutVariantTags} t on t.workout_variant_id = v.id where d.program_id = ${programs.id} and t.variant_id = ${f.variant})`
                : undefined,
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

  const wRows = wRowsAll;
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
  const passedBy = skillIds.length && f.userId ? await levelsPassed(db, f.userId, skillIds) : new Map<string, number>();

  // Each program's days and weeks (what the card says).
  const programIds = pRows.map((p) => p.id);
  const dayCounts = programIds.length
    ? await db
        .select({ programId: programDays.programId, value: count(), weeks: sql<number>`max(${programDays.week}) + 1`.mapWith(Number) })
        .from(programDays)
        .where(inArray(programDays.programId, programIds))
        .groupBy(programDays.programId)
    : [];
  const dayCountBy = new Map(dayCounts.map((r) => [r.programId, r.value]));
  const weekCountBy = new Map(dayCounts.map((r) => [r.programId, r.weeks]));

  const firstVideos = f.access ? await firstVideoOf(db, wRows.filter((w) => !w.thumbnailAssetId).map((w) => w.id)) : new Map<string, string>();
  const wVariantTags = await tagsOfWorkouts(db, wRows.map((w) => w.id));
  const media = await resolveMediaUrls(db, env, [
    ...[...wRows, ...pRows, ...sRows].flatMap((r) => [r.thumbnailAssetId, r.posterAssetId]),
    ...firstVideos.values(),
  ]);

  return {
    workouts: inRank(wRows, rank?.workout).map((w) => ({
      ...workoutCard(w, workoutCovers(media, w, f.access, firstVideos.get(w.id) ?? null), wVariantTags.get(w.id) ?? []),
      ...(wTags.get(w.id) ?? { muscles: [], equipment: [] }),
      partOf: owners.get(w.id) ?? null,
    })),
    programs: inRank(pRows, rank?.program).map((p) => programCard(p, coversOf(media, p), dayCountBy.get(p.id) ?? 0, weekCountBy.get(p.id) ?? 0)),
    skills: inRank(sRows, rank?.skill).map((s) => skillCard(s, coversOf(media, s), levelCountBy.get(s.id) ?? 0, (passedBy.get(s.id) ?? 0) + 1)),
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
  picked: { zones: MuscleZone[]; muscleSlugs: string[]; equipmentSlug?: string; fullBody: boolean; video: boolean; guided: boolean; variant?: string },
  results: number,
) {
  try {
    const text = (query ?? '').toLowerCase();
    const [muscleNames, equipmentNames, variantNames] = await Promise.all([
      picked.muscleSlugs.length ? db.select({ name: muscles.name }).from(muscles).where(inArray(muscles.slug, picked.muscleSlugs)) : [],
      picked.equipmentSlug ? db.select({ name: equipment.name }).from(equipment).where(eq(equipment.slug, picked.equipmentSlug)) : [],
      picked.variant ? db.select({ name: variantsTable.name }).from(variantsTable).where(eq(variantsTable.id, picked.variant)) : [],
    ]);
    const filters = [
      ...picked.zones.map((z) => MUSCLE_ZONE_LABEL[z]),
      ...muscleNames.map((m) => m.name),
      ...(picked.fullBody ? ['Cuerpo completo'] : []),
      ...equipmentNames.map((e) => e.name),
      ...(picked.video ? ['Con video'] : []),
      ...(picked.guided ? ['Guiada'] : []),
      ...variantNames.map((v) => v.name),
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
async function heroFor(db: Database, env: Env, userId: string, access: boolean) {
  const featured = await featuredPiece(db);
  const piece = featured ?? (await recommendedPiece(db, userId));
  if (!piece) return null;
  const ranked: Ranked = { workout: [], program: [], skill: [], [piece.type]: [piece.id] };
  const cat = await loadCatalog(db, env, { userId, access, types: [piece.type], limit: 1, ranked });
  const card = cat.workouts[0] ?? cat.programs[0] ?? cat.skills[0];
  return card ? { ...card, label: featured ? 'Destacado' : 'Para ti', liked: await isLiked(db, userId, piece.type, piece.id) } : null;
}

appRoute.use('/browse', requireMember);
appRoute.use('/filters', requireMember);
appRoute.use('/workouts/*', requireMember);
appRoute.use('/programs/*', requireMember);
appRoute.use('/skills/*', requireMember);
appRoute.use('/logs', requireAccess);
appRoute.use('/activity', requireAccess);
appRoute.use('/my-programs', requireAccess);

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
async function cardsInOrder(db: Database, env: Env, userId: string, access: boolean, order: { kind: ContentType; id: string }[], limit: number) {
  const ranked: Ranked = { workout: [], program: [], skill: [] };
  for (const o of order) ranked[o.kind].push(o.id);
  const cat = await loadCatalog(db, env, { userId, access, types: ['workout', 'program', 'skill'], limit, ranked, withOwned: true });
  const all = [...cat.workouts, ...cat.programs, ...cat.skills];
  return order.map((o) => all.find((card) => card.kind === o.kind && card.id === o.id)).filter((card) => !!card);
}

/**
 * «Te puede gustar»: what works the same muscles as what the member liked
 * (a program or a skill works what its rutinas work), the liked ones left
 * out; the types take turns. Null until they like something.
 */
async function youMayLike(db: Database, env: Env, userId: string, access: boolean) {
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
  const items = await cardsInOrder(db, env, userId, access, order.slice(0, 12), 12);
  return items.length ? { title: 'Te puede gustar', layout: 'row', items } : null;
}

appRoute.use('/likes', requireMember);
appRoute.use('/likes/*', requireMember);

// GET /api/app/likes — everything the member liked, latest first, in one row of cards.
appRoute.get('/likes', async (c) => {
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const likes = await likesOf(db, userId);
  const items = await cardsInOrder(db, c.env, userId, !!c.get('access'), likes.map((l) => ({ kind: l.kind, id: l.contentId })), 200);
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
  const access = !!c.get('access');
  const [cat, hero, forYou] = await Promise.all([
    loadCatalog(db, c.env, { userId, access, types: ['workout', 'program', 'skill'], limit: 12 }),
    heroFor(db, c.env, userId, access),
    youMayLike(db, c.env, userId, access),
  ]);
  return c.json({ hero, rows: [...(forYou ? [forYou] : []), ...rowsOf(cat)] });
});

// GET /api/app/filters — what the app can browse by: the body zones with their
// muscles, and the equipment, only those some published content actually has;
// and whether any of it is «Cuerpo completo».
appRoute.get('/filters', async (c) => {
  const db = c.get('db');
  const [g, e, fb, vs] = await Promise.all([
    db
      .selectDistinct({ slug: muscles.slug, name: muscles.name, zone: muscles.zone, position: muscles.position })
      .from(workoutMuscles)
      .innerJoin(workouts, eq(workouts.id, workoutMuscles.workoutId))
      .innerJoin(muscles, eq(muscles.id, workoutMuscles.muscleId))
      .where(liveWorkout),
    db
      .selectDistinct({ slug: equipment.slug, name: equipment.name, position: equipment.position })
      .from(blockItems)
      .innerJoin(blockGroups, eq(blockGroups.id, blockItems.groupId))
      .innerJoin(workoutBlocks, or(eq(workoutBlocks.id, blockGroups.workoutBlockId), eq(workoutBlocks.savedBlockId, blockGroups.savedBlockId)))
      .innerJoin(workouts, eq(workouts.id, workoutBlocks.workoutId))
      .innerJoin(exerciseEquipment, eq(exerciseEquipment.exerciseId, blockItems.exerciseId))
      .innerJoin(equipment, eq(equipment.id, exerciseEquipment.equipmentId))
      .where(and(liveWorkout, eq(workouts.listed, true), isNull(workoutBlocks.deletedAt))),
    db.select({ id: workouts.id }).from(workouts).where(and(liveWorkout, eq(workouts.fullBody, true))).limit(1),
    // The tags some published rutina's variant carries.
    db
      .selectDistinct({ id: variantsTable.id, slug: variantsTable.slug, name: variantsTable.name, position: variantsTable.position })
      .from(workoutVariantTags)
      .innerJoin(workoutVariants, and(eq(workoutVariants.id, workoutVariantTags.workoutVariantId), isNull(workoutVariants.deletedAt)))
      .innerJoin(workouts, eq(workouts.id, workoutVariants.workoutId))
      .innerJoin(variantsTable, eq(variantsTable.id, workoutVariantTags.variantId))
      .where(liveWorkout),
  ]);
  const sorted = <T extends { slug: string; name: string; position: number }>(xs: T[]) =>
    [...xs].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name)).map(({ slug, name }) => ({ slug, name }));
  const zones = MUSCLE_ZONE.map((zone) => ({ zone, name: MUSCLE_ZONE_LABEL[zone], muscles: sorted(g.filter((m) => m.zone === zone)) })).filter(
    (z) => z.muscles.length,
  );
  return c.json({ zones, fullBody: fb.length > 0, equipment: sorted(e), variants: [...vs].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name)).map(({ id, slug, name }) => ({ id, slug, name })) });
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
  const variantQ = c.req.query('variant')?.trim();
  const variant = variantQ && z.uuid().safeParse(variantQ).success ? variantQ : undefined;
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
  const cat = await loadCatalog(db, c.env, { userId: c.get('user')!.id, access: !!c.get('access'), q, types, limit: 30, equipment: equipmentSlug, video, guided, levels, ranked, variant });
  // Kept after answering: the member never waits for it.
  if ((q && q.length >= 2) || zones.length || muscleSlugs.length || fullBody || equipmentSlug || video || guided || variant) {
    const results = cat.workouts.length + cat.programs.length + cat.skills.length;
    c.executionCtx.waitUntil(
      recordSearch(db, c.get('user')!.id, q, { zones, muscleSlugs, equipmentSlug, fullBody, video, guided, variant }, results),
    );
  }

  return c.json({ rows: rowsOf(cat) });
});

// --- Rutinas -----------------------------------------------------------------

/** One of the user's sessions of a rutina, as its screen needs it. */
const logJson = (l: typeof workoutLogs.$inferSelect) => ({
  id: l.id,
  workoutVariantId: l.workoutVariantId,
  workoutBlockId: l.workoutBlockId,
  blockName: l.blockName,
  blockRevisionId: l.blockRevisionId,
  programDayId: l.programDayId,
  roundsCompleted: l.roundsCompleted,
  totalVolume: l.totalVolume,
  durationSeconds: l.durationSeconds,
  startedAt: l.startedAt ? l.startedAt.toISOString() : null,
  completedAt: l.completedAt ? l.completedAt.toISOString() : null,
  notes: l.notes,
});

// GET /api/app/workouts/:id?variant= — full rutina for the player: one of its
// variants («Gym», «Casa»; the first without `variant`) with its blocks in
// order, each with its content (its own, or the saved block's read through the
// link), and the list of its variants to switch between.
appRoute.get('/workouts/:id', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const userId = c.get('user')!.id;
  const [w] = await db
    .select()
    .from(workouts)
    .where(and(eq(workouts.id, id), eq(workouts.status, 'published'), isNull(workouts.deletedAt)))
    .limit(1);
  if (!w) return c.json({ error: 'No encontrado' }, 404);
  const variants = (await variantSummaries(db, [w.id])).get(w.id) ?? [];
  const askedVariant = c.req.query('variant');
  const variant = variants.find((v) => v.id === askedVariant) ?? variants[0];
  if (!variant) return c.json({ error: 'No encontrado' }, 404);

  // A block with neither exercises nor a class (added in the portal and left empty) is not shown.
  const blocks = await db
    .select({ block: workoutBlocks, saved: savedBlocks })
    .from(workoutBlocks)
    .leftJoin(savedBlocks, eq(savedBlocks.id, workoutBlocks.savedBlockId))
    .where(and(eq(workoutBlocks.variantId, variant.id), isNull(workoutBlocks.deletedAt), blockHasContent))
    .orderBy(workoutBlocks.position);
  const groups = await groupsByOwner(
    db,
    blocks.filter((b) => !b.saved).map((b) => b.block.id),
    blocks.map((b) => b.saved?.id).filter((x): x is string => !!x),
  );
  const allGroups = [...groups.values()].flat();
  const usedIds = [...new Set(exerciseIdsOf(allGroups))];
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
  const exRows = exIds.length ? await db.select().from(exercises).where(inArray(exercises.id, exIds)) : [];
  const exBy = new Map<string, ExerciseRow>(exRows.map((e) => [e.id, e]));

  // Each exercise's most recent logged result for this user ("beat your last").
  const lastRows = exIds.length
    ? await db
        .select({ exerciseId: setResults.exerciseId, reps: setResults.reps, seconds: setResults.seconds, distanceMeters: setResults.distanceMeters, loadKg: setResults.loadKg })
        .from(setResults)
        .innerJoin(workoutLogs, eq(setResults.workoutLogId, workoutLogs.id))
        .where(and(eq(workoutLogs.userId, userId), inArray(setResults.exerciseId, exIds), visibleLog))
        .orderBy(desc(setResults.createdAt))
        .limit(500)
    : [];
  const lastBy = new Map<string, { reps: number | null; seconds: number | null; distanceMeters: number | null; loadKg: number | null }>();
  for (const r of lastRows) if (r.exerciseId && !lastBy.has(r.exerciseId)) lastBy.set(r.exerciseId, { reps: r.reps, seconds: r.seconds, distanceMeters: r.distanceMeters, loadKg: r.loadKg });

  // The user's most recent sessions of this rutina: the last one overall, and the last one of each block.
  const recentLogs = await db
    .select()
    .from(workoutLogs)
    .where(and(eq(workoutLogs.userId, userId), eq(workoutLogs.workoutId, w.id), visibleLog))
    .orderBy(desc(workoutLogs.createdAt))
    .limit(60);
  // Per block, its last finished session (what shows as done); one left half-way only when there is no finished one.
  // Opened from a program's day (`?day=`), only sessions trained from that day count: the same rutina done on its
  // own (or from another day) leaves the day's blocks as they were.
  const askedDay = c.req.query('day');
  const lastByBlock = new Map<string | null, (typeof recentLogs)[number]>();
  for (const l of askedDay ? recentLogs.filter((x) => x.programDayId === askedDay) : recentLogs) {
    const cur = lastByBlock.get(l.workoutBlockId);
    if (!cur || (!cur.completedAt && l.completedAt)) lastByBlock.set(l.workoutBlockId, l);
  }

  const videoIds = blocks.map((b) => (b.saved ?? b.block).videoAssetId);
  const media = await resolveMediaUrls(db, c.env, [w.thumbnailAssetId, w.posterAssetId, ...videoIds, ...exRows.map((e) => e.demoVideoAssetId), ...exRows.map((e) => e.thumbnailAssetId)]);

  // Without a subscription the rutina shows what it is, not how to do it.
  const locked = !c.get('access');
  const playerExercise = (e: ExerciseRow) => ({
    id: e.id,
    name: e.name,
    description: e.description,
    cues: e.cues,
    measure: e.measure,
    defaultTempo: e.defaultTempo ?? null,
    demoVideoUrl: url(media, e.demoVideoAssetId),
    demoVideoAspect: aspect(media, e.demoVideoAssetId),
    thumbnailUrl: url(media, e.thumbnailAssetId),
    lastResult: lastBy.get(e.id) ?? null,
  });
  const videoJson = (vid: string | null) =>
    vid
      ? {
          url: locked ? null : url(media, vid),
          durationSeconds: duration(media, vid),
          aspect: aspect(media, vid),
          captions: !locked && captions(media, vid),
          pending: !locked && !url(media, vid),
        }
      : null;
  type GroupOut = Omit<BlockGroup, 'items' | 'groups'> & { items: (BlockGroup['items'][number] & { exercise: ReturnType<typeof playerExercise> | null })[]; groups: GroupOut[] };
  const groupOut = (g: BlockGroup): GroupOut => ({
    ...g,
    items: g.items.map((it) => {
      const ex = it.exerciseId ? exBy.get(it.exerciseId) : undefined;
      return {
        ...it,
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
    groups: g.groups.map(groupOut),
  });

  const sessions = (await levelSessions(db, userId, [w.id])).get(w.id) ?? [];
  // Opened from a skill's level (`?skill=`): that skill's, also when the rutina is linked from elsewhere.
  const askedSkill = z.uuid().safeParse(c.req.query('skill'));
  const level = await levelGoalsOf(db, userId, w, askedSkill.success ? askedSkill.data : null);
  const owner: PartOf | null = level ? { kind: 'skill', id: level.skill.id, name: level.skill.name, label: level.level.name || `Nivel ${level.position}`, level: level.position } : ((await ownersOf(db, [w])).get(w.id) ?? null);
  const firstVideo = videoIds.find((v) => !!v) ?? null;

  return c.json({
    id: w.id,
    slug: w.slug,
    name: w.name,
    description: w.description,
    locked,
    // What this variant's blocks add up to.
    hasVideo: variant.hasVideo,
    isGuided: variant.isGuided,
    format: variant.format,
    difficulty: w.difficulty,
    /** The variant on screen, its tags («Gym»), and all of them to switch between. */
    variantId: variant.id,
    tags: variant.tags,
    variants,
    estimatedDurationSeconds: variant.durationSeconds,
    // The vertical (9:16) cover, when there is one (or the frame of a vertical class video): the screen's top shows it cut square.
    ...workoutCovers(media, w, !locked, firstVideo),
    // The admin attached a video that is still uploading or processing.
    videoPending: !locked && videoIds.some((vid) => !!vid && !url(media, vid)),
    revisionId: w.currentRevisionId,
    // What it works (primary first), stored on save: also set by hand on a rutina that is only a video.
    muscles: worked.get(w.id)?.muscles ?? [],
    bodyParts: await bodyPartsOf(db, w.id),
    equipment: tags.equipment.map((t) => t.name),
    liked: await isLiked(db, userId, 'workout', w.id),
    // The program or skill that holds it (its day / its level), to link back to; a level brings its goals.
    partOf: owner && level ? { ...owner, goals: level.goals.filter((g) => !g.workoutVariantId || g.workoutVariantId === variant.id), lastLevel: level.lastLevel } : owner,
    lastLog: recentLogs[0] ? logJson(recentLogs[0]) : null,
    lastLogs: [...lastByBlock.values()].map(logJson),
    // The blocks in order: each one plays and logs on its own. A linked block carries its saved block's content.
    blocks: blocks.map(({ block: b, saved: s }) => {
      const content = s ?? b;
      const goals = (content.goals ?? []).map((g) => ({ ...g, workoutBlockId: b.id }));
      return {
        id: b.id,
        section: b.section,
        name: b.name,
        savedBlockId: b.savedBlockId,
        format: content.format ?? null,
        durationSeconds: content.durationSeconds,
        hasVideo: content.hasVideo,
        isGuided: content.isGuided,
        video: videoJson(content.videoAssetId),
        // The live revision of its content: the session pins it.
        revisionId: content.currentRevisionId,
        // Its «Objetivo», each goal with the user's best from a session of this block.
        goals: level ? level.goals.filter((g) => g.workoutBlockId === b.id) : goalsProgress(goals, sessions),
        lastLog: lastByBlock.get(b.id) ? logJson(lastByBlock.get(b.id)!) : null,
        groups: locked ? [] : (groups.get(s ? s.id : b.id) ?? []).map(groupOut),
      };
    }),
  });
});

// --- Programs ------------------------------------------------------------------

/** A day as the app reads it: its place, and its rutina (null on a rest day or an empty one). */
type DayRow = { day: { id: string; position: number; week: number; isRestDay: boolean }; workout: WorkoutRow | null };

/** Live rutinas by id, in the order asked. */
async function workoutsById(db: Database, ids: string[]): Promise<Map<string, WorkoutRow>> {
  const wanted = [...new Set(ids)];
  const rows = wanted.length ? await db.select().from(workouts).where(and(inArray(workouts.id, wanted), isNull(workouts.deletedAt))) : [];
  return new Map(rows.map((w) => [w.id, w]));
}

/** A program's days in order from the live tables, each with its rutina. */
async function programDaysOf(db: Database, programId: string): Promise<DayRow[]> {
  const days = await db.select().from(programDays).where(eq(programDays.programId, programId)).orderBy(programDays.position);
  const by = await workoutsById(db, days.map((d) => d.workoutId).filter((x): x is string => !!x));
  return days.map((d) => ({ day: { id: d.id, position: d.position, week: d.week, isRestDay: d.isRestDay }, workout: (d.workoutId && by.get(d.workoutId)) || null }));
}

/** The days of a program revision as the member follows them, each with its rutina as it is today (a deleted one left out). */
async function revisionDaysOf(db: Database, snapshot: ProgramRevisionSnapshot): Promise<DayRow[]> {
  const by = await workoutsById(db, snapshot.days.map((d) => d.workoutId).filter((x): x is string => !!x));
  return snapshot.days.map((d) => ({ day: { id: d.dayId, position: d.position, week: d.week, isRestDay: d.isRestDay }, workout: (d.workoutId && by.get(d.workoutId)) || null }));
}

/** How many weeks a program has (its days carry them, 0-based). */
const weekCount = (days: DayRow[]) => (days.length ? Math.max(...days.map((d) => d.day.week)) + 1 : 0);

/** The member's running enrollments (visible ones), newest first. */
async function runningEnrollments(db: Database, userId: string) {
  return db
    .select()
    .from(programEnrollments)
    .where(and(eq(programEnrollments.userId, userId), isNull(programEnrollments.endedAt), visibleEnrollment))
    .orderBy(desc(programEnrollments.createdAt));
}

/** The smallest and largest of some numbers (null when there are none). */
function range(values: number[]): { min: number; max: number } | null {
  return values.length ? { min: Math.min(...values), max: Math.max(...values) } : null;
}

/** A day's progress: done once every main block of one variant of its rutina was trained from it («2 de 3» meanwhile, of the variant the member is on). */
export interface DayProgress {
  done: boolean;
  blocks: number;
  blocksDone: number;
  /** The variant the member is doing it with (the one furthest along), when any was started. */
  variantId: string | null;
}

/** The covers of the days' rutinas to resolve (their own, or a frame of their first class video). */
async function dayCoverIds(db: Database, days: DayRow[], access: boolean): Promise<(string | null)[]> {
  const ws = days.flatMap((d) => (d.workout ? [d.workout] : []));
  const videos = access ? await firstVideoOf(db, ws.filter((w) => !w.thumbnailAssetId).map((w) => w.id)) : new Map<string, string>();
  return ws.flatMap((w) => [w.thumbnailAssetId, videos.get(w.id) ?? null]);
}

/**
 * The days for the app: each with its rutina (`workout`, with its variants so
 * the member picks the one for where they are) and, while following the
 * program, how far along it is and with which variant.
 */
async function programDaysJson(db: Database, days: DayRow[], media: Map<string, ResolvedMedia>, access: boolean, progress?: Map<string, DayProgress>) {
  const ids = days.flatMap((d) => (d.workout ? [d.workout.id] : []));
  const [videos, variants] = await Promise.all([access ? firstVideoOf(db, ids) : new Map<string, string>(), variantSummaries(db, ids)]);
  const summary = (w: WorkoutRow) => workoutSummary(w, workoutCover(media, w, access, videos.get(w.id) ?? null), variants.get(w.id) ?? []);
  return days.map(({ day: d, workout: w }) => {
    const p = progress?.get(d.id);
    return {
      id: d.id,
      position: d.position,
      week: d.week + 1,
      isRestDay: d.isRestDay,
      workout: w ? summary(w) : null,
      ...(progress ? { done: p?.done ?? false, blocks: p?.blocks ?? 1, blocksDone: p?.blocksDone ?? 0, variantId: p?.variantId ?? null } : {}),
    };
  });
}

/** A block with something to do: exercises or a class, its own or its saved block's. Needs `savedBlocks` joined. */
const blockHasContent = or(eq(workoutBlocks.isGuided, true), eq(workoutBlocks.hasVideo, true), eq(savedBlocks.isGuided, true), eq(savedBlocks.hasVideo, true));

/**
 * The live main blocks of each variant of these rutinas, by variant (the warm-up and the stretch are optional: they
 * don't count toward a day; nor does an empty one, which the app does not show and could never be done).
 */
async function mainBlockIds(db: Database, workoutIds: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (!workoutIds.length) return out;
  const rows = await db
    .select({ id: workoutBlocks.id, variantId: workoutBlocks.variantId })
    .from(workoutBlocks)
    .leftJoin(savedBlocks, eq(savedBlocks.id, workoutBlocks.savedBlockId))
    .where(and(inArray(workoutBlocks.workoutId, workoutIds), eq(workoutBlocks.section, 'main'), isNull(workoutBlocks.deletedAt), blockHasContent));
  for (const r of rows) out.set(r.variantId, (out.get(r.variantId) ?? new Set()).add(r.id));
  return out;
}

/**
 * Each day's progress for an enrollment: a day is done once every main block of
 * one variant of its rutina was logged from it since the start. A session left
 * half-way (saved without `completedAt`) keeps its marks but counts for nothing.
 */
async function dayProgressOf(db: Database, userId: string, startDate: string, days: DayRow[]): Promise<Map<string, DayProgress>> {
  const workoutIds = days.flatMap((d) => (d.workout ? [d.workout.id] : []));
  const dayIds = days.map((d) => d.day.id);
  const logged = dayIds.length
    ? await db
        .selectDistinct({ programDayId: workoutLogs.programDayId, workoutBlockId: workoutLogs.workoutBlockId })
        .from(workoutLogs)
        .where(
          and(
            eq(workoutLogs.userId, userId),
            inArray(workoutLogs.programDayId, dayIds),
            eq(workoutLogs.programDayRemoved, false),
            isNotNull(workoutLogs.completedAt),
            sql`(coalesce(${workoutLogs.completedAt}, ${workoutLogs.createdAt}) at time zone ${REPORT_TIME_ZONE})::date >= ${startDate}::date`,
            visibleLog,
          ),
        )
    : [];
  const [mains, variants] = await Promise.all([mainBlockIds(db, workoutIds), variantRowsOf(db, workoutIds)]);
  const progress = new Map<string, DayProgress>();
  for (const d of days) {
    const mine = logged.filter((l) => l.programDayId === d.day.id);
    // A session without its block (an older app) counts as the whole day; a warm-up or stretch logged counts for nothing.
    const whole = mine.some((l) => !l.workoutBlockId);
    // With several variants, the day stands by the one furthest along (the member may have started one and switched).
    let best: DayProgress = { done: false, blocks: 1, blocksDone: 0, variantId: null };
    const vs = d.workout ? (variants.get(d.workout.id) ?? []) : [];
    const candidates: ({ id: string } | null)[] = vs.length ? vs : [null];
    for (const v of candidates) {
      const main = v ? (mains.get(v.id) ?? new Set<string>()) : new Set<string>();
      const total = Math.max(1, main.size);
      const blocksDone = whole ? total : new Set(mine.map((l) => l.workoutBlockId).filter((id): id is string => !!id && (main.has(id) || main.size === 0))).size;
      const here: DayProgress = { done: blocksDone >= total, blocks: total, blocksDone: Math.min(total, blocksDone), variantId: blocksDone > 0 ? (v?.id ?? null) : null };
      if (v === candidates[0] || here.blocksDone / here.blocks > best.blocksDone / best.blocks) best = here;
    }
    progress.set(d.day.id, best);
  }
  return progress;
}

/** What a member's enrollment looks like to the app, with whether a newer revision exists. */
const enrollmentJson = (e: typeof programEnrollments.$inferSelect, liveId: string | null) => ({
  id: e.id,
  startDate: e.startDate,
  startPosition: e.startPosition,
  revisionId: e.programRevisionId,
  outdated: !!liveId && e.programRevisionId !== liveId,
});

/** What a program's days say about it: how many weeks, rutinas per week, minutes per rutina (by its first variant). */
function programFacts(days: DayRow[]) {
  const weeks = weekCount(days);
  const perWeek = Array.from({ length: weeks }, (_, wk) => days.filter((d) => d.day.week === wk && d.workout && !d.day.isRestDay).length);
  const minutes = days.map((d) => mins(d.workout?.estimatedDurationSeconds ?? null)).filter((m): m is number => m !== null);
  return { durationDays: days.length, weeks, workoutsPerWeek: range(perWeek.filter((n) => n > 0)), minutesPerWorkout: range(minutes) };
}

// GET /api/app/programs/:id — full program: its trailer, what a week asks
// (rutinas per week, minutes per rutina) and its days in order — the live ones,
// or the member's revision's when they follow it. A day's rutina may have
// several variants (one for the gym, one for home…): the member picks when it comes.
appRoute.get('/programs/:id', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const userId = c.get('user')!.id;
  const [p] = await db
    .select()
    .from(programs)
    .where(and(eq(programs.id, id), eq(programs.status, 'published'), isNull(programs.deletedAt)))
    .limit(1);
  if (!p) return c.json({ error: 'No encontrado' }, 404);

  const running = (await runningEnrollments(db, userId)).find((e) => e.programId === p.id) ?? null;
  const [rev] = running ? await db.select().from(programRevisions).where(eq(programRevisions.id, running.programRevisionId)).limit(1) : [];
  const access = !!c.get('access');
  const days = rev ? await revisionDaysOf(db, rev.snapshot) : await programDaysOf(db, p.id);
  const media = await resolveMediaUrls(db, c.env, [p.thumbnailAssetId, p.posterAssetId, p.trailerAssetId, ...(await dayCoverIds(db, days, access))]);
  const progress = running ? await dayProgressOf(db, userId, running.startDate, days) : undefined;
  const facts = programFacts(days);

  return c.json({
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description,
    difficulty: p.difficulty,
    durationDays: facts.durationDays,
    weeks: facts.weeks,
    thumbnailUrl: cover(media, p.thumbnailAssetId, p.thumbnailCrop),
    posterUrl: cover(media, p.posterAssetId, p.posterCrop),
    trailerUrl: url(media, p.trailerAssetId),
    trailerPosterUrl: p.trailerAssetId ? (media.get(p.trailerAssetId)?.poster ?? null) : null,
    trailerAspect: aspect(media, p.trailerAssetId),
    trailerCaptions: captions(media, p.trailerAssetId),
    startAnyDay: p.startAnyDay,
    workoutsPerWeek: facts.workoutsPerWeek,
    minutesPerWorkout: facts.minutesPerWorkout,
    locked: !access,
    liked: await isLiked(db, userId, 'program', p.id),
    revisionId: p.currentRevisionId,
    enrollment: running ? enrollmentJson(running, p.currentRevisionId) : null,
    days: await programDaysJson(db, days, media, access, progress),
  });
});

const startProgramSchema = z.object({
  /** The member's calendar day the program starts on. */
  startDate: z.iso.date(),
  /** The program day that falls on it (0 = day 1). */
  startPosition: z.number().int().min(0).default(0),
});

// POST /api/app/programs/:id/start — follow a program (on its live revision) from a
// date, from day 1 or (when the program allows it) from another day. Other
// programs the member follows go on; a previous run of this one ends.
appRoute.post('/programs/:id/start', requireAccess, async (c) => {
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const parsed = startProgramSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Datos inválidos' }, 400);
  const [p] = await db
    .select({ id: programs.id, startAnyDay: programs.startAnyDay, revisionId: programs.currentRevisionId })
    .from(programs)
    .where(and(eq(programs.id, c.req.param('id')), eq(programs.status, 'published'), isNull(programs.deletedAt)))
    .limit(1);
  if (!p) return c.json({ error: 'No encontrado' }, 404);
  if (!p.revisionId) return c.json({ error: 'Este programa aún no tiene una versión publicada' }, 409);
  const [rev] = await db.select().from(programRevisions).where(eq(programRevisions.id, p.revisionId)).limit(1);
  if (!rev) return c.json({ error: 'Este programa aún no tiene una versión publicada' }, 409);
  const dayCount = rev.snapshot.days.length;
  if (!dayCount) return c.json({ error: 'Este programa no tiene días' }, 409);
  const startPosition = p.startAnyDay ? Math.min(parsed.data.startPosition, Math.max(0, dayCount - 1)) : 0;

  await db
    .update(programEnrollments)
    .set({ endedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(programEnrollments.userId, userId), eq(programEnrollments.programId, p.id), isNull(programEnrollments.endedAt)));
  await db.insert(programEnrollments).values({ userId, programId: p.id, programRevisionId: p.revisionId, startDate: parsed.data.startDate, startPosition });
  return c.json({ ok: true }, 201);
});

// POST /api/app/programs/:id/leave — stop following it (the others go on).
appRoute.post('/programs/:id/leave', requireAccess, async (c) => {
  const db = c.get('db');
  await db
    .update(programEnrollments)
    .set({ endedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(programEnrollments.userId, c.get('user')!.id), eq(programEnrollments.programId, c.req.param('id')), isNull(programEnrollments.endedAt)));
  return c.json({ ok: true });
});

// GET /api/app/programs/:id/move-preview — what «Cambiarme» to the new version would do to this member.
appRoute.get('/programs/:id/move-preview', requireAccess, async (c) => {
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const running = (await runningEnrollments(db, userId)).find((e) => e.programId === c.req.param('id'));
  if (!running) return c.json({ error: 'No sigues este programa' }, 404);
  const preview = await movePreview(db, 'program', running.programId, running.programRevisionId, userId);
  if (!preview) return c.json({ error: 'No encontrado' }, 404);
  // Where they would land, in words («Sigues en el día 9»).
  const [p] = await db.select({ live: programs.currentRevisionId }).from(programs).where(eq(programs.id, running.programId)).limit(1);
  let next: { position: number; week: number; label: string } | null = null;
  if (p?.live) {
    const [rev] = await db.select().from(programRevisions).where(eq(programRevisions.id, p.live)).limit(1);
    if (rev) {
      const days = await revisionDaysOf(db, rev.snapshot);
      const progress = await dayProgressOf(db, userId, running.startDate, days);
      const n = days.find((d) => d.workout && !d.day.isRestDay && !progress.get(d.day.id)?.done);
      if (n) next = { position: n.day.position, week: n.day.week + 1, label: `Semana ${n.day.week + 1} · Día ${days.filter((x) => x.day.week === n.day.week && x.day.position <= n.day.position).length}` };
    }
  }
  return c.json({ ...preview, next });
});

// POST /api/app/programs/:id/move — «Cambiarme»: this member's enrollment moves to the live revision.
appRoute.post('/programs/:id/move', requireAccess, async (c) => {
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const running = (await runningEnrollments(db, userId)).find((e) => e.programId === c.req.param('id'));
  if (!running) return c.json({ error: 'No sigues este programa' }, 404);
  const result = await moveMembers(db, 'program', running.programId, running.programRevisionId, userId);
  if (!result) return c.json({ error: 'No encontrado' }, 404);
  return c.json(result);
});

// GET /api/app/my-programs — the programs the member follows, each on its revision:
// when it started, from which day, and each day (with its week) with whether its
// rutina was done. There are no dates: the member does the days in order, whenever
// they want; the next one is the first not done. Empty when following none.
appRoute.get('/my-programs', async (c) => {
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const running = await runningEnrollments(db, userId);
  if (!running.length) return c.json({ programs: [] });
  const ps = await db.select().from(programs).where(and(inArray(programs.id, running.map((e) => e.programId)), isNull(programs.deletedAt)));
  const revs = await db.select().from(programRevisions).where(inArray(programRevisions.id, running.map((e) => e.programRevisionId)));
  const access = !!c.get('access');
  const out = [];
  for (const e of running) {
    const p = ps.find((x) => x.id === e.programId);
    const rev = revs.find((r) => r.id === e.programRevisionId);
    if (!p || !rev) continue;
    const days = await revisionDaysOf(db, rev.snapshot);
    const progress = await dayProgressOf(db, userId, e.startDate, days);
    const media = await resolveMediaUrls(db, c.env, [p.thumbnailAssetId, ...(await dayCoverIds(db, days, access))]);
    out.push({
      id: p.id,
      name: p.name,
      thumbnailUrl: cover(media, p.thumbnailAssetId, p.thumbnailCrop),
      weeks: weekCount(days),
      startDate: e.startDate,
      startPosition: e.startPosition,
      enrollment: enrollmentJson(e, p.currentRevisionId),
      days: await programDaysJson(db, days, media, access, progress),
    });
  }
  return c.json({ programs: out });
});

// --- Skills --------------------------------------------------------------------

// GET /api/app/skills/:id — full skill with the levels the member follows (their revision's, or the live ones).
appRoute.get('/skills/:id', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const userId = c.get('user')!.id;
  const [s] = await db
    .select()
    .from(skills)
    .where(and(eq(skills.id, id), eq(skills.status, 'published'), isNull(skills.deletedAt)))
    .limit(1);
  if (!s) return c.json({ error: 'No encontrado' }, 404);
  const ms = (await memberSkill(db, userId, s.id))!;
  const levels = ms.levels;
  const liveLevels = await db.select().from(skillLevels).where(eq(skillLevels.skillId, s.id));

  const workoutIds = [...new Set(levels.map((l) => l.workoutId))];
  const wRows = workoutIds.length ? await db.select().from(workouts).where(and(inArray(workouts.id, workoutIds), isNull(workouts.deletedAt))) : [];
  const wBy = new Map<string, WorkoutRow>(wRows.map((w) => [w.id, w]));
  const media = await resolveMediaUrls(db, c.env, [s.thumbnailAssetId, s.posterAssetId, s.trailerAssetId, ...liveLevels.map((l) => l.thumbnailAssetId), ...wRows.map((w) => w.thumbnailAssetId)]);
  const sessions = await levelSessions(db, userId, levels.map((l) => l.workoutId));
  // Levels the member passed: an unlocked level whose next one is unlocked too.
  const unlockedIds = levels.map((l) => l.levelId).filter((lid) => ms.unlocked.has(lid));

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
    revision: ms.revision,
    outdated: ms.outdated,
    unlockedLevelIds: unlockedIds,
    completedAt: ms.progress?.completedAt?.toISOString() ?? null,
    levels: levels.map((l, i) => {
      const w = wBy.get(l.workoutId);
      const live = liveLevels.find((x) => x.id === l.levelId);
      const unlocked = ms.unlocked.has(l.levelId);
      const nextUnlocked = i + 1 < levels.length && ms.unlocked.has(levels[i + 1]!.levelId);
      return {
        id: l.levelId,
        position: l.position,
        name: l.name,
        description: live?.description ?? null,
        // Goals carry the user's marks from their best session of each block so the app can show "7 de 10".
        unlockGoals: goalsShown(l.unlockGoals, sessions.get(l.workoutId) ?? []),
        locked: !unlocked,
        completed: unlocked && (nextUnlocked || (i === levels.length - 1 && !!ms.progress?.completedAt)),
        thumbnailUrl: url(media, live?.thumbnailAssetId ?? null),
        workout: w ? workoutSummary(w, cover(media, w.thumbnailAssetId, w.thumbnailCrop)) : null,
      };
    }),
  });
});

// POST /api/app/skills/:id/move — «Cambiarme»: this member's progress moves to the live revision (levels unlocked kept).
appRoute.post('/skills/:id/move', requireAccess, async (c) => {
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const [progress] = await db
    .select()
    .from(skillProgress)
    .where(and(eq(skillProgress.userId, userId), eq(skillProgress.skillId, c.req.param('id'))))
    .limit(1);
  if (!progress) return c.json({ error: 'No tienes progreso en este skill' }, 404);
  const result = await moveMembers(db, 'skill', progress.skillId, progress.skillRevisionId, userId);
  if (!result) return c.json({ error: 'No encontrado' }, 404);
  return c.json(result);
});

// --- Sessions ------------------------------------------------------------------

const resultRows = (logId: string, results: z.infer<typeof setResultInputSchema>[]) =>
  results.map((r, i) => ({
    workoutLogId: logId,
    exerciseId: r.exerciseId,
    exerciseName: r.exerciseName,
    blockItemId: r.blockItemId ?? null,
    position: r.position ?? i,
    round: r.round ?? null,
    setNumber: r.setNumber ?? null,
    measure: r.measure ?? null,
    reps: r.reps ?? null,
    seconds: r.seconds ?? null,
    distanceMeters: r.distanceMeters ?? null,
    // Kept to the hundredth: entered in pounds, it must come back as the same pounds (135 lb is 61.23 kg).
    loadKg: r.loadKg != null ? Math.round(r.loadKg * 100) / 100 : null,
  }));

// POST /api/app/logs — save a session of one block of a rutina: finished
// (`completedAt`), or left half-way (no `completedAt`: its marks are kept, but
// it counts for no day, no block and no «Hecho»). The revision ids are filled
// from the current revisions when the app did not send them.
appRoute.post('/logs', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const parsed = createWorkoutLogSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Datos inválidos' }, 400);
  const input = parsed.data;

  // The app sends a session again when it was saved offline and the answer
  // never came back: the same block started at the same moment (and finished
  // at the same one, or left half-way too) is that session, kept once.
  if (input.startedAt) {
    const [same] = await db
      .select({ id: workoutLogs.id })
      .from(workoutLogs)
      .where(
        and(
          eq(workoutLogs.userId, user.id),
          eq(workoutLogs.workoutId, input.workoutId),
          input.workoutBlockId ? eq(workoutLogs.workoutBlockId, input.workoutBlockId) : undefined,
          eq(workoutLogs.startedAt, new Date(input.startedAt)),
          input.completedAt ? eq(workoutLogs.completedAt, new Date(input.completedAt)) : isNull(workoutLogs.completedAt),
        ),
      )
      .limit(1);
    if (same) return c.json({ id: same.id, unlocked: null, completed: null, goalsReached: [] }, 201);
  }

  const [w] = await db.select({ revisionId: workouts.currentRevisionId }).from(workouts).where(eq(workouts.id, input.workoutId)).limit(1);
  const [b] = input.workoutBlockId
    ? await db
        .select({ name: workoutBlocks.name, variantId: workoutBlocks.variantId, own: workoutBlocks.currentRevisionId, saved: savedBlocks.currentRevisionId })
        .from(workoutBlocks)
        .leftJoin(savedBlocks, eq(savedBlocks.id, workoutBlocks.savedBlockId))
        .where(eq(workoutBlocks.id, input.workoutBlockId))
        .limit(1)
    : [];
  // The variant it was: the one sent, else the block's, else the rutina's first.
  const workoutVariantId = input.workoutVariantId ?? b?.variantId ?? ((await variantRowsOf(db, [input.workoutId])).get(input.workoutId)?.[0]?.id ?? null);

  let advance: SkillAdvance = { unlocked: null, completed: null };
  let reached: SkillGoal[] = [];
  const [log] = await db
    .insert(workoutLogs)
    .values({
      userId: user.id,
      workoutId: input.workoutId,
      workoutVariantId,
      workoutRevisionId: input.workoutRevisionId ?? w?.revisionId ?? null,
      workoutBlockId: input.workoutBlockId ?? null,
      blockRevisionId: input.blockRevisionId ?? b?.saved ?? b?.own ?? null,
      programDayId: input.programDayId ?? null,
      workoutName: input.workoutName,
      blockName: input.blockName ?? b?.name ?? null,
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
    await db.insert(setResults).values(resultRows(log.id, input.results));
    advance = await advanceSkills(db, user.id, input.workoutId, input.skillId);
    reached = await goalsReached(db, user.id, input.workoutId, log.id, input.skillId);
  }

  // With what the session opened (a skill level) or completed (a skill) and the goals it reached first, for the screens after the summary.
  return c.json({ id: log.id, ...advance, goalsReached: reached }, 201);
});

// PATCH /api/app/logs/:id — correct when a session happened, how long it took, its note, its marks (one's own).
appRoute.patch('/logs/:id', async (c) => {
  const db = c.get('db');
  const userId = c.get('user')!.id;
  const parsed = updateWorkoutLogSchema.safeParse(await c.req.json().catch(() => null));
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
  let advance: SkillAdvance = { unlocked: null, completed: null };
  let reached: SkillGoal[] = [];
  if (b.results) {
    await db.delete(setResults).where(eq(setResults.workoutLogId, row.id));
    if (b.results.length) await db.insert(setResults).values(resultRows(row.id, b.results));
    if (row.workoutId) {
      advance = await advanceSkills(db, userId, row.workoutId);
      reached = await goalsReached(db, userId, row.workoutId, row.id);
    }
  }
  return c.json({ id: row.id, ...advance, goalsReached: reached });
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

// GET /api/app/logs — the member's latest sessions with their marks (the calendar lists them);
// `?workoutId=` those of one rutina, to look at and correct, with the block as it was when they did it.
appRoute.get('/logs', async (c) => {
  const db = c.get('db');
  const workoutId = c.req.query('workoutId');
  const rows = await db
    .select()
    .from(workoutLogs)
    .where(and(eq(workoutLogs.userId, c.get('user')!.id), workoutId ? eq(workoutLogs.workoutId, workoutId) : undefined, visibleLog))
    .orderBy(desc(workoutLogs.startedAt), desc(workoutLogs.createdAt))
    .limit(workoutId ? 100 : 30);
  const marks =
    rows.length
      ? await db
          .select()
          .from(setResults)
          .where(inArray(setResults.workoutLogId, rows.map((r) => r.id)))
          .orderBy(setResults.position)
      : [];
  // The block revisions the sessions were done on, and whether each block has changed since.
  const revIds = [...new Set(rows.map((r) => r.blockRevisionId).filter((x): x is string => !!x))];
  const revs = workoutId && revIds.length ? await db.select().from(blockRevisions).where(inArray(blockRevisions.id, revIds)) : [];
  const blockIds = [...new Set(rows.map((r) => r.workoutBlockId).filter((x): x is string => !!x))];
  const current = workoutId && blockIds.length
    ? await db
        .select({ id: workoutBlocks.id, own: workoutBlocks.currentRevisionId, saved: savedBlocks.currentRevisionId })
        .from(workoutBlocks)
        .leftJoin(savedBlocks, eq(savedBlocks.id, workoutBlocks.savedBlockId))
        .where(inArray(workoutBlocks.id, blockIds))
    : [];
  const liveRevOf = new Map(current.map((b) => [b.id, b.saved ?? b.own]));
  return c.json({
    data: rows.map((l) => {
      const rev = revs.find((r) => r.id === l.blockRevisionId);
      return {
        id: l.id,
        workoutId: l.workoutId,
        workoutVariantId: l.workoutVariantId,
        workoutName: l.workoutName,
        workoutBlockId: l.workoutBlockId,
        blockName: l.blockName,
        blockRevisionId: l.blockRevisionId,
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
        // The block as it was: its text (the app parses it with @dmtx/core) and whether it changed since.
        blockRevision: rev
          ? { id: rev.id, number: rev.number, name: rev.name, sourceText: rev.sourceText, changed: l.workoutBlockId ? liveRevOf.get(l.workoutBlockId) !== rev.id : false }
          : null,
        results: marks
          .filter((m) => m.workoutLogId === l.id)
          .map((m) => ({
            exerciseId: m.exerciseId,
            exerciseName: m.exerciseName,
            blockItemId: m.blockItemId,
            position: m.position,
            round: m.round,
            setNumber: m.setNumber,
            measure: m.measure,
            reps: m.reps,
            seconds: m.seconds,
            distanceMeters: m.distanceMeters,
            loadKg: m.loadKg,
          })),
      };
    }),
  });
});
