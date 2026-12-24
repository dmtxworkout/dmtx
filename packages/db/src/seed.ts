/**
 * Test data for a fresh database: `pnpm db:seed` (reads `DATABASE_URL` from
 * the root `.env`). Idempotent: it truncates the content and progress tables
 * first (users of the seed included; the media library and the plan stay).
 * Refuses to run with `NODE_ENV=production` unless `--force` is passed.
 *
 * What it writes (see features/program-builder.md «Test data»): an admin and
 * three members, the taxonomy, ~30 exercises, four saved blocks, the rutinas
 * «Empuje A», «Tirón A», «Piernas A», «Full body A», each with a Gym and a
 * Casa variant, two listed rutinas, the program «Fuerza base» (three
 * revisions, one in the trash), the skill «Dominadas» (two revisions), and the
 * members' progress on them.
 */
import 'dotenv/config';
import process from 'node:process';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { hashPassword } from 'better-auth/crypto';
import { uuidv7 } from 'uuidv7';
import {
  Catalog,
  blockCaches,
  deriveEquipment,
  deriveMuscles,
  goalsFrom,
  hasErrors,
  isFullBody,
  parseRutina,
  toBlockInput,
} from '@dmtx/core';
import type {
  MeasurementType,
  BlockGroupInput,
  BlockSection,
  BodyPart,
  Difficulty,
  ProgramRevisionSnapshot,
  RutinaGoal,
  SkillGoal,
  SkillRevisionSnapshot,
  WorkoutRevisionSnapshot,
} from '@dmtx/schemas';
import { BODY_PART_ZONE, slugify } from '@dmtx/schemas';
import { createDb, type Database } from './client';
import * as t from './schema';

if (process.env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
  console.error('✗ NODE_ENV=production: pasa --force si de verdad quieres sembrar esta base.');
  process.exit(1);
}
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error('✗ Falta DATABASE_URL en el .env');
  process.exit(1);
}
const db: Database = createDb(DATABASE_URL);

const DAY = 86_400_000;
const now = new Date();
/** `n` days ago at `hour` (local). */
const daysAgo = (n: number, hour = 9) => {
  const d = new Date(now.getTime() - n * DAY);
  d.setHours(hour, 0, 0, 0);
  return d;
};
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// --- 0. Clean slate -------------------------------------------------------------

async function truncate() {
  await db.execute(sql`
    truncate table
      set_results, workout_logs, skill_progress, program_enrollments,
      activity_events, activity_daily, activity_daily_users, content_likes,
      block_revisions, workout_revisions, program_revisions, skill_revisions,
      block_items, block_groups, workout_blocks, saved_blocks,
      skill_levels, skills, program_days, programs, workouts, workout_muscles, workout_variant_tags, workout_variants,
      exercise_alternatives, exercise_muscles, exercise_equipment, exercises, muscles, equipment, variants
    restart identity cascade
  `);
  await db.delete(t.user).where(inArray(t.user.email, Object.values(USERS).map((u) => u.email)));
}

// --- 1. Users -------------------------------------------------------------------

const USERS = {
  admin: { email: 'admin@dmtx.local', password: 'Admin-1234!', name: 'Jorge Admin', role: 'admin' },
  ana: { email: 'ana@dmtx.local', password: 'Miembro-1234!', name: 'Ana Torres', role: 'user' },
  bruno: { email: 'bruno@dmtx.local', password: 'Miembro-1234!', name: 'Bruno Díaz', role: 'user' },
  carla: { email: 'carla@dmtx.local', password: 'Miembro-1234!', name: 'Carla Ruiz', role: 'user' },
} as const;
type UserKey = keyof typeof USERS;

async function seedUsers(): Promise<Record<UserKey, string>> {
  const ids = {} as Record<UserKey, string>;
  const profiles: Record<UserKey, Partial<typeof t.profiles.$inferInsert>> = {
    admin: { dateOfBirth: '1990-03-14', gender: 'male', heightCm: 178, weightKg: 80, activityLevel: 'active', bodyFigure: 'male' },
    ana: { dateOfBirth: '1995-07-02', gender: 'female', heightCm: 165, weightKg: 61, activityLevel: 'moderate', bodyFigure: 'female' },
    bruno: { dateOfBirth: '1988-11-21', gender: 'male', heightCm: 182, weightKg: 88, activityLevel: 'very_active', bodyFigure: 'male' },
    carla: { dateOfBirth: '1999-01-30', gender: 'female', heightCm: 170, weightKg: 64, activityLevel: 'light', bodyFigure: 'female' },
  };
  for (const key of Object.keys(USERS) as UserKey[]) {
    const u = USERS[key];
    const id = uuidv7();
    ids[key] = id;
    await db.insert(t.user).values({ id, name: u.name, email: u.email, emailVerified: true, role: u.role, createdAt: daysAgo(30), updatedAt: daysAgo(30) });
    await db.insert(t.account).values({
      id: uuidv7(),
      accountId: id,
      providerId: 'credential',
      userId: id,
      password: await hashPassword(u.password),
    });
    await db.insert(t.profiles).values({ userId: id, displayName: u.name.split(' ')[0], locale: 'es', onboardingCompletedAt: daysAgo(29), ...profiles[key] });
  }
  return ids;
}

// --- 2. Taxonomy ------------------------------------------------------------------

const MUSCLES: { name: string; bodyPart: BodyPart; aliases?: string[] }[] = [
  { name: 'Pectoral mayor', bodyPart: 'chest', aliases: ['pecho', 'pectorales'] },
  { name: 'Dorsal ancho', bodyPart: 'upper-back', aliases: ['dorsales', 'espalda'] },
  { name: 'Trapecio', bodyPart: 'trapezius' },
  { name: 'Romboides', bodyPart: 'upper-back' },
  { name: 'Lumbar', bodyPart: 'lower-back', aliases: ['espalda baja', 'erectores'] },
  { name: 'Deltoides', bodyPart: 'deltoids', aliases: ['hombros'] },
  { name: 'Manguito rotador', bodyPart: 'deltoids' },
  { name: 'Bíceps', bodyPart: 'biceps' },
  { name: 'Tríceps', bodyPart: 'triceps' },
  { name: 'Antebrazo', bodyPart: 'forearm', aliases: ['agarre'] },
  { name: 'Recto abdominal', bodyPart: 'abs', aliases: ['abdomen', 'abdominales'] },
  { name: 'Oblicuos', bodyPart: 'obliques' },
  { name: 'Transverso', bodyPart: 'abs', aliases: ['core profundo'] },
  { name: 'Cuádriceps', bodyPart: 'quadriceps', aliases: ['cuadriceps', 'muslos'] },
  { name: 'Glúteos', bodyPart: 'gluteal', aliases: ['gluteo'] },
  { name: 'Femorales', bodyPart: 'hamstring', aliases: ['isquios', 'isquiotibiales'] },
  { name: 'Aductores', bodyPart: 'adductors' },
  { name: 'Pantorrillas', bodyPart: 'calves', aliases: ['gemelos'] },
  { name: 'Flexores de cadera', bodyPart: 'quadriceps', aliases: ['psoas'] },
  { name: 'Tibial anterior', bodyPart: 'tibialis' },
];

const EQUIPMENT = ['Barra', 'Mancuernas', 'Kettlebell', 'Banda elástica', 'Banco', 'Barra de dominadas', 'Cajón', 'Balón medicinal', 'Paralelas', 'Peso corporal'];
/** Where or how a rutina is done: the two every rutina had so far, plus one more to show they are free. */
const VARIANTS = ['Gym', 'Casa', 'Hotel'];

async function seedTaxonomy() {
  const muscles = new Map<string, string>();
  for (const [i, m] of MUSCLES.entries()) {
    const [row] = await db
      .insert(t.muscles)
      .values({ slug: slugify(m.name), name: m.name, zone: BODY_PART_ZONE[m.bodyPart], bodyPart: m.bodyPart, aliases: m.aliases ?? [], position: i })
      .returning({ id: t.muscles.id });
    muscles.set(m.name, row!.id);
  }
  const equipment = new Map<string, string>();
  for (const [i, name] of EQUIPMENT.entries()) {
    const [row] = await db.insert(t.equipment).values({ slug: slugify(name), name, position: i }).returning({ id: t.equipment.id });
    equipment.set(name, row!.id);
  }
  const variants = new Map<string, string>();
  for (const [i, name] of VARIANTS.entries()) {
    const [row] = await db.insert(t.variants).values({ slug: slugify(name), name, position: i }).returning({ id: t.variants.id });
    variants.set(name, row!.id);
  }
  return { muscles, equipment, variants };
}

// --- 3. Exercises -----------------------------------------------------------------

