import { z } from 'zod';
import { uuidSchema } from '../common';
import { bodyPartSchema, muscleZoneSchema } from '../enums';

/**
 * Muscles and equipment: the tags an exercise carries so the app can search
 * "brazos" or "sin equipo" and show what a rutina works. Each muscle belongs
 * to a body zone (Brazos → Bíceps, Tríceps…): the app browses by zone, and
 * narrows to a muscle.
 */
export const muscleSchema = z.object({
  id: uuidSchema,
  slug: z.string(),
  name: z.string(),
  /** Follows from `bodyPart`; null only while a muscle has none. */
  zone: muscleZoneSchema.nullable(),
  aliases: z.array(z.string()),
  /** What lights up on the drawn body when something works this muscle. */
  bodyPart: bodyPartSchema.nullable(),
  position: z.number().int(),
  exerciseCount: z.number().int(),
});
export type Muscle = z.infer<typeof muscleSchema>;

export const equipmentSchema = z.object({
  id: uuidSchema,
  slug: z.string(),
  name: z.string(),
  position: z.number().int(),
  exerciseCount: z.number().int(),
});
export type Equipment = z.infer<typeof equipmentSchema>;

/**
 * A VARIANT: how or where a rutina is done («Gym», «Casa», «Hotel»…), a tag
 * an admin creates and a rutina carries (several at once). The catalog filters
 * by it; a program day with several rutinas labels each by its variants so the
 * member picks the one for where they are.
 */
export const variantSchema = z.object({
  id: uuidSchema,
  slug: z.string(),
  name: z.string(),
  position: z.number().int(),
  /** Live rutinas tagged with it. */
  workoutCount: z.number().int(),
});
export type Variant = z.infer<typeof variantSchema>;
/** A variant as other things name it. */
export const variantRefSchema = variantSchema.pick({ id: true, slug: true, name: true });
export type VariantRef = z.infer<typeof variantRefSchema>;

export const taxonomySchema = z.object({
  muscles: z.array(muscleSchema),
  equipment: z.array(equipmentSchema),
  variants: z.array(variantSchema),
});
export type Taxonomy = z.infer<typeof taxonomySchema>;

const muscleAliasesSchema = z.array(z.string().trim().min(1).max(100)).max(30);

export const createMuscleSchema = z.object({
  name: z.string().min(1).max(100),
  aliases: muscleAliasesSchema.optional(),
  bodyPart: bodyPartSchema.nullish(),
});
export type CreateMuscleInput = z.infer<typeof createMuscleSchema>;
export const updateMuscleSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  aliases: muscleAliasesSchema.optional(),
  bodyPart: bodyPartSchema.nullish(),
  position: z.number().int().optional(),
});
export type UpdateMuscleInput = z.infer<typeof updateMuscleSchema>;

export const createEquipmentSchema = z.object({ name: z.string().min(1).max(100) });
export type CreateEquipmentInput = z.infer<typeof createEquipmentSchema>;
export const updateEquipmentSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  position: z.number().int().optional(),
});
export type UpdateEquipmentInput = z.infer<typeof updateEquipmentSchema>;

export const createVariantSchema = z.object({ name: z.string().min(1).max(100) });
export type CreateVariantInput = z.infer<typeof createVariantSchema>;
export const updateVariantSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  position: z.number().int().optional(),
});
export type UpdateVariantInput = z.infer<typeof updateVariantSchema>;
