import { integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';
import type { CoverCrop, SkillDraftInput, SkillGoal, SkillRevisionSnapshot } from '@dmtx/schemas';
import {
  contentStatusEnum,
  difficultyEnum,
  primaryId,
  publishable,
  softDelete,
  timestamps,
} from './_shared';
import { user } from './auth';
import { mediaAssets } from './media';
import { workouts } from './workouts';

/** A trainable skill, e.g. "Dominadas / Pull-up", made of ordered levels. */
export const skills = pgTable('skills', {
  id: primaryId(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  description: text(),
  difficulty: difficultyEnum(),
  thumbnailAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  /** The vertical (9:16) cover, optional: poster rows use it; without it, the horizontal one. */
  posterAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  /** The part of each cover shown (framed in the portal); null shows it centred. */
  thumbnailCrop: jsonb().$type<CoverCrop>(),
  posterCrop: jsonb().$type<CoverCrop>(),
  /** An optional trailer video, played over the cover at the top of the skill's screen. */
  trailerAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  /** Set when an admin features it: the newest featured piece leads the app's home. */
  featuredAt: timestamp({ withTimezone: true }),
  /** The builder's unsaved work (autosaved while editing, never seen by the app); null once saved or discarded. */
  draft: jsonb().$type<SkillDraftInput>(),
  draftUpdatedAt: timestamp({ withTimezone: true }),
  /** The live revision (set on publish); a member's progress follows one revision. */
  currentRevisionId: uuid().references((): AnyPgColumn => skillRevisions.id, { onDelete: 'set null' }),
  status: contentStatusEnum().notNull().default('draft'),
  ...publishable,
  ...timestamps,
  ...softDelete,
});

/**
 * A level within a skill (the LIVE structure; revisions snapshot it): a
 * workout to train + the goals that unlock the next level — the goals of every
 * block of its rutina, each with its `workoutBlockId`, copied here on save.
 */
export const skillLevels = pgTable('skill_levels', {
  id: primaryId(),
  skillId: uuid()
    .notNull()
    .references(() => skills.id, { onDelete: 'cascade' }),
  position: integer().notNull().default(0),
  name: text().notNull(),
  description: text(),
  workoutId: uuid()
    .notNull()
    .references(() => workouts.id, { onDelete: 'restrict' }),
  unlockGoals: jsonb().$type<SkillGoal[]>().notNull().default([]),
  thumbnailAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  ...timestamps,
});

/** A skill's published versions: details and levels (with their goals) as they were. */
export const skillRevisions = pgTable(
  'skill_revisions',
  {
    id: primaryId(),
    skillId: uuid()
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    number: integer().notNull(),
    snapshot: jsonb().$type<SkillRevisionSnapshot>().notNull(),
    publishedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    publishedBy: text().references(() => user.id, { onDelete: 'set null' }),
    /** In the trash: hidden with its progress rows, purged 30 days later. */
    deletedAt: timestamp({ withTimezone: true }),
  },
  (t) => [uniqueIndex('skill_revisions_number').on(t.skillId, t.number)],
);