interface ExerciseSpec {
  name: string;
  aliases?: string[];
  difficulty: Difficulty;
  /** A hold or a run: scored in time or metres when a line names it bare. */
  measure?: MeasurementType;
  muscles: string[];
  equipment: string[];
  cues?: string[];
}
const EXERCISES: ExerciseSpec[] = [
  { name: 'Sentadilla trasera', aliases: ['back squat', 'sentadilla con barra'], difficulty: 'intermediate', muscles: ['Cuádriceps', 'Glúteos', 'Lumbar'], equipment: ['Barra'], cues: ['Pies al ancho de hombros', 'Rodillas siguen la punta del pie', 'Pecho arriba'] },
  { name: 'Peso muerto', aliases: ['deadlift'], difficulty: 'intermediate', muscles: ['Femorales', 'Glúteos', 'Lumbar', 'Trapecio'], equipment: ['Barra'], cues: ['Barra pegada a las piernas', 'Espalda neutra'] },
  { name: 'Press de banca', aliases: ['bench press'], difficulty: 'intermediate', muscles: ['Pectoral mayor', 'Tríceps', 'Deltoides'], equipment: ['Barra', 'Banco'] },
  { name: 'Press militar', aliases: ['press de hombros con barra', 'strict press'], difficulty: 'intermediate', muscles: ['Deltoides', 'Tríceps'], equipment: ['Barra'] },
  { name: 'Remo con barra', aliases: ['barbell row'], difficulty: 'intermediate', muscles: ['Dorsal ancho', 'Romboides', 'Bíceps'], equipment: ['Barra'] },
  { name: 'Cargada de potencia', aliases: ['power clean'], difficulty: 'advanced', muscles: ['Glúteos', 'Femorales', 'Trapecio', 'Cuádriceps'], equipment: ['Barra'] },
  { name: 'Thruster', difficulty: 'advanced', muscles: ['Cuádriceps', 'Glúteos', 'Deltoides', 'Tríceps'], equipment: ['Barra'] },
  { name: 'Press de hombros con mancuernas', aliases: ['dumbbell shoulder press'], difficulty: 'beginner', muscles: ['Deltoides', 'Tríceps'], equipment: ['Mancuernas'] },
  { name: 'Remo con mancuerna', aliases: ['dumbbell row'], difficulty: 'beginner', muscles: ['Dorsal ancho', 'Romboides', 'Bíceps'], equipment: ['Mancuernas'] },
  { name: 'Zancadas', aliases: ['lunges', 'zancada'], difficulty: 'beginner', muscles: ['Cuádriceps', 'Glúteos'], equipment: ['Peso corporal', 'Mancuernas'] },
  { name: 'Curl de bíceps', aliases: ['biceps curl'], difficulty: 'beginner', muscles: ['Bíceps', 'Antebrazo'], equipment: ['Mancuernas'] },
  { name: 'Press francés', aliases: ['skull crusher'], difficulty: 'beginner', muscles: ['Tríceps'], equipment: ['Mancuernas', 'Banco'] },
  { name: 'Swing con kettlebell', aliases: ['kettlebell swing', 'swing'], difficulty: 'intermediate', muscles: ['Glúteos', 'Femorales', 'Lumbar'], equipment: ['Kettlebell'] },
  { name: 'Goblet squat', aliases: ['sentadilla goblet'], difficulty: 'beginner', muscles: ['Cuádriceps', 'Glúteos'], equipment: ['Kettlebell', 'Mancuernas'] },
  { name: 'Flexiones', aliases: ['push ups', 'flexiones de pecho', 'lagartijas'], difficulty: 'beginner', muscles: ['Pectoral mayor', 'Tríceps', 'Deltoides'], equipment: ['Peso corporal'] },
  { name: 'Dominadas', aliases: ['pull ups', 'pull-up'], difficulty: 'advanced', muscles: ['Dorsal ancho', 'Bíceps', 'Antebrazo'], equipment: ['Barra de dominadas'] },
  { name: 'Dominadas con banda', aliases: ['banded pull ups'], difficulty: 'intermediate', muscles: ['Dorsal ancho', 'Bíceps'], equipment: ['Barra de dominadas', 'Banda elástica'] },
  { name: 'Negativas de dominada', aliases: ['negativas', 'negative pull ups'], difficulty: 'intermediate', muscles: ['Dorsal ancho', 'Bíceps'], equipment: ['Barra de dominadas'] },
  { name: 'Remo invertido', aliases: ['inverted row', 'remo australiano'], difficulty: 'beginner', muscles: ['Dorsal ancho', 'Romboides', 'Bíceps'], equipment: ['Barra'] },
  { name: 'Burpees', aliases: ['burpee'], difficulty: 'intermediate', muscles: ['Pectoral mayor', 'Cuádriceps', 'Recto abdominal'], equipment: ['Peso corporal'] },
  { name: 'Sentadilla al aire', aliases: ['air squat', 'sentadillas'], difficulty: 'beginner', muscles: ['Cuádriceps', 'Glúteos'], equipment: ['Peso corporal'] },
  { name: 'Plancha', aliases: ['plank'], difficulty: 'beginner', measure: 'time', muscles: ['Recto abdominal', 'Transverso'], equipment: ['Peso corporal'] },
  { name: 'Hollow hold', difficulty: 'intermediate', measure: 'time', muscles: ['Recto abdominal', 'Transverso', 'Flexores de cadera'], equipment: ['Peso corporal'] },
  { name: 'Mountain climbers', aliases: ['escaladores'], difficulty: 'beginner', muscles: ['Recto abdominal', 'Flexores de cadera', 'Deltoides'], equipment: ['Peso corporal'] },
  { name: 'Jumping jacks', aliases: ['saltos de tijera'], difficulty: 'beginner', muscles: ['Pantorrillas', 'Deltoides'], equipment: ['Peso corporal'] },
  { name: 'Fondos en paralelas', aliases: ['dips'], difficulty: 'intermediate', muscles: ['Tríceps', 'Pectoral mayor'], equipment: ['Paralelas'] },
  { name: 'Puente de glúteo', aliases: ['glute bridge'], difficulty: 'beginner', muscles: ['Glúteos', 'Femorales'], equipment: ['Peso corporal'] },
  { name: 'Elevaciones de piernas', aliases: ['leg raises'], difficulty: 'beginner', muscles: ['Recto abdominal', 'Flexores de cadera'], equipment: ['Peso corporal'] },
  { name: 'Saltos al cajón', aliases: ['box jumps'], difficulty: 'intermediate', muscles: ['Cuádriceps', 'Glúteos', 'Pantorrillas'], equipment: ['Cajón'] },
  { name: 'Wall ball', aliases: ['wall balls'], difficulty: 'intermediate', muscles: ['Cuádriceps', 'Glúteos', 'Deltoides'], equipment: ['Balón medicinal'] },
  { name: 'Carrera', aliases: ['correr', 'run'], difficulty: 'beginner', muscles: ['Cuádriceps', 'Femorales', 'Pantorrillas'], equipment: ['Peso corporal'] },
  { name: 'Círculos de brazos', aliases: ['arm circles'], difficulty: 'beginner', muscles: ['Deltoides', 'Manguito rotador'], equipment: ['Peso corporal'] },
  { name: 'Rotaciones de cadera', aliases: ['hip circles'], difficulty: 'beginner', muscles: ['Flexores de cadera', 'Glúteos', 'Aductores'], equipment: ['Peso corporal'] },
  { name: 'Gato-camello', aliases: ['cat camel'], difficulty: 'beginner', muscles: ['Lumbar', 'Transverso'], equipment: ['Peso corporal'] },
  { name: 'Sentadilla profunda sostenida', aliases: ['deep squat hold'], difficulty: 'beginner', measure: 'time', muscles: ['Aductores', 'Glúteos', 'Tibial anterior'], equipment: ['Peso corporal'] },
  { name: 'Estiramiento de pectoral', difficulty: 'beginner', measure: 'time', muscles: ['Pectoral mayor'], equipment: ['Peso corporal'] },
  { name: 'Estiramiento de dorsal', difficulty: 'beginner', measure: 'time', muscles: ['Dorsal ancho'], equipment: ['Peso corporal'] },
  { name: 'Postura del niño', aliases: ['child pose'], difficulty: 'beginner', muscles: ['Lumbar'], equipment: ['Peso corporal'] },
  { name: 'Estiramiento de femorales', difficulty: 'beginner', measure: 'time', muscles: ['Femorales'], equipment: ['Peso corporal'] },
  { name: 'Estiramiento de cuádriceps', difficulty: 'beginner', measure: 'time', muscles: ['Cuádriceps'], equipment: ['Peso corporal'] },
];

interface Content {
  catalog: Catalog;
  musclesOf: Map<string, string[]>;
  equipmentOf: Map<string, string[]>;
  zoneOf: Map<string, (typeof t.muscles.$inferSelect)['zone']>;
  /** The variants by name («Gym», «Casa», «Hotel»). */
  variants: Map<string, string>;
}

async function seedExercises(tax: Awaited<ReturnType<typeof seedTaxonomy>>): Promise<Content> {
  const list: { id: string; name: string; aliases: string[] }[] = [];
  const musclesOf = new Map<string, string[]>();
  const equipmentOf = new Map<string, string[]>();
  for (const e of EXERCISES) {
    const [row] = await db
      .insert(t.exercises)
      .values({
        slug: slugify(e.name),
        name: e.name,
        aliases: e.aliases ?? [],
        cues: e.cues ?? [],
        difficulty: e.difficulty,
        measure: e.measure ?? 'reps',
        publishedAt: daysAgo(40),
      })
      .returning({ id: t.exercises.id });
    const id = row!.id;
    list.push({ id, name: e.name, aliases: e.aliases ?? [] });
    const mids = e.muscles.map((m) => tax.muscles.get(m)!);
    const eids = e.equipment.map((q) => tax.equipment.get(q)!);
    if (mids.length) await db.insert(t.exerciseMuscles).values(mids.map((muscleId) => ({ exerciseId: id, muscleId })));
    if (eids.length) await db.insert(t.exerciseEquipment).values(eids.map((equipmentId) => ({ exerciseId: id, equipmentId })));
    musclesOf.set(id, mids);
    equipmentOf.set(id, eids);
  }
  const zoneOf = new Map((await db.select({ id: t.muscles.id, zone: t.muscles.zone }).from(t.muscles)).map((m) => [m.id, m.zone]));
  return { catalog: new Catalog(list), musclesOf, equipmentOf, zoneOf, variants: tax.variants };
}

