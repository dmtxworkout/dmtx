import { z } from 'zod';
import {
  blockKindSchema,
  blockSectionSchema,
  blockTypeSchema,
  contentStatusSchema,
  difficultySchema,
  itemKindSchema,
  measurementTypeSchema,
  muscleRoleSchema,
  workoutFormatSchema,
} from '../enums';
import { formatConfigSchema } from '../format-config';
import { rutinaGoalSchema } from './skill-goal';
import { loadPrescriptionSchema } from '../load';
import { tempoSchema } from '../tempo';
import { coverCropSchema, slugSchema, updateSchemaOf, uuidSchema, draftRefSchema } from '../common';
import { variantRefSchema } from './taxonomy';

// --- The structure inside a block: groups and items ---------------------------

/** One exercise line of a block («10 burpees»), or a rest. */
export const blockItemInputSchema = z.object({
  kind: itemKindSchema.default('exercise'),
  // null for rest items; workSeconds holds the rest duration then
  exerciseId: uuidSchema.nullish(),
  // Per-item measurement; null falls back to the exercise's measurementType.
  measure: measurementTypeSchema.nullish(),
  sets: z.number().int().positive().nullish(),
  reps: z.number().int().positive().nullish(),
  workSeconds: z.number().int().positive().nullish(),
  distanceMeters: z.number().int().positive().nullish(),
  restBetweenSeconds: z.number().int().nonnegative().nullish(),
  tempoOverride: tempoSchema.nullish(),
  loadPrescription: loadPrescriptionSchema.nullish(),
  perSide: z.boolean().default(false),
  intervalIndex: z.number().int().nonnegative().nullish(),
  notes: z.string().max(2000).nullish(),
});
export type BlockItemInput = z.infer<typeof blockItemInputSchema>;

/**
 * A GROUP inside a block: a format («part», `AMRAP 12 min`, holding `groups`),
 * a group of items («3 rondas»), a loose exercise, or a rest. Groups nest.
 */
const blockGroupInputBase = z.object({
  kind: blockKindSchema.default('group'),
  type: blockTypeSchema.default('single'),
  rounds: z.number().int().positive().nullish(),
  label: z.string().max(200).nullish(),
  notes: z.string().max(2000).nullish(),
  // A part (kind 'part') carries its own format + timing and holds `groups`.
  format: workoutFormatSchema.nullish(),
  formatConfig: formatConfigSchema.nullish(),
  items: z.array(blockItemInputSchema).default([]),
});
export type BlockGroupInput = z.infer<typeof blockGroupInputBase> & { groups: BlockGroupInput[] };
type BlockGroupInputIn = z.input<typeof blockGroupInputBase> & { groups?: BlockGroupInputIn[] };
export const blockGroupInputSchema: z.ZodType<BlockGroupInput, BlockGroupInputIn> = blockGroupInputBase.extend({
  groups: z.lazy(() => z.array(blockGroupInputSchema)).default([]),
}) as unknown as z.ZodType<BlockGroupInput, BlockGroupInputIn>;

// --- Blocks -------------------------------------------------------------------

/**
 * The content of a block as the admin writes it: the text, its parsed groups,
 * the goals of its «Objetivo», and an optional class video. The same shape for
 * a rutina's own block and for a saved block.
 */
export const blockContentInputSchema = z.object({
  // The block as the admin wrote it (comments and spacing included); the
  // editor reopens this text instead of regenerating it from the groups.
  sourceText: z.string().max(50000).nullish(),
  /** The first part's format (for lists); derived from the text. */
  format: workoutFormatSchema.nullish(),
  groups: z.array(blockGroupInputSchema).default([]),
  /** A class video the member can follow instead of the guide; optional. */
  videoAssetId: uuidSchema.nullish(),
  /** The marks the user works towards (its «Objetivo»): derived from the text on save. */
  goals: z.array(rutinaGoalSchema).default([]),
});
export type BlockContentInput = z.infer<typeof blockContentInputSchema>;

/**
 * A block («Bloque») of a rutina as the admin saves it, in order. Either its
 * own content or a link to a saved block (`savedBlockId`, no content of its
 * own). A block with an `id` is kept (and updated); missing ones are deleted.
 */
export const workoutBlockInputSchema = blockContentInputSchema.extend({
  id: uuidSchema.optional(),
  section: blockSectionSchema.default('main'),
  /** «Fuerza», «Metcon»; null for an unnamed one (the warm-up and the stretch usually). */
  name: z.string().trim().max(200).nullish(),
  savedBlockId: uuidSchema.nullish(),
});
export type WorkoutBlockInput = z.infer<typeof workoutBlockInputSchema>;

