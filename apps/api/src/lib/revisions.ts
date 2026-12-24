import { and, desc, eq, inArray, isNotNull, isNull, lt, sql, type SQL } from 'drizzle-orm';
import {
  blockRevisions,
  programDays,
  programEnrollments,
  programRevisions,
  programs,
  savedBlocks,
  skillLevels,
  skillProgress,
  skillRevisions,
  skills,
  user,
  workoutBlocks,
  workoutLogs,
  workoutRevisions,
  workoutVariantTags,
  workoutVariants,
  workouts,
} from '@dmtx/db';
import type { Database } from '@dmtx/db';
import type {
  MovePreview,
  ProgramRevisionDay,
  ProgramRevisionSnapshot,
  RevisionDetail,
  RevisionKind,
  RevisionList,
  RevisionListItem,
  SkillGoal,
  SkillRevisionSnapshot,
  WorkoutRevisionSnapshot,
} from '@dmtx/schemas';
import { uuidv7 } from 'uuidv7';
import { draftNumbers } from './drafts';
import { withOutsideGoals } from './levels';
import { forAll, writeTogether, type Write } from './trips';

/*
 * Revisions: immutable snapshots created on publish. Publishing a version in
 * progress always makes one, with its number. Sessions, enrollments and skill
 * progress point to the revision they were done on. When a new one has the same
 * structure (a program's days, a skill's levels and goals) its members go on to
 * it by themselves; with another one they stay until moved. Old revisions go to
 * a 30-day trash.
 */

const DIFFICULTY_LABEL: Record<string, string> = { beginner: 'Principiante', intermediate: 'Intermedio', advanced: 'Avanzado' };

// --- Publishing ------------------------------------------------------------------

