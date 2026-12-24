import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { programDrafts, programRevisions, programs, skillDrafts, skillRevisions, skills, user, workoutDrafts, workoutRevisions, workouts } from '@dmtx/db';
import type { Database } from '@dmtx/db';
import { DRAFT_LIMIT, programDraftSchema, skillDraftSchema, workoutDraftSchema } from '@dmtx/schemas';
import type { Draft, DraftKind, DraftPayload, DraftRef } from '@dmtx/schemas';

/*
 * Versions in progress («borradores»): several per program, rutina or skill, each
 * a whole publish payload with a name. The builder opens one at a time (by its
 * id in the URL), saves into it and publishes the one the admin wants, in any
 * order; publishing applies the payload to the live rows (PATCH on the entity)
 * and removes the draft, since the version it made, with its same number, is
 * then the revision. See docs/data-model.md.
 */

const TABLE = { program: programDrafts, workout: workoutDrafts, skill: skillDrafts } as const;
const OWNER_COLUMN = { program: programDrafts.programId, workout: workoutDrafts.workoutId, skill: skillDrafts.skillId } as const;
const PAYLOAD_SCHEMA = { program: programDraftSchema, workout: workoutDraftSchema, skill: skillDraftSchema } as const;

type DraftRow = typeof programDrafts.$inferSelect | typeof workoutDrafts.$inferSelect | typeof skillDrafts.$inferSelect;

/** The payload checked against the kind's own schema (the route accepts the union). */
export function parsePayload(kind: DraftKind, payload: unknown): DraftPayload | null {
  const r = PAYLOAD_SCHEMA[kind].safeParse(payload);
  return r.success ? r.data : null;
}

async function names(db: Database, ids: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map();
  const rows = await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, wanted));
  return new Map(rows.map((r) => [r.id, r.name]));
}

const toRef = (d: DraftRow, by: Map<string, string>): DraftRef => ({
  id: d.id,
  name: d.name,
  createdAt: d.createdAt.toISOString(),
  updatedAt: d.updatedAt.toISOString(),
  updatedBy: d.updatedBy ? { id: d.updatedBy, name: by.get(d.updatedBy) ?? 'Alguien' } : null,
});

/** Whether the owner exists (and is not in the trash). */
export async function ownerExists(db: Database, kind: DraftKind, ownerId: string): Promise<boolean> {
  const t = kind === 'program' ? programs : kind === 'workout' ? workouts : skills;
  const [row] = await db.select({ id: t.id }).from(t).where(and(eq(t.id, ownerId), sql`${t.deletedAt} is null`)).limit(1);
  return !!row;
}

/** The drafts of one owner, newest edit first. */
export async function listDrafts(db: Database, kind: DraftKind, ownerId: string): Promise<DraftRef[]> {
  const t = TABLE[kind];
  const rows: DraftRow[] = await db.select().from(t).where(eq(OWNER_COLUMN[kind], ownerId)).orderBy(desc(t.updatedAt));
  const by = await names(db, rows.map((r) => r.updatedBy));
  return rows.map((r) => toRef(r, by));
}

/** The drafts of many owners at once: owner id → its refs, newest edit first. */
export async function draftRefsByOwner(db: Database, kind: DraftKind, ownerIds: string[]): Promise<Map<string, DraftRef[]>> {
  const out = new Map<string, DraftRef[]>(ownerIds.map((id) => [id, []]));
  if (!ownerIds.length) return out;
  const t = TABLE[kind];
  const col = OWNER_COLUMN[kind];
  const rows: DraftRow[] = await db.select().from(t).where(inArray(col, ownerIds)).orderBy(desc(t.updatedAt));
  const by = await names(db, rows.map((r) => r.updatedBy));
  for (const r of rows) {
    const owner = kind === 'program' ? (r as typeof programDrafts.$inferSelect).programId : kind === 'workout' ? (r as typeof workoutDrafts.$inferSelect).workoutId : (r as typeof skillDrafts.$inferSelect).skillId;
    out.get(owner)?.push(toRef(r, by));
  }
  return out;
}

/** The drafts of many owners at once (the lists' badges): owner id → how many. */
export async function draftCounts(db: Database, kind: DraftKind, ownerIds: string[]): Promise<Map<string, number>> {
  if (!ownerIds.length) return new Map();
  const col = OWNER_COLUMN[kind];
  const rows = await db
    .select({ owner: col, n: sql<number>`count(*)::int` })
    .from(TABLE[kind])
    .where(inArray(col, ownerIds))
    .groupBy(col);
  return new Map(rows.map((r) => [r.owner, r.n]));
}

export async function getDraft(db: Database, kind: DraftKind, ownerId: string, draftId: string): Promise<Omit<Draft, 'rutinas'> | null> {
  const t = TABLE[kind];
  const [row] = (await db.select().from(t).where(and(eq(t.id, draftId), eq(OWNER_COLUMN[kind], ownerId))).limit(1)) as DraftRow[];
  if (!row) return null;
  const by = await names(db, [row.updatedBy]);
  return { ...toRef(row, by), kind, payload: row.payload as DraftPayload };
}