// --- 4. Blocks: text → groups and caches -------------------------------------------

type Owner = { workoutBlockId: string } | { savedBlockId: string };

async function insertGroups(owner: Owner, groups: BlockGroupInput[], parentGroupId: string | null = null) {
  for (const [i, g] of groups.entries()) {
    const [row] = await db
      .insert(t.blockGroups)
      .values({
        ...owner,
        parentGroupId,
        position: i,
        kind: g.kind,
        type: g.type,
        rounds: g.rounds ?? null,
        label: g.label ?? null,
        notes: g.notes ?? null,
        format: g.kind === 'part' ? (g.format ?? null) : null,
        formatConfig: g.kind === 'part' ? (g.formatConfig ?? null) : null,
      })
      .returning({ id: t.blockGroups.id });
    const groupId = row!.id;
    if (g.items.length) {
      await db.insert(t.blockItems).values(
        g.items.map((it, j) => ({
          groupId,
          position: j,
          kind: it.kind,
          exerciseId: it.exerciseId ?? null,
          measure: it.measure ?? null,
          sets: it.sets ?? null,
          reps: it.reps ?? null,
          workSeconds: it.workSeconds ?? null,
          distanceMeters: it.distanceMeters ?? null,
          restBetweenSeconds: it.restBetweenSeconds ?? null,
          tempoOverride: it.tempoOverride ?? null,
          loadPrescription: it.loadPrescription ?? null,
          perSide: it.perSide,
          intervalIndex: it.intervalIndex ?? null,
          notes: it.notes ?? null,
        })),
      );
    }
    if (g.groups.length) await insertGroups(owner, g.groups, groupId);
  }
}

const exerciseIdsOf = (groups: BlockGroupInput[]): string[] =>
  groups.flatMap((g) => [...g.items.filter((it) => it.kind === 'exercise' && it.exerciseId).map((it) => it.exerciseId!), ...exerciseIdsOf(g.groups)]);

/** Parse a block's text (throws on an error: the seed's texts must be right), write its groups and return what the row caches. */
async function writeContent(content: Content, owner: Owner, text: string) {
  const parsed = parseRutina(text, { catalog: content.catalog });
  if (hasErrors(parsed)) {
    const errs = parsed.diagnostics.filter((d) => d.severity === 'error');
    throw new Error(`Texto con errores:\n${text}\n${errs.map((d) => `  línea ${d.line + 1}: ${d.message}`).join('\n')}`);
  }
  const input = toBlockInput(parsed);
  await insertGroups(owner, input.groups);
  const caches = blockCaches({ format: input.format, groups: input.groups });
  const goals: RutinaGoal[] = goalsFrom(parsed);
  return { ...caches, goals, groups: input.groups, exerciseIds: exerciseIdsOf(input.groups) };
}

// --- 5. Saved blocks ------------------------------------------------------------

async function createSavedBlock(content: Content, admin: string, spec: { name: string; text: string; at: Date }) {
  const [row] = await db
    .insert(t.savedBlocks)
    .values({ name: spec.name, sourceText: spec.text, createdAt: spec.at, updatedAt: spec.at })
    .returning({ id: t.savedBlocks.id });
  const id = row!.id;
  const c = await writeContent(content, { savedBlockId: id }, spec.text);
  const muscleIds = deriveMuscles(c.exerciseIds, (e) => content.musclesOf.get(e) ?? []).map((m) => m.muscleId);
  const equipmentIds = deriveEquipment(c.exerciseIds, (e) => content.equipmentOf.get(e) ?? []);
  const [rev] = await db
    .insert(t.blockRevisions)
    .values({ savedBlockId: id, number: 1, name: spec.name, sourceText: spec.text, videoAssetId: null, goals: c.goals, publishedAt: spec.at, publishedBy: admin })
    .returning({ id: t.blockRevisions.id });
  await db
    .update(t.savedBlocks)
    .set({ format: c.format, durationSeconds: c.durationSeconds, hasVideo: c.hasVideo, isGuided: c.isGuided, goals: c.goals, muscleIds, equipmentIds, currentRevisionId: rev!.id })
    .where(eq(t.savedBlocks.id, id));
  return { id, name: spec.name, revisionId: rev!.id };
}

// --- 6. Rutinas -------------------------------------------------------------------

type BlockSpec = { section: BlockSection; name?: string | null; text: string } | { section: BlockSection; name?: string | null; saved: { id: string; name: string } };

/** A variant of a rutina: its tags («Gym», «Casa»; none on one done anywhere) and its blocks. */
interface VariantSpec {
  tags?: string[];
  blocks: BlockSpec[];
}

interface WorkoutSpec {
  name: string;
  description?: string;
  difficulty?: Difficulty;
  listed?: boolean;
  status?: 'draft' | 'published';
  ownerProgramId?: string | null;
  ownerSkillId?: string | null;
  /** Its variants in order; at least one. */
  variants: VariantSpec[];
  at: Date;
}

interface SeededBlock {
  id: string;
  /** The variant it belongs to. */
  variantId: string;
  section: BlockSection;
  name: string | null;
  savedBlockId: string | null;
  /** The block's own content revision, or the saved block's. */
  revisionId: string | null;
  /** exercise id → the block's item ids (first occurrence first), for the sessions' marks. */
  itemsByExercise: Map<string, string[]>;
  goals: RutinaGoal[];
}

interface SeededWorkout {
  id: string;
  name: string;
  revisionId: string | null;
  /** Its variants in order, each with its blocks. */
  variants: { id: string; blocks: SeededBlock[] }[];
  /** Every variant's blocks, the first variant's first. */
  blocks: SeededBlock[];
}

const usedSlugs = new Set<string>();
const uniqueSlug = (name: string) => {
  const base = slugify(name);
  let s = base;
  for (let n = 2; usedSlugs.has(s); n += 1) s = `${base}-${n}`;
  usedSlugs.add(s);
  return s;
};

/** exercise id → item ids of a block (its own groups, or its saved block's). */
async function itemsOfBlock(owner: Owner): Promise<Map<string, string[]>> {
  const where = 'workoutBlockId' in owner ? eq(t.blockGroups.workoutBlockId, owner.workoutBlockId) : eq(t.blockGroups.savedBlockId, owner.savedBlockId);
  const rows = await db
    .select({ id: t.blockItems.id, exerciseId: t.blockItems.exerciseId })
    .from(t.blockItems)
    .innerJoin(t.blockGroups, eq(t.blockGroups.id, t.blockItems.groupId))
    .where(where)
    .orderBy(t.blockGroups.position, t.blockItems.position);
  const out = new Map<string, string[]>();
  for (const r of rows) if (r.exerciseId) out.set(r.exerciseId, [...(out.get(r.exerciseId) ?? []), r.id]);
  return out;
}

/** The live variants of a rutina, in order. */
const variantsOf = (workoutId: string) => db.select().from(t.workoutVariants).where(and(eq(t.workoutVariants.workoutId, workoutId), isNull(t.workoutVariants.deletedAt))).orderBy(t.workoutVariants.position);

/** Recompute a rutina's caches (each variant's, and the rutina's over them) and muscles from its blocks (own content and linked saved blocks). */
async function refreshWorkout(content: Content, workoutId: string) {
  const variants = await variantsOf(workoutId);
  const blocks = await db.select().from(t.workoutBlocks).where(eq(t.workoutBlocks.workoutId, workoutId)).orderBy(t.workoutBlocks.position);
  const savedIds = blocks.map((b) => b.savedBlockId).filter((x): x is string => !!x);
  const saved = savedIds.length ? await db.select().from(t.savedBlocks).where(inArray(t.savedBlocks.id, savedIds)) : [];
  const savedById = new Map(saved.map((s) => [s.id, s]));
  const effective = blocks.map((b) => (b.savedBlockId ? { ...b, ...pickCaches(savedById.get(b.savedBlockId)!) } : b));
  const main = effective.filter((b) => b.section === 'main');
  const perVariant = variants.map((v) => {
    const mine = effective.filter((b) => b.variantId === v.id);
    const mains = mine.filter((b) => b.section === 'main');
    const duration = mine.reduce((s, b) => s + (b.durationSeconds ?? 0), 0);
    return { id: v.id, format: mains.find((b) => b.format)?.format ?? null, estimatedDurationSeconds: duration > 0 ? duration : null, hasVideo: mine.some((b) => b.hasVideo), isGuided: mains.some((b) => b.isGuided) };
  });
  for (const { id, ...caches } of perVariant) await db.update(t.workoutVariants).set(caches).where(eq(t.workoutVariants.id, id));
  // What it works: the main blocks' exercises of every variant, its own and its saved blocks' alike.
  const ownMain = main.filter((b) => !b.savedBlockId).map((b) => b.id);
  const savedMain = main.map((b) => b.savedBlockId).filter((x): x is string => !!x);
  const items = [
    ...(ownMain.length
      ? await db
          .select({ exerciseId: t.blockItems.exerciseId })
          .from(t.blockItems)
          .innerJoin(t.blockGroups, eq(t.blockGroups.id, t.blockItems.groupId))
          .where(and(inArray(t.blockGroups.workoutBlockId, ownMain), eq(t.blockItems.kind, 'exercise')))
      : []),
    ...(savedMain.length
      ? await db
          .select({ exerciseId: t.blockItems.exerciseId })
          .from(t.blockItems)
          .innerJoin(t.blockGroups, eq(t.blockGroups.id, t.blockItems.groupId))
          .where(and(inArray(t.blockGroups.savedBlockId, savedMain), eq(t.blockItems.kind, 'exercise')))
      : []),
  ];
  const exerciseIds = items.map((i) => i.exerciseId).filter((x): x is string => !!x);
  const muscles = deriveMuscles(exerciseIds, (e) => content.musclesOf.get(e) ?? []);
  await db.delete(t.workoutMuscles).where(eq(t.workoutMuscles.workoutId, workoutId));
  if (muscles.length) await db.insert(t.workoutMuscles).values(muscles.map((m) => ({ workoutId, ...m })));
  await db
    .update(t.workouts)
    .set({
      format: perVariant[0]?.format ?? null,
      estimatedDurationSeconds: perVariant[0]?.estimatedDurationSeconds ?? null,
      hasVideo: perVariant.some((v) => v.hasVideo),
      isGuided: perVariant.some((v) => v.isGuided),
      fullBody: isFullBody(muscles, (id) => content.zoneOf.get(id) ?? null),
    })
    .where(eq(t.workouts.id, workoutId));
}