/** JSON with object keys in a fixed order: what comes back from a jsonb column has its keys reordered, so a plain stringify would never match a fresh object. */
const canonical = (x: unknown): string => JSON.stringify(x, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** What is being published: a version in progress (with the number of its name, «Versión 3») always makes a revision; anything else, only when it differs from the current one. */
export type Publishing = { version?: { number: number | null } };

/** The number of a saved block's next revision. */
async function nextBlockNumber(db: Database, savedBlockId: string): Promise<number> {
  const [row] = await db.select({ n: sql<number>`coalesce(max(${blockRevisions.number}), 0)` }).from(blockRevisions).where(eq(blockRevisions.savedBlockId, savedBlockId));
  return Number(row?.n ?? 0) + 1;
}

/** The number of a new revision: the one in the name of the version being published, or the next one no revision nor version in progress has. */
async function numberFor(db: Database, kind: 'workout' | 'program' | 'skill', ownerId: string, wanted: number | null | undefined): Promise<number> {
  const [revs, drafts] = await Promise.all([revisionNumbers(db, kind, ownerId), draftNumbers(db, kind, ownerId)]);
  if (wanted && !revs.includes(wanted)) return wanted;
  return Math.max(0, ...revs, ...drafts) + 1;
}

async function revisionNumbers(db: Database, kind: 'workout' | 'program' | 'skill', ownerId: string): Promise<number[]> {
  const rows =
    kind === 'workout'
      ? await db.select({ n: workoutRevisions.number }).from(workoutRevisions).where(eq(workoutRevisions.workoutId, ownerId))
      : kind === 'program'
        ? await db.select({ n: programRevisions.number }).from(programRevisions).where(eq(programRevisions.programId, ownerId))
        : await db.select({ n: skillRevisions.number }).from(skillRevisions).where(eq(skillRevisions.skillId, ownerId));
  return rows.map((r) => r.n);
}

/**
 * Publish a rutina: a block revision for each own block whose content changed
 * (or has none yet) and a rutina revision when anything in it changed: its
 * details, its variants, its blocks or what is in them. Never a revision of a
 * linked saved block (publishing the saved block does that). Returns whether
 * anything new was published.
 */
export async function publishWorkout(db: Database, workoutId: string, by: string | null, { version }: Publishing = {}): Promise<{ created: boolean }> {
  const liveVariant = and(eq(workoutVariants.workoutId, workoutId), isNull(workoutVariants.deletedAt));
  const [[w], variants, blocks, tagRows] = await Promise.all([
    db.select().from(workouts).where(eq(workouts.id, workoutId)).limit(1),
    db.select().from(workoutVariants).where(liveVariant).orderBy(workoutVariants.position, workoutVariants.createdAt),
    db
      .select({ block: workoutBlocks })
      .from(workoutBlocks)
      .innerJoin(workoutVariants, eq(workoutVariants.id, workoutBlocks.variantId))
      .where(and(liveVariant, isNull(workoutBlocks.deletedAt)))
      .orderBy(workoutBlocks.position)
      .then((rows) => rows.map((r) => r.block)),
    db
      .select({ workoutVariantId: workoutVariantTags.workoutVariantId, variantId: workoutVariantTags.variantId })
      .from(workoutVariantTags)
      .innerJoin(workoutVariants, eq(workoutVariants.id, workoutVariantTags.workoutVariantId))
      .where(liveVariant),
  ]);
  if (!w) return { created: false };
  const own = blocks.filter((b) => !b.savedBlockId);
  const ownIds = own.map((b) => b.id);
  const currentIds = own.map((b) => b.currentRevisionId).filter((x): x is string => !!x);
  const [blockNow, blockNumbers, [liveNow]] = await Promise.all([
    currentIds.length ? db.select().from(blockRevisions).where(inArray(blockRevisions.id, currentIds)) : [],
    ownIds.length ? db.select({ id: blockRevisions.workoutBlockId, n: sql<number>`max(${blockRevisions.number})` }).from(blockRevisions).where(inArray(blockRevisions.workoutBlockId, ownIds)).groupBy(blockRevisions.workoutBlockId) : [],
    w.currentRevisionId ? db.select().from(workoutRevisions).where(eq(workoutRevisions.id, w.currentRevisionId)).limit(1) : [],
  ]);
  const now = new Date();
  const writes: Write[] = [];
  const blockRevisionOf = new Map<string, string>();
  for (const b of own) {
    const cur = blockNow.find((r) => r.id === b.currentRevisionId);
    if (cur) blockRevisionOf.set(b.id, cur.id);
    if (cur && cur.sourceText === b.sourceText && cur.videoAssetId === b.videoAssetId && same(cur.goals, b.goals) && cur.name === b.name) continue;
    const id = uuidv7();
    blockRevisionOf.set(b.id, id);
    writes.push(
      db.insert(blockRevisions).values({
        id,
        workoutBlockId: b.id,
        number: Number(blockNumbers.find((r) => r.id === b.id)?.n ?? 0) + 1,
        name: b.name,
        sourceText: b.sourceText,
        videoAssetId: b.videoAssetId,
        goals: b.goals ?? [],
        publishedAt: now,
        publishedBy: by,
      }),
      db.update(workoutBlocks).set({ currentRevisionId: id }).where(eq(workoutBlocks.id, b.id)),
    );
  }
  const snapshot: WorkoutRevisionSnapshot = {
    name: w.name,
    description: w.description,
    difficulty: w.difficulty,
    thumbnailAssetId: w.thumbnailAssetId,
    posterAssetId: w.posterAssetId,
    thumbnailCrop: w.thumbnailCrop ?? null,
    posterCrop: w.posterCrop ?? null,
    variants: variants.map((v, i) => ({
      workoutVariantId: v.id,
      position: i,
      variantIds: tagRows.filter((t) => t.workoutVariantId === v.id).map((t) => t.variantId).sort(),
      blocks: blocks.filter((b) => b.variantId === v.id).map((b) => ({ workoutBlockId: b.id, savedBlockId: b.savedBlockId, position: b.position, section: b.section, name: b.name, blockRevisionId: blockRevisionOf.get(b.id) ?? null })),
    })),
  };
  // A version from before the blocks' content was kept says nothing of it: the blocks written above do.
  const contentChanged = writes.length > 0;
  if (version || !liveNow || contentChanged || !same(withoutUnkept(liveNow.snapshot, liveNow.snapshot), withoutUnkept(snapshot, liveNow.snapshot))) {
    const id = uuidv7();
    writes.push(
      db.insert(workoutRevisions).values({ id, workoutId, number: await numberFor(db, 'workout', workoutId, version?.number), snapshot, publishedAt: now, publishedBy: by }),
      db.update(workouts).set({ currentRevisionId: id, publishedAt: w.publishedAt ?? now }).where(eq(workouts.id, workoutId)),
    );
  }
  await writeTogether(db, writes);
  return { created: writes.length > 0 };
}

/** A rutina's snapshot without the block contents that `older` never kept, to compare the two. */
function withoutUnkept(snapshot: WorkoutRevisionSnapshot, older: WorkoutRevisionSnapshot): WorkoutRevisionSnapshot {
  if (older.variants.some((v) => v.blocks.some((b) => b.blockRevisionId !== undefined))) return snapshot;
  return { ...snapshot, variants: snapshot.variants.map((v) => ({ ...v, blocks: v.blocks.map(({ blockRevisionId: _unkept, ...b }) => b) })) };
}

/** Publish a saved block: a revision of the saved block only, when its content changed. */
export async function publishSavedBlock(db: Database, savedBlockId: string, by: string | null): Promise<{ created: boolean }> {
  const [s] = await db.select().from(savedBlocks).where(eq(savedBlocks.id, savedBlockId)).limit(1);
  if (!s) return { created: false };
  const [cur] = s.currentRevisionId ? await db.select().from(blockRevisions).where(eq(blockRevisions.id, s.currentRevisionId)).limit(1) : [];
  if (cur && cur.sourceText === s.sourceText && cur.videoAssetId === s.videoAssetId && same(cur.goals, s.goals) && cur.name === s.name) return { created: false };
  const [rev] = await db
    .insert(blockRevisions)
    .values({
      savedBlockId: s.id,
      number: await nextBlockNumber(db, s.id),
      name: s.name,
      sourceText: s.sourceText,
      videoAssetId: s.videoAssetId,
      goals: s.goals ?? [],
      publishedBy: by,
    })
    .returning({ id: blockRevisions.id });
  await db.update(savedBlocks).set({ currentRevisionId: rev!.id }).where(eq(savedBlocks.id, s.id));
  return { created: true };
}

// What members follow, apart from what reaches everyone at once (the rutinas' content, the details): when it is the same
// in two versions, going from one to the other changes nothing for them.

/** A program's: its days in order, each with its rutina. */
export const sameDays = (a: ProgramRevisionDay[], b: ProgramRevisionDay[]) => {
  const structure = (days: ProgramRevisionDay[]) => days.map((d) => [d.dayId, d.week, d.position, d.isRestDay, d.isRestDay ? null : d.workoutId]);
  return same(structure(a), structure(b));
};

type SnapshotLevel = SkillRevisionSnapshot['levels'][number];
/** A skill's: its levels in order, each with its rutina and its goals. */
const sameLevels = (a: SnapshotLevel[], b: SnapshotLevel[]) => {
  const structure = (levels: SnapshotLevel[]) =>
    [...levels].sort((x, y) => x.position - y.position).map((l) => [l.levelId, l.workoutId, l.unlockGoals.map((g) => [g.workoutBlockId ?? null, g.exerciseId, g.metric, g.value, g.reps ?? null].join('|')).sort()]);
  return same(structure(a), structure(b));
};

/** The current revision of each of these rutinas. */
async function currentRevisionsOf(db: Database, workoutIds: (string | null)[]): Promise<Map<string, string | null>> {
  const ids = [...new Set(workoutIds.filter((x): x is string => !!x))];
  const rows = ids.length ? await db.select({ id: workouts.id, revisionId: workouts.currentRevisionId }).from(workouts).where(inArray(workouts.id, ids)) : [];
  return new Map(rows.map((r) => [r.id, r.revisionId]));
}

/** A program as a revision keeps it: its days with their rutinas, each at its version (the details are live, never versioned). */
export async function programSnapshot(db: Database, programId: string): Promise<ProgramRevisionSnapshot> {
  const days = await db.select().from(programDays).where(eq(programDays.programId, programId)).orderBy(programDays.position);
  const revisions = await currentRevisionsOf(db, days.map((d) => d.workoutId));
  return {
    days: days.map((d) => {
      const workoutId = d.isRestDay ? null : d.workoutId;
      return { dayId: d.id, week: d.week, position: d.position, isRestDay: d.isRestDay, workoutId, workoutRevisionId: (workoutId && revisions.get(workoutId)) || null };
    }),
  };
}

/** Publish a program: a new revision when it is a version in progress, or when its days changed. The members whose version has these same days go on to it. */
export async function publishProgram(db: Database, programId: string, by: string | null, { version }: Publishing = {}): Promise<{ revisionId: string; created: boolean } | null> {
  const [[p], snapshot] = await Promise.all([db.select().from(programs).where(eq(programs.id, programId)).limit(1), programSnapshot(db, programId)]);
  if (!p) return null;
  const [cur] = p.currentRevisionId ? await db.select().from(programRevisions).where(eq(programRevisions.id, p.currentRevisionId)).limit(1) : [];
  if (cur && !version && sameDays(cur.snapshot.days, snapshot.days)) return { revisionId: cur.id, created: false };
  const now = new Date();
  const id = uuidv7();
  const [number, followed] = await Promise.all([numberFor(db, 'program', programId, version?.number), followedProgramRevisions(db, programId)]);
  const alike = followed.filter((r) => sameDays(r.snapshot.days, snapshot.days)).map((r) => r.id);
  await writeTogether(db, [
    db.insert(programRevisions).values({ id, programId, number, snapshot, publishedAt: now, publishedBy: by }),
    db.update(programs).set({ currentRevisionId: id, publishedAt: p.publishedAt ?? now }).where(eq(programs.id, programId)),
    ...(alike.length ? [db.update(programEnrollments).set({ programRevisionId: id, updatedAt: now }).where(and(inArray(programEnrollments.programRevisionId, alike), isNull(programEnrollments.endedAt)))] : []),
  ]);
  return { revisionId: id, created: true };
}

/** The versions of a program someone is following now (the ones in the trash are left alone). */
const followedProgramRevisions = (db: Database, programId: string) =>
  db
    .select()
    .from(programRevisions)
    .where(
      and(
        eq(programRevisions.programId, programId),
        isNull(programRevisions.deletedAt),
        sql`exists (select 1 from ${programEnrollments} e where e.program_revision_id = ${programRevisions.id} and e.ended_at is null)`,
      ),
    );

export async function skillSnapshot(db: Database, skillId: string): Promise<SkillRevisionSnapshot | null> {
  const [[s], levels] = await Promise.all([
    db.select().from(skills).where(eq(skills.id, skillId)).limit(1),
    db.select().from(skillLevels).where(eq(skillLevels.skillId, skillId)).orderBy(skillLevels.position),
  ]);
  if (!s) return null;
  const revisions = await currentRevisionsOf(db, levels.map((l) => l.workoutId));
  return {
    name: s.name,
    description: s.description,
    difficulty: s.difficulty,
    thumbnailAssetId: s.thumbnailAssetId,
    posterAssetId: s.posterAssetId,
    trailerAssetId: s.trailerAssetId,
    thumbnailCrop: s.thumbnailCrop ?? null,
    posterCrop: s.posterCrop ?? null,
    levels: levels.map((l) => ({ levelId: l.id, position: l.position, name: l.name, description: l.description, workoutId: l.workoutId, workoutRevisionId: revisions.get(l.workoutId) ?? null, unlockGoals: l.unlockGoals ?? [] })),
  };
}

/** Publish a skill: a new revision when it is a version in progress, or when its levels or goals changed. The members whose version has the same ones go on to it. */
export async function publishSkill(db: Database, skillId: string, by: string | null, { version }: Publishing = {}): Promise<{ revisionId: string; created: boolean } | null> {
  const [[s], snapshot] = await Promise.all([db.select().from(skills).where(eq(skills.id, skillId)).limit(1), skillSnapshot(db, skillId)]);
  if (!s || !snapshot) return null;
  const [cur] = s.currentRevisionId ? await db.select().from(skillRevisions).where(eq(skillRevisions.id, s.currentRevisionId)).limit(1) : [];
  if (cur && !version && sameLevels(cur.snapshot.levels, snapshot.levels)) return { revisionId: cur.id, created: false };
  const now = new Date();
  const id = uuidv7();
  const [number, followed] = await Promise.all([numberFor(db, 'skill', skillId, version?.number), followedSkillRevisions(db, skillId)]);
  // The goals written outside the skill are today's for everyone: they are not a difference.
  const levels = await Promise.all(followed.map((r) => withOutsideGoals(db, skillId, r.snapshot.levels)));
  const alike = followed.filter((_, i) => sameLevels(levels[i]!, snapshot.levels)).map((r) => r.id);
  await writeTogether(db, [
    db.insert(skillRevisions).values({ id, skillId, number, snapshot, publishedAt: now, publishedBy: by }),
    db.update(skills).set({ currentRevisionId: id, publishedAt: s.publishedAt ?? now }).where(eq(skills.id, skillId)),
    ...(alike.length ? [db.update(skillProgress).set({ skillRevisionId: id, updatedAt: now }).where(inArray(skillProgress.skillRevisionId, alike))] : []),
  ]);
  return { revisionId: id, created: true };
}

/** The versions of a skill someone is on now (the ones in the trash are left alone). */
const followedSkillRevisions = (db: Database, skillId: string) =>
  db
    .select()
    .from(skillRevisions)
    .where(and(eq(skillRevisions.skillId, skillId), isNull(skillRevisions.deletedAt), sql`exists (select 1 from ${skillProgress} sp where sp.skill_revision_id = ${skillRevisions.id})`));

// --- Visibility: what the trash hides ----------------------------------------------

/** Whether a program revision's snapshot holds the day. */
const snapshotHasDay = (snapshot: SQL, dayId: SQL): SQL => sql`${snapshot}->'days' @> jsonb_build_array(jsonb_build_object('dayId', ${dayId}))`;

/**
 * A session shows unless it was done on a revision in the trash: its block's or
 * rutina's revision, or a program revision through the enrollment of its user
 * on that revision (the session's day belongs to it).
 */
export const visibleLog: SQL = sql`
  not exists (select 1 from ${blockRevisions} br where br.id = ${workoutLogs.blockRevisionId} and br.deleted_at is not null)
  and not exists (select 1 from ${workoutRevisions} wr where wr.id = ${workoutLogs.workoutRevisionId} and wr.deleted_at is not null)
  and not exists (
    select 1 from ${programEnrollments} e join ${programRevisions} pr on pr.id = e.program_revision_id
    where pr.deleted_at is not null and e.user_id = ${workoutLogs.userId} and ${workoutLogs.programDayId} is not null
      and ${snapshotHasDay(sql`pr.snapshot`, sql`${workoutLogs.programDayId}::text`)}
  )`;

/** An enrollment shows unless its revision is in the trash. */
export const visibleEnrollment: SQL = sql`not exists (select 1 from ${programRevisions} pr where pr.id = ${programEnrollments.programRevisionId} and pr.deleted_at is not null)`;

/** A skill's progress shows unless its revision is in the trash. */
export const visibleProgress: SQL = sql`not exists (select 1 from ${skillRevisions} sr where sr.id = ${skillProgress.skillRevisionId} and sr.deleted_at is not null)`;

// --- The version history ---------------------------------------------------------

type AnyRevision = {
  id: string;
  number: number;
  publishedAt: Date;
  publishedBy: string | null;
  deletedAt: Date | null;
};

const dayLabel = (days: ProgramRevisionDay[], d: ProgramRevisionDay) =>
  `Semana ${d.week + 1} · Día ${days.filter((x) => x.week === d.week && x.position <= d.position).length}`;

/** A short list of what changed between two block texts: lines added, removed or changed. */
function textDiff(before: string | null, after: string | null): string[] {
  const lines = (t: string | null) => (t ?? '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const a = lines(before);
  const b = lines(after);
  const removed = a.filter((l) => !b.includes(l));
  const added = b.filter((l) => !a.includes(l));
  const out: string[] = [];
  const n = Math.min(removed.length, added.length);
  for (let i = 0; i < n; i += 1) out.push(`${removed[i]} → ${added[i]}`);
  for (const l of removed.slice(n)) out.push(`se quitó «${l}»`);
  for (const l of added.slice(n)) out.push(`se agregó «${l}»`);
  return out.slice(0, 4);
}

function blockSummary(prev: typeof blockRevisions.$inferSelect | undefined, cur: typeof blockRevisions.$inferSelect): string[] {
  if (!prev) return ['Primera versión'];
  const out: string[] = [];
  if (prev.name !== cur.name) out.push(`nombre: «${prev.name ?? '—'}» → «${cur.name ?? '—'}»`);
  out.push(...textDiff(prev.sourceText, cur.sourceText));
  if ((prev.videoAssetId ?? null) !== (cur.videoAssetId ?? null)) out.push(cur.videoAssetId ? (prev.videoAssetId ? 'otro video' : 'se agregó el video') : 'se quitó el video');
  if (!same(prev.goals, cur.goals)) out.push('objetivo cambiado');
  return out.length ? out : ['Sin cambios visibles'];
}

function workoutSummary(prev: WorkoutRevisionSnapshot | undefined, cur: WorkoutRevisionSnapshot): string[] {
  if (!prev) return ['Primera versión'];
  const out: string[] = [];
  if (prev.name !== cur.name) out.push(`nombre: «${prev.name}» → «${cur.name}»`);
  if (prev.difficulty !== cur.difficulty) out.push(`dificultad: ${DIFFICULTY_LABEL[prev.difficulty]} → ${DIFFICULTY_LABEL[cur.difficulty]}`);
  if (prev.description !== cur.description) out.push('descripción cambiada');
  if (prev.thumbnailAssetId !== cur.thumbnailAssetId || prev.posterAssetId !== cur.posterAssetId) out.push('portadas cambiadas');
  const name = (b: WorkoutRevisionSnapshot['variants'][number]['blocks'][number]) => b.name ?? (b.section === 'warmup' ? 'Calentamiento' : b.section === 'cooldown' ? 'Estiramiento' : 'bloque sin nombre');
  const prevVs = new Set(prev.variants.map((v) => v.workoutVariantId));
  const curVs = new Set(cur.variants.map((v) => v.workoutVariantId));
  const several = cur.variants.length > 1 || prev.variants.length > 1;
  if (cur.variants.some((v) => !prevVs.has(v.workoutVariantId))) out.push('se agregó una variante');
  if (prev.variants.some((v) => !curVs.has(v.workoutVariantId))) out.push('se quitó una variante');
  for (const v of cur.variants) {
    const pv = prev.variants.find((x) => x.workoutVariantId === v.workoutVariantId);
    if (!pv) continue;
    // Within one variant: a block prefixed by the variant's place when there are several.
    const at = several ? `variante ${v.position + 1}: ` : '';
    if (!same([...pv.variantIds].sort(), [...v.variantIds].sort())) out.push(`${at}etiquetas cambiadas`);
    const prevIds = new Set(pv.blocks.map((b) => b.workoutBlockId));
    const curIds = new Set(v.blocks.map((b) => b.workoutBlockId));
    for (const b of v.blocks) if (!prevIds.has(b.workoutBlockId)) out.push(`${at}se agregó el bloque ${name(b)}`);
    for (const b of pv.blocks) if (!curIds.has(b.workoutBlockId)) out.push(`${at}se quitó el bloque ${name(b)}`);
    for (const b of v.blocks) {
      const p = pv.blocks.find((x) => x.workoutBlockId === b.workoutBlockId);
      if (!p) continue;
      if (p.name !== b.name) out.push(`${at}bloque «${name(p)}» → «${name(b)}»`);
      if (p.blockRevisionId && b.blockRevisionId && p.blockRevisionId !== b.blockRevisionId && p.name === b.name) out.push(`${at}${name(b)}: contenido cambiado`);
      if ((p.savedBlockId ?? null) !== (b.savedBlockId ?? null)) out.push(`${at}${b.savedBlockId ? `${name(b)} ahora es un bloque guardado` : `${name(b)} se desvinculó`}`);
    }
    const kept = v.blocks.filter((b) => prevIds.has(b.workoutBlockId)).map((b) => b.workoutBlockId);
    const before = pv.blocks.filter((b) => curIds.has(b.workoutBlockId)).map((b) => b.workoutBlockId);
    if (!same(kept, before)) out.push(`${at}bloques reordenados`);
  }
  if (!same(cur.variants.filter((v) => prevVs.has(v.workoutVariantId)).map((v) => v.workoutVariantId), prev.variants.filter((v) => curVs.has(v.workoutVariantId)).map((v) => v.workoutVariantId))) out.push('variantes reordenadas');
  return out.length ? out.slice(0, 8) : ['Sin cambios visibles'];
}

/** The rutinas whose content changed from one version to the next, by id. */
const editedRutinas = (prev: { workoutId: string | null; workoutRevisionId?: string | null }[], cur: { workoutId: string | null; workoutRevisionId?: string | null }[]) => {
  const was = new Map(prev.map((x) => [x.workoutId, x.workoutRevisionId]));
  return new Set(cur.filter((x) => x.workoutId && x.workoutRevisionId && was.get(x.workoutId) && was.get(x.workoutId) !== x.workoutRevisionId).map((x) => x.workoutId!));
};

async function programSummary(db: Database, prev: ProgramRevisionSnapshot | undefined, cur: ProgramRevisionSnapshot): Promise<string[]> {
  if (!prev) return ['Primera versión'];
  const out: string[] = [];
  const workoutIds = [...new Set([...prev.days, ...cur.days].map((d) => d.workoutId).filter((x): x is string => !!x))];
  const names = new Map(workoutIds.length ? (await db.select({ id: workouts.id, name: workouts.name }).from(workouts).where(inArray(workouts.id, workoutIds))).map((w) => [w.id, w.name]) : []);
  const what = (d: ProgramRevisionDay) => (d.isRestDay ? 'Descanso' : d.workoutId ? (names.get(d.workoutId) ?? 'rutina') : 'vacío');
  const prevIds = new Set(prev.days.map((d) => d.dayId));
  const curIds = new Set(cur.days.map((d) => d.dayId));
  for (const d of cur.days) if (!prevIds.has(d.dayId)) out.push(`se agregó ${dayLabel(cur.days, d)} (${what(d)})`);
  for (const d of prev.days) if (!curIds.has(d.dayId)) out.push(`se quitó ${dayLabel(prev.days, d)} (${what(d)})`);
  for (const d of cur.days) {
    const p = prev.days.find((x) => x.dayId === d.dayId);
    if (!p) continue;
    if (p.workoutId !== d.workoutId || p.isRestDay !== d.isRestDay) out.push(`${dayLabel(cur.days, d)}: ${what(p)} → ${what(d)}`);
    else if (dayLabel(prev.days, p) !== dayLabel(cur.days, d)) out.push(`${dayLabel(prev.days, p)} → ${dayLabel(cur.days, d)}`);
  }
  const prevWeeks = Math.max(0, ...prev.days.map((d) => d.week + 1));
  const curWeeks = Math.max(0, ...cur.days.map((d) => d.week + 1));
  if (prevWeeks !== curWeeks) out.push(`${prevWeeks} → ${curWeeks} semanas`);
  for (const id of editedRutinas(prev.days, cur.days)) out.push(`«${names.get(id) ?? 'rutina'}» editada`);
  return out.length ? out.slice(0, 6) : ['Sin cambios visibles'];
}

function skillSummary(prev: SkillRevisionSnapshot | undefined, cur: SkillRevisionSnapshot): string[] {
  if (!prev) return ['Primera versión'];
  const out: string[] = [];
  if (prev.name !== cur.name) out.push(`nombre: «${prev.name}» → «${cur.name}»`);
  if ((prev.difficulty ?? null) !== (cur.difficulty ?? null)) out.push('dificultad cambiada');
  if (prev.description !== cur.description) out.push('descripción cambiada');
  const prevIds = new Set(prev.levels.map((l) => l.levelId));
  const curIds = new Set(cur.levels.map((l) => l.levelId));
  for (const l of cur.levels) if (!prevIds.has(l.levelId)) out.push(`se agregó el nivel «${l.name}»`);
  for (const l of prev.levels) if (!curIds.has(l.levelId)) out.push(`se quitó el nivel «${l.name}»`);
  for (const l of cur.levels) {
    const p = prev.levels.find((x) => x.levelId === l.levelId);
    if (!p) continue;
    if (p.name !== l.name) out.push(`nivel «${p.name}» → «${l.name}»`);
    const strip = (gs: SkillGoal[]) => gs.map((g) => `${g.exerciseId}|${g.metric}|${g.value}|${g.reps ?? ''}`).sort();
    if (!same(strip(p.unlockGoals), strip(l.unlockGoals))) out.push(`nivel «${l.name}»: objetivo cambiado`);
    if (p.workoutId !== l.workoutId) out.push(`nivel «${l.name}»: otra rutina`);
  }
  const edited = editedRutinas(prev.levels, cur.levels);
  for (const l of cur.levels) if (edited.has(l.workoutId)) out.push(`nivel «${l.name}»: rutina editada`);
  const kept = cur.levels.filter((l) => prevIds.has(l.levelId)).map((l) => l.levelId);
  const before = prev.levels.filter((l) => curIds.has(l.levelId)).map((l) => l.levelId);
  if (!same(kept, before)) out.push('niveles reordenados');
  return out.length ? out : ['Sin cambios visibles'];
}

/** The owner's name and live revision for a kind. */
async function ownerOf(db: Database, kind: RevisionKind, ownerId: string): Promise<{ name: string; liveId: string | null } | null> {
  switch (kind) {
    case 'block': {
      const [b] = await db.select({ name: workoutBlocks.name, section: workoutBlocks.section, live: workoutBlocks.currentRevisionId, workoutId: workoutBlocks.workoutId }).from(workoutBlocks).where(eq(workoutBlocks.id, ownerId)).limit(1);
      if (!b) return null;
      const [w] = await db.select({ name: workouts.name }).from(workouts).where(eq(workouts.id, b.workoutId)).limit(1);
      const blockName = b.name ?? (b.section === 'warmup' ? 'Calentamiento' : b.section === 'cooldown' ? 'Estiramiento' : 'Bloque');
      return { name: `${w?.name ?? 'Rutina'} · ${blockName}`, liveId: b.live };
    }
    case 'saved_block': {
      const [s] = await db.select({ name: savedBlocks.name, live: savedBlocks.currentRevisionId }).from(savedBlocks).where(eq(savedBlocks.id, ownerId)).limit(1);
      return s ? { name: s.name, liveId: s.live } : null;
    }
    case 'workout': {
      const [w] = await db.select({ name: workouts.name, live: workouts.currentRevisionId }).from(workouts).where(eq(workouts.id, ownerId)).limit(1);
      return w ? { name: w.name, liveId: w.live } : null;
    }
    case 'program': {
      const [p] = await db.select({ name: programs.name, live: programs.currentRevisionId }).from(programs).where(eq(programs.id, ownerId)).limit(1);
      return p ? { name: p.name, liveId: p.live } : null;
    }
    case 'skill': {
      const [s] = await db.select({ name: skills.name, live: skills.currentRevisionId }).from(skills).where(eq(skills.id, ownerId)).limit(1);
      return s ? { name: s.name, liveId: s.live } : null;
    }
  }
}

/** The versions of an entity, the last published first (one in progress may be published after another with a higher number). */
async function revisionRows(db: Database, kind: RevisionKind, ownerId: string) {
  switch (kind) {
    case 'block':
      return db.select().from(blockRevisions).where(eq(blockRevisions.workoutBlockId, ownerId)).orderBy(desc(blockRevisions.publishedAt), desc(blockRevisions.number));
    case 'saved_block':
      return db.select().from(blockRevisions).where(eq(blockRevisions.savedBlockId, ownerId)).orderBy(desc(blockRevisions.publishedAt), desc(blockRevisions.number));
    case 'workout':
      return db.select().from(workoutRevisions).where(eq(workoutRevisions.workoutId, ownerId)).orderBy(desc(workoutRevisions.publishedAt), desc(workoutRevisions.number));
    case 'program':
      return db.select().from(programRevisions).where(eq(programRevisions.programId, ownerId)).orderBy(desc(programRevisions.publishedAt), desc(programRevisions.number));
    case 'skill':
      return db.select().from(skillRevisions).where(eq(skillRevisions.skillId, ownerId)).orderBy(desc(skillRevisions.publishedAt), desc(skillRevisions.number));
  }
}

/** Sessions done on each revision, and the members following it (programs and skills). */
async function revisionStats(db: Database, kind: RevisionKind, revs: AnyRevision[]): Promise<Map<string, { sessions: number; members: number }>> {
  const out = new Map<string, { sessions: number; members: number }>(revs.map((r) => [r.id, { sessions: 0, members: 0 }]));
  const ids = revs.map((r) => r.id);
  if (!ids.length) return out;
  if (kind === 'block' || kind === 'saved_block') {
    const rows = await db.select({ id: workoutLogs.blockRevisionId, n: sql<number>`count(*)` }).from(workoutLogs).where(inArray(workoutLogs.blockRevisionId, ids)).groupBy(workoutLogs.blockRevisionId);
    for (const r of rows) if (r.id) out.get(r.id)!.sessions = Number(r.n);
  } else if (kind === 'workout') {
    const rows = await db.select({ id: workoutLogs.workoutRevisionId, n: sql<number>`count(*)` }).from(workoutLogs).where(inArray(workoutLogs.workoutRevisionId, ids)).groupBy(workoutLogs.workoutRevisionId);
    for (const r of rows) if (r.id) out.get(r.id)!.sessions = Number(r.n);
  } else if (kind === 'program') {
    const members = await db
      .select({ id: programEnrollments.programRevisionId, n: sql<number>`count(*)` })
      .from(programEnrollments)
      .where(and(inArray(programEnrollments.programRevisionId, ids), isNull(programEnrollments.endedAt)))
      .groupBy(programEnrollments.programRevisionId);
    for (const r of members) out.get(r.id)!.members = Number(r.n);
    // Sessions logged from the days of the revision by the members enrolled on it.
    const sessions = await db.execute<{ id: string; n: number }>(sql`
      select e.program_revision_id as id, count(l.id)::int as n
      from ${programEnrollments} e
      join ${programRevisions} pr on pr.id = e.program_revision_id
      join ${workoutLogs} l on l.user_id = e.user_id and l.program_day_id is not null
        and ${snapshotHasDay(sql`pr.snapshot`, sql`l.program_day_id::text`)}
      where e.program_revision_id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})
      group by e.program_revision_id`);
    for (const r of sessions.rows) out.get(r.id)!.sessions = Number(r.n);
  } else {
    const members = await db
      .select({ id: skillProgress.skillRevisionId, n: sql<number>`count(*)` })
      .from(skillProgress)
      .where(inArray(skillProgress.skillRevisionId, ids))
      .groupBy(skillProgress.skillRevisionId);
    for (const r of members) out.get(r.id)!.members = Number(r.n);
    const sessions = await db.execute<{ id: string; n: number }>(sql`
      select p.skill_revision_id as id, count(l.id)::int as n
      from ${skillProgress} p
      join ${skillRevisions} sr on sr.id = p.skill_revision_id
      join ${workoutLogs} l on l.user_id = p.user_id
        and sr.snapshot->'levels' @> jsonb_build_array(jsonb_build_object('workoutId', l.workout_id::text))
      where p.skill_revision_id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})
      group by p.skill_revision_id`);
    for (const r of sessions.rows) out.get(r.id)!.sessions = Number(r.n);
  }
  return out;
}

async function publishers(db: Database, ids: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map();
  const rows = await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, wanted));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** The version history of a block, saved block, rutina, program or skill. */
export async function listRevisions(db: Database, kind: RevisionKind, ownerId: string): Promise<RevisionList | null> {
  const owner = await ownerOf(db, kind, ownerId);
  if (!owner) return null;
  const rows = await revisionRows(db, kind, ownerId);
  const [stats, names] = await Promise.all([revisionStats(db, kind, rows), publishers(db, rows.map((r) => r.publishedBy))]);
  const items: RevisionListItem[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i]!;
    const prev = rows[i + 1];
    let summary: string[];
    if (kind === 'block' || kind === 'saved_block') summary = blockSummary(prev as typeof blockRevisions.$inferSelect | undefined, r as typeof blockRevisions.$inferSelect);
    else if (kind === 'workout') summary = workoutSummary((prev as typeof workoutRevisions.$inferSelect | undefined)?.snapshot, (r as typeof workoutRevisions.$inferSelect).snapshot);
    else if (kind === 'program') summary = await programSummary(db, (prev as typeof programRevisions.$inferSelect | undefined)?.snapshot, (r as typeof programRevisions.$inferSelect).snapshot);
    else summary = skillSummary((prev as typeof skillRevisions.$inferSelect | undefined)?.snapshot, (r as typeof skillRevisions.$inferSelect).snapshot);
    const s = stats.get(r.id)!;
    items.push({
      id: r.id,
      number: r.number,
      publishedAt: r.publishedAt.toISOString(),
      publishedBy: r.publishedBy ? { id: r.publishedBy, name: names.get(r.publishedBy) ?? 'Admin' } : null,
      deletedAt: r.deletedAt?.toISOString() ?? null,
      live: r.id === owner.liveId,
      summary,
      sessions: s.sessions,
      members: s.members,
    });
  }
  return { kind, name: owner.name, revisions: items };
}

