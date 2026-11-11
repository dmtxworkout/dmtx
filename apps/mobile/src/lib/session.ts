import type { FormatConfig, Tempo, WorkoutFormat } from '@dmtx/schemas';
import type { LastResult, PlayerExercise, WorkoutBlock, WorkoutDetail, WorkoutItem } from './types';
import { loadLabel } from './format';
import { weightToKg } from './units';

/**
 * The workout "engine": turns a rutina (format + blocks + items) into a flat,
 * playable sequence of steps. Each format decides how the exercises are
 * sequenced; the step screens (reps / time / rest / summary) are the same.
 *
 * Principle (matches packages/schemas/format-config.ts): `formatConfig` holds
 * the GLOBAL timing (AMRAP cap, EMOM interval, Tabata work/rest); sets/reps/load
 * on items hold the per-exercise prescription.
 */

export type StepMeasure = 'reps' | 'time' | 'distance';

export interface ExerciseStep {
  type: 'exercise';
  key: string;
  blockLabel: string;
  /** The block's own name as the admin wrote it («Triset»); null when it has none. */
  blockTitle: string | null;
  blockIndex: number;
  itemId: string;
  exerciseId: string;
  /** The exercise as the rutina screen shows it up close. */
  exercise: PlayerExercise | null;
  name: string;
  cue: string | null;
  demoVideoUrl: string | null;
  demoVideoAspect: number | null;
  thumbnailUrl: string | null;
  tempo: Tempo | null;
  measure: StepMeasure;
  targetReps: number | null;
  targetSeconds: number | null;
  targetDistance: number | null;
  loadLabel: string;
  loadKg: number | null;
  perSide: boolean;
  set: number | null;
  totalSets: number | null;
  /** The pass through its block («Ronda 2 de 3»); null when the block goes once. */
  round: number | null;
  rounds: number | null;
  /** For EMOM: reps to complete within the interval (shown alongside the timer). */
  withinReps: number | null;
  /** This user's most recent result for the exercise ("beat your last"). */
  last: LastResult | null;
}

export interface RestStep {
  type: 'rest';
  key: string;
  seconds: number;
  nextName: string | null;
}

export type Step = ExerciseStep | RestStep;

export type SessionMode = 'sequential' | 'amrap';

export interface Session {
  workoutId: string;
  name: string;
  format: WorkoutFormat | null;
  mode: SessionMode;
  /** Global countdown for time-capped formats (AMRAP); null otherwise. */
  capSeconds: number | null;
  /** Number of exercise steps in one circuit pass (AMRAP round detection). */
  circuitLength: number;
  steps: Step[];
}

function measureOf(item: WorkoutItem): StepMeasure {
  // Item's measure; if unset, infer from whichever target field is filled.
  const mt = item.measure;
  if (mt === 'time' || (mt == null && item.workSeconds != null)) return 'time';
  if (mt === 'distance' || (mt == null && item.distanceMeters != null)) return 'distance';
  return 'reps';
}

let counter = 0;
const nextKey = () => `s${counter++}`;

