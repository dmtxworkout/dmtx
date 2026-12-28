import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { blockRevisions, workoutRevisions, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import type { DraftKind, DraftPayload, ProgramDraft, ProgramRevisionSnapshot, ProgramWorkout, ProgramWorkoutInput, RevisionDetail, RutinaConflict, SkillDraftInput, SkillRevisionSnapshot, WorkoutBlockInput, WorkoutRevisionSnapshot } from '@dmtx/schemas';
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
    thumbnailAssetId: r.thumbnailAssetId,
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
  return heldNow(db, ids.filter((x): x is string => !!x), holder);
}

/** These rutinas as they are today, whole, each with whether it was written in the program or skill holding it. */
async function heldNow(db: Database, ids: string[], holder: Holder): Promise<ProgramWorkout[]> {
  const rows = await linkableRows(db, ids, holder);
  const full = await loadWorkouts(db, rows, holder.programId, holder.skillId);
  const own = new Set(rows.filter((r) => (holder.programId ? r.ownerProgramId === holder.programId : r.ownerSkillId === holder.skillId)).map((r) => r.id));
  return full.map((w) => ({ ...w, createdHere: own.has(w.id) }));
}

/**
 * What a published version opens with: its rutinas as they are today, and as it
 * had them (see `revisionDetailSchema`). Only what was written there and is
 * used nowhere else goes back in time: publishing a copy of the version writes
 * it, and that must not undo what others use.
 */
export async function rutinasOfRevision(db: Database, ownerId: string, detail: Pick<RevisionDetail, 'kind' | 'snapshot'>): Promise<Pick<RevisionDetail, 'rutinas' | 'asWas'>> {
  if (detail.kind === 'workout') return { rutinas: [], asWas: await asTheyWere(db, [{ id: ownerId, snapshot: detail.snapshot as WorkoutRevisionSnapshot }]) };
  if (detail.kind !== 'program' && detail.kind !== 'skill') return { rutinas: [], asWas: [] };
  const held = detail.kind === 'program' ? (detail.snapshot as ProgramRevisionSnapshot).days : (detail.snapshot as SkillRevisionSnapshot).levels;
  const rutinas = await heldNow(db, held.flatMap((h) => h.workoutId ?? []), detail.kind === 'program' ? { programId: ownerId } : { skillId: ownerId });
  const only = new Map(rutinas.filter((w) => w.createdHere && !w.listed && !w.usedIn.programs.length && !w.usedIn.skills.length).map((w) => [w.id, w]));
  const versionOf = new Map(held.flatMap((h) => (h.workoutId && h.workoutRevisionId && only.has(h.workoutId) ? [[h.workoutRevisionId, h.workoutId] as const] : [])));
  const revs = versionOf.size ? await db.select({ id: workoutRevisions.id, snapshot: workoutRevisions.snapshot }).from(workoutRevisions).where(inArray(workoutRevisions.id, [...versionOf.keys()])) : [];
  const past = await asTheyWere(db, revs.map((r) => ({ id: versionOf.get(r.id)!, snapshot: r.snapshot })));
  return { rutinas, asWas: past.map((w) => ({ ...w, baseVersion: only.get(w.id!)!.contentVersion })) };
}

/** Rutinas as these versions of them had them, shaped as inputs. A block whose version was deleted from its history has today's content; one that is also gone is left out. A linked saved block goes by its id: it is always today's. */
async function asTheyWere(db: Database, versions: { id: string; snapshot: WorkoutRevisionSnapshot }[]): Promise<ProgramWorkoutInput[]> {
  const kept = versions.flatMap((v) => v.snapshot.variants.flatMap((x) => x.blocks.flatMap((b) => b.blockRevisionId ?? [])));
  const [contents, today] = await Promise.all([
    kept.length ? db.select().from(blockRevisions).where(inArray(blockRevisions.id, kept)) : [],
    blocksOfWorkouts(db, versions.map((v) => v.id)),
  ]);
  const byId = new Map(contents.map((r) => [r.id, r]));
  const now = new Map([...today.values()].flat().map((b) => [b.id, b]));
  return versions.map(({ id, snapshot: s }) => ({
    key: id,
    id,
    name: s.name,
    description: s.description,
    difficulty: s.difficulty,
    thumbnailAssetId: s.thumbnailAssetId,
    posterAssetId: s.posterAssetId,
    thumbnailCrop: s.thumbnailCrop,
    posterCrop: s.posterCrop,
    variants: s.variants.map((v) => ({
      id: v.workoutVariantId,
      variantIds: v.variantIds,
      blocks: v.blocks.flatMap((b): WorkoutBlockInput[] => {
        const place = { id: b.workoutBlockId, section: b.section, name: b.name, groups: [] };
        if (b.savedBlockId) return [{ ...place, savedBlockId: b.savedBlockId, goals: [] }];
        const content = (b.blockRevisionId && byId.get(b.blockRevisionId)) || now.get(b.workoutBlockId);
        return content ? [{ ...place, sourceText: content.sourceText, videoAssetId: content.videoAssetId, goals: content.goals ?? [] }] : [];
      }),
    })),
  }));
}
