import { z } from 'zod';
import { blockSectionSchema, difficultySchema, variantSchema, type Variant } from '../enums';
import { coverCropSchema, uuidSchema } from '../common';
import { skillGoalSchema } from './skill-goal';

/**
 * Revisions: publishing a block, saved block, rutina, program or skill creates
 * an immutable snapshot, numbered 1, 2, 3… per entity. Sessions, enrollments
 * and skill progress point to the revision they were done on. Structure is
 * pinned by revision (a program's days, a skill's levels); the content inside
 * a rutina is live (each session pins the block revision it was done on).
 */

/** What a block revision keeps: the content as it was. */
export const blockRevisionSnapshotSchema = z.object({
  name: z.string().nullable(),
  sourceText: z.string().nullable(),
  videoAssetId: uuidSchema.nullable(),
  goals: z.array(skillGoalSchema),
});
export type BlockRevisionSnapshot = z.infer<typeof blockRevisionSnapshotSchema>;

/** A rutina revision: its details and its block list (a linked saved block is not pinned here: the session pins it). */
export const workoutRevisionSnapshotSchema = z.object({
  name: z.string(),
  description: z.string().nullable(),
  difficulty: difficultySchema,
  variant: variantSchema,
  thumbnailAssetId: uuidSchema.nullable(),
  posterAssetId: uuidSchema.nullable(),
  thumbnailCrop: coverCropSchema.nullable(),
  posterCrop: coverCropSchema.nullable(),
  blocks: z.array(
    z.object({
      workoutBlockId: uuidSchema,
      savedBlockId: uuidSchema.nullable(),
      position: z.number().int(),
      section: blockSectionSchema,
      name: z.string().nullable(),
    }),
  ),
});
export type WorkoutRevisionSnapshot = z.infer<typeof workoutRevisionSnapshotSchema>;

/** A day as a program revision keeps it. */
export const programRevisionDaySchema = z.object({
  dayId: uuidSchema,
  week: z.number().int(),
  position: z.number().int(),
  isRestDay: z.boolean(),
  workoutId: uuidSchema.nullable(),
});
export type ProgramRevisionDay = z.infer<typeof programRevisionDaySchema>;

/**
 * A program revision: its details and each variant's days (the live days are
 * `program_days`; a member reads their variant's days from their enrollment's
 * revision).
 */
export const programRevisionSnapshotSchema = z.object({
  name: z.string(),
  description: z.string().nullable(),
  difficulty: difficultySchema,
  startAnyDay: z.boolean(),
  thumbnailAssetId: uuidSchema.nullable(),
  posterAssetId: uuidSchema.nullable(),
  trailerAssetId: uuidSchema.nullable(),
  thumbnailCrop: coverCropSchema.nullable(),
  posterCrop: coverCropSchema.nullable(),
  variants: z.array(
    z.object({
      variantId: uuidSchema,
      variant: variantSchema,
      position: z.number().int(),
      days: z.array(programRevisionDaySchema),
    }),
  ),
});
export type ProgramRevisionSnapshot = z.infer<typeof programRevisionSnapshotSchema>;

/** The days of one variant in a program revision: the one asked for, else the first (a variant since removed reads as the first). */
export function revisionVariantDays(snapshot: ProgramRevisionSnapshot, variant: Variant | null | undefined): ProgramRevisionDay[] {
  const v = (variant && snapshot.variants.find((x) => x.variant === variant)) || snapshot.variants[0];
  return v?.days ?? [];
}

/** A skill revision: its details and its levels with their goals. */
export const skillRevisionSnapshotSchema = z.object({
  name: z.string(),
  description: z.string().nullable(),
  difficulty: difficultySchema.nullable(),
  thumbnailAssetId: uuidSchema.nullable(),
  posterAssetId: uuidSchema.nullable(),
  trailerAssetId: uuidSchema.nullable(),
  thumbnailCrop: coverCropSchema.nullable(),
  posterCrop: coverCropSchema.nullable(),
  levels: z.array(
    z.object({
      levelId: uuidSchema,
      position: z.number().int(),
      name: z.string(),
      workoutId: uuidSchema,
      unlockGoals: z.array(skillGoalSchema),
    }),
  ),
});
export type SkillRevisionSnapshot = z.infer<typeof skillRevisionSnapshotSchema>;

// --- The version history, as the portal shows it -------------------------------

export const REVISION_KIND = ['block', 'saved_block', 'workout', 'program', 'skill'] as const;
export const revisionKindSchema = z.enum(REVISION_KIND);
export type RevisionKind = z.infer<typeof revisionKindSchema>;

/** One row of «Historial de versiones»: «v3 · 12 dic · Jorge», what changed, who is on it. */
export const revisionListItemSchema = z.object({
  id: uuidSchema,
  number: z.number().int(),
  publishedAt: z.iso.datetime(),
  publishedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  /** In the trash: hidden everywhere, purged 30 days after this. */
  deletedAt: z.iso.datetime().nullable(),
  /** The entity's current revision. */
  live: z.boolean(),
  /** A short summary of what changed against the previous revision («AMRAP 12 → 15 min · se quitó Wall ball»). */
  summary: z.array(z.string()),
  /** Sessions done on it, and the members following it (programs and skills). */
  sessions: z.number().int(),
  members: z.number().int(),
});
export type RevisionListItem = z.infer<typeof revisionListItemSchema>;

export const revisionListSchema = z.object({
  kind: revisionKindSchema,
  /** The name to type to confirm a delete («Fuerza base v3» is `${name} v${number}`). */
  name: z.string(),
  revisions: z.array(revisionListItemSchema),
});
export type RevisionList = z.infer<typeof revisionListSchema>;

/** A revision with its snapshot, to render it as it was («Ver»). */
export const revisionDetailSchema = revisionListItemSchema.extend({
  kind: revisionKindSchema,
  snapshot: z.union([blockRevisionSnapshotSchema, workoutRevisionSnapshotSchema, programRevisionSnapshotSchema, skillRevisionSnapshotSchema]),
});
export type RevisionDetail = z.infer<typeof revisionDetailSchema>;

/**
 * What moving the members of a revision to the live one would do («9 siguen
 * en el mismo día · 2 avanzan · 1 termina»). For a skill only `total` and
 * `same` matter (levels unlocked are kept).
 */
export const movePreviewSchema = z.object({
  total: z.number().int(),
  /** Their next day (or level) still exists: they continue there. */
  same: z.number().int(),
  /** Their next day was removed: they continue at the next day that exists. */
  advance: z.number().int(),
  /** Nothing is left for them: the program ends as completed. */
  finish: z.number().int(),
});
export type MovePreview = z.infer<typeof movePreviewSchema>;

export const moveResultSchema = z.object({ moved: z.number().int() });
export type MoveResult = z.infer<typeof moveResultSchema>;

/** Deleting a revision with members on it: move them to the live revision first, or end their program. */
export const deleteRevisionSchema = z.object({
  /** The revision's name, typed to confirm («Fuerza base v3»). */
  confirm: z.string(),
  members: z.enum(['move', 'end']).default('end'),
});
export type DeleteRevisionInput = z.infer<typeof deleteRevisionSchema>;