/** One revision with its snapshot («Ver»). Its rutinas come apart (`rutinasOfRevision`). */
export async function revisionDetail(db: Database, kind: RevisionKind, ownerId: string, revisionId: string): Promise<Omit<RevisionDetail, 'rutinas' | 'asWas'> | null> {
  const list = await listRevisions(db, kind, ownerId);
  const item = list?.revisions.find((r) => r.id === revisionId);
  if (!list || !item) return null;
  const rows = await revisionRows(db, kind, ownerId);
  const row = rows.find((r) => r.id === revisionId)!;
  const snapshot =
    kind === 'block' || kind === 'saved_block'
      ? (({ name, sourceText, videoAssetId, goals }: typeof blockRevisions.$inferSelect) => ({ name, sourceText, videoAssetId, goals }))(row as typeof blockRevisions.$inferSelect)
      : (row as typeof workoutRevisions.$inferSelect | typeof programRevisions.$inferSelect | typeof skillRevisions.$inferSelect).snapshot;
  return { ...item, kind, snapshot };
}

// --- Moving members ------------------------------------------------------------------

/** The program days each of these members has done since they started (a finished session from the day counts), by enrollment. */
async function doneDays(db: Database, enrollmentIds: string[], dayIds: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>(enrollmentIds.map((id) => [id, new Set()]));
  if (!dayIds.length || !enrollmentIds.length) return out;
  const rows = await db
    .selectDistinct({ enrollmentId: programEnrollments.id, dayId: workoutLogs.programDayId })
    .from(programEnrollments)
    .innerJoin(workoutLogs, eq(workoutLogs.userId, programEnrollments.userId))
    .where(
      and(
        inArray(programEnrollments.id, enrollmentIds),
        inArray(workoutLogs.programDayId, dayIds),
        isNotNull(workoutLogs.completedAt),
        sql`${workoutLogs.completedAt}::date >= ${programEnrollments.startDate}`,
      ),
    );
  for (const r of rows) out.get(r.enrollmentId)!.add(r.dayId!);
  return out;
}

