import { z } from 'zod';
import { contentStatusSchema, difficultySchema } from '../enums';
import { coverCropSchema, slugSchema, uuidSchema, updateSchemaOf } from '../common';
import { workoutBlockInputSchema } from './workout';
import { workoutFormatSchema } from '../enums';

export { SKILL_GOAL_METRIC, skillGoalMetricSchema, skillGoalSchema, rutinaGoalSchema, type SkillGoalMetric, type SkillGoal, type RutinaGoal } from './skill-goal';
import { skillGoalSchema } from './skill-goal';

/**
 * A level as the admin saves it: its rutina written in the editor (text +
 * the parsed structure, like a workout) and the goals parsed from its
 * "Objetivo" section. The API owns the level's workout row.
 */
export const skillLevelInputSchema = z.object({
  /** Present for a level that already exists; missing levels are deleted. */
  id: uuidSchema.optional(),
  name: z.string().min(1).max(200),
  description: z.string().max(2000).nullish(),
  sourceText: z.string().max(50000),
  format: workoutFormatSchema.nullish(),
  blocks: z.array(workoutBlockInputSchema).default([]),
  unlockGoals: z.array(skillGoalSchema).default([]),
  thumbnailAssetId: uuidSchema.nullish(),
});
export type SkillLevelInput = z.infer<typeof skillLevelInputSchema>;

export const createSkillSchema = z.object({
  name: z.string().min(1).max(200),
  slug: slugSchema.optional(),
  description: z.string().max(5000).nullish(),
  difficulty: difficultySchema.nullish(),
  status: contentStatusSchema.default('draft'),
  thumbnailAssetId: uuidSchema.nullish(),
  /** The vertical (9:16) cover; optional. `thumbnailAssetId` is the horizontal (16:9) one. */
  posterAssetId: uuidSchema.nullish(),
  /** The part of each cover shown (framed in the portal); null shows it centred. */
  thumbnailCrop: coverCropSchema.nullish(),
  posterCrop: coverCropSchema.nullish(),
  /** Featured: leads the app's home (the newest featured piece wins). */
  featured: z.boolean().optional(),
  /** A trailer video, played over the cover in the app; optional. */
  trailerAssetId: uuidSchema.nullish(),
  levels: z.array(skillLevelInputSchema).default([]),
});
export type CreateSkillInput = z.infer<typeof createSkillSchema>;

export const updateSkillSchema = updateSchemaOf(createSkillSchema);
export type UpdateSkillInput = z.infer<typeof updateSkillSchema>;

// --- Responses ---------------------------------------------------------------
export const skillLevelSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  workoutId: uuidSchema,
  sourceText: z.string(),
  unlockGoals: z.array(skillGoalSchema),
  thumbnailAssetId: uuidSchema.nullable(),
});
export type SkillLevel = z.infer<typeof skillLevelSchema>;

export const skillSchema = z.object({
  id: uuidSchema,
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  difficulty: difficultySchema.nullable(),
  status: contentStatusSchema,
  thumbnailAssetId: uuidSchema.nullable(),
  posterAssetId: uuidSchema.nullable(),
  thumbnailCrop: coverCropSchema.nullable(),
  posterCrop: coverCropSchema.nullable(),
  featured: z.boolean(),
  trailerAssetId: uuidSchema.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  levels: z.array(skillLevelSchema),
});
export type Skill = z.infer<typeof skillSchema>;

export const skillListItemSchema = skillSchema.omit({ levels: true });
export type SkillListItem = z.infer<typeof skillListItemSchema>;
