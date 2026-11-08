import { index, integer, jsonb, pgTable, primaryKey, text, uuid, timestamp } from 'drizzle-orm/pg-core';
import type { Tempo } from '@dmtx/schemas';
import {
  difficultyEnum,
  primaryId,
  publishable,
  softDelete,
  timestamps,
} from './_shared';
import { mediaAssets } from './media';
import { equipment, muscles } from './taxonomy';

export const exercises = pgTable('exercises', {
  id: primaryId(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  description: text(),
  cues: jsonb().$type<string[]>().notNull().default([]),
  aliases: jsonb().$type<string[]>().notNull().default([]),
  difficulty: difficultyEnum().notNull(),
  defaultTempo: jsonb().$type<Tempo>(),
  demoVideoAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  thumbnailAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  // Archived exercises leave the suggestions and the list; rutinas that use
  // them keep working (an exercise is a reference, never deleted).
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  ...publishable,
  ...timestamps,
  ...softDelete,
});

/**
 * Exercises a member may do instead of another one (another tool, a lighter
 * version), in the order the admin set. The app offers them on every rutina
 * that uses the exercise.
 */
export const exerciseAlternatives = pgTable(
  'exercise_alternatives',
  {
    exerciseId: uuid()
      .notNull()
      .references(() => exercises.id, { onDelete: 'cascade' }),
    alternativeId: uuid()
      .notNull()
      .references(() => exercises.id, { onDelete: 'cascade' }),
    position: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.exerciseId, t.alternativeId] })],
);

export const exerciseMuscles = pgTable(
  'exercise_muscles',
  {
    exerciseId: uuid()
      .notNull()
      .references(() => exercises.id, { onDelete: 'cascade' }),
    muscleId: uuid()
      .notNull()
      .references(() => muscles.id, { onDelete: 'restrict' }),
  },
  (t) => [primaryKey({ columns: [t.exerciseId, t.muscleId] }), index('exercise_muscles_muscle_idx').on(t.muscleId)],
);

export const exerciseEquipment = pgTable(
  'exercise_equipment',
  {
    exerciseId: uuid()
      .notNull()
      .references(() => exercises.id, { onDelete: 'cascade' }),
    equipmentId: uuid()
      .notNull()
      .references(() => equipment.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.exerciseId, t.equipmentId] })],
);