type EnrollmentRow = typeof programEnrollments.$inferSelect;

/**
 * Where a member on `from` would land on `to`: `same` when their next day still
 * exists, `advance` when it was removed but a later day exists, `finish` when
 * nothing is left. Returns the new start position too (the start day's place
 * in the new revision, or 0).
 */
function placeOnRevision(e: EnrollmentRow, done: Set<string>, from: ProgramRevisionSnapshot, to: ProgramRevisionSnapshot): { outcome: 'same' | 'advance' | 'finish'; startPosition: number } {
  const trains = (d: ProgramRevisionDay) => !d.isRestDay && !!d.workoutId;
  const fromDays = from.days;
  const toDays = to.days;
  const remaining = fromDays.filter((d) => d.position >= e.startPosition && trains(d) && !done.has(d.dayId));
  const toIds = new Set(toDays.map((d) => d.dayId));
  const startDay = fromDays.find((d) => d.position === e.startPosition);
  const startPosition = startDay && toIds.has(startDay.dayId) ? toDays.find((d) => d.dayId === startDay.dayId)!.position : 0;
  if (!remaining.length) return { outcome: toDays.some((d) => trains(d) && !done.has(d.dayId) && d.position >= startPosition) ? 'same' : 'finish', startPosition };
  const next = remaining[0]!;
  if (toIds.has(next.dayId)) return { outcome: 'same', startPosition };
  const later = remaining.slice(1).find((d) => toIds.has(d.dayId));
  if (later) return { outcome: 'advance', startPosition };
  // Nothing of theirs is left; days new to this revision after their start still count as something to do.
  const fresh = toDays.some((d) => trains(d) && !done.has(d.dayId) && !fromDays.some((x) => x.dayId === d.dayId) && d.position >= startPosition);
  return { outcome: fresh ? 'advance' : 'finish', startPosition };
}

