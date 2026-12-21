import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type { CoverCrop, FormatConfig, LoadPrescription, RutinaGoal, Tempo, WorkoutRevisionSnapshot } from '@dmtx/schemas';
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
import { user } from './auth';
import { mediaAssets } from './media';
import { exercises } from './exercises';
import { muscles, variants } from './taxonomy';
import { skills } from './skills';
import { programs } from './programs';

/** The caches a block carries, recomputed from its own content when it changes (a linked block reads its saved block's). */
const blockCaches = {
  // The first part's format («AMRAP»), for lists and the node's heading; null for a plain sequence or a video.
  format: workoutFormatEnum(),
  // The video's length when it has one, else the text's estimate.
  durationSeconds: integer(),
  hasVideo: boolean().notNull().default(false),
  isGuided: boolean().notNull().default(false),
};

/** A block's own content: the text as written, its class video and its «Objetivo». */
const blockContent = {
  sourceText: text(),
  videoAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  goals: jsonb().$type<RutinaGoal[]>().notNull().default([]),
};

/** What a rutina's blocks add up to, kept on each variant and (over its variants) on the rutina. */
const workoutCaches = {
  // Some block has a video class / some main block is written and guided. Both can be true.
  hasVideo: boolean().notNull().default(false),
  isGuided: boolean().notNull().default(false),
  // The first main block's format.
  format: workoutFormatEnum(),
  // The blocks' durations added up.
  estimatedDurationSeconds: integer(),
};

/**
 * A rutina: a name, covers and settings, and one or more VARIANTS
 * (`workoutVariants`: «Gym», «Casa»… — the same rutina for another place),
 * each an ordered list of BLOCKS done and logged one session each. Its caches
 * are the first variant's format and length, and whether any variant has a
 * video / is guided; `fullBody` comes from `workoutMuscles`.
 */
export const workouts = pgTable('workouts', {
  id: primaryId(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  description: text(),
  ...workoutCaches,
  // Derived from `workout_muscles`: works at least four zones as primary.
  fullBody: boolean().notNull().default(false),
  difficulty: difficultyEnum().notNull(),
  thumbnailAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  /** The vertical (9:16) cover, optional: poster rows use it; without it, the horizontal one. */
  posterAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  /** The part of each cover shown (framed in the portal); null shows it centred. */
  thumbnailCrop: jsonb().$type<CoverCrop>(),
  posterCrop: jsonb().$type<CoverCrop>(),
  /** Set when an admin features it: the newest featured piece leads the app's home. */
  featuredAt: timestamp({ withTimezone: true }),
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
  /** The live revision (set on publish). */
  currentRevisionId: uuid().references((): AnyPgColumn => workoutRevisions.id, { onDelete: 'set null' }),
  status: contentStatusEnum().notNull().default('draft'),
  ...publishable,
  ...timestamps,
  ...softDelete,
});

/**
 * A VARIANT of a rutina («Gym», «Casa», or one without a tag on a rutina done
 * anywhere): what the member picks between on the rutina's screen and on a
 * program day. It owns the blocks; the rutina owns the name, covers and
 * settings. Every rutina has at least one. Taken off, it is kept
 * (soft-deleted) so the sessions done on it keep their place.
 */
export const workoutVariants = pgTable(
  'workout_variants',
  {
    id: primaryId(),
    workoutId: uuid()
      .notNull()
      .references(() => workouts.id, { onDelete: 'cascade' }),
    position: integer().notNull().default(0),
    ...workoutCaches,
    ...timestamps,
    ...softDelete,
  },
  (t) => [index('workout_variants_workout_idx').on(t.workoutId, t.position)],
);

/** The tags a variant carries («Gym», «Casa»…), any number; the catalog filters by them. */
export const workoutVariantTags = pgTable(
  'workout_variant_tags',
  {
    workoutVariantId: uuid()
      .notNull()
      .references(() => workoutVariants.id, { onDelete: 'cascade' }),
    variantId: uuid()
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.workoutVariantId, t.variantId] }), index('workout_variant_tags_variant_idx').on(t.variantId, t.workoutVariantId)],
);

/**
 * A saved block («Bloque guardado»): a block shared by many rutinas through
 * `workoutBlocks.savedBlockId`. Editing it rewrites its groups once; the
 * rutinas read them through the link. Deleting is refused while any block
 * links it. It has no section: the rutina's block that links it says whether
 * it is a warm-up, work or a stretch there.
 */
export const savedBlocks = pgTable('saved_blocks', {
  id: primaryId(),
  name: text().notNull(),
  ...blockContent,
  ...blockCaches,
  // What it works and needs, from its exercises: a rutina linking it adds these to its own.
  muscleIds: jsonb().$type<string[]>().notNull().default([]),
  equipmentIds: jsonb().$type<string[]>().notNull().default([]),
  currentRevisionId: uuid().references((): AnyPgColumn => blockRevisions.id, { onDelete: 'set null' }),
  ...timestamps,
  ...softDelete,
});

/**
 * A BLOCK («Bloque») of a rutina's variant: one card in the builder, done and
 * logged as one session. Either its own content (`sourceText`, `videoAssetId`,
 * its own `blockGroups`) or a link to a saved block (no content of its own).
 * It belongs to one variant; `workoutId` repeats the variant's rutina for the
 * queries by rutina.
 */
