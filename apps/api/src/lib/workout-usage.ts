import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { programDays, programEnrollments, programRevisions, programs, skillLevels, skillProgress, skillRevisions, skills, workouts } from '@dmtx/db';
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

/** The rutinas of the versions someone is still following: a day or a level gone from the live one goes on for them. */
async function followedRutinas(db: Database, kind: 'program' | 'skill', ownerId: string): Promise<Set<string | null>> {
  if (kind === 'program') {
    const rows = await db
      .select({ snapshot: programRevisions.snapshot })
      .from(programRevisions)
      .where(and(eq(programRevisions.programId, ownerId), isNull(programRevisions.deletedAt), sql`exists (select 1 from ${programEnrollments} e where e.program_revision_id = ${programRevisions.id} and e.ended_at is null)`));
    return new Set(rows.flatMap((r) => r.snapshot.days.map((d) => d.workoutId)));
  }
  const rows = await db
    .select({ snapshot: skillRevisions.snapshot })
    .from(skillRevisions)
    .where(and(eq(skillRevisions.skillId, ownerId), isNull(skillRevisions.deletedAt), sql`exists (select 1 from ${skillProgress} sp where sp.skill_revision_id = ${skillRevisions.id})`));
  return new Set(rows.flatMap((r) => r.snapshot.levels.map((l) => l.workoutId)));
}

/** The programs and skills («del programa «X»») with a version someone is still following that has this rutina. */
export async function followedWith(db: Database, workoutId: string): Promise<string[]> {
  const [ps, ss] = await Promise.all([
    db
      .selectDistinct({ name: programs.name })
      .from(programRevisions)
      .innerJoin(programs, eq(programs.id, programRevisions.programId))
      .innerJoin(programEnrollments, and(eq(programEnrollments.programRevisionId, programRevisions.id), isNull(programEnrollments.endedAt)))
      .where(and(isNull(programs.deletedAt), isNull(programRevisions.deletedAt), sql`${programRevisions.snapshot}->'days' @> jsonb_build_array(jsonb_build_object('workoutId', ${workoutId}::text))`)),
    db
      .selectDistinct({ name: skills.name })
      .from(skillRevisions)
      .innerJoin(skills, eq(skills.id, skillRevisions.skillId))
      .innerJoin(skillProgress, eq(skillProgress.skillRevisionId, skillRevisions.id))
      .where(and(isNull(skills.deletedAt), isNull(skillRevisions.deletedAt), sql`${skillRevisions.snapshot}->'levels' @> jsonb_build_array(jsonb_build_object('workoutId', ${workoutId}::text))`)),
  ]);
  return [...ps.map((p) => `del programa «${p.name}»`), ...ss.map((s) => `del skill «${s.name}»`)];
}

/**
 * Retire the rutinas written in a program that no day links any more — of
 * this program or any other live program, or of a version of this one someone
 * is still following — unless they are listed in the app's catalog (then they
 * stand on their own). Run it once the members are where they will be. Deleting a program retires
 * what only it linked; its days stay with it.
 */
export async function retireOrphanedProgramWorkouts(db: Database, programId: string, { deleted = false } = {}) {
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
  const [inSkills, followed] = await Promise.all([db.selectDistinct({ id: skillLevels.workoutId }).from(skillLevels).where(inArray(skillLevels.workoutId, ids)), deleted ? new Set<string>() : followedRutinas(db, 'program', programId)]);
  const keep = new Set([...linked.map((l) => l.id), ...inSkills.map((l) => l.id), ...followed].filter((x): x is string => !!x));
  const gone = ids.filter((id) => !keep.has(id));
  if (!gone.length) return;
  await db.update(workouts).set({ deletedAt: new Date() }).where(inArray(workouts.id, gone));
}

/** The same for the rutinas written in a skill that no level (of a live skill, or of a version of this one someone is on) nor program day links any more. */
export async function retireOrphanedSkillWorkouts(db: Database, skillId: string, { deleted = false } = {}) {
  const written = await db
    .select({ id: workouts.id })
    .from(workouts)
    .where(and(eq(workouts.ownerSkillId, skillId), eq(workouts.listed, false), isNull(workouts.deletedAt)));
  if (!written.length) return;
  const ids = written.map((w) => w.id);
  const [usage, followed] = await Promise.all([workoutUsage(db, ids), deleted ? new Set<string>() : followedRutinas(db, 'skill', skillId)]);
  const gone = ids.filter((id) => !usage.get(id)!.programs.length && !usage.get(id)!.skills.length && !followed.has(id));
  if (gone.length) await db.update(workouts).set({ deletedAt: new Date() }).where(inArray(workouts.id, gone));
}
