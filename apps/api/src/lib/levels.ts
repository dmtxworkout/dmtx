import { and, eq, inArray, isNull } from 'drizzle-orm';
import { savedBlocks, skillLevels, skills, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import type { SkillGoal, SkillRevisionSnapshot, WorkoutVariantInput } from '@dmtx/schemas';
import { blocksOfWorkouts } from './blocks';
import { writeTogether } from './trips';

/*
 * A skill's LEVELS and their rutinas. A level's rutina is its own (written in
 * the skill: `workouts.owner_skill_id`, hidden from the catalog) or any rutina
 * of the portal, linked — then it is one rutina wherever it is used, like a
 * program's day.
 */

/** The unlock goals of the levels that are these rutinas, by rutina: the goals of every block (its own, or its saved block's), each with its block — and its variant, when the rutina has several (passing one of them is enough). */
export async function goalsOfWorkouts(db: Database, workoutIds: string[]): Promise<Map<string, SkillGoal[]>> {
  const blocks = await blocksOfWorkouts(db, workoutIds);
  const savedIds = [...new Set([...blocks.values()].flat().map((b) => b.savedBlockId).filter((x): x is string => !!x))];
  const saved = new Map((savedIds.length ? await db.select({ id: savedBlocks.id, goals: savedBlocks.goals }).from(savedBlocks).where(inArray(savedBlocks.id, savedIds)) : []).map((s) => [s.id, s.goals ?? []]));
  return new Map(
    [...blocks].map(([workoutId, its]) => {
      const several = new Set(its.map((b) => b.variantId)).size > 1;
      return [workoutId, its.flatMap((b) => ((b.savedBlockId && saved.get(b.savedBlockId)) || (b.goals ?? [])).map((g) => ({ ...g, workoutBlockId: b.id, ...(several ? { workoutVariantId: b.variantId } : {}) })))];
    }),
  );
}

/** The unlock goals of a level that is this rutina (see `goalsOfWorkouts`). */
export async function levelGoals(db: Database, workoutId: string): Promise<SkillGoal[]> {
  return (await goalsOfWorkouts(db, [workoutId])).get(workoutId) ?? [];
}

/** The blocks of these rutinas were written (or a saved block they link): the levels that are them, of any skill, take their goals as they are now. */
export async function refreshLevelGoals(db: Database, workoutIds: string[]) {
  if (!workoutIds.length) return;
  const levels = await db.selectDistinct({ workoutId: skillLevels.workoutId }).from(skillLevels).where(inArray(skillLevels.workoutId, workoutIds));
  if (!levels.length) return;
  const goals = await goalsOfWorkouts(db, levels.map((l) => l.workoutId));
  await writeTogether(db, [...goals].map(([workoutId, unlockGoals]) => db.update(skillLevels).set({ unlockGoals }).where(eq(skillLevels.workoutId, workoutId))));
}

/**
 * A revision's levels with today's goals where they are edited outside the
 * skill: a linked rutina's (in Rutinas, a program) and a saved block's. What
 * the revision copied may ask for a mark, or a block, that is gone. The goals
 * of the blocks written in the skill stay as the revision has them, while the
 * block is still in the rutina (what is inside one is live for everybody).
 */
export async function withOutsideGoals(db: Database, skillId: string, levels: SkillRevisionSnapshot['levels']): Promise<SkillRevisionSnapshot['levels']> {
  if (!levels.length) return levels;
  const ids = levels.map((l) => l.workoutId);
  const [own, blocks] = await Promise.all([
    db.select({ id: workouts.id }).from(workouts).where(and(inArray(workouts.id, ids), eq(workouts.ownerSkillId, skillId), eq(workouts.listed, false))),
    blocksOfWorkouts(db, ids),
  ]);
  const ownIds = new Set(own.map((w) => w.id));
  return Promise.all(
    levels.map(async (l) => {
      const its = blocks.get(l.workoutId) ?? [];
      const saved = new Set(its.filter((b) => b.savedBlockId).map((b) => b.id));
      const there = new Set(its.map((b) => b.id));
      const outside = (g: SkillGoal) => !ownIds.has(l.workoutId) || saved.has(g.workoutBlockId ?? '');
      const gone = (g: SkillGoal) => !!g.workoutBlockId && !there.has(g.workoutBlockId);
      if (!l.unlockGoals.some((g) => outside(g) || gone(g))) return l;
      const now = await levelGoals(db, l.workoutId);
      // Of the saved blocks, only those that already counted in this revision.
      const counted = new Set(l.unlockGoals.map((g) => g.workoutBlockId));
      const goals = ownIds.has(l.workoutId) ? [...l.unlockGoals.filter((g) => !outside(g) && !gone(g)), ...now.filter((g) => outside(g) && counted.has(g.workoutBlockId))] : now;
      // Never without any: the level could not be passed.
      return { ...l, unlockGoals: goals.length ? goals : now.length ? now : l.unlockGoals };
    }),
  );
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
 * pass that level (or complete the skill, on the last one).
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
  const has = await haveGoals(db, sent.map((e) => e.variants));
  const bad = levels.find((l) => !has[sent.findIndex((e) => e.id === l.workoutId)]);
  return bad ? `No se puede guardar: «${bad.workoutName}» es el nivel ${bad.position + 1} del skill «${bad.skillName}» y se quedaría sin objetivo.` : null;
}

/**
 * The same for ONE block about to lose its goals (a saved block edited or put
 * back to an old version, a block put back): refused while it holds the only
 * ones of a published skill's level.
 */
export async function onlyGoalMessage(db: Database, workoutIds: string[], isIt: (b: { id: string; savedBlockId: string | null }) => boolean): Promise<string | null> {
  if (!workoutIds.length) return null;
  const linking = await db
    .select({ skillName: skills.name, workoutId: skillLevels.workoutId, position: skillLevels.position, goals: skillLevels.unlockGoals })
    .from(skillLevels)
    .innerJoin(skills, eq(skills.id, skillLevels.skillId))
    .where(and(inArray(skillLevels.workoutId, workoutIds), eq(skills.status, 'published'), isNull(skills.deletedAt)));
  const levels = linking.filter((l) => l.goals.length);
  if (!levels.length) return null;
  const blocks = await blocksOfWorkouts(db, levels.map((l) => l.workoutId));
  for (const l of levels) {
    const its = new Set((blocks.get(l.workoutId) ?? []).filter(isIt).map((b) => b.id));
    if ((await levelGoals(db, l.workoutId)).some((g) => !its.has(g.workoutBlockId ?? ''))) continue;
    return `Este bloque tiene el único objetivo del nivel ${l.position + 1} del skill «${l.skillName}», que se quedaría sin ninguno. Cámbialo por otro, o agrega primero un objetivo a otro bloque de ese nivel.`;
  }
  return null;
}