export const workoutBlocks = pgTable(
  'workout_blocks',
  {
    id: primaryId(),
    workoutId: uuid()
      .notNull()
      .references(() => workouts.id, { onDelete: 'cascade' }),
    variantId: uuid()
      .notNull()
      .references(() => workoutVariants.id, { onDelete: 'cascade' }),
    position: integer().notNull().default(0),
    section: blockSectionEnum().notNull().default('main'),
    // «Fuerza», «Metcon»; null for an unnamed one (the heading is then its format).
    name: text(),
    savedBlockId: uuid().references(() => savedBlocks.id, { onDelete: 'restrict' }),
    ...blockContent,
    ...blockCaches,
    /** The live revision of its own content (a linked block's is the saved block's). */
    currentRevisionId: uuid().references((): AnyPgColumn => blockRevisions.id, { onDelete: 'set null' }),
    ...timestamps,
    // A block taken off its rutina is kept (soft-deleted) so the sessions done on it keep their revision.
    ...softDelete,
  },
  (t) => [
    index('workout_blocks_workout_idx').on(t.workoutId, t.position),
    index('workout_blocks_variant_idx').on(t.variantId, t.position),
    index('workout_blocks_saved_idx').on(t.savedBlockId),
    check('workout_blocks_content_xor_link', sql`${t.savedBlockId} is null or (${t.sourceText} is null and ${t.videoAssetId} is null)`),
  ],
);

/**
 * The structure inside a block: a PART (kind `part`: a format such as
 * `EMOM 10 min` holding the groups indented under it), a group of items
 * (`3 rondas`), a loose exercise, or a rest. Owned by a rutina's block or by a
 * saved block (exactly one). Groups nest through `parentGroupId`.
 */
export const blockGroups = pgTable(
  'block_groups',
  {
    id: primaryId(),
    workoutBlockId: uuid().references(() => workoutBlocks.id, { onDelete: 'cascade' }),
    savedBlockId: uuid().references(() => savedBlocks.id, { onDelete: 'cascade' }),
    // A part's children point at it; top-level groups have no parent.
    parentGroupId: uuid().references((): AnyPgColumn => blockGroups.id, { onDelete: 'cascade' }),
    position: integer().notNull().default(0),
    kind: blockKindEnum().notNull().default('group'),
    // A part plays on its own format; null for ordinary groups.
    format: workoutFormatEnum(),
    formatConfig: jsonb().$type<FormatConfig>(),
    type: blockTypeEnum().notNull().default('single'),
    rounds: integer(),
    label: text(),
    notes: text(),
    ...timestamps,
  },
  (t) => [
    index('block_groups_workout_block_idx').on(t.workoutBlockId),
    index('block_groups_saved_block_idx').on(t.savedBlockId),
    index('block_groups_parent_idx').on(t.parentGroupId),
    check('block_groups_one_owner', sql`(${t.workoutBlockId} is null) <> (${t.savedBlockId} is null)`),
  ],
);

/** One exercise instance (a prescription) inside a group. */
export const blockItems = pgTable(
  'block_items',
  {
    id: primaryId(),
    groupId: uuid()
      .notNull()
      .references(() => blockGroups.id, { onDelete: 'cascade' }),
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
    notes: text(),
    ...timestamps,
  },
  (t) => [index('block_items_group_idx').on(t.groupId), index('block_items_exercise_idx').on(t.exerciseId)],
);

/**
 * Immutable snapshots of a block's content, one per publish (`number` 1, 2,
 * 3… per block). Owned by a rutina's block or a saved block (exactly one). A
 * session pins the revision it was done on; a trashed one (`deletedAt`) hides
 * its sessions until purged 30 days later.
 */
export const blockRevisions = pgTable(
  'block_revisions',
  {
    id: primaryId(),
    workoutBlockId: uuid().references(() => workoutBlocks.id, { onDelete: 'cascade' }),
    savedBlockId: uuid().references(() => savedBlocks.id, { onDelete: 'cascade' }),
    number: integer().notNull(),
    name: text(),
    sourceText: text(),
    videoAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
    goals: jsonb().$type<RutinaGoal[]>().notNull().default([]),
    publishedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    publishedBy: text().references(() => user.id, { onDelete: 'set null' }),
    deletedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex('block_revisions_workout_block_number').on(t.workoutBlockId, t.number).where(sql`${t.workoutBlockId} is not null`),
    uniqueIndex('block_revisions_saved_block_number').on(t.savedBlockId, t.number).where(sql`${t.savedBlockId} is not null`),
    check('block_revisions_one_owner', sql`(${t.workoutBlockId} is null) <> (${t.savedBlockId} is null)`),
  ],
);

/** A rutina's published versions: its details and its variants with their block lists as they were (the blocks' content is pinned per session). */
export const workoutRevisions = pgTable(
  'workout_revisions',
  {
    id: primaryId(),
    workoutId: uuid()
      .notNull()
      .references(() => workouts.id, { onDelete: 'cascade' }),
    number: integer().notNull(),
    snapshot: jsonb().$type<WorkoutRevisionSnapshot>().notNull(),
    publishedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    publishedBy: text().references(() => user.id, { onDelete: 'set null' }),
    deletedAt: timestamp({ withTimezone: true }),
  },
  (t) => [uniqueIndex('workout_revisions_number').on(t.workoutId, t.number)],
);

/**
 * What a rutina works, stored on save so the app can browse by zone and muscle
 * with one indexed query: derived from the main blocks' exercises of every
 * variant (their own blocks' items plus their linked saved blocks' `muscleIds`;
 * `manual` false, primary when at least a quarter of them work it) plus the
 * muscles the admin adds by hand (`manual`, primary) — all a video-only rutina has.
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
