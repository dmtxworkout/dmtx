import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { blockGroups, blockItems, exerciseEquipment, exerciseMuscles, muscles, savedBlocks, workoutBlocks, workoutMuscles, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { deriveEquipment, deriveMuscles, isFullBody } from '@dmtx/core';
import type { MuscleZone } from '@dmtx/schemas';
import { writeTogether, type Write } from './trips';

/** The exercises of the main blocks of these rutinas: their own blocks' lines and their linked saved blocks' lines. */
async function mainExercises(db: Database, workoutIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>(workoutIds.map((id) => [id, []]));
  if (!workoutIds.length) return out;
  const blocks = await db
    .select({ id: workoutBlocks.id, workoutId: workoutBlocks.workoutId, savedBlockId: workoutBlocks.savedBlockId })
    .from(workoutBlocks)
    .where(and(inArray(workoutBlocks.workoutId, workoutIds), eq(workoutBlocks.section, 'main'), isNull(workoutBlocks.deletedAt)));
  const ownIds = blocks.filter((b) => !b.savedBlockId).map((b) => b.id);
  const savedIds = [...new Set(blocks.map((b) => b.savedBlockId).filter((x): x is string => !!x))];
  if (!ownIds.length && !savedIds.length) return out;
  const rows = await db
    .select({ workoutBlockId: blockGroups.workoutBlockId, savedBlockId: blockGroups.savedBlockId, exerciseId: blockItems.exerciseId })
    .from(blockItems)
    .innerJoin(blockGroups, eq(blockGroups.id, blockItems.groupId))
    .where(
      and(
        eq(blockItems.kind, 'exercise'),
        or(ownIds.length ? inArray(blockGroups.workoutBlockId, ownIds) : undefined, savedIds.length ? inArray(blockGroups.savedBlockId, savedIds) : undefined),
      ),
    );
  for (const b of blocks) {
    const mine = rows.filter((r) => (b.savedBlockId ? r.savedBlockId === b.savedBlockId : r.workoutBlockId === b.id));
    out.get(b.workoutId)!.push(...mine.map((r) => r.exerciseId).filter((x): x is string => !!x));
  }
  return out;
}

/**
 * Re-derive what these rutinas work and store it (`workout_muscles` and
 * `workouts.full_body`): from the exercises of their main blocks (their own and
 * their linked saved blocks'), plus the muscles added by hand. `extra` replaces
 * a single rutina's hand-picked muscles; without it they are kept. Called on
 * every save of a rutina, when a saved block of section main is published, and
 * when an exercise's muscles or a muscle's zone change.
 */
export async function syncWorkoutMuscles(db: Database, workoutIds: string[], extra?: string[]) {
  if (!workoutIds.length) return;
  const [exercisesOf, manual] = await Promise.all([
    mainExercises(db, workoutIds),
    extra
      ? Promise.resolve([])
      : db
          .select({ workoutId: workoutMuscles.workoutId, muscleId: workoutMuscles.muscleId })
          .from(workoutMuscles)
          .where(and(inArray(workoutMuscles.workoutId, workoutIds), eq(workoutMuscles.manual, true))),
  ]);
  const exerciseIds = [...new Set([...exercisesOf.values()].flat())];
  const [em, zones] = await Promise.all([
    exerciseIds.length ? db.select().from(exerciseMuscles).where(inArray(exerciseMuscles.exerciseId, exerciseIds)) : Promise.resolve([]),
    db.select({ id: muscles.id, zone: muscles.zone }).from(muscles),
  ]);
  const musclesOf = new Map<string, string[]>();
  for (const r of em) musclesOf.set(r.exerciseId, [...(musclesOf.get(r.exerciseId) ?? []), r.muscleId]);
  const zoneOf = new Map<string, MuscleZone | null>(zones.map((z) => [z.id, z.zone]));
  const known = (id: string) => zoneOf.has(id);

  const writes: Write[] = [];
  for (const workoutId of workoutIds) {
    const ids = exercisesOf.get(workoutId) ?? [];
    const hand = (extra ?? manual.filter((m) => m.workoutId === workoutId).map((m) => m.muscleId)).filter(known);
    const derived = deriveMuscles(ids, (id) => musclesOf.get(id) ?? [], [...new Set(hand)]);
    writes.push(db.delete(workoutMuscles).where(eq(workoutMuscles.workoutId, workoutId)));
    if (derived.length) writes.push(db.insert(workoutMuscles).values(derived.map((m) => ({ workoutId, ...m }))));
    writes.push(
      db
        .update(workouts)
        .set({ fullBody: isFullBody(derived, (id) => zoneOf.get(id) ?? null) })
        .where(eq(workouts.id, workoutId)),
    );
  }
  await writeTogether(db, writes);
}

/** Store what a saved block works and needs (`muscle_ids`, `equipment_ids`), from its exercises. */
export async function syncSavedBlockTags(db: Database, savedBlockId: string) {
  const rows = await db
    .select({ exerciseId: blockItems.exerciseId })
    .from(blockItems)
    .innerJoin(blockGroups, eq(blockGroups.id, blockItems.groupId))
    .where(and(eq(blockGroups.savedBlockId, savedBlockId), eq(blockItems.kind, 'exercise')));
  const exerciseIds = rows.map((r) => r.exerciseId).filter((x): x is string => !!x);
  const unique = [...new Set(exerciseIds)];
  const [em, ee] = unique.length
    ? await Promise.all([
        db.select().from(exerciseMuscles).where(inArray(exerciseMuscles.exerciseId, unique)),
        db.select().from(exerciseEquipment).where(inArray(exerciseEquipment.exerciseId, unique)),
      ])
    : [[], []];
  const musclesOf = new Map<string, string[]>();
  for (const r of em) musclesOf.set(r.exerciseId, [...(musclesOf.get(r.exerciseId) ?? []), r.muscleId]);
  const equipmentOf = new Map<string, string[]>();
  for (const r of ee) equipmentOf.set(r.exerciseId, [...(equipmentOf.get(r.exerciseId) ?? []), r.equipmentId]);
  await db
    .update(savedBlocks)
    .set({
      muscleIds: deriveMuscles(exerciseIds, (id) => musclesOf.get(id) ?? []).map((m) => m.muscleId),
      equipmentIds: deriveEquipment(exerciseIds, (id) => equipmentOf.get(id) ?? []),
    })
    .where(eq(savedBlocks.id, savedBlockId));
}

/** The rutinas that use any of these exercises (in their own blocks or through a saved block). */
export async function workoutsUsing(db: Database, exerciseIds: string[]): Promise<string[]> {
  if (!exerciseIds.length) return [];
  const rows = await db
    .select({ workoutBlockId: blockGroups.workoutBlockId, savedBlockId: blockGroups.savedBlockId })
    .from(blockItems)
    .innerJoin(blockGroups, eq(blockGroups.id, blockItems.groupId))
    .where(inArray(blockItems.exerciseId, exerciseIds));
  const ownBlockIds = [...new Set(rows.map((r) => r.workoutBlockId).filter((x): x is string => !!x))];
  const savedIds = [...new Set(rows.map((r) => r.savedBlockId).filter((x): x is string => !!x))];
  if (!ownBlockIds.length && !savedIds.length) return [];
  const blocks = await db
    .selectDistinct({ id: workoutBlocks.workoutId })
    .from(workoutBlocks)
    .where(
      and(
        isNull(workoutBlocks.deletedAt),
        or(ownBlockIds.length ? inArray(workoutBlocks.id, ownBlockIds) : undefined, savedIds.length ? inArray(workoutBlocks.savedBlockId, savedIds) : undefined),
      ),
    );
  return blocks.map((b) => b.id);
}

/** The rutinas that work a muscle (its zone changing can change their «Cuerpo completo»). */
export async function workoutsWorking(db: Database, muscleId: string): Promise<string[]> {
  const rows = await db.select({ id: workoutMuscles.workoutId }).from(workoutMuscles).where(eq(workoutMuscles.muscleId, muscleId));
  return rows.map((r) => r.id);
}

/** The muscles of these rutinas for the admin, by rutina. */
export async function musclesOfWorkouts(db: Database, workoutIds: string[]) {
  const rows = workoutIds.length
    ? await db
        .select({ workoutId: workoutMuscles.workoutId, muscleId: workoutMuscles.muscleId, role: workoutMuscles.role, manual: workoutMuscles.manual })
        .from(workoutMuscles)
        .where(inArray(workoutMuscles.workoutId, workoutIds))
    : [];
  return new Map(workoutIds.map((id) => [id, rows.filter((r) => r.workoutId === id).map(({ workoutId: _w, ...m }) => m)]));
}