/**
 * A VARIANT of a rutina as the admin saves it («Gym», «Casa»: the same rutina
 * for another place or way of doing it): its tags from the variants taxonomy
 * (any number, none on a rutina done anywhere) and its blocks, in order. A
 * variant with an `id` is kept (and rewritten); missing ones are retired. Every
 * rutina has at least one.
 */
export const workoutVariantInputSchema = z.object({
  id: uuidSchema.optional(),
  /** The tags that say where or how («Gym», «Casa»…), from the variants taxonomy. */
  variantIds: z.array(uuidSchema).max(20).default([]),
  blocks: z.array(workoutBlockInputSchema).default([]),
});
export type WorkoutVariantInput = z.infer<typeof workoutVariantInputSchema>;

export const createWorkoutSchema = z.object({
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
  /** Shown in the app's catalog as a rutina of its own; off, the app only reaches it through the programs that link it. */
  listed: z.boolean().optional(),
  // Muscles the admin adds by hand, on top of those worked out from the
  // exercises of every variant (a rutina that is only a video has no exercises to read).
  extraMuscleIds: z.array(uuidSchema).optional(),
  /** Its variants with their blocks, in order; at least one (one without tags for a rutina done anywhere). */
  variants: z.array(workoutVariantInputSchema).min(1).max(20).default([{ variantIds: [], blocks: [] }]),
});
export type CreateWorkoutInput = z.infer<typeof createWorkoutSchema>;

export const updateWorkoutSchema = updateSchemaOf(createWorkoutSchema).extend({
  /** Saving / publishing a version in progress: it is removed once applied. */
  draftId: uuidSchema.optional(),
});
export type UpdateWorkoutInput = z.infer<typeof updateWorkoutSchema>;

/** A version in progress of a rutina: the whole rutina, its variants included, as the admin left it (what «Guardar» would send). */
export const workoutDraftSchema = createWorkoutSchema;
export type WorkoutDraftInput = z.infer<typeof workoutDraftSchema>;

// --- Responses ---------------------------------------------------------------
export const workoutUsageSchema = z.object({
  programs: z.array(z.object({ id: uuidSchema, name: z.string(), days: z.array(z.number().int()) })),
  skills: z.array(z.object({ id: uuidSchema, name: z.string() })),
});
export type WorkoutUsage = z.infer<typeof workoutUsageSchema>;

export const blockItemSchema = blockItemInputSchema.extend({ id: uuidSchema });
export type BlockItem = z.infer<typeof blockItemSchema>;
const blockGroupBase = z.object({
  id: uuidSchema,
  kind: blockKindSchema,
  type: blockTypeSchema,
  rounds: z.number().nullable(),
  label: z.string().nullable(),
  notes: z.string().nullable(),
  format: workoutFormatSchema.nullable(),
  formatConfig: formatConfigSchema.nullable(),
  items: z.array(blockItemSchema),
});
export type BlockGroup = z.infer<typeof blockGroupBase> & { groups: BlockGroup[] };
export const blockGroupSchema: z.ZodType<BlockGroup> = blockGroupBase.extend({
  groups: z.lazy(() => z.array(blockGroupSchema)),
}) as unknown as z.ZodType<BlockGroup>;

/** The derived caches every block carries (its own, or its saved block's through the link). */
export const blockCachesSchema = z.object({
  format: workoutFormatSchema.nullable(),
  durationSeconds: z.number().nullable(),
  hasVideo: z.boolean(),
  isGuided: z.boolean(),
});

/** A block's content as stored: the text, the groups to play, the goals, the video, the caches. */
export const blockContentSchema = blockCachesSchema.extend({
  sourceText: z.string().nullable(),
  videoAssetId: uuidSchema.nullable(),
  goals: z.array(rutinaGoalSchema),
  groups: z.array(blockGroupSchema),
});
export type BlockContent = z.infer<typeof blockContentSchema>;

/** The live revision of a block, saved block, rutina, program or skill, as a short reference. */
export const revisionRefSchema = z.object({ id: uuidSchema, number: z.number().int(), publishedAt: z.iso.datetime() });
export type RevisionRef = z.infer<typeof revisionRefSchema>;

/**
 * A rutina's block as returned: its content (its own, or the saved block's read
 * through the link) plus, for a linked block, the saved block it links and how
 * many rutinas share it.
 */
