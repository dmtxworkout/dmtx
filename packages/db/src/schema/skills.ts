import { integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { CoverCrop, SkillGoal } from '@dmtx/schemas';
import {
  contentStatusEnum,
  difficultyEnum,
  primaryId,
  publishable,
  softDelete,
  timestamps,
} from './_shared';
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
  status: contentStatusEnum().notNull().default('draft'),
  ...publishable,
  ...timestamps,
  ...softDelete,
});

/** A level within a skill: a workout to train + the goals (from its "Objetivo" section) that unlock the next level. */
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
