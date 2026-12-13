import { z } from 'zod';
import { contentStatusSchema, difficultySchema } from '../enums';
import { coverCropSchema, slugSchema, uuidSchema, updateSchemaOf, draftRefSchema } from '../common';
import { revisionRefSchema, workoutBlockInputSchema, workoutBlockSchema } from './workout';
import { skillGoalSchema } from './skill-goal';

export { SKILL_GOAL_METRIC, skillGoalMetricSchema, skillGoalSchema, rutinaGoalSchema, type SkillGoalMetric, type SkillGoal, type RutinaGoal } from './skill-goal';

/**
 * A level as the admin saves it: its rutina's blocks (each written in the
 * editor, with its parsed groups and the goals of its «Objetivo»). The API owns
 * the level's workout row; the level's unlock goals are the goals of every
 * block of its rutina, each stamped with its block.
 */
export const skillLevelInputSchema = z.object({
  /** Present for a level that already exists; missing levels are deleted. */
  id: uuidSchema.optional(),
  name: z.string().min(1).max(200),
  description: z.string().max(2000).nullish(),
  blocks: z.array(workoutBlockInputSchema).default([]),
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

/** Publishing with members on older revisions: `moveMembers` passes them to the new one (default: leave them). */
export const updateSkillSchema = updateSchemaOf(createSkillSchema).extend({
  moveMembers: z.boolean().optional(),
  /** Publishing a version in progress: it is removed once applied. */
  draftId: uuidSchema.optional(),
});
export type UpdateSkillInput = z.infer<typeof updateSkillSchema>;

/** The builder's autosave: the whole skill as the admin left it (what «Guardar» would send). */
export const skillDraftSchema = createSkillSchema;
export type SkillDraftInput = z.infer<typeof skillDraftSchema>;

// --- Responses ---------------------------------------------------------------
export const skillLevelSchema = z.object({
  id: uuidSchema,
  position: z.number().int(),
  name: z.string(),
  description: z.string().nullable(),
  workoutId: uuidSchema,
  /** The goals of its blocks, each with its block (`workoutBlockId`). */
  unlockGoals: z.array(skillGoalSchema),
  thumbnailAssetId: uuidSchema.nullable(),
  blocks: z.array(workoutBlockSchema),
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
  currentRevision: revisionRefSchema.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  levels: z.array(skillLevelSchema),
  /** Members with progress on it, and how many of them are on an older revision than the live one. */
  memberCount: z.number().int(),
  onOlderRevision: z.number().int(),
  /** Unsaved work the editor left (autosaved); null when what is saved is the latest. */
  /** The versions in progress (see dto/draft.ts), newest first. */
  drafts: z.array(draftRefSchema),
});
export type Skill = z.infer<typeof skillSchema>;

export const skillListItemSchema = skillSchema.omit({ levels: true, memberCount: true, onOlderRevision: true, drafts: true }).extend({
  levelCount: z.number().int(),
});
export type SkillListItem = z.infer<typeof skillListItemSchema>;
