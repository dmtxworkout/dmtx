import { z } from 'zod';
import { contentStatusSchema, difficultySchema, workoutFormatSchema } from '../enums';
import { coverCropSchema, slugSchema, uuidSchema, updateSchemaOf } from '../common';
import { workoutBlockInputSchema, workoutUsageSchema } from './workout';

/**
 * A rutina as the program editor saves it: one entry per distinct rutina the
 * days link (the same rutina may sit on several days, and on other programs).
 * `key` is how the days refer to it in the same request; an existing rutina's
 * key is its id. With an `id` the rutina is updated in place — it is one
 * rutina wherever it is used — else created, written in this program. Status
 * and difficulty are not here: a rutina written in the program and not listed
 * follows the program's; any other keeps its own.
 */
export const programWorkoutInputSchema = z.object({
  key: z.string().min(1).max(60),
  id: uuidSchema.optional(),
  /** Every rutina has a name: it is what the member sees on the day and on the rutina's screen. */
  name: z.string().trim().min(1).max(200),
  description: z.string().max(5000).nullish(),
  thumbnailAssetId: uuidSchema.nullish(),
  posterAssetId: uuidSchema.nullish(),
  thumbnailCrop: coverCropSchema.nullish(),
  posterCrop: coverCropSchema.nullish(),
  /** Shown in the app's catalog as a rutina of its own (default off for one written here). */
  listed: z.boolean().optional(),
  /** Muscles added by hand; omitted keeps the current ones. */
  extraMuscleIds: z.array(uuidSchema).optional(),
  sourceText: z.string().max(50000).nullish(),
  format: workoutFormatSchema.nullish(),
  blocks: z.array(workoutBlockInputSchema).default([]),
  videoAssetId: uuidSchema.nullish(),
  /** A video class per segment («bloque») of the main section, by segment index. */
  segmentVideos: z.record(z.string(), uuidSchema).nullish(),
  warmupVideoAssetId: uuidSchema.nullish(),
  cooldownVideoAssetId: uuidSchema.nullish(),
  /** Its own version's name (e.g. «Gym»), when it has other versions. */
  variantLabel: z.string().max(60).nullish(),
  /** Other versions («Casa»): written differently, sharing the videos. Present ones are kept by id; missing ones are deleted. */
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
export type ProgramWorkoutInput = z.infer<typeof programWorkoutInputSchema>;

/** At most this many days in a week, rest days included. */
export const PROGRAM_WEEK_MAX_DAYS = 7;

/**
 * A day as the admin saves it, in order (`position` = index in the array). A
 * program is weeks of 1 to 7 days, rest days included; each day is a rest day
 * or links one of the request's rutinas by key (null: an empty day).
 */
export const programDayInputSchema = z.object({
  /** Present for a day that already exists; missing days are deleted. */
  id: uuidSchema.optional(),
  /** Its week (0-based); omitted (older drafts) puts it by sevens. */
  week: z.number().int().min(0).max(199).optional(),
  isRestDay: z.boolean().default(false),
  workoutKey: z.string().max(60).nullish(),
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
  workouts: z.array(programWorkoutInputSchema).default([]),
  days: z.array(programDayInputSchema).default([]),
});
export type CreateProgramInput = z.infer<typeof createProgramSchema>;

export const updateProgramSchema = updateSchemaOf(createProgramSchema);
export type UpdateProgramInput = z.infer<typeof updateProgramSchema>;

/**
 * The editor's unpublished work, saved as it goes: everything «Publicar» would
 * send, kept on the program and never applied until then. Its rutinas carry
 * the editor's keys (an id, or `new-N` for one not created yet).
 */
export const programDraftSchema = createProgramSchema;
export type ProgramDraft = z.infer<typeof programDraftSchema>;

// --- Responses ---------------------------------------------------------------
export const programDaySchema = z.object({
  id: uuidSchema,
  position: z.number().int(),
  /** Its week, 0-based. */
  week: z.number().int(),
  isRestDay: z.boolean(),
  /** The linked rutina (one of `workouts`); null on a rest day or an empty day. */
  workoutId: uuidSchema.nullable(),
});
export type ProgramDay = z.infer<typeof programDaySchema>;

/** A rutina the program's days link, with everything the editor needs to edit it in place. */
export const programWorkoutSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  status: contentStatusSchema,
  difficulty: difficultySchema,
  listed: z.boolean(),
  /** Written in this program (it follows the program's status and difficulty while not listed). */
  createdHere: z.boolean(),
  thumbnailAssetId: uuidSchema.nullable(),
  posterAssetId: uuidSchema.nullable(),
  thumbnailCrop: coverCropSchema.nullable(),
  posterCrop: coverCropSchema.nullable(),
  extraMuscleIds: z.array(uuidSchema),
  hasVideo: z.boolean(),
  isGuided: z.boolean(),
  sourceText: z.string(),
  videoAssetId: uuidSchema.nullable(),
  segmentVideos: z.record(z.string(), uuidSchema).nullable(),
  warmupVideoAssetId: uuidSchema.nullable(),
  cooldownVideoAssetId: uuidSchema.nullable(),
  variantLabel: z.string().nullable(),
  variants: z.array(z.object({ id: uuidSchema, label: z.string(), sourceText: z.string() })),
  /** Where else it is used: other programs (with their days, 1-based) and skills. */
  usedIn: workoutUsageSchema,
});
export type ProgramWorkout = z.infer<typeof programWorkoutSchema>;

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
  workouts: z.array(programWorkoutSchema),
  /** Unpublished work the editor left (autosaved); null when what is published is the latest. */
  draft: programDraftSchema.nullable(),
  draftUpdatedAt: z.iso.datetime().nullable(),
  /** Members following the program now (their progress follows its days). */
  enrolledCount: z.number().int(),
});
export type Program = z.infer<typeof programSchema>;

export const programListItemSchema = programSchema.omit({ days: true, workouts: true, draft: true, enrolledCount: true }).extend({
  dayCount: z.number().int(),
});
export type ProgramListItem = z.infer<typeof programListItemSchema>;
