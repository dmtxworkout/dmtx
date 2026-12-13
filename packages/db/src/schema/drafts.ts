import type { ProgramDraft, SkillDraftInput, WorkoutDraftInput } from '@dmtx/schemas';
import { index, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { primaryId, timestamps } from './_shared';
import { user } from './auth';
import { programs } from './programs';
import { skills } from './skills';
import { workouts } from './workouts';

/*
 * Versions in progress («borradores»), several per entity (like YouSendIt's flow
 * versions): each holds the whole publish payload as the admin last saved it in
 * the builder, with a name («Versión 3»). The app never reads them. Publishing
 * one applies it to the live rows (which makes the next immutable revision) and
 * removes it. See docs/data-model.md.
 */

const draftColumns = {
  id: primaryId(),
  name: text().notNull(),
  updatedBy: text().references(() => user.id, { onDelete: 'set null' }),
  ...timestamps,
};

export const programDrafts = pgTable(
  'program_drafts',
  {
    ...draftColumns,
    programId: uuid()
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    payload: jsonb().$type<ProgramDraft>().notNull(),
  },
  (t) => [index('program_drafts_program_idx').on(t.programId)],
);

export const workoutDrafts = pgTable(
  'workout_drafts',
  {
    ...draftColumns,
    workoutId: uuid()
      .notNull()
      .references(() => workouts.id, { onDelete: 'cascade' }),
    payload: jsonb().$type<WorkoutDraftInput>().notNull(),
  },
  (t) => [index('workout_drafts_workout_idx').on(t.workoutId)],
);

export const skillDrafts = pgTable(
  'skill_drafts',
  {
    ...draftColumns,
    skillId: uuid()
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    payload: jsonb().$type<SkillDraftInput>().notNull(),
  },
  (t) => [index('skill_drafts_skill_idx').on(t.skillId)],
);
