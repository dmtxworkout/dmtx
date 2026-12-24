/**
 * Response shapes from the consumer API (`/api/app/*`). Hand-written to mirror
 * apps/api/src/routes/app.ts (these endpoints aren't in the OpenAPI client).
 */
import type { ActivityLevel, BodyFigure, BodyPart, Difficulty, Gender, LoadPrescription, SkillGoal, Tempo, WorkoutFormat } from '@dmtx/schemas';

/** A variant tag: where or how a rutina is done («Gym», «Casa», …), as the admin named it. */
export interface VariantRef {
  id: string;
  slug: string;
  name: string;
}

/** A VARIANT of a rutina («Gym», «Casa»: the same rutina for another place, with its own blocks), as the app lists them to pick one. */
export interface VariantSummary {
  id: string;
  /** Its tags («Gym»; several on one done in several places; none on a rutina done anywhere). */
  tags: VariantRef[];
  format: WorkoutFormat | null;
  durationSeconds: number | null;
  hasVideo: boolean;
  isGuided: boolean;
}

export type ContentKind = 'workout' | 'program' | 'skill';

export interface Entitlement {
  active: boolean;
  status: string;
  source: 'trial' | 'subscription' | 'grant' | 'none';
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  // Newer API: missing until it's deployed.
  startedAt?: string | null;
  plan?: {
    amountCents: number;
    currency: string;
    intervalUnit: string;
    intervalCount: number;
    nextChargeDate: string | null;
    cancelAtPeriodEnd: boolean;
  } | null;
}

export interface Me {
  user: { id: string; email: string; name: string; image: string | null; emailVerified: boolean };
  entitlement: Entitlement;
  profile: Profile;
}

export interface Profile {
  gender: Gender | null;
  dateOfBirth: string | null;
  heightCm: number | null;
  weightKg: number | null;
  activityLevel: ActivityLevel | null;
  bodyFigure: BodyFigure | null;
  onboardingCompletedAt: string | null;
}

/** Card as shown in home/browse rows. */
export interface ContentCard {
  id: string;
  kind: ContentKind;
  slug: string;
  name: string;
  difficulty: Difficulty | null;
  /** Where a rutina is done («Gym», «Casa»…: its variants' tags, each once); programs and skills have none. */
  tags?: VariantRef[];
  /** The horizontal (16:9) cover. */
  thumbnailUrl: string | null;
  /** The vertical (9:16) cover, when the admin added one. */
  posterUrl: string | null;
  tag: string;
  meta: string;
  progressPct: number;
  /** Rutinas only: muscle groups worked and equipment needed, for search and filters. */
  muscles?: string[];
  equipment?: string[];
  format?: WorkoutFormat | null;
  durationSeconds?: number | null;
  durationDays?: number | null;
  weeks?: number | null;
  levelCount?: number;
  /** A rutina a program (one of its days) or a skill (one of its levels) holds. */
  partOf?: PartOf | null;
}

/** A goal (a skill level's, or a block's own) with how far this member got towards it. */
export type LevelGoal = SkillGoal & { best: number | null; met: boolean };

/** One mark of a session as stored: an exercise on one pass. */
export interface SessionResult {
  exerciseId: string | null;
  exerciseName: string;
  /** The block's line it is a mark of, when the app knew it. */
  blockItemId?: string | null;
  position: number;
  round: number | null;
  setNumber: number | null;
  measure: 'reps' | 'time' | 'distance' | null;
  reps: number | null;
  seconds: number | null;
  distanceMeters: number | null;
  loadKg: number | null;
}

/** The block as it was when a session was done («v2»), and whether it changed since. */
export interface BlockRevisionSnap {
  id: string;
  number: number;
  name: string | null;
  sourceText: string | null;
  changed: boolean;
}

/** A session of one block of a rutina with its marks (`GET /app/logs?workoutId=`). */
export interface SessionLog {
  id: string;
  workoutId: string | null;
  /** The variant it was («Gym», «Casa»). */
  workoutVariantId?: string | null;
  workoutName: string;
  /** The block the session is of («Fuerza»); null on a session of an older app build. */
  workoutBlockId: string | null;
  blockName: string | null;
  /** The block's format when it was done (a Tabata's or EMOM's rows are intervals). */
  format?: WorkoutFormat | null;
  blockRevisionId: string | null;
  blockRevision?: BlockRevisionSnap | null;
  programDayId?: string | null;
  durationSeconds: number | null;
  roundsCompleted: number | null;
  totalVolume: number | null;
  notes: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  results: SessionResult[];
}