/** The number in a version's name («Versión 3»): the one it keeps when it is published. Null when it was given another name. */
const numberIn = (name: string): number | null => Number(/^Versión (\d+)$/.exec(name)?.[1]) || null;

/** The numbers taken by the versions in progress of one owner. */
export async function draftNumbers(db: Database, kind: DraftKind, ownerId: string): Promise<number[]> {
  const rows = await db.select({ name: TABLE[kind].name }).from(TABLE[kind]).where(eq(OWNER_COLUMN[kind], ownerId));
  return rows.flatMap((r) => numberIn(r.name) ?? []);
}

/** The version in progress a publish comes from, for the revision it makes (see `Publishing` in revisions.ts). Undefined when there is none. */
export async function publishedVersion(db: Database, kind: DraftKind, ownerId: string, draftId: string | undefined): Promise<{ number: number | null } | undefined> {
  if (!draftId) return undefined;
  const t = TABLE[kind];
  const [row] = await db.select({ name: t.name }).from(t).where(and(eq(t.id, draftId), eq(OWNER_COLUMN[kind], ownerId))).limit(1);
  return row && { number: numberIn(row.name) };
}

/** «Versión N»: one past the newest revision number and past any draft already named that way. */
async function nextName(db: Database, kind: DraftKind, ownerId: string): Promise<string> {
  const rev = kind === 'program' ? programRevisions : kind === 'workout' ? workoutRevisions : skillRevisions;
  const owner = kind === 'program' ? programRevisions.programId : kind === 'workout' ? workoutRevisions.workoutId : skillRevisions.skillId;
  const [[r], drafts] = await Promise.all([db.select({ n: sql<number>`coalesce(max(${rev.number}), 0)::int` }).from(rev).where(eq(owner, ownerId)), draftNumbers(db, kind, ownerId)]);
  return `Versión ${Math.max(r?.n ?? 0, ...drafts) + 1}`;
}

export type CreateDraftResult = { ok: true; draft: DraftRef } | { ok: false; error: string };

export async function createDraft(db: Database, kind: DraftKind, ownerId: string, input: { name?: string; payload: DraftPayload }, by: string | null): Promise<CreateDraftResult> {
  const existing = await listDrafts(db, kind, ownerId);
  if (existing.length >= DRAFT_LIMIT) return { ok: false, error: `Ya hay ${DRAFT_LIMIT} versiones en curso: publica o elimina alguna.` };
  const name = input.name?.trim() || (await nextName(db, kind, ownerId));
  const values = { name, payload: input.payload, updatedBy: by };
  const t = TABLE[kind];
  let row: DraftRow | undefined;
  if (kind === 'program') [row] = await db.insert(programDrafts).values({ ...values, programId: ownerId, payload: input.payload as typeof programDrafts.$inferInsert.payload }).returning();
  else if (kind === 'workout') [row] = await db.insert(workoutDrafts).values({ ...values, workoutId: ownerId, payload: input.payload as typeof workoutDrafts.$inferInsert.payload }).returning();
  else [row] = await db.insert(skillDrafts).values({ ...values, skillId: ownerId, payload: input.payload as typeof skillDrafts.$inferInsert.payload }).returning();
  if (!row) return { ok: false, error: 'No se pudo crear la versión.' };
  void t;
  const names_ = await names(db, [row.updatedBy]);
  return { ok: true, draft: toRef(row, names_) };
}

export async function updateDraft(db: Database, kind: DraftKind, ownerId: string, draftId: string, input: { name?: string; payload?: DraftPayload }, by: string | null): Promise<DraftRef | null> {
  const set: Record<string, unknown> = { updatedAt: new Date(), updatedBy: by };
  if (input.name !== undefined) set.name = input.name.trim();
  if (input.payload !== undefined) set.payload = input.payload;
  let row: DraftRow | undefined;
  if (kind === 'program') [row] = await db.update(programDrafts).set(set).where(and(eq(programDrafts.id, draftId), eq(programDrafts.programId, ownerId))).returning();
  else if (kind === 'workout') [row] = await db.update(workoutDrafts).set(set).where(and(eq(workoutDrafts.id, draftId), eq(workoutDrafts.workoutId, ownerId))).returning();
  else [row] = await db.update(skillDrafts).set(set).where(and(eq(skillDrafts.id, draftId), eq(skillDrafts.skillId, ownerId))).returning();
  if (!row) return null;
  return toRef(row, await names(db, [row.updatedBy]));
}

export async function deleteDraft(db: Database, kind: DraftKind, ownerId: string, draftId: string): Promise<boolean> {
  const t = TABLE[kind];
  const rows = await db.delete(t).where(and(eq(t.id, draftId), eq(OWNER_COLUMN[kind], ownerId))).returning({ id: t.id });
  return rows.length > 0;
}