const pickCaches = (s: typeof t.savedBlocks.$inferSelect) => ({ format: s.format, durationSeconds: s.durationSeconds, hasVideo: s.hasVideo, isGuided: s.isGuided });

/**
 * Publish a rutina: a block revision for each own block whose content changed
 * (or has none yet) and a rutina revision when its details or block list
 * changed. Returns the ids the sessions pin.
 */
async function publishWorkout(workoutId: string, by: string, at: Date): Promise<SeededWorkout> {
  const [w] = await db.select().from(t.workouts).where(eq(t.workouts.id, workoutId));
  const variants = await variantsOf(workoutId);
  const blocks = await db.select().from(t.workoutBlocks).where(eq(t.workoutBlocks.workoutId, workoutId)).orderBy(t.workoutBlocks.position);
  const out: SeededBlock[] = [];
  for (const b of blocks) {
    let revisionId: string | null;
    if (b.savedBlockId) {
      const [s] = await db.select({ rev: t.savedBlocks.currentRevisionId }).from(t.savedBlocks).where(eq(t.savedBlocks.id, b.savedBlockId));
      revisionId = s?.rev ?? null;
    } else {
      const [cur] = b.currentRevisionId ? await db.select().from(t.blockRevisions).where(eq(t.blockRevisions.id, b.currentRevisionId)) : [];
      const same = cur && cur.sourceText === b.sourceText && cur.videoAssetId === b.videoAssetId && JSON.stringify(cur.goals) === JSON.stringify(b.goals) && cur.name === b.name;
      if (same) revisionId = cur.id;
      else {
        const [last] = await db
          .select({ n: sql<number>`coalesce(max(${t.blockRevisions.number}), 0)` })
          .from(t.blockRevisions)
          .where(eq(t.blockRevisions.workoutBlockId, b.id));
        const [rev] = await db
          .insert(t.blockRevisions)
          .values({ workoutBlockId: b.id, number: Number(last?.n ?? 0) + 1, name: b.name, sourceText: b.sourceText, videoAssetId: b.videoAssetId, goals: b.goals, publishedAt: at, publishedBy: by })
          .returning({ id: t.blockRevisions.id });
        revisionId = rev!.id;
        await db.update(t.workoutBlocks).set({ currentRevisionId: revisionId }).where(eq(t.workoutBlocks.id, b.id));
      }
    }
    out.push({
      id: b.id,
      variantId: b.variantId,
      section: b.section,
      name: b.name,
      savedBlockId: b.savedBlockId,
      revisionId,
      itemsByExercise: await itemsOfBlock(b.savedBlockId ? { savedBlockId: b.savedBlockId } : { workoutBlockId: b.id }),
      goals: b.goals,
    });
  }
  const tagRows = variants.length ? await db.select().from(t.workoutVariantTags).where(inArray(t.workoutVariantTags.workoutVariantId, variants.map((v) => v.id))) : [];
  const snapshot: WorkoutRevisionSnapshot = {
    name: w!.name,
    description: w!.description,
    difficulty: w!.difficulty,
    thumbnailAssetId: w!.thumbnailAssetId,
    posterAssetId: w!.posterAssetId,
    thumbnailCrop: w!.thumbnailCrop ?? null,
    posterCrop: w!.posterCrop ?? null,
    variants: variants.map((v, i) => ({
      workoutVariantId: v.id,
      position: i,
      variantIds: tagRows.filter((r) => r.workoutVariantId === v.id).map((r) => r.variantId).sort(),
      blocks: blocks.filter((b) => b.variantId === v.id).map((b) => ({ workoutBlockId: b.id, savedBlockId: b.savedBlockId, position: b.position, section: b.section, name: b.name, blockRevisionId: b.savedBlockId ? null : (out.find((x) => x.id === b.id)?.revisionId ?? null) })),
    })),
  };
  const [cur] = w!.currentRevisionId ? await db.select().from(t.workoutRevisions).where(eq(t.workoutRevisions.id, w!.currentRevisionId)) : [];
  let revisionId = cur?.id ?? null;
  if (!cur || JSON.stringify(cur.snapshot) !== JSON.stringify(snapshot)) {
    const [last] = await db
      .select({ n: sql<number>`coalesce(max(${t.workoutRevisions.number}), 0)` })
      .from(t.workoutRevisions)
      .where(eq(t.workoutRevisions.workoutId, workoutId));
    const [rev] = await db
      .insert(t.workoutRevisions)
      .values({ workoutId, number: Number(last?.n ?? 0) + 1, snapshot, publishedAt: at, publishedBy: by })
      .returning({ id: t.workoutRevisions.id });
    revisionId = rev!.id;
    await db.update(t.workouts).set({ currentRevisionId: revisionId, status: 'published', publishedAt: w!.publishedAt ?? at }).where(eq(t.workouts.id, workoutId));
  }
  return seeded(workoutId, w!.name, revisionId, variants, out);
}

/** A seeded rutina with its blocks grouped by variant. */
const seeded = (id: string, name: string, revisionId: string | null, variants: { id: string }[], blocks: SeededBlock[]): SeededWorkout => ({
  id,
  name,
  revisionId,
  variants: variants.map((v) => ({ id: v.id, blocks: blocks.filter((b) => b.variantId === v.id) })),
  blocks,
});

async function createWorkout(content: Content, admin: string, spec: WorkoutSpec): Promise<SeededWorkout> {
  const status = spec.status ?? 'published';
  const [row] = await db
    .insert(t.workouts)
    .values({
      slug: uniqueSlug(spec.name),
      name: spec.name,
      description: spec.description ?? null,
      difficulty: spec.difficulty ?? 'intermediate',
      listed: spec.listed ?? false,
      ownerProgramId: spec.ownerProgramId ?? null,
      ownerSkillId: spec.ownerSkillId ?? null,
      status,
      createdAt: spec.at,
      updatedAt: spec.at,
    })
    .returning({ id: t.workouts.id });
  const id = row!.id;
  const variantRows: { id: string }[] = [];
  for (const [vi, v] of spec.variants.entries()) {
    const [vr] = await db.insert(t.workoutVariants).values({ workoutId: id, position: vi, createdAt: spec.at, updatedAt: spec.at }).returning({ id: t.workoutVariants.id });
    variantRows.push(vr!);
    if (v.tags?.length) await db.insert(t.workoutVariantTags).values(v.tags.map((variantId) => ({ workoutVariantId: vr!.id, variantId })));
    for (const [i, b] of v.blocks.entries()) {
      const [blk] = await db
        .insert(t.workoutBlocks)
        .values({
          workoutId: id,
          variantId: vr!.id,
          position: i,
          section: b.section,
          name: b.name ?? null,
          savedBlockId: 'saved' in b ? b.saved.id : null,
          sourceText: 'text' in b ? b.text : null,
          createdAt: spec.at,
          updatedAt: spec.at,
        })
        .returning({ id: t.workoutBlocks.id });
      if ('text' in b) {
        const c = await writeContent(content, { workoutBlockId: blk!.id }, b.text);
        await db
          .update(t.workoutBlocks)
          .set({ format: c.format, durationSeconds: c.durationSeconds, hasVideo: c.hasVideo, isGuided: c.isGuided, goals: c.goals })
          .where(eq(t.workoutBlocks.id, blk!.id));
      }
    }
  }
  await refreshWorkout(content, id);
  if (status === 'published') return publishWorkout(id, admin, spec.at);
  const blocks = await db.select().from(t.workoutBlocks).where(eq(t.workoutBlocks.workoutId, id)).orderBy(t.workoutBlocks.position);
  return seeded(
    id,
    spec.name,
    null,
    variantRows,
    await Promise.all(
      blocks.map(async (b) => ({
        id: b.id,
        variantId: b.variantId,
        section: b.section,
        name: b.name,
        savedBlockId: b.savedBlockId,
        revisionId: null,
        itemsByExercise: await itemsOfBlock(b.savedBlockId ? { savedBlockId: b.savedBlockId } : { workoutBlockId: b.id }),
        goals: b.goals,
      })),
    ),
  );
}