/** Where each of these members (all on `from`) would land on `to`. */
async function placesOnRevision(db: Database, members: EnrollmentRow[], from: ProgramRevisionSnapshot, to: ProgramRevisionSnapshot) {
  const done = await doneDays(db, members.map((e) => e.id), from.days.map((d) => d.dayId));
  return members.map((e) => ({ id: e.id, ...placeOnRevision(e, done.get(e.id)!, from, to) }));
}

/** Running enrollments on a program revision (one member's, or everyone's). */
const enrollmentsOn = (db: Database, revisionId: string, userId?: string) =>
  db
    .select()
    .from(programEnrollments)
    .where(and(eq(programEnrollments.programRevisionId, revisionId), isNull(programEnrollments.endedAt), userId ? eq(programEnrollments.userId, userId) : undefined));

/** What moving the members of a revision to the live one would do. */
export async function movePreview(db: Database, kind: 'program' | 'skill', ownerId: string, fromRevisionId: string, userId?: string): Promise<MovePreview | null> {
  const owner = await ownerOf(db, kind, ownerId);
  if (!owner?.liveId) return null;
  if (kind === 'skill') {
    const rows = await db
      .select({ n: sql<number>`count(*)` })
      .from(skillProgress)
      .where(and(eq(skillProgress.skillRevisionId, fromRevisionId), userId ? eq(skillProgress.userId, userId) : undefined));
    const total = fromRevisionId === owner.liveId ? 0 : Number(rows[0]?.n ?? 0);
    return { total, same: total, advance: 0, finish: 0 };
  }
  if (fromRevisionId === owner.liveId) return { total: 0, same: 0, advance: 0, finish: 0 };
  const [[from], [to]] = await Promise.all([
    db.select().from(programRevisions).where(eq(programRevisions.id, fromRevisionId)).limit(1),
    db.select().from(programRevisions).where(eq(programRevisions.id, owner.liveId)).limit(1),
  ]);
  if (!from || !to) return null;
  const rows = await enrollmentsOn(db, fromRevisionId, userId);
  const out: MovePreview = { total: rows.length, same: 0, advance: 0, finish: 0 };
  for (const p of await placesOnRevision(db, rows, from.snapshot, to.snapshot)) out[p.outcome] += 1;
  return out;
}

