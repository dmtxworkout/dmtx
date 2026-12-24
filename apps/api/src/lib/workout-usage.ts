import { and, eq, inArray, isNull } from 'drizzle-orm';
import { programDays, programs, skillLevels, skills, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import type { WorkoutUsage } from '@dmtx/schemas';

/**
 * Where rutinas are used: the programs whose days link each one (with the
 * days, counted from 1 across the program) and the skills whose levels are it.
 * `exceptProgramId` / `exceptSkillId` leave one out (the one being edited). Deleted
 * programs and skills do not count.
 */
export async function workoutUsage(db: Database, workoutIds: string[], exceptProgramId?: string, exceptSkillId?: string): Promise<Map<string, WorkoutUsage>> {
  const out = new Map<string, WorkoutUsage>(workoutIds.map((id) => [id, { programs: [], skills: [] }]));
  if (!workoutIds.length) return out;
  const [days, levels] = await Promise.all([
    db
      .select({ workoutId: programDays.workoutId, position: programDays.position, programId: programs.id, programName: programs.name })
      .from(programDays)
      .innerJoin(programs, eq(programs.id, programDays.programId))
      .where(and(inArray(programDays.workoutId, workoutIds), isNull(programs.deletedAt)))
      .orderBy(programDays.position),
    db
      .select({ workoutId: skillLevels.workoutId, skillId: skills.id, skillName: skills.name })
      .from(skillLevels)
      .innerJoin(skills, eq(skills.id, skillLevels.skillId))
      .where(and(inArray(skillLevels.workoutId, workoutIds), isNull(skills.deletedAt))),
  ]);
  for (const d of days) {
    if (!d.workoutId || d.programId === exceptProgramId) continue;
    const u = out.get(d.workoutId)!;
    const p = u.programs.find((x) => x.id === d.programId);
    if (p) p.days.push(d.position + 1);
    else u.programs.push({ id: d.programId, name: d.programName, days: [d.position + 1] });
  }
  for (const l of levels) {
    if (l.skillId === exceptSkillId) continue;
    const u = out.get(l.workoutId)!;
    if (!u.skills.some((s) => s.id === l.skillId)) u.skills.push({ id: l.skillId, name: l.skillName });
  }
  return out;
}

/**
 * Retire the rutinas written in a program that no day links any more — of
 * this program or any other live program — unless they are listed in the
 * app's catalog (then they stand on their own). Deleting a program retires
 * what only it linked; its days stay with it.
 */
export async function retireOrphanedProgramWorkouts(db: Database, programId: string) {
  const written = await db
    .select({ id: workouts.id })
    .from(workouts)
    .where(and(eq(workouts.ownerProgramId, programId), eq(workouts.listed, false), isNull(workouts.deletedAt)));
  if (!written.length) return;
  const ids = written.map((w) => w.id);
  const linked = await db
    .selectDistinct({ id: programDays.workoutId })
    .from(programDays)
    .innerJoin(programs, eq(programs.id, programDays.programId))
    .where(and(inArray(programDays.workoutId, ids), isNull(programs.deletedAt)));
  const inSkills = await db.selectDistinct({ id: skillLevels.workoutId }).from(skillLevels).where(inArray(skillLevels.workoutId, ids));
  const keep = new Set([...linked.map((l) => l.id), ...inSkills.map((l) => l.id)].filter((x): x is string => !!x));
  const gone = ids.filter((id) => !keep.has(id));
  if (!gone.length) return;
  await db.update(workouts).set({ deletedAt: new Date() }).where(inArray(workouts.id, gone));
}

/** The same for the rutinas written in a skill that no level (of a live skill) nor program day links any more. */
export async function retireOrphanedSkillWorkouts(db: Database, skillId: string) {
  const written = await db
    .select({ id: workouts.id })
    .from(workouts)
    .where(and(eq(workouts.ownerSkillId, skillId), eq(workouts.listed, false), isNull(workouts.deletedAt)));
  if (!written.length) return;
  const ids = written.map((w) => w.id);
  const usage = await workoutUsage(db, ids);
  const gone = ids.filter((id) => !usage.get(id)!.programs.length && !usage.get(id)!.skills.length);
  if (gone.length) await db.update(workouts).set({ deletedAt: new Date() }).where(inArray(workouts.id, gone));
}