/** Rewrite an own block's text (the editor saving it) and publish the rutina again. */
async function rewriteBlock(content: Content, admin: string, workout: SeededWorkout, blockId: string, text: string, at: Date): Promise<SeededWorkout> {
  await db.delete(t.blockGroups).where(eq(t.blockGroups.workoutBlockId, blockId));
  const c = await writeContent(content, { workoutBlockId: blockId }, text);
  await db
    .update(t.workoutBlocks)
    .set({ sourceText: text, format: c.format, durationSeconds: c.durationSeconds, hasVideo: c.hasVideo, isGuided: c.isGuided, goals: c.goals, updatedAt: at })
    .where(eq(t.workoutBlocks.id, blockId));
  await refreshWorkout(content, workout.id);
  await db.update(t.workouts).set({ updatedAt: at }).where(eq(t.workouts.id, workout.id));
  return publishWorkout(workout.id, admin, at);
}

// --- 7. Programs ------------------------------------------------------------------

/** A day: a rest, or one rutina (its variants are what the member picks between). */
type DaySpec = 'rest' | SeededWorkout;

interface SeededProgram {
  id: string;
  name: string;
  revisionId: string;
  /** Its days in order, each with its rutina. */
  days: { id: string; position: number; week: number; isRestDay: boolean; workoutId: string | null }[];
}

async function programDaysOf(programId: string) {
  const days = await db.select().from(t.programDays).where(eq(t.programDays.programId, programId)).orderBy(t.programDays.position);
  return days.map((d) => ({ id: d.id, position: d.position, week: d.week, isRestDay: d.isRestDay, workoutId: d.workoutId }));
}

/** The current revision of each of these rutinas. */
async function currentRevisionsOf(ids: (string | null)[]): Promise<Map<string, string | null>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  const rows = wanted.length ? await db.select({ id: t.workouts.id, revisionId: t.workouts.currentRevisionId }).from(t.workouts).where(inArray(t.workouts.id, wanted)) : [];
  return new Map(rows.map((r) => [r.id, r.revisionId]));
}

/** The structure only (the settings are live): the days with their rutinas, each at its version. */
async function programSnapshot(programId: string): Promise<ProgramRevisionSnapshot> {
  const days = await programDaysOf(programId);
  const revisions = await currentRevisionsOf(days.map((d) => d.workoutId));
  return { days: days.map((d) => ({ dayId: d.id, week: d.week, position: d.position, isRestDay: d.isRestDay, workoutId: d.isRestDay ? null : d.workoutId, workoutRevisionId: d.isRestDay ? null : (revisions.get(d.workoutId ?? '') ?? null) })) };
}

async function publishProgram(programId: string, by: string, at: Date): Promise<SeededProgram> {
  const snapshot = await programSnapshot(programId);
  const [p] = await db.select().from(t.programs).where(eq(t.programs.id, programId));
  const [cur] = p!.currentRevisionId ? await db.select().from(t.programRevisions).where(eq(t.programRevisions.id, p!.currentRevisionId)) : [];
  let revisionId = cur?.id ?? null;
  if (!cur || JSON.stringify(cur.snapshot) !== JSON.stringify(snapshot)) {
    const [last] = await db
      .select({ n: sql<number>`coalesce(max(${t.programRevisions.number}), 0)` })
      .from(t.programRevisions)
      .where(eq(t.programRevisions.programId, programId));
    const [rev] = await db
      .insert(t.programRevisions)
      .values({ programId, number: Number(last?.n ?? 0) + 1, snapshot, publishedAt: at, publishedBy: by })
      .returning({ id: t.programRevisions.id });
    revisionId = rev!.id;
    await db
      .update(t.programs)
      .set({ currentRevisionId: revisionId, status: 'published', publishedAt: p!.publishedAt ?? at, updatedAt: at })
      .where(eq(t.programs.id, programId));
  }
  return { id: programId, name: p!.name, revisionId: revisionId!, days: await programDaysOf(programId) };
}

// --- 8. Skills --------------------------------------------------------------------

interface LevelSpec {
  name: string;
  description: string;
  blocks: BlockSpec[];
}

interface SeededSkill {
  id: string;
  revisionId: string;
  levels: { id: string; name: string; workout: SeededWorkout; unlockGoals: SkillGoal[] }[];
}

/** A level's unlock goals: the goals of every block of its rutina, each with its block. */
const levelGoals = (w: SeededWorkout): SkillGoal[] => w.blocks.flatMap((b) => b.goals.map((g) => ({ ...g, workoutBlockId: b.id })));

async function publishSkill(skillId: string, by: string, at: Date): Promise<SeededSkill> {
  const [s] = await db.select().from(t.skills).where(eq(t.skills.id, skillId));
  const levels = await db.select().from(t.skillLevels).where(eq(t.skillLevels.skillId, skillId)).orderBy(t.skillLevels.position);
  const revisions = await currentRevisionsOf(levels.map((l) => l.workoutId));
  const snapshot: SkillRevisionSnapshot = {
    name: s!.name,
    description: s!.description,
    difficulty: s!.difficulty,
    thumbnailAssetId: s!.thumbnailAssetId,
    posterAssetId: s!.posterAssetId,
    trailerAssetId: s!.trailerAssetId,
    thumbnailCrop: s!.thumbnailCrop ?? null,
    posterCrop: s!.posterCrop ?? null,
    levels: levels.map((l) => ({ levelId: l.id, position: l.position, name: l.name, description: l.description, workoutId: l.workoutId, workoutRevisionId: revisions.get(l.workoutId) ?? null, unlockGoals: l.unlockGoals })),
  };
  const [cur] = s!.currentRevisionId ? await db.select().from(t.skillRevisions).where(eq(t.skillRevisions.id, s!.currentRevisionId)) : [];
  let revisionId = cur?.id ?? null;
  if (!cur || JSON.stringify(cur.snapshot) !== JSON.stringify(snapshot)) {
    const [last] = await db.select({ n: sql<number>`coalesce(max(${t.skillRevisions.number}), 0)` }).from(t.skillRevisions).where(eq(t.skillRevisions.skillId, skillId));
    const [rev] = await db
      .insert(t.skillRevisions)
      .values({ skillId, number: Number(last?.n ?? 0) + 1, snapshot, publishedAt: at, publishedBy: by })
      .returning({ id: t.skillRevisions.id });
    revisionId = rev!.id;
    await db.update(t.skills).set({ currentRevisionId: revisionId, status: 'published', publishedAt: s!.publishedAt ?? at, updatedAt: at }).where(eq(t.skills.id, skillId));
  }
  const out: SeededSkill['levels'] = [];
  for (const l of levels) {
    const w = await publishWorkout(l.workoutId, by, at);
    out.push({ id: l.id, name: l.name, workout: w, unlockGoals: l.unlockGoals });
  }
  return { id: skillId, revisionId: revisionId!, levels: out };
}

async function createSkill(content: Content, admin: string, spec: { name: string; description: string; difficulty: Difficulty; levels: LevelSpec[]; at: Date }): Promise<SeededSkill> {
  const [row] = await db
    .insert(t.skills)
    .values({ slug: slugify(spec.name), name: spec.name, description: spec.description, difficulty: spec.difficulty, status: 'published', createdAt: spec.at, updatedAt: spec.at })
    .returning({ id: t.skills.id });
  const id = row!.id;
  for (const [i, l] of spec.levels.entries()) {
    const w = await createWorkout(content, admin, {
      name: `${spec.name} · ${l.name}`,
      description: l.description,
      difficulty: spec.difficulty,
      listed: false,
      ownerSkillId: id,
      variants: [{ blocks: l.blocks }],
      at: spec.at,
    });
    await db.insert(t.skillLevels).values({ skillId: id, position: i, name: l.name, description: l.description, workoutId: w.id, unlockGoals: levelGoals(w) });
  }
  return publishSkill(id, admin, spec.at);
}

// --- 9. Sessions ------------------------------------------------------------------

interface Mark {
  exercise: string;
  round?: number;
  set?: number;
  reps?: number;
  seconds?: number;
  meters?: number;
  kg?: number;
}

async function logSession(
  content: Content,
  input: {
    userId: string;
    workout: SeededWorkout;
    block: SeededBlock;
    programDayId?: string | null;
    at: Date;
    minutes: number;
    rounds?: number | null;
    notes?: string | null;
    marks: Mark[];
  },
) {
  const started = input.at;
  const completed = new Date(started.getTime() + input.minutes * 60_000);
  const volume = input.marks.reduce((s, m) => s + (m.kg ?? 0) * (m.reps ?? 0), 0);
  const [log] = await db
    .insert(t.workoutLogs)
    .values({
      userId: input.userId,
      workoutId: input.workout.id,
      workoutVariantId: input.block.variantId,
      workoutRevisionId: input.workout.revisionId,
      workoutBlockId: input.block.id,
      blockRevisionId: input.block.revisionId,
      programDayId: input.programDayId ?? null,
      workoutName: input.workout.name,
      blockName: input.block.name,
      format: null,
      mode: 'guided',
      startedAt: started,
      completedAt: completed,
      durationSeconds: input.minutes * 60,
      roundsCompleted: input.rounds ?? null,
      totalVolume: volume > 0 ? volume : null,
      notes: input.notes ?? null,
      createdAt: completed,
      updatedAt: completed,
    })
    .returning({ id: t.workoutLogs.id });
  if (input.marks.length) {
    await db.insert(t.setResults).values(
      input.marks.map((m, i) => {
        const exerciseId = content.catalog.resolve(m.exercise).match?.id ?? null;
        return {
          workoutLogId: log!.id,
          exerciseId,
          exerciseName: content.catalog.resolve(m.exercise).match?.name ?? m.exercise,
          blockItemId: exerciseId ? (input.block.itemsByExercise.get(exerciseId)?.[0] ?? null) : null,
          position: i,
          round: m.round ?? null,
          setNumber: m.set ?? null,
          measure: m.seconds != null ? ('time' as const) : m.meters != null ? ('distance' as const) : ('reps' as const),
          reps: m.reps ?? null,
          seconds: m.seconds ?? null,
          distanceMeters: m.meters ?? null,
          loadKg: m.kg ?? null,
          createdAt: completed,
        };
      }),
    );
  }
  return log!.id;
}

