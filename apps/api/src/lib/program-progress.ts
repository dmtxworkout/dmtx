import { and, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { programDays, savedBlocks, workoutBlocks, workoutLogs, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import type { ProgramRevisionSnapshot } from '@dmtx/schemas';
import { REPORT_TIME_ZONE } from './activity-rollup';
import { visibleLog } from './revisions';
import { variantRowsOf } from './variants';

// How far along a member is in a program, the same for the app and for the admin's page of a member.

type WorkoutRow = typeof workouts.$inferSelect;

/** A day as the app reads it: its place, and its rutina (null on a rest day or an empty one). */
export type DayRow = { day: { id: string; position: number; week: number; isRestDay: boolean }; workout: WorkoutRow | null };

/** Live rutinas by id, in the order asked. */
async function workoutsById(db: Database, ids: string[]): Promise<Map<string, WorkoutRow>> {
  const wanted = [...new Set(ids)];
  const rows = wanted.length ? await db.select().from(workouts).where(and(inArray(workouts.id, wanted), isNull(workouts.deletedAt))) : [];
  return new Map(rows.map((w) => [w.id, w]));
}

/** A program's days in order from the live tables, each with its rutina. */
export async function programDaysOf(db: Database, programId: string): Promise<DayRow[]> {
  const days = await db.select().from(programDays).where(eq(programDays.programId, programId)).orderBy(programDays.position);
  const by = await workoutsById(db, days.map((d) => d.workoutId).filter((x): x is string => !!x));
  return days.map((d) => ({ day: { id: d.id, position: d.position, week: d.week, isRestDay: d.isRestDay }, workout: (d.workoutId && by.get(d.workoutId)) || null }));
}

/** The days of a program revision as the member follows them, each with its rutina as it is today (a deleted one left out). */
export async function revisionDaysOf(db: Database, snapshot: ProgramRevisionSnapshot): Promise<DayRow[]> {
  const by = await workoutsById(db, snapshot.days.map((d) => d.workoutId).filter((x): x is string => !!x));
  return snapshot.days.map((d) => ({ day: { id: d.dayId, position: d.position, week: d.week, isRestDay: d.isRestDay }, workout: (d.workoutId && by.get(d.workoutId)) || null }));
}

/** A day's progress: done once every main block of one variant of its rutina was trained from it («2 de 3» meanwhile, of the variant the member is on). */
export interface DayProgress {
  done: boolean;
  blocks: number;
  blocksDone: number;
  /** The variant the member is doing it with (the one furthest along), when any was started. */
  variantId: string | null;
}

/** A block with something to do: exercises or a class, its own or its saved block's. Needs `savedBlocks` joined. */
export const blockHasContent = or(eq(workoutBlocks.isGuided, true), eq(workoutBlocks.hasVideo, true), eq(savedBlocks.isGuided, true), eq(savedBlocks.hasVideo, true));

/**
 * The live main blocks of each variant of these rutinas, by variant (the warm-up and the stretch are optional: they
 * don't count toward a day; nor does an empty one, which the app does not show and could never be done).
 */
async function mainBlockIds(db: Database, workoutIds: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (!workoutIds.length) return out;
  const rows = await db
    .select({ id: workoutBlocks.id, variantId: workoutBlocks.variantId })
    .from(workoutBlocks)
    .leftJoin(savedBlocks, eq(savedBlocks.id, workoutBlocks.savedBlockId))
    .where(and(inArray(workoutBlocks.workoutId, workoutIds), eq(workoutBlocks.section, 'main'), isNull(workoutBlocks.deletedAt), blockHasContent));
  for (const r of rows) out.set(r.variantId, (out.get(r.variantId) ?? new Set()).add(r.id));
  return out;
}

/**
 * Each day's progress for an enrollment: a day is done once every main block of
 * one variant of its rutina was logged from it since the start. A session left
 * half-way (saved without `completedAt`) keeps its marks but counts for nothing.
 */
export async function dayProgressOf(db: Database, userId: string, startDate: string, days: DayRow[]): Promise<Map<string, DayProgress>> {
  const workoutIds = days.flatMap((d) => (d.workout ? [d.workout.id] : []));
  const dayIds = days.map((d) => d.day.id);
  const logged = dayIds.length
    ? await db
        .selectDistinct({ programDayId: workoutLogs.programDayId, workoutBlockId: workoutLogs.workoutBlockId })
        .from(workoutLogs)
        .where(
          and(
            eq(workoutLogs.userId, userId),
            inArray(workoutLogs.programDayId, dayIds),
            isNotNull(workoutLogs.completedAt),
            sql`(coalesce(${workoutLogs.completedAt}, ${workoutLogs.createdAt}) at time zone ${REPORT_TIME_ZONE})::date >= ${startDate}::date`,
            visibleLog,
          ),
        )
    : [];
  const [mains, variants] = await Promise.all([mainBlockIds(db, workoutIds), variantRowsOf(db, workoutIds)]);
  const progress = new Map<string, DayProgress>();
  for (const d of days) {
    const mine = logged.filter((l) => l.programDayId === d.day.id);
    // A warm-up or stretch logged counts for nothing.
    // With several variants, the day stands by the one furthest along (the member may have started one and switched).
    let best: DayProgress = { done: false, blocks: 1, blocksDone: 0, variantId: null };
    const vs = d.workout ? (variants.get(d.workout.id) ?? []) : [];
    const candidates: ({ id: string } | null)[] = vs.length ? vs : [null];
    for (const v of candidates) {
      const main = v ? (mains.get(v.id) ?? new Set<string>()) : new Set<string>();
      const total = Math.max(1, main.size);
      const blocksDone = new Set(mine.map((l) => l.workoutBlockId).filter((id): id is string => !!id && (main.has(id) || main.size === 0))).size;
      const here: DayProgress = { done: blocksDone >= total, blocks: total, blocksDone: Math.min(total, blocksDone), variantId: blocksDone > 0 ? (v?.id ?? null) : null };
      if (v === candidates[0] || here.blocksDone / here.blocks > best.blocksDone / best.blocks) best = here;
    }
    progress.set(d.day.id, best);
  }
  return progress;
}