function exerciseStep(
  block: WorkoutBlock,
  blockIndex: number,
  item: WorkoutItem,
  set: number | null,
  totalSets: number | null,
  opts?: { measure?: StepMeasure; targetSeconds?: number | null; withinReps?: number | null; round?: number; rounds?: number },
): ExerciseStep {
  const measure = opts?.measure ?? measureOf(item);
  const load = item.loadPrescription;
  const loadKg = load?.type === 'absolute' ? weightToKg(load.value, load.unit) : null;
  return {
    type: 'exercise',
    key: nextKey(),
    blockLabel: block.label || `Bloque ${blockIndex + 1}`,
    blockTitle: block.label || null,
    blockIndex,
    itemId: item.id,
    exerciseId: item.exerciseId ?? '',
    exercise: item.exercise,
    name: item.exercise?.name ?? 'Ejercicio',
    cue: item.exercise?.cues?.[0] ?? plainLine(item.exercise?.description),
    demoVideoUrl: item.exercise?.demoVideoUrl ?? null,
    demoVideoAspect: item.exercise?.demoVideoAspect ?? null,
    thumbnailUrl: item.exercise?.thumbnailUrl ?? null,
    tempo: item.tempoOverride ?? item.exercise?.defaultTempo ?? null,
    measure,
    targetReps: measure === 'reps' ? item.reps : null,
    targetSeconds: opts?.targetSeconds !== undefined ? opts.targetSeconds : measure === 'time' ? item.workSeconds : null,
    targetDistance: measure === 'distance' ? item.distanceMeters : null,
    loadLabel: loadLabel(item.loadPrescription),
    loadKg,
    perSide: item.perSide,
    set,
    totalSets,
    round: opts?.rounds && opts.rounds > 1 ? (opts.round ?? 1) : null,
    rounds: opts?.rounds && opts.rounds > 1 ? opts.rounds : null,
    withinReps: opts?.withinReps ?? null,
    last: item.exercise?.lastResult ?? null,
  };
}

const restStep = (seconds: number, nextName: string | null): RestStep => ({
  type: 'rest',
  key: nextKey(),
  seconds,
  nextName,
});

/** Exercise items across all (group) blocks, in order (one circuit pass). */
function circuit(workout: WorkoutDetail): WorkoutItem[] {
  return workout.blocks
    .filter((b) => b.kind !== 'rest')
    .flatMap((b) => b.items)
    .filter((it) => it.kind === 'exercise');
}

function firstName(workout: WorkoutDetail, fromBlock: number, fromItem: number): string | null {
  const b = workout.blocks[fromBlock];
  return b?.items[fromItem]?.exercise?.name ?? null;
}

/** Sequential formats: expand blocks → rounds → items → sets, honouring rests. */
function buildSequential(workout: WorkoutDetail, defaultRounds: number): Step[] {
  const steps: Step[] = [];
  workout.blocks.forEach((block, bi) => {
    // A rest block: a single rest between groups.
    if (block.kind === 'rest') {
      const dur = block.items[0]?.workSeconds;
      if (dur) steps.push(restStep(dur, firstName(workout, bi + 1, 0)));
      return;
    }
    const rounds = block.rounds && block.rounds > 0 ? block.rounds : defaultRounds;
    for (let r = 0; r < rounds; r += 1) {
      block.items.forEach((item) => {
        if (item.kind === 'rest') {
          if (item.workSeconds) steps.push(restStep(item.workSeconds, null));
          return;
        }
        const totalSets = item.sets && item.sets > 1 ? item.sets : 1;
        for (let s = 0; s < totalSets; s += 1) {
          steps.push(exerciseStep(block, bi, item, totalSets > 1 ? s + 1 : null, totalSets > 1 ? totalSets : null, { round: r + 1, rounds }));
          if (item.restBetweenSeconds && s < totalSets - 1) {
            // Between-set rest names the upcoming set, e.g. "Sentadilla · Serie 3".
            const nm = item.exercise?.name ?? null;
            steps.push(restStep(item.restBetweenSeconds, nm ? `${nm} · Serie ${s + 2}` : null));
          }
        }
      });
    }
  });
  return steps;
}

function config<T extends FormatConfig['format']>(
  workout: WorkoutDetail,
  format: T,
): Extract<FormatConfig, { format: T }> | null {
  const fc = workout.formatConfig as FormatConfig | null;
  return fc && fc.format === format ? (fc as Extract<FormatConfig, { format: T }>) : null;
}

/** A description's first line without its Markdown marks: the player's one-line cue when there is no other. */
function plainLine(md: string | null | undefined): string | null {
  const line = (md ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)/, '').replace(/\*\*|~~|[*_]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim())
    .find(Boolean);
  return line || null;
}