/** A block of a rutina's variant (the first, Gym, unless told otherwise). */
const blockOf = (w: SeededWorkout, name: string | null, section: BlockSection = 'main', variant = 0) => {
  const b = w.variants[variant]?.blocks.find((x) => x.section === section && (name === null ? true : x.name === name));
  if (!b) throw new Error(`La rutina «${w.name}» no tiene el bloque ${name ?? section} en su variante ${variant + 1}`);
  return b;
};

// --- Run ----------------------------------------------------------------------------

async function main() {
  console.log('· Vaciando las tablas de contenido y progreso…');
  await truncate();
  console.log('· Usuarios…');
  const users = await seedUsers();
  const admin = users.admin;
  console.log('· Taxonomía y ejercicios…');
  const tax = await seedTaxonomy();
  const content = await seedExercises(tax);

  // Saved blocks: shared by the Gym and Casa rutinas, so nothing is written twice.
  console.log('· Bloques guardados…');
  const T0 = daysAgo(14, 10);
  const warmGeneral = await createSavedBlock(content, admin, {
    name: 'Calentamiento general',
    at: T0,
    text: `AMRAP 5 min
  20 Jumping jacks
  10 Sentadilla al aire
  Plancha 20s
  10 Círculos de brazos
`,
  });
  const warmShoulders = await createSavedBlock(content, admin, {
    name: 'Calentamiento de hombros',
    at: T0,
    text: `3 rondas
  15 Círculos de brazos
  10 Flexiones // lentas, a medio rango
  Plancha 20s
`,
  });
  const stretchGeneral = await createSavedBlock(content, admin, {
    name: 'Estiramiento general',
    at: T0,
    text: `Estiramiento de pectoral 30s c/lado
Estiramiento de dorsal 30s c/lado
Estiramiento de femorales 30s c/lado
Estiramiento de cuádriceps 30s c/lado
Postura del niño 1 min
`,
  });
  const hipMobility = await createSavedBlock(content, admin, {
    name: 'Movilidad de cadera',
    at: T0,
    text: `2 rondas
  10 Rotaciones de cadera c/lado
  10 Gato-camello
  Sentadilla profunda sostenida 30s
  10 Puente de glúteo
`,
  });

  // The program first (the rutinas are written in it), then its rutinas, each with a Gym and a Casa variant.
  console.log('· Programa y rutinas…');
  const [fuerzaRow] = await db
    .insert(t.programs)
    .values({
      slug: 'fuerza-base',
      name: 'Fuerza base',
      description: 'Cuatro semanas para ganar fuerza con barra, mancuernas y tu peso corporal. Las dos primeras semanas tienen cada día su alternativa en casa, con mancuernas, una banda y tu peso corporal.',
      difficulty: 'intermediate',
      status: 'published',
      createdAt: T0,
      updatedAt: T0,
    })
    .returning({ id: t.programs.id });
  const fuerzaId = fuerzaRow!.id;
  const GYM = content.variants.get('Gym')!;
  const CASA = content.variants.get('Casa')!;

  /** A rutina of the program with its Gym variant and its Casa one (the same saved blocks, other main blocks). */
  const pair = (name: string, gym: BlockSpec[], home: BlockSpec[], description?: string): WorkoutSpec => ({ name, description, difficulty: 'intermediate', ownerProgramId: fuerzaId, variants: [{ tags: [GYM], blocks: gym }, { tags: [CASA], blocks: home }], at: T0 });

  // Every format at least once across the Gym variants: Fuerza, AMRAP, EMOM, For time, Tabata, Circuito.
  let empujeA = await createWorkout(
    content,
    admin,
    pair(
      'Empuje A',
      [
        { section: 'warmup', saved: warmShoulders },
        {
          section: 'main',
          name: 'Fuerza',
          text: `Fuerza
  Press de banca 5x5 @60 kg desc 2 min
  Press militar 4x8 @40 kg desc 90s
  Fondos en paralelas 3x10

Objetivo
  Press de banca 1x5 @70 kg
`,
        },
        {
          section: 'main',
          name: 'Metcon',
          text: `AMRAP 12 min
  10 Flexiones
  15 Sentadilla al aire
  20 Jumping jacks
  // Ritmo constante: que no se rompa la técnica
`,
        },
        { section: 'cooldown', saved: stretchGeneral },
      ],
      [
        { section: 'warmup', saved: warmShoulders },
        {
          section: 'main',
          name: 'Fuerza',
          text: `Fuerza
  Flexiones 5x10 desc 90s tempo 0-3-1-1
  Press de hombros con mancuernas 4x10 @8 kg desc 60s
  Press francés 3x12 @6 kg
`,
        },
        {
          section: 'main',
          name: 'Metcon',
          text: `AMRAP 12 min
  8 Flexiones
  15 Sentadilla al aire
  20 Jumping jacks
`,
        },
        { section: 'cooldown', saved: stretchGeneral },
      ],
      'Pecho, hombros y tríceps: fuerza con barra y un metcon corto.',
    ),
  );
  const tironA = await createWorkout(
    content,
    admin,
    pair(
      'Tirón A',
      [
        { section: 'warmup', saved: warmGeneral },
        {
          section: 'main',
          name: 'Fuerza',
          text: `Fuerza
  Peso muerto 5x3 @100 kg desc 3 min
  Remo con barra 4x8 @50 kg desc 90s
`,
        },
        {
          section: 'main',
          name: 'Accesorio',
          text: `EMOM 10 min
  intervalo 1:
    5 Dominadas
  intervalo 2:
    10 Remo invertido
`,
        },
        { section: 'cooldown', saved: stretchGeneral },
      ],
      [
        { section: 'warmup', saved: warmGeneral },
        {
          section: 'main',
          name: 'Fuerza',
          text: `Fuerza
  Remo con mancuerna 4x10 c/lado @10 kg desc 60s
  Curl de bíceps 3x12 @6 kg
`,
        },
        {
          section: 'main',
          name: 'Accesorio',
          text: `EMOM 10 min
  intervalo 1:
    6 Dominadas con banda
  intervalo 2:
    12 Puente de glúteo
`,
        },
        { section: 'cooldown', saved: stretchGeneral },
      ],
      'Espalda y bíceps: peso muerto pesado y un EMOM de tirón.',
    ),
  );
  const piernasA = await createWorkout(
    content,
    admin,
    pair(
      'Piernas A',
      [
        { section: 'warmup', saved: hipMobility },
        {
          section: 'main',
          name: 'Fuerza',
          text: `Fuerza
  Sentadilla trasera 5x5 @80 kg desc 2 min tempo 0-3-1-1
  Zancadas 3x10 c/lado @16 kg
`,
        },
        {
          section: 'main',
          name: 'Metcon',
          text: `For time 3 rondas cap 15 min
  15 Swing con kettlebell @24 kg
  20 Sentadilla al aire
  10 Saltos al cajón
`,
        },
        { section: 'cooldown', saved: stretchGeneral },
      ],
      [
        { section: 'warmup', saved: hipMobility },
        {
          section: 'main',
          name: 'Fuerza',
          text: `Fuerza
  Goblet squat 5x12 @12 kg desc 90s
  Zancadas 3x12 c/lado
`,
        },
        {
          section: 'main',
          name: 'Metcon',
          text: `For time 3 rondas cap 15 min
  20 Sentadilla al aire
  15 Puente de glúteo
  10 Burpees
`,
        },
        { section: 'cooldown', saved: stretchGeneral },
      ],
      'Sentadilla pesada y un for time de piernas.',
    ),
  );
  const fullBodyA = await createWorkout(
    content,
    admin,
    pair(
      'Full body A',
      [
        { section: 'warmup', saved: warmGeneral },
        {
          section: 'main',
          name: null,
          text: `Circuito 4 rondas descanso 1 min
  10 Thruster @30 kg
  10 Burpees
  200 m Carrera
`,
        },
        {
          section: 'main',
          name: 'Core',
          text: `Tabata 8 x 20/10
  Plancha
  Mountain climbers
`,
        },
        { section: 'cooldown', saved: stretchGeneral },
      ],
      [
        { section: 'warmup', saved: warmGeneral },
        {
          section: 'main',
          name: null,
          text: `Circuito 4 rondas descanso 1 min
  12 Sentadilla al aire
  10 Flexiones
  10 Burpees
`,
        },
        {
          section: 'main',
          name: 'Core',
          text: `Tabata 8 x 20/10
  Plancha
  Hollow hold
`,
        },
        { section: 'cooldown', saved: stretchGeneral },
      ],
      'Todo el cuerpo en un circuito, y core al final.',
    ),
  );

  // Two rutinas of the catalog.
  // One variant for every place (Gym, Casa and Hotel at once): the same blocks anywhere.
  const cardio = await createWorkout(content, admin, {
    name: 'Cardio express',
    description: 'Veinte minutos para subir el pulso sin material.',
    difficulty: 'beginner',
    listed: true,
    at: T0,
    variants: [
      {
        tags: [GYM, CASA, content.variants.get('Hotel')!],
        blocks: [
          { section: 'warmup', saved: warmGeneral },
          {
            section: 'main',
            name: null,
            text: `EMOM 12 min
  intervalo 1:
    12 Burpees
  intervalo 2:
    20 Mountain climbers
  intervalo 3:
    15 Saltos al cajón
`,
          },
          { section: 'cooldown', saved: stretchGeneral },
        ],
      },
    ],
  });
  await createWorkout(content, admin, {
    name: 'Core en casa',
    description: 'Abdomen y lumbar en diez minutos.',
    difficulty: 'beginner',
    listed: true,
    at: T0,
    variants: [{ tags: [CASA], blocks: [
      {
        section: 'main',
        name: 'Core',
        text: `Tabata 8 x 20/10
  Plancha
  Hollow hold
  Elevaciones de piernas
  Mountain climbers

Objetivo
  Plancha 60s
`,
      },
      {
        section: 'main',
        name: 'Remate',
        text: `For time
  50 Elevaciones de piernas
  30 Burpees
`,
      },
    ] }],
  });

  // «Fuerza base» v1: four weeks, 4–7 days each; every training day's rutina has its Gym and its Casa variant.
  const fillDays = async (weeks: DaySpec[][]) => {
    let position = 0;
    for (const [week, days] of weeks.entries()) {
      for (const d of days) {
        await db.insert(t.programDays).values({ programId: fuerzaId, position, week, isRestDay: d === 'rest', workoutId: d === 'rest' ? null : d.id });
        position += 1;
      }
    }
  };
  await fillDays([
    [empujeA, tironA, 'rest', piernasA, 'rest', fullBodyA, 'rest'],
    [empujeA, tironA, 'rest', piernasA, fullBodyA],
    [empujeA, tironA, 'rest', piernasA, 'rest', fullBodyA, 'rest'],
    [empujeA, 'rest', tironA, 'rest', piernasA, fullBodyA],
  ]);
  const fuerzaV1 = await publishProgram(fuerzaId, admin, T0);

  // Skill «Dominadas» v1.
  console.log('· Skill «Dominadas»…');
  const dominadas = await createSkill(content, admin, {
    name: 'Dominadas',
    description: 'De colgarte de la barra a tu primera dominada estricta, en cuatro niveles.',
    difficulty: 'intermediate',
    at: T0,
    levels: [
      {
        name: 'Colgarse y remar',
        description: 'Agarre y espalda: remos invertidos y hollow.',
        blocks: [
          { section: 'warmup', saved: warmShoulders },
          {
            section: 'main',
            name: 'Fuerza',
            text: `Fuerza
  Remo invertido 4x8 desc 90s
  Hollow hold 3x30s desc 60s

Objetivo
  12 Remo invertido
  Hollow hold 45s
`,
          },
        ],
      },
      {
        name: 'Negativas',
        description: 'Bajar despacio desde arriba.',
        blocks: [
          { section: 'warmup', saved: warmShoulders },
          {
            section: 'main',
            name: 'Fuerza',
            text: `Fuerza
  Negativas de dominada 5x3 desc 2 min tempo 0-5-0-X
  Dominadas con banda 3x8 desc 90s

Objetivo
  5 Negativas de dominada
`,
          },
        ],
      },
      {
        name: 'Con banda',
        description: 'Dominadas completas con ayuda de la banda.',
        blocks: [
          { section: 'warmup', saved: warmShoulders },
          {
            section: 'main',
            name: 'Fuerza',
            text: `Fuerza
  Dominadas con banda 5x5 desc 2 min
  Remo invertido 3x12

Objetivo
  8 Dominadas con banda
`,
          },
        ],
      },
      {
        name: 'Dominadas',
        description: 'Estrictas, sin banda.',
        blocks: [
          { section: 'warmup', saved: warmShoulders },
          {
            section: 'main',
            name: 'Fuerza',
            text: `Fuerza
  Dominadas 5x3 desc 2 min
  Remo invertido 3x12

Objetivo
  5 Dominadas
`,
          },
        ],
      },
    ],
  });

  // --- Progress on v1, before the second revisions -------------------------------------
  console.log('· Progreso de Ana (v1)…');
  const ana = users.ana;
  const anaStart = daysAgo(10);
  const [anaFuerza] = await db
    .insert(t.programEnrollments)
    .values({ userId: ana, programId: fuerzaId, programRevisionId: fuerzaV1.revisionId, startDate: isoDay(anaStart), startPosition: 0, createdAt: anaStart, updatedAt: anaStart })
    .returning({ id: t.programEnrollments.id });
  void anaFuerza;
  /** Day `n` (1-based) of a week of a program. */
  const day = (p: SeededProgram, week: number, n: number) => p.days.filter((d) => d.week === week)[n - 1]!;
  // Week 1, day 1: Empuje A, the three blocks (warm-up, Fuerza on its first revision, Metcon).
  await logSession(content, { userId: ana, workout: empujeA, block: blockOf(empujeA, null, 'warmup'), programDayId: day(fuerzaV1, 0, 1).id, at: daysAgo(10, 18), minutes: 6, marks: [] });
  await logSession(content, {
    userId: ana,
    workout: empujeA,
    block: blockOf(empujeA, 'Fuerza'),
    programDayId: day(fuerzaV1, 0, 1).id,
    at: daysAgo(10, 18.2),
    minutes: 28,
    notes: 'El press militar costó en la última serie.',
    marks: [
      ...[1, 2, 3, 4, 5].map((set) => ({ exercise: 'Press de banca', set, reps: 5, kg: 60 })),
      ...[1, 2, 3, 4].map((set) => ({ exercise: 'Press militar', set, reps: set === 4 ? 6 : 8, kg: 40 })),
      ...[1, 2, 3].map((set) => ({ exercise: 'Fondos en paralelas', set, reps: 10 })),
    ],
  });
  await logSession(content, {
    userId: ana,
    workout: empujeA,
    block: blockOf(empujeA, 'Metcon'),
    programDayId: day(fuerzaV1, 0, 1).id,
    at: daysAgo(10, 18.7),
    minutes: 12,
    rounds: 6,
    marks: [
      { exercise: 'Flexiones', reps: 64 },
      { exercise: 'Sentadilla al aire', reps: 90 },
      { exercise: 'Jumping jacks', reps: 120 },
    ],
  });
  // Week 1, day 2: Tirón A (Fuerza and Accesorio).
  await logSession(content, {
    userId: ana,
    workout: tironA,
    block: blockOf(tironA, 'Fuerza'),
    programDayId: day(fuerzaV1, 0, 2).id,
    at: daysAgo(9, 18),
    minutes: 30,
    marks: [...[1, 2, 3, 4, 5].map((set) => ({ exercise: 'Peso muerto', set, reps: 3, kg: 100 })), ...[1, 2, 3, 4].map((set) => ({ exercise: 'Remo con barra', set, reps: 8, kg: 50 }))],
  });
  await logSession(content, {
    userId: ana,
    workout: tironA,
    block: blockOf(tironA, 'Accesorio'),
    programDayId: day(fuerzaV1, 0, 2).id,
    at: daysAgo(9, 18.6),
    minutes: 10,
    marks: [...[1, 3, 5, 7, 9].map((round) => ({ exercise: 'Dominadas', round, reps: 5 })), ...[2, 4, 6, 8, 10].map((round) => ({ exercise: 'Remo invertido', round, reps: 10 }))],
  });
  // Week 1, day 4: Piernas A (Fuerza and Metcon).
  await logSession(content, {
    userId: ana,
    workout: piernasA,
    block: blockOf(piernasA, 'Fuerza'),
    programDayId: day(fuerzaV1, 0, 4).id,
    at: daysAgo(7, 18),
    minutes: 32,
    marks: [...[1, 2, 3, 4, 5].map((set) => ({ exercise: 'Sentadilla trasera', set, reps: 5, kg: 80 })), ...[1, 2, 3].map((set) => ({ exercise: 'Zancadas', set, reps: 10, kg: 16 }))],
  });
  await logSession(content, {
    userId: ana,
    workout: piernasA,
    block: blockOf(piernasA, 'Metcon'),
    programDayId: day(fuerzaV1, 0, 4).id,
    at: daysAgo(7, 18.6),
    minutes: 13,
    rounds: 3,
    marks: [
      { exercise: 'Swing con kettlebell', reps: 45, kg: 24 },
      { exercise: 'Sentadilla al aire', reps: 60 },
      { exercise: 'Saltos al cajón', reps: 30 },
    ],
  });
  // Week 1, day 6: Full body A, the circuit.
  await logSession(content, {
    userId: ana,
    workout: fullBodyA,
    block: blockOf(fullBodyA, null),
    programDayId: day(fuerzaV1, 0, 6).id,
    at: daysAgo(5, 18),
    minutes: 22,
    rounds: 4,
    marks: [
      { exercise: 'Thruster', reps: 40, kg: 30 },
      { exercise: 'Burpees', reps: 40 },
      { exercise: 'Carrera', meters: 800 },
    ],
  });

  // --- Second revisions ----------------------------------------------------------------
  console.log('· Segundas versiones…');
  // Empuje A's Fuerza block changes (the bench gets heavier): a second block revision; the rutina revision stays.
  const T1 = daysAgo(4, 11);
  empujeA = await rewriteBlock(
    content,
    admin,
    empujeA,
    blockOf(empujeA, 'Fuerza').id,
    `Fuerza
  Press de banca 5x5 @62,5 kg desc 2 min
  Press militar 4x8 @40 kg desc 90s
  Fondos en paralelas 3x12

Objetivo
  Press de banca 1x5 @70 kg
`,
    T1,
  );

  // «Fuerza base» v2 (six days ago, now in the trash): week 1's last rest goes.
  {
    const w1 = fuerzaV1.days.filter((d) => d.week === 0);
    await db.delete(t.programDays).where(eq(t.programDays.id, w1[w1.length - 1]!.id));
  }
  const fuerzaV2 = await publishProgram(fuerzaId, admin, daysAgo(6, 12));
  // «Fuerza base» v3: in week 1 the rest moves before Piernas A → after it, and week 4's last day becomes «Cardio express».
  {
    const w1 = fuerzaV1.days.filter((d) => d.week === 0);
    const rest = w1[2]!;
    const piernas = w1[3]!;
    await db.update(t.programDays).set({ position: piernas.position }).where(eq(t.programDays.id, rest.id));
    await db.update(t.programDays).set({ position: rest.position }).where(eq(t.programDays.id, piernas.id));
    const w4 = fuerzaV1.days.filter((d) => d.week === 3);
    const last = w4[w4.length - 1]!;
    await db.update(t.programDays).set({ workoutId: cardio.id }).where(eq(t.programDays.id, last.id));
  }
  const fuerzaV3 = await publishProgram(fuerzaId, admin, T1);
  // v2 went to the trash five days ago (nobody was on it).
  await db.update(t.programRevisions).set({ deletedAt: daysAgo(5, 15) }).where(eq(t.programRevisions.id, fuerzaV2.revisionId));

  // «Dominadas» v2: level 3 asks for more.
  const level3 = dominadas.levels[2]!;
  const level3Workout = await rewriteBlock(
    content,
    admin,
    level3.workout,
    blockOf(level3.workout, 'Fuerza').id,
    `Fuerza
  Dominadas con banda 5x5 desc 2 min
  Remo invertido 3x12

Objetivo
  12 Dominadas con banda
`,
    daysAgo(2, 10),
  );
  await db.update(t.skillLevels).set({ unlockGoals: levelGoals(level3Workout) }).where(eq(t.skillLevels.id, level3.id));
  const dominadasV2 = await publishSkill(dominadas.id, admin, daysAgo(2, 10));

  // --- Progress after the second revisions -----------------------------------------------
  console.log('· Progreso de Ana (v1), Bruno (v3), Carla (Casa y skill)…');
  // Ana keeps following «Fuerza base» on v1 and does week 2, day 1 on the new Fuerza block (its second revision).
  await logSession(content, {
    userId: ana,
    workout: empujeA,
    block: blockOf(empujeA, 'Fuerza'),
    programDayId: day(fuerzaV1, 1, 1).id,
    at: daysAgo(3, 18),
    minutes: 29,
    marks: [...[1, 2, 3, 4, 5].map((set) => ({ exercise: 'Press de banca', set, reps: 5, kg: 62.5 })), ...[1, 2, 3, 4].map((set) => ({ exercise: 'Press militar', set, reps: 8, kg: 40 }))],
  });
  // Carla follows «Fuerza base» (on its live revision) doing the Casa variants.
  const carla = users.carla;
  const carlaCasaStart = daysAgo(3);
  await db.insert(t.programEnrollments).values({ userId: carla, programId: fuerzaId, programRevisionId: fuerzaV3.revisionId, startDate: isoDay(carlaCasaStart), startPosition: 0, createdAt: carlaCasaStart, updatedAt: carlaCasaStart });
  await logSession(content, {
    userId: carla,
    workout: empujeA,
    block: blockOf(empujeA, 'Fuerza', 'main', 1),
    programDayId: day(fuerzaV3, 0, 1).id,
    at: daysAgo(2, 8),
    minutes: 24,
    marks: [...[1, 2, 3, 4, 5].map((set) => ({ exercise: 'Flexiones', set, reps: 10 })), ...[1, 2, 3, 4].map((set) => ({ exercise: 'Press de hombros con mancuernas', set, reps: 10, kg: 8 }))],
  });

  // Bruno follows «Fuerza base» on v3, in the gym.
  const bruno = users.bruno;
  const brunoStart = daysAgo(3);
  await db.insert(t.programEnrollments).values({ userId: bruno, programId: fuerzaId, programRevisionId: fuerzaV3.revisionId, startDate: isoDay(brunoStart), startPosition: 0, createdAt: brunoStart, updatedAt: brunoStart });
  await logSession(content, {
    userId: bruno,
    workout: empujeA,
    block: blockOf(empujeA, 'Fuerza'),
    programDayId: day(fuerzaV3, 0, 1).id,
    at: daysAgo(3, 7),
    minutes: 30,
    marks: [...[1, 2, 3, 4, 5].map((set) => ({ exercise: 'Press de banca', set, reps: 5, kg: 70 })), ...[1, 2, 3, 4].map((set) => ({ exercise: 'Press militar', set, reps: 8, kg: 45 }))],
  });
  await logSession(content, {
    userId: bruno,
    workout: tironA,
    block: blockOf(tironA, 'Fuerza'),
    programDayId: day(fuerzaV3, 0, 2).id,
    at: daysAgo(2, 7),
    minutes: 31,
    marks: [...[1, 2, 3, 4, 5].map((set) => ({ exercise: 'Peso muerto', set, reps: 3, kg: 120 }))],
  });

  // Carla trains «Dominadas» on v1 with two levels open: level 1's goals met on one session, level 2 under way.
  const l1 = dominadas.levels[0]!;
  const l2 = dominadas.levels[1]!;
  await db.insert(t.skillProgress).values({ userId: carla, skillId: dominadas.id, skillRevisionId: dominadas.revisionId, unlockedLevelIds: [l1.id, l2.id], createdAt: daysAgo(9), updatedAt: daysAgo(6) });
  await logSession(content, {
    userId: carla,
    workout: l1.workout,
    block: blockOf(l1.workout, 'Fuerza'),
    at: daysAgo(9, 19),
    minutes: 20,
    marks: [...[1, 2, 3, 4].map((set) => ({ exercise: 'Remo invertido', set, reps: 8 })), ...[1, 2, 3].map((set) => ({ exercise: 'Hollow hold', set, seconds: 30 }))],
  });
  await logSession(content, {
    userId: carla,
    workout: l1.workout,
    block: blockOf(l1.workout, 'Fuerza'),
    at: daysAgo(6, 19),
    minutes: 21,
    marks: [...[1, 2, 3, 4].map((set) => ({ exercise: 'Remo invertido', set, reps: set === 1 ? 12 : 9 })), ...[1, 2, 3].map((set) => ({ exercise: 'Hollow hold', set, seconds: set === 1 ? 45 : 35 }))],
  });
  await logSession(content, {
    userId: carla,
    workout: l2.workout,
    block: blockOf(l2.workout, 'Fuerza'),
    at: daysAgo(4, 19),
    minutes: 22,
    marks: [...[1, 2, 3, 4, 5].map((set) => ({ exercise: 'Negativas de dominada', set, reps: 3 })), ...[1, 2, 3].map((set) => ({ exercise: 'Dominadas con banda', set, reps: 8 }))],
  });
  void dominadasV2;

  // A few likes and activity, so the home and the user pages have something to show.
  await db.insert(t.contentLikes).values([
    { userId: ana, kind: 'program', contentId: fuerzaId, createdAt: daysAgo(10) },
    { userId: carla, kind: 'skill', contentId: dominadas.id, createdAt: daysAgo(9) },
    { userId: bruno, kind: 'workout', contentId: cardio.id, createdAt: daysAgo(1) },
  ]);
  await db.insert(t.activityEvents).values([
    { userId: ana, kind: 'view_program', contentId: fuerzaId, contentName: 'Fuerza base', createdAt: daysAgo(10, 17) },
    { userId: bruno, kind: 'search', query: 'espalda', filters: [], results: 3, createdAt: daysAgo(3, 6) },
    { userId: carla, kind: 'view_skill', contentId: dominadas.id, contentName: 'Dominadas', createdAt: daysAgo(9, 18) },
  ]);

  // Sanity: nothing points at a rutina or block the live tables lost.
  const [orphans] = await db
    .select({ n: sql<number>`count(*)` })
    .from(t.workoutLogs)
    .where(isNull(t.workoutLogs.workoutBlockId));
  if (Number(orphans?.n ?? 0) > 0) throw new Error('Hay sesiones sin bloque');

  console.log('');
  console.log('✓ Base sembrada. Credenciales:');
  for (const u of Object.values(USERS)) console.log(`   ${u.role === 'admin' ? 'admin  ' : 'miembro'}  ${u.email}  ·  ${u.password}`);
  console.log('');
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
