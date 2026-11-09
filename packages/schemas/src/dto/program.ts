import { z } from 'zod';
import { contentStatusSchema, difficultySchema, workoutFormatSchema } from '../enums';
import { coverCropSchema, slugSchema, uuidSchema, updateSchemaOf } from '../common';
import { workoutBlockInputSchema } from './workout';

/**
 * A day as the admin saves it. A program is whole weeks of days (seven per
 * week, `position` = index in the array); each day is a rest day or carries
 * its own rutina written in the editor, each section text (parsed blocks) or
 * a video, like a workout. The API owns the day's workout row.
 */
export const programDayInputSchema = z.object({
  /** Present for a day that already exists; missing days are deleted. */
  id: uuidSchema.optional(),
  isRestDay: z.boolean().default(false),
  sourceText: z.string().max(50000).nullish(),
  format: workoutFormatSchema.nullish(),
  blocks: z.array(workoutBlockInputSchema).default([]),
  videoAssetId: uuidSchema.nullish(),
  warmupVideoAssetId: uuidSchema.nullish(),
  cooldownVideoAssetId: uuidSchema.nullish(),
  /** The day's own version's name (e.g. «Gym»), when it has other versions. */
  variantLabel: z.string().max(60).nullish(),
  /**
   * Other versions of the day's rutina (e.g. «Casa»): written differently,
   * sharing the day's videos. Present ones are kept by id; missing ones are deleted.
   */
  variants: z
    .array(
      z.object({
        id: uuidSchema.optional(),
        label: z.string().min(1).max(60),
        sourceText: z.string().max(50000).nullish(),
        format: workoutFormatSchema.nullish(),
        blocks: z.array(workoutBlockInputSchema).default([]),
      }),
    )
    .max(10)
    .default([]),
});
export type ProgramDayInput = z.infer<typeof programDayInputSchema>;

export const createProgramSchema = z.object({
  name: z.string().min(1).max(200),
  slug: slugSchema.optional(),
  description: z.string().max(5000).nullish(),
  difficulty: difficultySchema,
  status: contentStatusSchema.default('draft'),
  thumbnailAssetId: uuidSchema.nullish(),
  /** The vertical (9:16) cover; optional. `thumbnailAssetId` is the horizontal (16:9) one. */
  posterAssetId: uuidSchema.nullish(),
  /** The part of each cover shown (framed in the portal); null shows it centred. */
  thumbnailCrop: coverCropSchema.nullish(),
  posterCrop: coverCropSchema.nullish(),
  /** Featured: leads the app's home (the newest featured piece wins). */
  featured: z.boolean().optional(),
  /** A trailer video, played over the horizontal cover in the app; optional. */
  trailerAssetId: uuidSchema.nullish(),
  /** Whether a member may start it from any day instead of day 1. */
  startAnyDay: z.boolean().optional(),
  days: z.array(programDayInputSchema).default([]),
});
export type CreateProgramInput = z.infer<typeof createProgramSchema>;

export const updateProgramSchema = updateSchemaOf(createProgramSchema);
export type UpdateProgramInput = z.infer<typeof updateProgramSchema>;

// --- Responses ---------------------------------------------------------------
export const programDaySchema = z.object({
  id: uuidSchema,
  isRestDay: z.boolean(),
  /** The owned workout; null on a rest day (or a day never written). */
  workoutId: uuidSchema.nullable(),
  hasVideo: z.boolean(),
  isGuided: z.boolean(),
  sourceText: z.string(),
  videoAssetId: uuidSchema.nullable(),
  warmupVideoAssetId: uuidSchema.nullable(),
  cooldownVideoAssetId: uuidSchema.nullable(),
  variantLabel: z.string().nullable(),
  variants: z.array(z.object({ id: uuidSchema, label: z.string(), sourceText: z.string() })),
});
export type ProgramDay = z.infer<typeof programDaySchema>;

export const programSchema = z.object({
  id: uuidSchema,
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  difficulty: difficultySchema,
  status: contentStatusSchema,
  thumbnailAssetId: uuidSchema.nullable(),
  posterAssetId: uuidSchema.nullable(),
  thumbnailCrop: coverCropSchema.nullable(),
  posterCrop: coverCropSchema.nullable(),
  featured: z.boolean(),
  trailerAssetId: uuidSchema.nullable(),
  startAnyDay: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  days: z.array(programDaySchema),
});
export type Program = z.infer<typeof programSchema>;

export const programListItemSchema = programSchema.omit({ days: true }).extend({
  dayCount: z.number().int(),
});
export type ProgramListItem = z.infer<typeof programListItemSchema>;
