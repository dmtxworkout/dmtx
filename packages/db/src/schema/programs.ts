import type { CoverCrop, ProgramRevisionSnapshot } from '@dmtx/schemas';
import { boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { contentStatusEnum, difficultyEnum, primaryId, publishable, softDelete, timestamps } from './_shared';
import { user } from './auth';
import { mediaAssets } from './media';
import { workouts } from './workouts';

/**
 * A program: weeks of days (`programDays`, 1 to 7 per week). Each day is a rest
 * day or links one or more rutinas of the portal (`programDayWorkouts`:
 * alternatives for that day — one for the gym, one for home — told apart by
 * their variants; the member does one). A rutina may be one written in the
 * builder for that day (`workouts.owner_program_id`) or any other. The details
 * here are live; only the structure (days and their rutinas) is versioned.
 */
export const programs = pgTable('programs', {
  id: primaryId(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  description: text(),
  difficulty: difficultyEnum().notNull(),
  thumbnailAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  /** The vertical (9:16) cover, optional: poster rows use it; without it, the horizontal one. */
  posterAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  /** The part of each cover shown (framed in the portal); null shows it centred. */
  thumbnailCrop: jsonb().$type<CoverCrop>(),
  posterCrop: jsonb().$type<CoverCrop>(),
  /** Set when an admin features it: the newest featured piece leads the app's home. */
  featuredAt: timestamp({ withTimezone: true }),
  /** An optional trailer video, played over the horizontal cover at the top of the program's screen. */
  trailerAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  /** Whether a member may start it from any day instead of day 1. */
  startAnyDay: boolean().notNull().default(true),
  /** The live revision (set on publish); members follow one revision each. */
  currentRevisionId: uuid().references((): AnyPgColumn => programRevisions.id, { onDelete: 'set null' }),
  status: contentStatusEnum().notNull().default('draft'),
  ...publishable,
  ...timestamps,
  ...softDelete,
});

/**
 * A single day of a program (the LIVE structure; revisions snapshot it):
 * `position` is the absolute day index, `week` its week. Its rutinas are in
 * `programDayWorkouts`.
 */
export const programDays = pgTable('program_days', {
  id: primaryId(),
  programId: uuid()
    .notNull()
    .references(() => programs.id, { onDelete: 'cascade' }),
  position: integer().notNull().default(0),
  // The week it belongs to (0-based). A week holds 1 to 7 days, rest days included; the member
  // does them in order, whenever they want (no dates).
  week: integer().notNull().default(0),
  isRestDay: boolean().notNull().default(false),
  ...timestamps,
});

/**
 * The rutinas of a program day, in the order offered: usually one; several
 * when the day has alternatives (the member picks by variant). Deleting a
 * rutina is refused while a day links it.
 */
export const programDayWorkouts = pgTable(
  'program_day_workouts',
  {
    dayId: uuid()
      .notNull()
      .references(() => programDays.id, { onDelete: 'cascade' }),
    workoutId: uuid()
      .notNull()
      .references(() => workouts.id, { onDelete: 'cascade' }),
    position: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.dayId, t.workoutId] }), index('program_day_workouts_workout_idx').on(t.workoutId)],
);

/** A program's published versions: the structure as it was (the days with their rutinas). An enrollment reads its days from here. */
export const programRevisions = pgTable(
  'program_revisions',
  {
    id: primaryId(),
    programId: uuid()
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    number: integer().notNull(),
    snapshot: jsonb().$type<ProgramRevisionSnapshot>().notNull(),
    publishedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    publishedBy: text().references(() => user.id, { onDelete: 'set null' }),
    /** In the trash: hidden with its enrollments and sessions, purged 30 days later. */
    deletedAt: timestamp({ withTimezone: true }),
  },
  (t) => [uniqueIndex('program_revisions_number').on(t.programId, t.number)],
);
