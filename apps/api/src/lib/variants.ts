import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { variants, workoutBlocks, workoutVariantTags, workoutVariants } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import type { VariantRef, WorkoutVariantInput } from '@dmtx/schemas';
import { syncWorkoutBlocks } from './blocks';

/*
 * A rutina's VARIANTS («Gym», «Casa»…): the rows that own its blocks. Every
 * rutina has at least one — one without tags when it is done anywhere. The tags
 * come from the `variants` taxonomy (`workoutVariantTags`).
 */

export type WorkoutVariantRow = typeof workoutVariants.$inferSelect;

/** The live variants of these rutinas, in order, by rutina. */
export async function variantRowsOf(db: Database, workoutIds: string[]): Promise<Map<string, WorkoutVariantRow[]>> {
  const out = new Map<string, WorkoutVariantRow[]>(workoutIds.map((id) => [id, []]));
  if (!workoutIds.length) return out;
  const rows = await db
    .select()
    .from(workoutVariants)
    .where(and(inArray(workoutVariants.workoutId, workoutIds), isNull(workoutVariants.deletedAt)))
    .orderBy(asc(workoutVariants.position), asc(workoutVariants.createdAt));
  for (const r of rows) out.get(r.workoutId)?.push(r);
  return out;
}

/** The tags of each variant («Gym», «Casa»…), in the taxonomy's order. */
export async function tagsOfVariants(db: Database, variantRowIds: string[]): Promise<Map<string, VariantRef[]>> {
  const out = new Map<string, VariantRef[]>(variantRowIds.map((id) => [id, []]));
  if (!variantRowIds.length) return out;
  const rows = await db
    .select({ variantRowId: workoutVariantTags.workoutVariantId, id: variants.id, slug: variants.slug, name: variants.name })
    .from(workoutVariantTags)
    .innerJoin(variants, eq(variants.id, workoutVariantTags.variantId))
    .where(inArray(workoutVariantTags.workoutVariantId, variantRowIds))
    .orderBy(asc(variants.position), asc(variants.name));
  for (const r of rows) out.get(r.variantRowId)?.push({ id: r.id, slug: r.slug, name: r.name });
  return out;
}

/** The tags of each rutina, over all its variants, each once, in the taxonomy's order: what a card says («Gym · Casa»). */
export async function tagsOfWorkouts(db: Database, workoutIds: string[]): Promise<Map<string, VariantRef[]>> {
  const out = new Map<string, VariantRef[]>(workoutIds.map((id) => [id, []]));
  if (!workoutIds.length) return out;
  const rows = await db
    .select({ workoutId: workoutVariants.workoutId, id: variants.id, slug: variants.slug, name: variants.name })
    .from(workoutVariantTags)
    .innerJoin(workoutVariants, and(eq(workoutVariants.id, workoutVariantTags.workoutVariantId), isNull(workoutVariants.deletedAt)))
    .innerJoin(variants, eq(variants.id, workoutVariantTags.variantId))
    .where(inArray(workoutVariants.workoutId, workoutIds))
    .orderBy(asc(variants.position), asc(variants.name));
  for (const r of rows) {
    const list = out.get(r.workoutId)!;
    if (!list.some((t) => t.id === r.id)) list.push({ id: r.id, slug: r.slug, name: r.name });
  }
  return out;
}

/** Set a variant's tags to exactly these (unknown ids are ignored). */
export async function syncVariantTags(db: Database, variantRowId: string, tagIds: string[]) {
  const wanted = [...new Set(tagIds)];
  const known = wanted.length ? new Set((await db.select({ id: variants.id }).from(variants).where(inArray(variants.id, wanted))).map((r) => r.id)) : new Set<string>();
  await db.delete(workoutVariantTags).where(eq(workoutVariantTags.workoutVariantId, variantRowId));
  const rows = wanted.filter((id) => known.has(id)).map((variantId) => ({ workoutVariantId: variantRowId, variantId }));
  if (rows.length) await db.insert(workoutVariantTags).values(rows);
}

/**
 * Write a rutina's variants as the admin sent them, in order: one with an id is
 * kept (its tags and blocks rewritten), new ones are created, the rest are
 * retired with their blocks (soft-deleted: the sessions done on them keep their
 * place). An empty list leaves one variant without tags. Returns the live rows.
 */
export async function syncWorkoutVariants(db: Database, workoutId: string, inputs: WorkoutVariantInput[]): Promise<WorkoutVariantRow[]> {
  const wanted = inputs.length ? inputs : [{ variantIds: [], blocks: [] }];
  const existing = (await variantRowsOf(db, [workoutId])).get(workoutId) ?? [];
  const byId = new Map(existing.map((v) => [v.id, v]));
  const keep = new Set(wanted.map((v) => v.id).filter((id): id is string => !!id && byId.has(id)));
  const gone = existing.filter((v) => !keep.has(v.id)).map((v) => v.id);
  if (gone.length) {
    const now = new Date();
    await db.update(workoutVariants).set({ deletedAt: now }).where(inArray(workoutVariants.id, gone));
    await db.update(workoutBlocks).set({ deletedAt: now }).where(and(inArray(workoutBlocks.variantId, gone), isNull(workoutBlocks.deletedAt)));
  }
  for (const [i, v] of wanted.entries()) {
    const current = v.id ? byId.get(v.id) : undefined;
    let id: string;
    if (current) {
      id = current.id;
      if (current.position !== i) await db.update(workoutVariants).set({ position: i, updatedAt: new Date() }).where(eq(workoutVariants.id, id));
    } else {
      const [row] = await db.insert(workoutVariants).values({ workoutId, position: i }).returning({ id: workoutVariants.id });
      if (!row) throw new Error('No se pudo crear la variante');
      id = row.id;
    }
    await syncVariantTags(db, id, v.variantIds);
    await syncWorkoutBlocks(db, workoutId, id, v.blocks);
  }
  return (await variantRowsOf(db, [workoutId])).get(workoutId) ?? [];
}

/** The first live variant of a rutina (the one a level's rutina has, the one a card describes). */
export async function firstVariantOf(db: Database, workoutId: string): Promise<WorkoutVariantRow | null> {
  return ((await variantRowsOf(db, [workoutId])).get(workoutId) ?? [])[0] ?? null;
}