/** What moving everyone to a version with these days (not published yet) would do: the members on versions with the same days are not in it, they go on by themselves. */
export async function publishPreview(db: Database, programId: string, days: ProgramRevisionDay[]): Promise<MovePreview> {
  const out: MovePreview = { total: 0, same: 0, advance: 0, finish: 0 };
  const others = (await followedProgramRevisions(db, programId)).filter((r) => !sameDays(r.snapshot.days, days));
  await forAll(others, async (r) => {
    for (const p of await placesOnRevision(db, await enrollmentsOn(db, r.id), r.snapshot, { days })) {
      out.total += 1;
      out[p.outcome] += 1;
    }
  });
  return out;
}

/** Move the members of a revision to the live one (all of them, or one member). Idempotent. */
export async function moveMembers(db: Database, kind: 'program' | 'skill', ownerId: string, fromRevisionId: string, userId?: string): Promise<{ moved: number } | null> {
  const owner = await ownerOf(db, kind, ownerId);
  if (!owner?.liveId) return null;
  if (fromRevisionId === owner.liveId) return { moved: 0 };
  if (kind === 'skill') {
    // Levels unlocked are kept by id; one that no longer exists counts as passed.
    const rows = await db
      .update(skillProgress)
      .set({ skillRevisionId: owner.liveId, updatedAt: new Date() })
      .where(and(eq(skillProgress.skillRevisionId, fromRevisionId), userId ? eq(skillProgress.userId, userId) : undefined))
      .returning({ id: skillProgress.id, unlocked: skillProgress.unlockedLevelIds, completedAt: skillProgress.completedAt });
    // Who had completed it, when the new version goes on after their last level: the next one opens and the skill is under way again.
    const done = rows.filter((r) => r.completedAt);
    if (done.length) {
      const levels = await db.select({ id: skillLevels.id }).from(skillLevels).where(eq(skillLevels.skillId, ownerId)).orderBy(skillLevels.position);
      const last = levels.at(-1)?.id;
      for (const r of done) {
        if (!last || r.unlocked.includes(last)) continue;
        const next = levels.findIndex((l, i) => !levels.slice(i).some((x) => r.unlocked.includes(x.id)));
        await db
          .update(skillProgress)
          .set({ completedAt: null, unlockedLevelIds: levels.slice(0, next + 1).map((l) => l.id) })
          .where(eq(skillProgress.id, r.id));
      }
    }
    return { moved: rows.length };
  }
  const [[from], [to]] = await Promise.all([
    db.select().from(programRevisions).where(eq(programRevisions.id, fromRevisionId)).limit(1),
    db.select().from(programRevisions).where(eq(programRevisions.id, owner.liveId)).limit(1),
  ]);
  if (!from || !to) return null;
  const rows = await enrollmentsOn(db, fromRevisionId, userId);
  // Everyone landing the same way is written at once.
  const groups = new Map<string, { startPosition: number; finished: boolean; ids: string[] }>();
  for (const p of await placesOnRevision(db, rows, from.snapshot, to.snapshot)) {
    const finished = p.outcome === 'finish';
    const key = `${p.startPosition}|${finished}`;
    if (!groups.has(key)) groups.set(key, { startPosition: p.startPosition, finished, ids: [] });
    groups.get(key)!.ids.push(p.id);
  }
  const now = new Date();
  await writeTogether(
    db,
    [...groups.values()].map((g) =>
      db
        .update(programEnrollments)
        .set({ programRevisionId: to.id, startPosition: g.startPosition, ...(g.finished ? { endedAt: now } : {}), updatedAt: now })
        .where(inArray(programEnrollments.id, g.ids)),
    ),
  );
  return { moved: rows.length };
}