export function buildSession(workout: WorkoutDetail): Session {
  counter = 0;
  const base = {
    workoutId: workout.id,
    name: workout.name,
    format: workout.format,
  };

  // Nothing written (a video-only rutina) → no steps.
  if (!workout.blocks.length) {
    return { ...base, mode: 'sequential', capSeconds: null, circuitLength: 0, steps: [] };
  }

  switch (workout.format) {
    case 'amrap': {
      const cfg = config(workout, 'amrap');
      const steps = circuit(workout).map((item) => {
        const b = workout.blocks.find((bl) => bl.items.includes(item))!;
        const bi = workout.blocks.indexOf(b);
        return exerciseStep(b, bi, item, null, null);
      });
      return {
        ...base,
        mode: 'amrap',
        capSeconds: cfg?.totalSeconds ?? workout.estimatedDurationSeconds ?? null,
        circuitLength: steps.length,
        steps,
      };
    }

    case 'tabata': {
      const cfg = config(workout, 'tabata');
      const items = circuit(workout);
      const steps: Step[] = [];
      const rounds = cfg?.rounds ?? 8;
      const work = cfg?.workSeconds ?? 20;
      const rest = cfg?.restSeconds ?? 10;
      for (let r = 0; r < rounds; r += 1) {
        const item = items[r % Math.max(1, items.length)];
        if (!item) break;
        const b = workout.blocks.find((bl) => bl.items.includes(item))!;
        steps.push(exerciseStep(b, workout.blocks.indexOf(b), item, r + 1, rounds, { measure: 'time', targetSeconds: work }));
        if (rest > 0 && r < rounds - 1) {
          const nextItem = items[(r + 1) % Math.max(1, items.length)];
          steps.push(restStep(rest, nextItem?.exercise?.name ?? null));
        }
      }
      return { ...base, mode: 'sequential', capSeconds: null, circuitLength: 0, steps };
    }

    case 'emom': {
      const cfg = config(workout, 'emom');
      const steps: Step[] = [];
      const rounds = cfg?.rounds ?? 1; // total intervals
      const interval = cfg?.intervalSeconds ?? 60;
      // One SLOT per interval, rotating: a slot is a block ("min 2:" + its
      // exercises) or a loose exercise. The first exercise of the slot carries
      // the interval timer; the rest of the slot follows as untimed steps.
      const slots = workout.blocks
        .map((b) => ({ b, items: b.items.filter((it) => it.kind === 'exercise'), slot: 0 }))
        .filter((s) => s.items.length > 0)
        .map((s, i) => ({ ...s, slot: s.items[0]!.intervalIndex ?? i }))
        .sort((a, b) => a.slot - b.slot);
      for (let i = 0; i < rounds; i += 1) {
        const s = slots[i % Math.max(1, slots.length)];
        if (!s) break;
        const bi = workout.blocks.indexOf(s.b);
        s.items.forEach((item, j) => {
          steps.push(
            exerciseStep(s.b, bi, item, null, null, j === 0
              ? { measure: 'time', targetSeconds: interval, withinReps: item.reps }
              : {}),
          );
        });
      }
      return { ...base, mode: 'sequential', capSeconds: null, circuitLength: 0, steps };
    }

    case 'circuit': {
      const cfg = config(workout, 'circuit');
      // A time cap ends the session when it runs out (the player counts it down).
      return { ...base, mode: 'sequential', capSeconds: cfg?.timeCapSeconds ?? null, circuitLength: 0, steps: buildSequential(workout, cfg?.rounds ?? 1) };
    }
    case 'for_time': {
      const cfg = config(workout, 'for_time');
      return { ...base, mode: 'sequential', capSeconds: cfg?.timeCapSeconds ?? null, circuitLength: 0, steps: buildSequential(workout, cfg?.rounds ?? 1) };
    }
    case 'chipper': {
      const cfg = config(workout, 'chipper');
      return { ...base, mode: 'sequential', capSeconds: cfg?.timeCapSeconds ?? null, circuitLength: 0, steps: buildSequential(workout, 1) };
    }
    default:
      // strength or unspecified → one pass, honour item sets.
      return { ...base, mode: 'sequential', capSeconds: null, circuitLength: 0, steps: buildSequential(workout, 1) };
  }
}
