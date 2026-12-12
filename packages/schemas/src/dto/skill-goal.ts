import { z } from 'zod';
import { uuidSchema } from '../common';

/**
 * A mark to reach (a skill level's goals unlock the next level; a rutina's are something to work towards), one
 * entry per line of the "Objetivo" section: an exercise and the mark to reach (always "at least"). Derived from
 * the level's text on save, never typed by hand.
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
   * The block («== Fuerza ==») the goal belongs to, by index, and its name; null on a rutina of one block.
   * Each block's goals are met in a session of that block (blocks are done and logged apart).
   */
  segmentIndex: z.number().int().nonnegative().nullish(),
  segmentLabel: z.string().nullish(),
  /** The version of the block («Escalada») the goal belongs to; null for the block itself. Each version has its own goals. */
  segmentVariant: z.string().nullish(),
});
export type SkillGoal = z.infer<typeof skillGoalSchema>;
/** A rutina's goals are the same marks: what the user works towards (a level's also unlock the next one). */
export const rutinaGoalSchema = skillGoalSchema;
export type RutinaGoal = SkillGoal;
