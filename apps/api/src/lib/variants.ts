import { asc, eq, inArray } from 'drizzle-orm';
import { variants, workoutVariants } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import type { VariantRef } from '@dmtx/schemas';

/** The variants of each rutina («Gym», «Casa»…), in the taxonomy's order. */
export async function variantsOfWorkouts(db: Database, workoutIds: string[]): Promise<Map<string, VariantRef[]>> {
  const out = new Map<string, VariantRef[]>(workoutIds.map((id) => [id, []]));
  if (!workoutIds.length) return out;
  const rows = await db
    .select({ workoutId: workoutVariants.workoutId, id: variants.id, slug: variants.slug, name: variants.name })
    .from(workoutVariants)
    .innerJoin(variants, eq(variants.id, workoutVariants.variantId))
    .where(inArray(workoutVariants.workoutId, workoutIds))
    .orderBy(asc(variants.position), asc(variants.name));
  for (const r of rows) out.get(r.workoutId)?.push({ id: r.id, slug: r.slug, name: r.name });
  return out;
}

/** Set a rutina's variants to exactly these (unknown ids are ignored). */
export async function syncWorkoutVariants(db: Database, workoutId: string, variantIds: string[]) {
  const wanted = [...new Set(variantIds)];
  const known = wanted.length ? new Set((await db.select({ id: variants.id }).from(variants).where(inArray(variants.id, wanted))).map((r) => r.id)) : new Set<string>();
  await db.delete(workoutVariants).where(eq(workoutVariants.workoutId, workoutId));
  const rows = wanted.filter((id) => known.has(id)).map((variantId) => ({ workoutId, variantId }));
  if (rows.length) await db.insert(workoutVariants).values(rows);
}