/** What saving a session opened: the skill and the level now reachable. */
export interface LevelUnlocked {
  skillId: string;
  skillName: string;
  level: { position: number; name: string; workoutId: string };
}

/** The session met the last level's goals: the skill is completed. */
export interface SkillCompleted {
  skillId: string;
  skillName: string;
  levels: number;
}

export interface PartOf {
  kind: 'program' | 'skill';
  id: string;
  name: string;
  /** «Semana 1», or the level's name. */
  label: string | null;
  /** A skill level's number, from 1 (missing in copies downloaded before the API sent it). */
  level?: number;
  /** A skill level: what it asks for (each goal with its block), and whether it is the skill's last level. */
  goals?: LevelGoal[];
  lastLevel?: boolean;
}

export interface ContentRow {
  title: string;
  /** `row`: horizontal 16:9 cards; `poster`: vertical 9:16 ones (every card in the row has its vertical cover). */
  layout: 'row' | 'poster';
  items: ContentCard[];
}

export interface Home {
  /** The top spot: what an admin featured («Destacado») or one picked for this member («Para ti»). */
  hero: (ContentCard & { label: string; liked: boolean }) | null;
  rows: ContentRow[];
}

export interface Browse {
  rows: ContentRow[];
}

/** What the app can browse by: body zones with their muscles, «Cuerpo completo», (rutinas only) equipment, and the variants. */
export interface BrowseFilters {
  zones: { zone: string; name: string; muscles: { slug: string; name: string }[] }[];
  fullBody: boolean;
  equipment: { slug: string; name: string }[];
  variants: VariantRef[];
}

export interface WorkoutSummary {
  id: string;
  slug: string;
  name: string;
  /** Some block has a video class / some block is written and guided. Both can be true. */
  hasVideo: boolean;
  isGuided: boolean;
  format: WorkoutFormat | null;
  difficulty: Difficulty | null;
  /** Its variants in order («Gym», «Casa»): on a program day the member picks the one for where they are. */
  variants?: VariantSummary[];
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  meta: string;
}

export interface LastResult {
  reps: number | null;
  seconds: number | null;
  distanceMeters: number | null;
  loadKg: number | null;
}

export interface PlayerExercise {
  id: string;
  name: string;
  description: string | null;
  cues: string[];
  /** What a bare line of it is scored in: reps, time (a hold) or distance (a run). Older cached rutinas may lack it. */
  measure?: 'reps' | 'time' | 'distance';
  defaultTempo: Tempo | null;
  demoVideoUrl: string | null;
  /** Width over height of the demo video, when known. */
  demoVideoAspect?: number | null;
  thumbnailUrl: string | null;
  lastResult: LastResult | null;
  /** What the member may do instead (set by the admin on the exercise). */
  alternatives?: PlayerExercise[];
}

export interface WorkoutItem {
  id: string;
  kind: 'exercise' | 'rest';
  exerciseId: string | null;
  /** Per-item measurement override; null falls back to the exercise's type. */
  measure: 'reps' | 'time' | 'distance' | null;
  sets: number | null;
  reps: number | null;
  workSeconds: number | null;
  distanceMeters: number | null;
  restBetweenSeconds: number | null;
  tempoOverride: Tempo | null;
  loadPrescription: LoadPrescription | null;
  perSide: boolean;
  intervalIndex: number | null;
  notes: string | null;
  exercise: PlayerExercise | null;
}

/**
 * A GROUP inside a block: a part (a format such as AMRAP/EMOM holding the
 * groups in `groups`), a group of items («3 rondas»), a loose exercise or a rest.
 */
