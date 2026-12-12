import { z } from 'zod';
import { blockSectionSchema } from '../enums';
import { uuidSchema, updateSchemaOf } from '../common';
import { blockContentInputSchema, blockContentSchema, revisionRefSchema } from './workout';

/**
 * A saved block («Bloque guardado»): a block shared by many rutinas through a
 * link (`workout_blocks.saved_block_id`). Edited once, every rutina sees it;
 * «Desvincular» copies it into the rutina's own block.
 */
export const createSavedBlockSchema = blockContentInputSchema.extend({
  name: z.string().trim().min(1).max(200),
  section: blockSectionSchema.default('main'),
});
export type CreateSavedBlockInput = z.infer<typeof createSavedBlockSchema>;

export const updateSavedBlockSchema = updateSchemaOf(createSavedBlockSchema);
export type UpdateSavedBlockInput = z.infer<typeof updateSavedBlockSchema>;

/** Where a saved block is used: the rutinas that link it (and, through them, the published programs). */
export const savedBlockUsageSchema = z.object({
  workouts: z.array(z.object({ id: uuidSchema, name: z.string(), blockName: z.string().nullable() })),
  programs: z.array(z.object({ id: uuidSchema, name: z.string() })),
});
export type SavedBlockUsage = z.infer<typeof savedBlockUsageSchema>;

export const savedBlockSchema = blockContentSchema.extend({
  id: uuidSchema,
  name: z.string(),
  section: blockSectionSchema,
  /** What it works and needs, derived from its exercises. */
  muscleIds: z.array(uuidSchema),
  equipmentIds: z.array(uuidSchema),
  usedIn: savedBlockUsageSchema,
  currentRevision: revisionRefSchema.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type SavedBlock = z.infer<typeof savedBlockSchema>;

export const savedBlockListItemSchema = savedBlockSchema.omit({ groups: true });
export type SavedBlockListItem = z.infer<typeof savedBlockListItemSchema>;
