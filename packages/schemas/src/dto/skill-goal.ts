import { z } from 'zod';
import { uuidSchema } from '../common';

/**
 * A mark to reach, one entry per line of a block's «Objetivo» section: an
 * exercise and the mark to reach (always "at least"). A skill level's goals
 * unlock the next level; a rutina's are something to work towards. Derived
 * from the block's text on save, never typed by hand.
 */
export const SKILL_GOAL_METRIC = ['reps', 'time_seconds', 'distance_meters', 'load_kg'] as const;
export const skillGoalMetricSchema = z.enum(SKILL_GOAL_METRIC);
export type SkillGoalMetric = z.infer<typeof skillGoalMetricSchema>;
export const skillGoalSchema = z.object({
  exerciseId: uuidSchema,
  exerciseName: z.string(),
  metric: skillGoalMetricSchema,
  value: z.number().positive(),
  /** For `load_kg`: the reps that load must be lifted for (e.g. 5 reps at 100 kg). */
  reps: z.number().int().positive().nullish(),
  /**
   * The block («Bloque») the goal belongs to, by id. Null inside a block's own
   * `goals` (the block is implied); set on a level's `unlockGoals`, which gather
   * the goals of every block of its rutina (a linked saved block's goals are
   * stamped with the rutina's block). Each block's goals are met in a session of
   * that block (blocks are done and logged apart).
   */
  workoutBlockId: uuidSchema.nullish(),
  /** On a level whose rutina has several variants: the goal's variant. The level passes with one variant's goals. */
  workoutVariantId: uuidSchema.nullish(),
});
export type SkillGoal = z.infer<typeof skillGoalSchema>;
/** A rutina's goals are the same marks: what the user works towards (a level's also unlock the next one). */
export const rutinaGoalSchema = skillGoalSchema;
export type RutinaGoal = SkillGoal;