export interface BlockGroup {
  id: string;
  kind: 'group' | 'rest' | 'part';
  type: 'single' | 'superset' | 'circuit' | 'emom' | 'tabata';
  label: string | null;
  rounds: number | null;
  notes: string | null;
  format: WorkoutFormat | null;
  formatConfig: unknown;
  items: WorkoutItem[];
  groups: BlockGroup[];
}

/** A block's class video: the signed HLS manifest (null without access), its length, shape and subtitles. */
export interface BlockVideo {
  url: string | null;
  durationSeconds: number | null;
  aspect: number | null;
  captions: boolean;
  pending: boolean;
}

/** One of the user's sessions of a rutina, as its screen needs it. */
export interface LastLog {
  id: string;
  workoutVariantId?: string | null;
  workoutBlockId?: string | null;
  blockName?: string | null;
  blockRevisionId?: string | null;
  programDayId?: string | null;
  roundsCompleted: number | null;
  totalVolume: number | null;
  durationSeconds: number | null;
  startedAt: string | null;
  completedAt: string | null;
  notes: string | null;
}

/**
 * A BLOCK («Bloque») of a rutina: a warm-up, a strength piece, a metcon, a
 * stretch. Each one plays and logs on its own. A linked block carries its
 * saved block's content.
 */
export interface WorkoutBlock {
  id: string;
  section: 'warmup' | 'main' | 'cooldown';
  /** «Fuerza», «Metcon»; null for an unnamed one (the heading is then its format). */
  name: string | null;
  savedBlockId: string | null;
  format: WorkoutFormat | null;
  durationSeconds: number | null;
  hasVideo: boolean;
  isGuided: boolean;
  video: BlockVideo | null;
  /** The live revision of its content: the session pins it. */
  revisionId: string | null;
  /** Its «Objetivo», each goal with the member's best from a session of this block. */
  goals: LevelGoal[];
  /** The member's last session of this block. */
  lastLog: LastLog | null;
  /** Empty without a subscription. */
  groups: BlockGroup[];
}

export interface WorkoutDetail {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  /** The member has no subscription: no videos and no groups come with it. */
  locked: boolean;
  /** The member gave it a heart. */
  liked: boolean;
  partOf?: PartOf | null;
  /** Of the variant on screen: some block has a video class / some block is written and guided. Both can be true. */
  hasVideo: boolean;
  isGuided: boolean;
  /** The first main block's format. */
  format: WorkoutFormat | null;
  difficulty: Difficulty | null;
  /** The variant on screen (its blocks are `blocks`), its tags («Gym»), and every variant to switch between (`?variant=`). */
  variantId?: string;
  tags?: VariantRef[];
  variants?: VariantSummary[];
  estimatedDurationSeconds: number | null;
  thumbnailUrl: string | null;
  /** The vertical (9:16) cover, when there is one: the screen's top shows it cut square. */
  posterUrl: string | null;
  /** Some block's video is attached but not playable yet (still uploading or processing). */
  videoPending: boolean;
  /** The live revision of the rutina (its details and block list); the session pins it. */
  revisionId: string | null;
  /** Tags derived from the exercises: muscle groups worked (primary) and equipment needed. */
  muscles: string[];
  /** What lights up on the drawn body. Absent on a rutina downloaded before it existed. */
  bodyParts?: { primary: BodyPart[]; secondary: BodyPart[] };
  equipment: string[];
  /** The member's most recent session of this rutina (to beat, and to correct or remove). */
  lastLog: LastLog | null;
  /** The member's last session of each block. */
  lastLogs?: LastLog[];
  /** The blocks in order: each one plays and logs on its own. */
  blocks: WorkoutBlock[];
}

/**
 * What the players consume: one BLOCK of a rutina as a rutina-shaped slice —
 * the rutina's details, the block, and its groups in `blocks` (parts flatten
 * further into their own views, see `lib/parts.ts`). `format` and
 * `formatConfig` are the slice's own (a part's, or the block's first).
 */
