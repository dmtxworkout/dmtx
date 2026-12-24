import { z } from 'zod';
import { contentStatusSchema, difficultySchema } from '../enums';
import { coverCropSchema, slugSchema, uuidSchema, updateSchemaOf, draftRefSchema } from '../common';
import { revisionRefSchema, workoutSchema, workoutVariantInputSchema } from './workout';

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
  /** The `contentVersion` this edit started from: refused (409) if the rutina has changed since. Without it, it is written as sent. */
  baseVersion: z.string().max(80).optional(),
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
  /** Muscles added by hand; omitted keeps the current ones. */
  extraMuscleIds: z.array(uuidSchema).optional(),
  /** Its variants with their blocks («Gym», «Casa»: the member picks the one for where they are); at least one. */
  variants: z.array(workoutVariantInputSchema).min(1).max(20).default([{ variantIds: [], blocks: [] }]),
});
export type ProgramWorkoutInput = z.infer<typeof programWorkoutInputSchema>;

/** At most this many days in a week, rest days included. */
export const PROGRAM_WEEK_MAX_DAYS = 7;

/**
 * A day as the admin saves it, in order (`position` = index in the array). A
 * program is weeks of 1 to 7 days, rest days included; each day is a rest day,
 * empty, or links ONE of the request's rutinas by key (its variants — one for
 * the gym, one for home… — are what the member picks between).
 */
export const programDayInputSchema = z.object({
  /** Present for a day that already exists; missing days are deleted. */
  id: uuidSchema.optional(),
  /** Its week (0-based). */
  week: z.number().int().min(0).max(199).default(0),
  isRestDay: z.boolean().default(false),
  /**
   * The day's rutina; null on a rest day or an empty day. A rutina's id that is
   * not among `workouts` links it as it is, without writing it: what the
   * builder sends for the ones not edited here.
   */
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
  /** The rutinas its days link (by key). */
  workouts: z.array(programWorkoutInputSchema).default([]),
  /** Its days in order. */
  days: z.array(programDayInputSchema).default([]),
});
export type CreateProgramInput = z.infer<typeof createProgramSchema>;

/**
 * Publishing days that changed, with members on it: `moveMembers` passes them
 * all to the new revision (default: leave them where they are). With the same
 * days they go on to it by themselves.
 */
export const updateProgramSchema = updateSchemaOf(createProgramSchema).extend({
  moveMembers: z.boolean().optional(),
  /** Publishing a version in progress: it is removed once applied (what it made is the new revision). */
  draftId: uuidSchema.optional(),
});
/** A rutina sent with edits that someone changed elsewhere meanwhile (409): `version` is what it is now. */
export const rutinaConflictSchema = z.object({ id: uuidSchema, name: z.string(), version: z.string() });
export type RutinaConflict = z.infer<typeof rutinaConflictSchema>;
export const rutinaConflictsSchema = z.object({ error: z.string(), conflicts: z.array(rutinaConflictSchema) });
export type UpdateProgramInput = z.infer<typeof updateProgramSchema>;

/**
 * The editor's unpublished work, saved as it goes: everything «Publicar» would
 * send, kept on the program and never applied until then. Its `workouts` are
 * the rutinas written or edited in it, under the editor's keys (an id, or
 * `new-N` for one not created yet); the rest are only linked by the days, so
 * they always have what they have today.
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
  /** The linked rutina (among `workouts`); null on a rest day or an empty day. */
  workoutId: uuidSchema.nullable(),
});
export type ProgramDay = z.infer<typeof programDaySchema>;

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
  /** Its days in order. */
  days: z.array(programDaySchema),
  /** The rutinas the days link, whole. */
  workouts: z.array(programWorkoutSchema),
  /** Unpublished work the editor left (autosaved); null when what is published is the latest. */
  /** The versions in progress (see dto/draft.ts), newest first. */
  drafts: z.array(draftRefSchema),
  /** Members following the program now, and how many of them are on an older revision than the live one. */
  enrolledCount: z.number().int(),
  onOlderRevision: z.number().int(),
});
export type Program = z.infer<typeof programSchema>;

export const programListItemSchema = programSchema.omit({ days: true, workouts: true, drafts: true, enrolledCount: true, onOlderRevision: true }).extend({
  draftCount: z.number().int(),
  dayCount: z.number().int(),
});
export type ProgramListItem = z.infer<typeof programListItemSchema>;
