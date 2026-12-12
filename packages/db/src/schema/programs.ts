import type { CoverCrop, ProgramDraft } from '@dmtx/schemas';
import { boolean, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { contentStatusEnum, difficultyEnum, primaryId, publishable, softDelete, timestamps } from './_shared';
import { mediaAssets } from './media';
import { workouts } from './workouts';

/**
 * A program: a calendar in whole weeks (`programDays`, seven per week). Each
 * day is a rest day or has its own rutina, written in the editor and owned by
 * the program (`workouts.owner_program_id`), structured or a video.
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
  /**
   * The editor's unpublished work: the whole program as the admin last left it
   * (the same shape «Publicar» applies), saved every few seconds while editing
   * and never seen by the app. Null once published or discarded.
   */
  draft: jsonb().$type<ProgramDraft>(),
  draftUpdatedAt: timestamp({ withTimezone: true }),
  status: contentStatusEnum().notNull().default('draft'),
  ...publishable,
  ...timestamps,
  ...softDelete,
});

/** A single day of a program: `position` is the absolute day index (week = position / 7). */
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
  // The day's rutina (written in the editor, owned by the program); null on a rest day.
  workoutId: uuid().references(() => workouts.id, { onDelete: 'set null' }),
  ...timestamps,
});
