import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { variants, workoutVariants, workouts } from '@dmtx/db';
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

type Sibling = { id: string; name: string; variants: VariantRef[] };

/**
 * The other rutinas of each rutina's FAMILY (its variants: «Empuje A» for the
 * gym and for home share a family), live ones only, with their variants.
 */
export async function siblingsOf(db: Database, rows: { id: string; familyId: string | null }[]): Promise<Map<string, Sibling[]>> {
  const out = new Map<string, Sibling[]>(rows.map((r) => [r.id, []]));
  const families = [...new Set(rows.map((r) => r.familyId).filter((x): x is string => !!x))];
  if (!families.length) return out;
  const members = await db
    .select({ id: workouts.id, name: workouts.name, familyId: workouts.familyId })
    .from(workouts)
    .where(and(inArray(workouts.familyId, families), isNull(workouts.deletedAt)))
    .orderBy(asc(workouts.createdAt));
  const vars = await variantsOfWorkouts(db, members.map((m) => m.id));
  for (const r of rows) {
    if (!r.familyId) continue;
    out.set(r.id, members.filter((m) => m.familyId === r.familyId && m.id !== r.id).map((m) => ({ id: m.id, name: m.name, variants: vars.get(m.id) ?? [] })));
  }
  return out;
}

/**
 * Put these rutinas in one family: the family one of them already has, else a
 * new one. A rutina already in another family keeps it (families never merge
 * by accident). Returns the family id.
 */
export async function joinFamily(db: Database, workoutIds: string[]): Promise<string | null> {
  const ids = [...new Set(workoutIds)];
  if (ids.length < 2) return null;
  const rows = await db.select({ id: workouts.id, familyId: workouts.familyId }).from(workouts).where(inArray(workouts.id, ids));
  const familyId = rows.find((r) => r.familyId)?.familyId ?? crypto.randomUUID();
  const loose = rows.filter((r) => !r.familyId).map((r) => r.id);
  if (loose.length) await db.update(workouts).set({ familyId }).where(inArray(workouts.id, loose));
  return familyId;
}
