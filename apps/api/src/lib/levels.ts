import { and, eq, inArray, isNull } from 'drizzle-orm';
import { savedBlocks, skillLevels, skills, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import type { SkillGoal, WorkoutVariantInput } from '@dmtx/schemas';
import { blocksOfWorkouts, serializeWorkoutBlocks } from './blocks';

/*
 * A skill's LEVELS and their rutinas. A level's rutina is its own (written in
 * the skill: `workouts.owner_skill_id`, hidden from the catalog) or any rutina
 * of the portal, linked — then it is one rutina wherever it is used, like a
 * program's day.
 */

/** A level's unlock goals: the goals of every block of its rutina (its own, or its saved block's), each with its block — and its variant, when the rutina has several (passing one of them is enough). */
export async function levelGoals(db: Database, workoutId: string): Promise<SkillGoal[]> {
  const blocks = (await blocksOfWorkouts(db, [workoutId])).get(workoutId) ?? [];
  const variantOf = new Map(blocks.map((b) => [b.id, b.variantId]));
  const several = new Set(variantOf.values()).size > 1;
  const full = await serializeWorkoutBlocks(db, blocks);
  return full.flatMap((b) => b.goals.map((g) => ({ ...g, workoutBlockId: b.id, ...(several ? { workoutVariantId: variantOf.get(b.id) } : {}) })));
}

/** A rutina's blocks were written: the levels that are it (of any skill) take its goals as they are now. */
export async function refreshLevelGoals(db: Database, workoutId: string) {
  const levels = await db.select({ id: skillLevels.id }).from(skillLevels).where(eq(skillLevels.workoutId, workoutId));
  if (levels.length) await db.update(skillLevels).set({ unlockGoals: await levelGoals(db, workoutId) }).where(eq(skillLevels.workoutId, workoutId));
}

/** Whether each of these rutinas, as sent, has a goal in some block (its own, or its saved block's). */
export async function haveGoals(db: Database, rutinas: WorkoutVariantInput[][]): Promise<boolean[]> {
  const savedIds = [...new Set(rutinas.flat().flatMap((v) => v.blocks.map((b) => b.savedBlockId)).filter((x): x is string => !!x))];
  const saved = savedIds.length ? await db.select({ id: savedBlocks.id, goals: savedBlocks.goals }).from(savedBlocks).where(inArray(savedBlocks.id, savedIds)) : [];
  const withGoals = new Set(saved.filter((s) => s.goals?.length).map((s) => s.id));
  return rutinas.map((variants) => variants.some((v) => v.blocks.some((b) => (b.savedBlockId ? withGoals.has(b.savedBlockId) : b.goals.length > 0))));
}

/**
 * A rutina edited outside a published skill (in Rutinas, a program, another
 * skill) that is one of its levels must keep a goal: without one nobody could
 * pass that level. The last level's are optional.
 */
export async function goallessLevelMessage(db: Database, edits: { id?: string; variants: WorkoutVariantInput[] }[], exceptSkillId?: string): Promise<string | null> {
  const sent = edits.filter((e): e is { id: string; variants: WorkoutVariantInput[] } => !!e.id);
  if (!sent.length) return null;
  const linking = await db
    .select({ skillId: skills.id, skillName: skills.name, workoutId: skillLevels.workoutId, workoutName: workouts.name, position: skillLevels.position, goals: skillLevels.unlockGoals })
    .from(skillLevels)
    .innerJoin(skills, eq(skills.id, skillLevels.skillId))
    .innerJoin(workouts, eq(workouts.id, skillLevels.workoutId))
    .where(and(inArray(skillLevels.workoutId, sent.map((e) => e.id)), eq(skills.status, 'published'), isNull(skills.deletedAt)));
  const levels = linking.filter((l) => l.skillId !== exceptSkillId && l.goals.length);
  if (!levels.length) return null;
  const all = await db.select({ skillId: skillLevels.skillId, position: skillLevels.position }).from(skillLevels).where(inArray(skillLevels.skillId, levels.map((l) => l.skillId)));
  const has = await haveGoals(db, sent.map((e) => e.variants));
  const bad = levels.find((l) => !has[sent.findIndex((e) => e.id === l.workoutId)] && all.some((x) => x.skillId === l.skillId && x.position > l.position));
  return bad ? `No se puede guardar: «${bad.workoutName}» es el nivel ${bad.position + 1} del skill «${bad.skillName}» y se quedaría sin objetivo para pasar al siguiente.` : null;
}
