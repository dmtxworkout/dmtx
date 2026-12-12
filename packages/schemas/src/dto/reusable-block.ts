import { z } from 'zod';
import { uuidSchema } from '../common';

/**
 * A reusable block ("bloque reutilizable"): a reusable piece of rutina text (one or
 * more lines in the rutina notation) the editor can insert by name. Stored as
 * text because the editor is text-first; the parser validates it on insert.
 */
export const createReusableBlockSchema = z.object({
  name: z.string().min(1).max(200),
  text: z.string().min(1).max(20000),
});
export type CreateReusableBlockInput = z.infer<typeof createReusableBlockSchema>;

export const updateReusableBlockSchema = createReusableBlockSchema.partial();
export type UpdateReusableBlockInput = z.infer<typeof updateReusableBlockSchema>;

export const reusableBlockSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  text: z.string(),
  /**
   * Where it is used (the list only): the rutinas and the skills (by a level) whose text still holds it as it is.
   * A fragment is pasted as a copy, so a copy edited since no longer counts.
   */
  usedIn: z
    .object({
      workouts: z.array(z.object({ id: uuidSchema, name: z.string() })),
      skills: z.array(z.object({ id: uuidSchema, name: z.string() })),
    })
    .optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ReusableBlock = z.infer<typeof reusableBlockSchema>;
