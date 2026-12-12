import { boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';
import type { CoverCrop, FormatConfig, Goal, LoadPrescription, RutinaGoal, Tempo } from '@dmtx/schemas';
import {
  blockKindEnum,
  blockSectionEnum,
  blockTypeEnum,
  contentStatusEnum,
  difficultyEnum,
  itemKindEnum,
  measurementTypeEnum,
  muscleRoleEnum,
  primaryId,
  publishable,
  softDelete,
  timestamps,
  workoutFormatEnum,
} from './_shared';
import { mediaAssets } from './media';
import { exercises } from './exercises';
import { muscles } from './taxonomy';
import { skills } from './skills';
import { programs } from './programs';

/**
 * A workout (rutina) in three sections (warm-up, main, stretch), each written
 * (blocks with that `section`), a video (`warmupVideoAssetId`, `videoAssetId`,
 * `cooldownVideoAssetId`) or both — the app then lets the user follow the
 * class or be guided. `hasVideo` / `isGuided` say what the main section has,
 * for lists, filters and analytics; `format` is the main section's first
 * part's. Video durations come from media_assets.
 */
export const workouts = pgTable('workouts', {
  id: primaryId(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  description: text(),
  // Derived on save from the main section, for lists, filters and analytics:
  // it has a video class / it has a written rutina the app guides. Both can be true.
  hasVideo: boolean().notNull().default(false),
  isGuided: boolean().notNull().default(false),
  // Derived on save from `workout_muscles`: works at least four zones as primary.
  fullBody: boolean().notNull().default(false),
  format: workoutFormatEnum(),
  difficulty: difficultyEnum().notNull(),
  estimatedDurationSeconds: integer(),
  thumbnailAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  /** The vertical (9:16) cover, optional: poster rows use it; without it, the horizontal one. */
  posterAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  /** The part of each cover shown (framed in the portal); null shows it centred. */
  thumbnailCrop: jsonb().$type<CoverCrop>(),
  posterCrop: jsonb().$type<CoverCrop>(),
  /** Set when an admin features it: the newest featured piece leads the app's home. */
  featuredAt: timestamp({ withTimezone: true }),
  scoringGoal: jsonb().$type<Goal>(),
  // The marks the user works towards («Objetivo»), each tied to its block; a skill level's live on the level.
  goals: jsonb().$type<RutinaGoal[]>().notNull().default([]),
  // The text the admin wrote in the editor; blocks are derived from it on save.
  sourceText: text(),
  // A skill level's rutina belongs to the skill: edited there, hidden from the
  // catalog, deleted with it.
  ownerSkillId: uuid().references(() => skills.id, { onDelete: 'cascade' }),
  // The program a rutina was written in (its days link rutinas; any program may
  // link any rutina). Such a rutina follows the program's status and difficulty
  // while it is not `listed`, and goes when no day links it any more.
  ownerProgramId: uuid().references(() => programs.id, { onDelete: 'cascade' }),
  // Shown in the app's catalog as a rutina of its own (lists, search, home).
  // Off for a rutina written for a program or a skill: the app only reaches it
  // through them. The admin's Rutinas list shows both.
  listed: boolean().notNull().default(true),
  videoAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  // A video class per segment («bloque») of the main section, by segment index («{"1": "<asset id>"}»);
  // `videoAssetId` stays the class of a rutina with one segment (and of older apps).
  segmentVideos: jsonb().$type<Record<string, string>>(),
  warmupVideoAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  cooldownVideoAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  // A variant (RX / Escalada / …) is a full rutina linked to its base rutina.
  variantOfId: uuid().references((): AnyPgColumn => workouts.id, { onDelete: 'cascade' }),
  variantLabel: text(),
  status: contentStatusEnum().notNull().default('draft'),
  ...publishable,
  ...timestamps,
  ...softDelete,
});

/** An ordered group of items within a structured workout (superset/circuit/…). */
export const workoutBlocks = pgTable('workout_blocks', {
  id: primaryId(),
  workoutId: uuid()
    .notNull()
    .references(() => workouts.id, { onDelete: 'cascade' }),
  // A part's children point at it; top-level blocks have no parent.
  parentBlockId: uuid().references((): AnyPgColumn => workoutBlocks.id, { onDelete: 'cascade' }),
  position: integer().notNull().default(0),
  kind: blockKindEnum().notNull().default('group'),
  // A part (kind 'part') plays on its own format; null for ordinary blocks.
  format: workoutFormatEnum(),
  formatConfig: jsonb().$type<FormatConfig>(),
  section: blockSectionEnum().notNull().default('main'),
  type: blockTypeEnum().notNull().default('single'),
  rounds: integer(),
  label: text(),
  notes: text(),
  // The segment of the main section («== Fuerza ==») the block sits in, with its name: the app
  // plays and logs each segment on its own (a day of strength, then a metcon, then accessory work).
  segmentIndex: integer().notNull().default(0),
  segmentLabel: text(),
  // The version of the segment this block is («== Metcon · Escalada ==»); null for the segment itself.
  segmentVariant: text(),
  ...timestamps,
}, (t) => [index('workout_blocks_workout_idx').on(t.workoutId)]);

/** One exercise instance (a prescription) inside a block. */
export const workoutItems = pgTable('workout_items', {
  id: primaryId(),
  blockId: uuid()
    .notNull()
    .references(() => workoutBlocks.id, { onDelete: 'cascade' }),
  position: integer().notNull().default(0),
  kind: itemKindEnum().notNull().default('exercise'),
  exerciseId: uuid().references(() => exercises.id, { onDelete: 'restrict' }),
  // Per-item measurement override; null falls back to the exercise's type.
  measure: measurementTypeEnum(),
  // EMOM/Tabata: which minute/interval this item belongs to
  intervalIndex: integer(),
  sets: integer(),
  reps: integer(),
  workSeconds: integer(),
  distanceMeters: integer(),
  restBetweenSeconds: integer(),
  tempoOverride: jsonb().$type<Tempo>(),
  loadPrescription: jsonb().$type<LoadPrescription>(),
  perSide: boolean().notNull().default(false),
  goal: jsonb().$type<Goal>(),
  notes: text(),
  ...timestamps,
}, (t) => [index('workout_items_block_idx').on(t.blockId), index('workout_items_exercise_idx').on(t.exerciseId)]);

/**
 * What a rutina works, stored on save so the app can browse by zone and muscle
 * with one indexed query: derived from the main section's exercises (`manual`
 * false, primary when at least a quarter of them work it) plus the muscles the
 * admin adds by hand (`manual`, primary) — all a video-only rutina has.
 */
export const workoutMuscles = pgTable(
  'workout_muscles',
  {
    workoutId: uuid()
      .notNull()
      .references(() => workouts.id, { onDelete: 'cascade' }),
    muscleId: uuid()
      .notNull()
      .references(() => muscles.id, { onDelete: 'cascade' }),
    role: muscleRoleEnum().notNull(),
    manual: boolean().notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.workoutId, t.muscleId] }), index('workout_muscles_muscle_idx').on(t.muscleId, t.workoutId)],
);
