import { sql } from 'drizzle-orm';
import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { activityKindEnum, measurementTypeEnum, primaryId, timestamps, trainingModeEnum, workoutFormatEnum } from './_shared';
import { user } from './auth';
import { blockItems, blockRevisions, workoutBlocks, workoutRevisions, workoutVariants, workouts } from './workouts';
import { exercises } from './exercises';
import { skillRevisions, skills } from './skills';
import { programDays, programRevisions, programs } from './programs';

/**
 * One session of ONE BLOCK of a rutina performed by a user. Names are
 * snapshotted so history survives edits/deletes of the underlying content, and
 * the revision ids pin exactly what the member did: `blockRevisionId` is the
 * block's content as it was (a linked saved block's own revision).
 */
export const workoutLogs = pgTable(
  'workout_logs',
  {
    id: primaryId(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    workoutId: uuid().references(() => workouts.id, { onDelete: 'set null' }),
    // The variant it was («Gym», «Casa»): the one its block belongs to.
    workoutVariantId: uuid().references(() => workoutVariants.id, { onDelete: 'set null' }),
    workoutRevisionId: uuid().references(() => workoutRevisions.id, { onDelete: 'set null' }),
    // The block this session is (one session per block); null on a session of an older app build.
    workoutBlockId: uuid().references(() => workoutBlocks.id, { onDelete: 'set null' }),
    blockRevisionId: uuid().references(() => blockRevisions.id, { onDelete: 'set null' }),
    // Trained from a program's day: that day counts as done (the same rutina may sit on several days).
    programDayId: uuid().references(() => programDays.id, { onDelete: 'set null' }),
    // Trained from a program's day that was later removed: it no longer counts for any day (a session
    // without a day — older app builds — counts for every day with its rutina; this one must not).
    programDayRemoved: boolean().notNull().default(false),
    workoutName: text().notNull(),
    // The block's name as it was («Fuerza»); null for an unnamed one.
    blockName: text(),
    format: workoutFormatEnum(),
    // Followed the video class or guided exercise by exercise (null: logged before modes existed).
    mode: trainingModeEnum(),
    startedAt: timestamp({ withTimezone: true }),
    completedAt: timestamp({ withTimezone: true }),
    durationSeconds: integer(),
    roundsCompleted: integer(),
    // kg (decimal) so weights entered in lb/kg round-trip without loss.
    totalVolume: doublePrecision(),
    notes: text(),
    ...timestamps,
  },
  (t) => [
    index('workout_logs_user_idx').on(t.userId, t.createdAt),
    index('workout_logs_block_revision_idx').on(t.blockRevisionId),
    index('workout_logs_workout_revision_idx').on(t.workoutRevisionId),
    index('workout_logs_created_brin').using('brin', t.createdAt),
  ],
);

/** One logged mark within a session (per exercise instance / round / set). */
export const setResults = pgTable(
  'set_results',
  {
    id: primaryId(),
    workoutLogId: uuid()
      .notNull()
      .references(() => workoutLogs.id, { onDelete: 'cascade' }),
    exerciseId: uuid().references(() => exercises.id, { onDelete: 'set null' }),
    exerciseName: text().notNull(),
    // The block's line this is a mark of, when the app knew it.
    blockItemId: uuid().references(() => blockItems.id, { onDelete: 'set null' }),
    position: integer().notNull().default(0),
    round: integer(),
    setNumber: integer(),
    measure: measurementTypeEnum(),
    reps: integer(),
    seconds: integer(),
    distanceMeters: integer(),
    loadKg: doublePrecision(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('set_results_log_idx').on(t.workoutLogId)],
);

/**
 * How far a user got in a skill, on one revision of it: the ids of the levels
 * unlocked (the first is always open; kept by id so progress survives
 * reordering and new revisions — a level unlocked that no longer exists counts
 * as passed). Advanced by the server when a logged session meets a level's goals.
 */
export const skillProgress = pgTable(
  'skill_progress',
  {
    id: primaryId(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    skillId: uuid()
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    skillRevisionId: uuid()
      .notNull()
      .references(() => skillRevisions.id, { onDelete: 'cascade' }),
    unlockedLevelIds: jsonb().$type<string[]>().notNull().default([]),
    /** When the last level's goals were met: the skill is done, and stays so (whatever its goals become). */
    completedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex('skill_progress_user_skill_idx').on(t.userId, t.skillId), index('skill_progress_revision_idx').on(t.skillRevisionId)],
);

/**
 * A member following a program, on ONE revision of it (its days come from the
 * revision's snapshot): `startDate` is when they started and `startPosition`
 * the day they started at; they do the days in order, whenever they want. A
 * member may follow several programs at once, one revision each; «Dejar este
 * programa» ends only that one (`endedAt`). A day is done when the member
 * logged every block of one of its rutinas from it since the start.
 */
export const programEnrollments = pgTable(
  'program_enrollments',
  {
    id: primaryId(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    programId: uuid()
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    programRevisionId: uuid()
      .notNull()
      .references(() => programRevisions.id, { onDelete: 'cascade' }),
    startDate: date().notNull(),
    startPosition: integer().notNull().default(0),
    endedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('program_enrollments_running_idx').on(t.userId, t.programId).where(sql`${t.endedAt} is null`),
    index('program_enrollments_revision_idx').on(t.programRevisionId),
  ],
);

/**
 * What a member looked at and searched for, so an admin can see their interests:
 * opened content, started training, searches. `contentId` has no foreign key (it
 * may be a rutina, program or skill) and the name is snapshotted, like a log's.
 */
export const activityEvents = pgTable(
  'activity_events',
  {
    id: primaryId(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: activityKindEnum().notNull(),
    contentId: uuid(),
    contentName: text(),
    query: text(),
    filters: jsonb().$type<string[]>(),
    results: integer(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('activity_events_user_idx').on(t.userId, t.createdAt), index('activity_events_created_brin').using('brin', t.createdAt)],
);

/**
 * What everyone did, added up by day (Ecuador time), for the reports: a report
 * reads these few rows instead of the whole of activity_events. It holds no user
 * ids, so it outlives deleted accounts. Built by rollupActivity.
 */
export const activityDaily = pgTable(
  'activity_daily',
  {
    day: date().notNull(),
    // search, search_empty, filter, view_workout, view_program, view_skill, start_workout, session
    metric: text().notNull(),
    // The search text without accents or case, the filter's name, or the content's id.
    key: text().notNull(),
    label: text().notNull(),
    count: integer().notNull(),
    updatedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.metric, t.key] })],
);

/**
 * Who did each thing each day, once per person, because a period's unique people
 * can't be had by adding up days: someone active on two days would count twice.
 * Goes away with the account.
 */
export const activityDailyUsers = pgTable(
  'activity_daily_users',
  {
    day: date().notNull(),
    metric: text().notNull(),
    key: text().notNull(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.day, t.metric, t.key, t.userId] }), index('activity_daily_users_user_idx').on(t.userId)],
);

/**
 * What a member liked (the heart on a rutina, program or skill): their «Me
 * gusta» list, and what «Te puede gustar» on the home is drawn from.
 * `contentId` has no foreign key (it points at one of three tables); a like of
 * content that is gone is simply not shown.
 */
export const contentLikes = pgTable(
  'content_likes',
  {
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text().$type<'workout' | 'program' | 'skill'>().notNull(),
    contentId: uuid().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind, t.contentId] }), index('content_likes_user_idx').on(t.userId, t.createdAt)],
);