export interface PlayView {
  id: string;
  name: string;
  partOf?: PartOf | null;
  /** The variant the block belongs to, saved with the session. */
  variantId?: string | null;
  /** The block this is a view of (null on a rutina kept before blocks existed). */
  block: WorkoutBlock | null;
  /** The rutina's live revision, saved with the session. */
  revisionId: string | null;
  format: WorkoutFormat | null;
  formatConfig: unknown;
  hasVideo: boolean;
  isGuided: boolean;
  video: BlockVideo | null;
  estimatedDurationSeconds: number | null;
  /** The slice's groups (the players call them blocks). */
  blocks: BlockGroup[];
  goals: LevelGoal[];
  lastLog: LastLog | null;
}

export interface ProgramDay {
  id: string;
  position: number;
  /** 1-based week of the program the day belongs to (a week has 1–7 days, rest days included). */
  week: number;
  isRestDay: boolean;
  /** The day's rutina (with its variants, one per place, «Gym», «Casa»…, for the member to pick between); null on a rest day. */
  workout: WorkoutSummary | null;
  /** Only in «my programs»: every main block of one variant was logged since the start; `blocksDone` of `blocks` meanwhile, and the variant the member is on. */
  done?: boolean;
  blocks?: number;
  blocksDone?: number;
  variantId?: string | null;
}

export interface Range {
  min: number;
  max: number;
}

/** The member's enrollment in a program: on one revision of it, and whether a newer one exists. */
export interface Enrollment {
  id: string;
  startDate: string;
  startPosition: number;
  revisionId: string;
  outdated: boolean;
}

export interface ProgramDetail {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  difficulty: Difficulty | null;
  durationDays: number;
  weeks: number;
  /** The member has no subscription: they can look, not follow it. */
  locked: boolean;
  liked: boolean;
  thumbnailUrl: string | null;
  /** The vertical (9:16) cover, when there is one: the screen's top shows it cut square. */
  posterUrl: string | null;
  /** An optional trailer (HLS), played over the cover. */
  trailerUrl: string | null;
  /** Stream's poster frame, the trailer's picture when there is no cover. */
  trailerPosterUrl: string | null;
  trailerAspect: number | null;
  trailerCaptions: boolean;
  /** The member may pick the week to start from (otherwise week 1). */
  startAnyDay: boolean;
  workoutsPerWeek: Range | null;
  minutesPerWorkout: Range | null;
  /** The program's live revision. */
  revisionId?: string | null;
  /** Set when the member follows this program (its days are then their revision's). */
  enrollment: Enrollment | null;
  days: ProgramDay[];
}

/** What «Cambiarme» to the new version would do to this member. */
export interface MovePreview {
  total: number;
  same: number;
  advance: number;
  finish: number;
  /** Where they would land: «Semana 2 · Día 1». */
  next: { position: number; week: number; label: string } | null;
}

/**
 * A program the member follows, on its revision, from day `startPosition` on.
 * `startDate` (YYYY-MM-DD) is only when they started: sessions since then
 * count; the days have no dates of their own.
 */
export interface MyProgram {
  id: string;
  name: string;
  thumbnailUrl: string | null;
  weeks: number;
  startDate: string;
  startPosition: number;
  enrollment: Enrollment;
  days: ProgramDay[];
}

export interface SkillLevel {
  id: string;
  position: number;
  name: string;
  description: string | null;
  /** The marks that unlock the next level (empty on the last level), with the user's best so far. */
  unlockGoals: LevelGoal[];
  /** Not reached yet: the previous level's goals are still open. */
  locked: boolean;
  /** Its goals were met: the next level is open. */
  completed: boolean;
  thumbnailUrl: string | null;
  workout: WorkoutSummary | null;
}

export interface SkillDetail {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  difficulty: Difficulty | null;
  thumbnailUrl: string | null;
  posterUrl: string | null;
  /** An optional trailer (HLS), played over the cover. */
  trailerUrl: string | null;
  trailerPosterUrl: string | null;
  trailerAspect: number | null;
  trailerCaptions: boolean;
  /** The member has no subscription. */
  locked: boolean;
  liked: boolean;
  /** The revision the member follows (the live one until they have progress). */
  revision: { id: string; number: number } | null;
  /** The member's progress is on an older revision than the live one. */
  outdated: boolean;
  /** The levels open to the member (the first always is). */
  unlockedLevelIds: string[];
  /** When the member completed the skill (the last level's goals met). */
  completedAt: string | null;
  levels: SkillLevel[];
}