/** Move everyone on any other revision of a program or skill to the live one («Mover a esta versión» when publishing). Whoever is on one in the trash stays hidden there. */
export async function moveAllToLive(db: Database, kind: 'program' | 'skill', ownerId: string): Promise<number> {
  const followed = await (kind === 'program' ? followedProgramRevisions(db, ownerId) : followedSkillRevisions(db, ownerId));
  let moved = 0;
  for (const r of followed) moved += (await moveMembers(db, kind, ownerId, r.id))?.moved ?? 0;
  return moved;
}

// --- The trash ----------------------------------------------------------------------

export const TRASH_DAYS = 30;

const tableOf = (kind: RevisionKind) => (kind === 'block' || kind === 'saved_block' ? blockRevisions : kind === 'workout' ? workoutRevisions : kind === 'program' ? programRevisions : skillRevisions);

/**
 * Put a revision in the trash (never the live one). `confirm` must be the
 * revision's name («Fuerza base v3»). Members on it are moved to the live
 * revision first, or their program ended (`members`).
 */
export async function deleteRevision(
  db: Database,
  kind: RevisionKind,
  ownerId: string,
  revisionId: string,
  input: { confirm: string; members: 'move' | 'end' },
): Promise<{ ok: true } | { error: string; status: 400 | 404 | 409 }> {
  const owner = await ownerOf(db, kind, ownerId);
  const rows = await revisionRows(db, kind, ownerId);
  const rev = rows.find((r) => r.id === revisionId);
  if (!owner || !rev) return { error: 'No encontrado', status: 404 };
  if (rev.id === owner.liveId) return { error: 'La versión en vivo no se puede eliminar: publica otra primero.', status: 409 };
  const expected = `${owner.name} v${rev.number}`;
  if (input.confirm.trim().toLowerCase() !== expected.toLowerCase()) return { error: `Escribe «${expected}» para confirmar.`, status: 400 };
  if (kind === 'program') {
    if (input.members === 'move') await moveMembers(db, 'program', ownerId, revisionId);
    else await db.update(programEnrollments).set({ endedAt: new Date(), updatedAt: new Date() }).where(and(eq(programEnrollments.programRevisionId, revisionId), isNull(programEnrollments.endedAt)));
  } else if (kind === 'skill' && input.members === 'move') await moveMembers(db, 'skill', ownerId, revisionId);
  const table = tableOf(kind);
  await db.update(table).set({ deletedAt: new Date() }).where(eq(table.id, revisionId));
  return { ok: true };
}

