import { z } from 'zod';
import { contentStatusSchema, difficultySchema, variantSchema } from '../enums';
import { coverCropSchema, slugSchema, uuidSchema, updateSchemaOf, draftRefSchema } from '../common';
import { revisionRefSchema, workoutBlockInputSchema, workoutSchema } from './workout';

/**
 * A rutina as the program builder saves it: one entry per distinct rutina the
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
  /** A listed rutina keeps its own status and difficulty. */
  status: contentStatusSchema.optional(),
  difficulty: difficultySchema.optional(),
  variant: variantSchema.optional(),
  /** Muscles added by hand; omitted keeps the current ones. */
  extraMuscleIds: z.array(uuidSchema).optional(),
  blocks: z.array(workoutBlockInputSchema).default([]),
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
  /** Its week (0-based). */
  week: z.number().int().min(0).max(199).default(0),
  isRestDay: z.boolean().default(false),
  workoutKey: z.string().max(60).nullish(),
});
export type ProgramDayInput = z.infer<typeof programDayInputSchema>;

/**
 * A variant of the program as the admin saves it («Gym», «Casa»), with its
 * days in order. One per variant value; the order of the array is the order
 * they are offered in. Present with an `id` when it already exists; a variant
 * missing from the request is deleted with its days.
 */
export const programVariantInputSchema = z.object({
  id: uuidSchema.optional(),
  variant: variantSchema,
  days: z.array(programDayInputSchema).default([]),
});
export type ProgramVariantInput = z.infer<typeof programVariantInputSchema>;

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
  /** The rutinas any variant's days link (shared across variants by key). */
  workouts: z.array(programWorkoutInputSchema).default([]),
  /** Its variants, each with its days; at least one, no two of the same value. */
  variants: z
    .array(programVariantInputSchema)
    .min(1, 'Un programa tiene al menos una variante')
    .refine((vs) => new Set(vs.map((v) => v.variant)).size === vs.length, 'Cada variante va una sola vez'),
});
export type CreateProgramInput = z.infer<typeof createProgramSchema>;

/**
 * Publishing with members on older revisions: `moveMembers` passes them to the
 * new revision (default: leave them where they are).
 */
export const updateProgramSchema = updateSchemaOf(createProgramSchema).extend({
  moveMembers: z.boolean().optional(),
  /** Publishing a version in progress: it is removed once applied (what it made is the new revision). */
  draftId: uuidSchema.optional(),
});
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

/** A variant of the program with its days in order. */
export const programVariantSchema = z.object({
  id: uuidSchema,
  variant: variantSchema,
  position: z.number().int(),
  days: z.array(programDaySchema),
});
export type ProgramVariant = z.infer<typeof programVariantSchema>;

/** A rutina the program's days link, whole (its blocks with their content), plus whether it was written here. */
export const programWorkoutSchema = workoutSchema.extend({
  /** Written in this program (it follows the program's status and difficulty while not listed). */
  createdHere: z.boolean(),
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
  currentRevision: revisionRefSchema.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** Its variants in order, each with its days. */
  variants: z.array(programVariantSchema),
  /** The rutinas the variants' days link, whole. */
  workouts: z.array(programWorkoutSchema),
  /** Unpublished work the editor left (autosaved); null when what is published is the latest. */
  /** The versions in progress (see dto/draft.ts), newest first. */
  drafts: z.array(draftRefSchema),
  /** Members following the program now, and how many of them are on an older revision than the live one. */
  enrolledCount: z.number().int(),
  onOlderRevision: z.number().int(),
});
export type Program = z.infer<typeof programSchema>;

export const programListItemSchema = programSchema
  .omit({ variants: true, workouts: true, drafts: true, enrolledCount: true, onOlderRevision: true })
  .extend({
    /** Its variants' values, in order. */
    variants: z.array(variantSchema),
    draftCount: z.number().int(),
    /** The days of its first variant. */
    dayCount: z.number().int(),
  });
export type ProgramListItem = z.infer<typeof programListItemSchema>;