export const workoutBlockSchema = blockContentSchema.extend({
  id: uuidSchema,
  position: z.number().int(),
  section: blockSectionSchema,
  name: z.string().nullable(),
  savedBlockId: uuidSchema.nullable(),
  /** The saved block it links, with its name and how many rutinas use it. */
  savedBlock: z.object({ id: uuidSchema, name: z.string(), usedIn: z.number().int() }).nullable(),
  /** The live revision of the block (its own, or the saved block's). Null until published. */
  currentRevision: revisionRefSchema.nullable(),
});
export type WorkoutBlock = z.infer<typeof workoutBlockSchema>;

/** A variant of a rutina as returned, without its blocks: its tags and what its blocks add up to. */
export const workoutVariantRefSchema = z.object({
  id: uuidSchema,
  position: z.number().int(),
  /** Its tags («Gym», «Casa»…), in the taxonomy's order; none on a rutina done anywhere. */
  tags: z.array(variantRefSchema),
  /** Derived from its blocks: the first main block's format, the durations added up, some block has a video / is written. */
  format: workoutFormatSchema.nullable(),
  estimatedDurationSeconds: z.number().nullable(),
  hasVideo: z.boolean(),
  isGuided: z.boolean(),
});
export type WorkoutVariantRef = z.infer<typeof workoutVariantRefSchema>;

/** A variant whole: with its blocks, each with its content. */
export const workoutVariantSchema = workoutVariantRefSchema.extend({ blocks: z.array(workoutBlockSchema) });
export type WorkoutVariant = z.infer<typeof workoutVariantSchema>;

export const workoutSchema = z.object({
  id: uuidSchema,
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  /** Over its variants: some block has a video class / some block is written (guided). Both can be true. */
  hasVideo: z.boolean(),
  isGuided: z.boolean(),
  /** The first variant's first main block's format. */
  format: workoutFormatSchema.nullable(),
  difficulty: difficultySchema,
  /** The first variant's length. */
  estimatedDurationSeconds: z.number().nullable(),
  status: contentStatusSchema,
  thumbnailAssetId: uuidSchema.nullable(),
  posterAssetId: uuidSchema.nullable(),
  thumbnailCrop: coverCropSchema.nullable(),
  posterCrop: coverCropSchema.nullable(),
  featured: z.boolean(),
  listed: z.boolean(),
  /** The program it was written in, if any (it follows that program's status and difficulty while not listed). */
  createdInProgram: z.object({ id: uuidSchema, name: z.string() }).nullable(),
  /** What it works: from the main blocks' exercises of every variant (primary when most use it), plus the ones added by hand. */
  muscles: z.array(z.object({ muscleId: uuidSchema, role: muscleRoleSchema, manual: z.boolean() })),
  /** Works at least four zones as primary. */
  fullBody: z.boolean(),
  /** Where else it is used: the programs whose days link it (with the days, 1-based) and the skills whose levels are it. Editing it changes it there too. */
  usedIn: workoutUsageSchema,
  currentRevision: revisionRefSchema.nullable(),
  /** Changes whenever something the builders write does (not a saved block's own content): how an edit knows the rutina is still the one it started from. */
  contentVersion: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** Its variants in order, each with its blocks; at least one. */
  variants: z.array(workoutVariantSchema),
  /** The versions in progress (see dto/draft.ts), newest first. */
  drafts: z.array(draftRefSchema),
});
export type Workout = z.infer<typeof workoutSchema>;

/** How a rutina has been trained: by everyone, or from one program day. */
export const workoutStatsSchema = z.object({
  /** Members who did at least one block of it. */
  people: z.number().int(),
  /** Block sessions (one per block done). */
  sessions: z.number().int(),
  completed: z.number().int(),
  avgDurationSeconds: z.number().int().nullable(),
  last30Days: z.number().int(),
  lastAt: z.iso.datetime().nullable(),
  byBlock: z.array(z.object({ blockName: z.string().nullable(), sessions: z.number().int(), people: z.number().int() })),
});
export type WorkoutStats = z.infer<typeof workoutStatsSchema>;

export const workoutListItemSchema = workoutSchema
  .omit({
    variants: true,
    muscles: true,
    drafts: true,
    contentVersion: true,
  })
  .extend({
    /** Its variants without their blocks. */
    variants: z.array(workoutVariantRefSchema),
  });
export type WorkoutListItem = z.infer<typeof workoutListItemSchema>;