/** Take a revision out of the trash (members moved away on delete are not moved back). */
export async function restoreRevision(db: Database, kind: RevisionKind, ownerId: string, revisionId: string): Promise<boolean> {
  const rows = await revisionRows(db, kind, ownerId);
  if (!rows.some((r) => r.id === revisionId)) return false;
  const table = tableOf(kind);
  await db.update(table).set({ deletedAt: null }).where(eq(table.id, revisionId));
  return true;
}

/**
 * Purge what has been in the trash for more than 30 days: the revision and
 * everything that belongs only to it — sessions done on a block or rutina
 * revision; the enrollments on a program revision with the sessions their
 * members logged from its days; the progress rows on a skill revision.
 */
export async function purgeRevisions(db: Database): Promise<{ blocks: number; workouts: number; programs: number; skills: number }> {
  const cutoff = new Date(Date.now() - TRASH_DAYS * 86_400_000);
  const old = (table: typeof blockRevisions | typeof workoutRevisions | typeof programRevisions | typeof skillRevisions) => and(isNotNull(table.deletedAt), lt(table.deletedAt, cutoff));
  const blocks = await db.select({ id: blockRevisions.id }).from(blockRevisions).where(old(blockRevisions));
  if (blocks.length) {
    const ids = blocks.map((r) => r.id);
    await db.delete(workoutLogs).where(inArray(workoutLogs.blockRevisionId, ids));
    await db.delete(blockRevisions).where(inArray(blockRevisions.id, ids));
  }
  const ws = await db.select({ id: workoutRevisions.id }).from(workoutRevisions).where(old(workoutRevisions));
  if (ws.length) {
    const ids = ws.map((r) => r.id);
    await db.delete(workoutLogs).where(inArray(workoutLogs.workoutRevisionId, ids));
    await db.delete(workoutRevisions).where(inArray(workoutRevisions.id, ids));
  }
  const ps = await db.select().from(programRevisions).where(old(programRevisions));
  for (const r of ps) {
    const dayIds = r.snapshot.days.map((d) => d.dayId);
    const members = await db.select({ userId: programEnrollments.userId }).from(programEnrollments).where(eq(programEnrollments.programRevisionId, r.id));
    if (members.length && dayIds.length) {
      await db
        .delete(workoutLogs)
        .where(and(inArray(workoutLogs.userId, [...new Set(members.map((m) => m.userId))]), inArray(workoutLogs.programDayId, dayIds)));
    }
    await db.delete(programEnrollments).where(eq(programEnrollments.programRevisionId, r.id));
    await db.delete(programRevisions).where(eq(programRevisions.id, r.id));
  }
  const ss = await db.select({ id: skillRevisions.id }).from(skillRevisions).where(old(skillRevisions));
  if (ss.length) {
    const ids = ss.map((r) => r.id);
    await db.delete(skillProgress).where(inArray(skillProgress.skillRevisionId, ids));
    await db.delete(skillRevisions).where(inArray(skillRevisions.id, ids));
  }
  return { blocks: blocks.length, workouts: ws.length, programs: ps.length, skills: ss.length };
}
