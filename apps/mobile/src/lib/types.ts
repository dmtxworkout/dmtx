/**
 * Response shapes from the consumer API (`/api/app/*`). Hand-written to mirror
 * apps/api/src/routes/app.ts (these endpoints aren't in the OpenAPI client).
 */
import type { ActivityLevel, BodyFigure, BodyPart, Difficulty, Gender, Goal, LoadPrescription, SkillGoal, Tempo, WorkoutFormat } from '@dmtx/schemas';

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

/** A skill level's goal with how far this member got towards it. */
export type LevelGoal = SkillGoal & { best: number | null; met: boolean };

/** One mark of a session as stored: an exercise on one pass. */
export interface SessionResult {
  exerciseId: string | null;
  exerciseName: string;
  position: number;
  round: number | null;
  setNumber: number | null;
  measure: 'reps' | 'time' | 'distance' | null;
  reps: number | null;
  seconds: number | null;
  distanceMeters: number | null;
  loadKg: number | null;
}

/** A session of a rutina with its marks (`GET /app/logs?workoutId=`). */
export interface SessionLog {
  id: string;
  workoutId: string | null;
  workoutName: string;
  /** The segment of the rutina it is («Fuerza»); null on a rutina with one. */
  segmentIndex?: number | null;
  segmentLabel?: string | null;
  segmentVariant?: string | null;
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

export interface PartOf {
  kind: 'program' | 'skill';
  id: string;
  name: string;
  /** «Semana 1 · Día 3», or the level's name. */
  label: string | null;
  /** A skill level: what it asks for, and whether it is the skill's last level. */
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

/** What the app can browse by: body zones with their muscles, «Cuerpo completo», and (rutinas only) equipment. */
export interface BrowseFilters {
  zones: { zone: string; name: string; muscles: { slug: string; name: string }[] }[];
  fullBody: boolean;
  equipment: { slug: string; name: string }[];
}

export interface WorkoutSummary {
  id: string;
  slug: string;
  name: string;
  /** The main section has a video class / a written rutina the app guides. Both can be true. */
  hasVideo: boolean;
  isGuided: boolean;
  format: WorkoutFormat | null;
  difficulty: Difficulty | null;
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

export interface WorkoutBlock {
  id: string;
  /** `part`: a format (AMRAP/EMOM/…) holding the blocks in `blocks`. */
  kind: 'group' | 'rest' | 'part';
  section: 'warmup' | 'main' | 'cooldown';
  type: 'single' | 'superset' | 'circuit' | 'emom' | 'tabata';
  label: string | null;
  rounds: number | null;
  notes: string | null;
  format: WorkoutFormat | null;
  formatConfig: unknown;
  /** The segment («== Fuerza ==») a main block sits in. Absent on a rutina downloaded before segments existed. */
  segmentIndex?: number;
  segmentLabel?: string | null;
  /** The version of the segment this block is («Escalada»); null for the segment itself. */
  segmentVariant?: string | null;
  items: WorkoutItem[];
  blocks: WorkoutBlock[];
}

/** One of the user's sessions of a rutina, as its screen needs it. */
export interface LastLog {
  id: string;
  segmentIndex?: number | null;
  segmentLabel?: string | null;
  segmentVariant?: string | null;
  programDayId?: string | null;
  roundsCompleted: number | null;
  totalVolume: number | null;
  durationSeconds: number | null;
  startedAt: string | null;
  completedAt: string | null;
  notes: string | null;
}

export interface WorkoutDetail {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  /** The member has no subscription: no videos and no blocks come with it. */
  locked: boolean;
  /** The member gave it a heart. */
  liked: boolean;
  partOf?: PartOf | null;
  /** The main section has a video class / a written rutina the app guides. Both can be true. */
  hasVideo: boolean;
  isGuided: boolean;
  format: WorkoutFormat | null;
  difficulty: Difficulty | null;
  estimatedDurationSeconds: number | null;
  thumbnailUrl: string | null;
  /** The vertical (9:16) cover, when there is one: the screen's top shows it cut square. */
  posterUrl: string | null;
  /** Each section may be a video (signed HLS manifest, 24 h): the main class, the warm-up, the stretch. expo-video plays them; the downloads module stores them offline. */
  videoUrl: string | null;
  warmupVideoUrl: string | null;
  cooldownVideoUrl: string | null;
  /** A video is attached but not playable yet (still uploading or processing). */
  videoPending: boolean;
  videoDurationSeconds: number | null;
  warmupVideoDurationSeconds: number | null;
  cooldownVideoDurationSeconds: number | null;
  /** Width over height of each video, when known (absent on a rutina downloaded before it existed). */
  videoAspect?: number | null;
  warmupVideoAspect?: number | null;
  cooldownVideoAspect?: number | null;
  /** The app shows each video's subtitles (turned on in the library). */
  videoCaptions?: boolean;
  warmupVideoCaptions?: boolean;
  cooldownVideoCaptions?: boolean;
  /** Tags derived from the exercises: muscle groups worked (primary) and equipment needed. */
  muscles: string[];
  /** What lights up on the drawn body. Absent on a rutina downloaded before it existed. */
  bodyParts?: { primary: BodyPart[]; secondary: BodyPart[] };
  equipment: string[];
  /** Timing of the part being played; null on the rutina itself (parts carry it). */
  formatConfig: unknown;
  scoringGoal: Goal | null;
  /** Its «Objetivo»: the marks to work towards, each tied to its block, with the member's best (absent on an older copy). */
  goals?: LevelGoal[];
  /** Variants (RX / Escalada / …) of a base rutina; a variant points back via variantOfId. */
  variantOfId: string | null;
  variantLabel: string | null;
  /** The other versions of a base rutina (Gym / Casa / …): each may be a video class, guided, or both. */
  variants: { id: string; label: string; hasVideo: boolean; isGuided: boolean }[];
  /** The member's most recent session of this rutina (to beat, and to correct or remove). */
  lastLog: LastLog | null;
  /** The segments of the main section («== Fuerza ==»), and the member's last session of each. Absent on an older copy. */
  segments?: {
    index: number;
    label: string | null;
    base?: boolean;
    variants?: string[];
    /** The segment's own video class, when it has one (signed HLS manifest). */
    video?: { url: string | null; durationSeconds: number | null; aspect: number | null; captions: boolean; pending: boolean } | null;
    /** The class of each version that has one, by the version's name. */
    variantVideos?: Record<string, { url: string | null; durationSeconds: number | null; aspect: number | null; captions: boolean; pending: boolean }>;
  }[];
  lastLogs?: LastLog[];
  /** Set on a copy cut down to one segment (`scopeToSegment`): the segment, and the version, its session is of. */
  segment?: { index: number; label: string | null; variant?: string | null } | null;
  blocks: WorkoutBlock[];
}

export interface ProgramDay {
  id: string;
  position: number;
  /** 1-based week of the program the day belongs to (a week has 1–7 days, rest days included). */
  week: number;
  isRestDay: boolean;
  /** The day's own rutina (structured or a video); null on a rest day. */
  workout: WorkoutSummary | null;
  /** Only in «my program»: every segment of its rutina was logged since the start; `segmentsDone` of `segments` meanwhile. */
  done?: boolean;
  segments?: number;
  segmentsDone?: number;
}

export interface Range {
  min: number;
  max: number;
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
  /** Set when the member follows this program. */
  enrollment: { startDate: string; startPosition: number } | null;
  /** The name of another program the member follows (starting this one ends it). */
  otherProgram: string | null;
  days: ProgramDay[];
}

/**
 * The program the member follows, from day `startPosition` on. `startDate`
 * (YYYY-MM-DD) is only when they started: sessions since then count; the days
 * have no dates of their own.
 */
export interface MyProgram {
  id: string;
  name: string;
  thumbnailUrl: string | null;
  weeks: number;
  startDate: string;
  startPosition: number;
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
  /** 1 = only the first level is open. */
  unlockedLevels: number;
  levels: SkillLevel[];
}
