import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import type { DraftKind, DraftPayload, ProgramDraft, ProgramWorkout, ProgramWorkoutInput, RutinaConflict, SkillDraftInput } from '@dmtx/schemas';
import { blocksOfWorkouts } from './blocks';
import { loadWorkouts } from '../routes/workouts';

/*
 * The rutinas a program or a skill holds, as its builder sends them: written
 * whole only when they were edited there, else just linked by id. What is
 * inside a rutina is live, so a version in progress that doesn't touch it can
 * never bring back old content; one that does carries the `contentVersion` it
 * started from, and is refused if the rutina changed since.
 */

type WorkoutRow = typeof workouts.$inferSelect;
/** The program or the skill holding them (neither yet for one being created). */
export type Holder = { programId?: string; skillId?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID.test(s);

/** The rutinas these ids can still link: the live ones, and the ones written here that were retired when another version stopped using them (linking one brings it back). */
export async function linkableRows(db: Database, ids: string[], holder: Holder): Promise<WorkoutRow[]> {
  const wanted = [...new Set(ids)].filter(isUuid);
  if (!wanted.length) return [];
  const own = holder.programId ? eq(workouts.ownerProgramId, holder.programId) : holder.skillId ? eq(workouts.ownerSkillId, holder.skillId) : undefined;
  return db
    .select()
    .from(workouts)
    .where(and(inArray(workouts.id, wanted), own ? or(isNull(workouts.deletedAt), and(own, eq(workouts.listed, false))) : isNull(workouts.deletedAt)));
}

/** Rutinas as they are now, shaped as inputs: what the publish checks look at for the ones only linked. */
export async function asInputs(db: Database, rows: WorkoutRow[]): Promise<ProgramWorkoutInput[]> {
  const blocks = await blocksOfWorkouts(db, rows.map((r) => r.id));
  return rows.map((r) => ({
    key: r.id,
    id: r.id,
    name: r.name,
    variants: [{ variantIds: [], blocks: (blocks.get(r.id) ?? []).map((b) => ({ id: b.id, section: b.section, name: b.name, savedBlockId: b.savedBlockId, sourceText: b.sourceText, videoAssetId: b.videoAssetId, groups: [], goals: b.goals ?? [] })) }],
  }));
}

/** The rutinas sent with edits that are no longer the ones those edits started from. */
export async function changedMeanwhile(db: Database, sent: ProgramWorkoutInput[], holder: Holder): Promise<RutinaConflict[]> {
  const based = new Map(sent.flatMap((w) => (w.id && w.baseVersion ? [[w.id, w.baseVersion] as const] : [])));
  if (!based.size) return [];
  const now = await loadWorkouts(db, await linkableRows(db, [...based.keys()], holder));
  return now.filter((w) => w.contentVersion !== based.get(w.id)).map((w) => ({ id: w.id, name: w.name, version: w.contentVersion }));
}

export const conflictMessage = (conflicts: RutinaConflict[]) =>
  conflicts.length === 1 ? `«${conflicts[0]!.name}» cambió en otra parte mientras la editabas aquí.` : `Estas rutinas cambiaron en otra parte mientras las editabas aquí: ${conflicts.map((c) => `«${c.name}»`).join(', ')}.`;

/** The rutinas a version in progress links or edits, whole, as they are today (a rutina's own version holds none). */
export async function rutinasOfDraft(db: Database, kind: DraftKind, ownerId: string, payload: DraftPayload): Promise<ProgramWorkout[]> {
  if (kind === 'workout') return [];
  const holder: Holder = kind === 'program' ? { programId: ownerId } : { skillId: ownerId };
  const ids =
    kind === 'program'
      ? [...(payload as ProgramDraft).days.map((d) => d.workoutKey), ...(payload as ProgramDraft).workouts.map((w) => w.id)]
      : (payload as SkillDraftInput).levels.map((l) => l.workout?.id ?? l.workoutId);
  const rows = await linkableRows(db, ids.filter((x): x is string => !!x), holder);
  const full = await loadWorkouts(db, rows, holder.programId, holder.skillId);
  const own = new Set(rows.filter((r) => (holder.programId ? r.ownerProgramId === ownerId : r.ownerSkillId === ownerId)).map((r) => r.id));
  return full.map((w) => ({ ...w, createdHere: own.has(w.id) }));
}
