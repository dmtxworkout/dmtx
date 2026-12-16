import type { CoverCrop, ProgramRevisionSnapshot } from '@dmtx/schemas';
import { boolean, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { contentStatusEnum, difficultyEnum, primaryId, publishable, softDelete, timestamps, variantEnum } from './_shared';
import { user } from './auth';
import { mediaAssets } from './media';
import { workouts } from './workouts';

/**
 * A program: one or more VARIANTS («Gym», «Casa»: `programVariants`), each
 * weeks of days (`programDays`, 1 to 7 per week). Each day is a rest day or
 * links a rutina of the portal (one written in the builder for that day,
 * `workouts.owner_program_id`, or any other). The details here (name, covers,
 * trailer, difficulty, status) are shared by the variants; the member picks a
 * variant when they start the program.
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
 * A variant of a program («Gym», «Casa»): its own weeks of days. One row per
 * variant value and program; `position` is the order they are offered in.
 */
export const programVariants = pgTable(
  'program_variants',
  {
    id: primaryId(),
    programId: uuid()
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    variant: variantEnum().notNull(),
    position: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex('program_variants_program_variant').on(t.programId, t.variant)],
);

/**
 * A single day of a program variant (the LIVE structure; revisions snapshot it):
 * `position` is the absolute day index across the variant, `week` its week.
 * `programId` repeats the variant's program, for the queries by program.
 */
export const programDays = pgTable('program_days', {
  id: primaryId(),
  programId: uuid()
    .notNull()
    .references(() => programs.id, { onDelete: 'cascade' }),
  variantId: uuid()
    .notNull()
    .references(() => programVariants.id, { onDelete: 'cascade' }),
  position: integer().notNull().default(0),
  // The week it belongs to (0-based). A week holds 1 to 7 days, rest days included; the member
  // does them in order, whenever they want (no dates).
  week: integer().notNull().default(0),
  isRestDay: boolean().notNull().default(false),
  // The day's rutina; null on a rest day or an empty day.
  workoutId: uuid().references(() => workouts.id, { onDelete: 'set null' }),
  ...timestamps,
});

/** A program's published versions: details and each variant's days as they were. An enrollment reads its variant's days from here. */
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
