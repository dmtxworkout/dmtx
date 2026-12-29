import type { FormatConfig, Tempo, WorkoutFormat } from '@dmtx/schemas';
import type { BlockGroup, LastResult, PlayView, PlayerExercise, WorkoutItem } from './types';
import { loadLabel } from './format';
import { weightToKg } from './units';

/**
 * The workout "engine": turns a block's view (format + groups + items) into a
 * flat, playable sequence of steps. Each format decides how the exercises are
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
  /** What the step's mark records: its measure, except a Tabata interval, timed but scored in reps. */
  scoreMeasure: StepMeasure;
  targetReps: number | null;
  targetSeconds: number | null;
  targetDistance: number | null;
  loadLabel: string;
  loadKg: number | null;
  perSide: boolean;
  set: number | null;
  totalSets: number | null;
  /** The pass through its block («Ronda 2 de 3»), or an EMOM's interval; null when the block goes once. */
  round: number | null;
  rounds: number | null;
  /** This user's most recent result for the exercise ("beat your last"). */
  last: LastResult | null;
}

export interface RestStep {
  type: 'rest';
  key: string;
  seconds: number;
  nextName: string | null;
  /** The rest as written in the rutina (a rest line or a rest block): where it sits, so the list can show it. Null for a rest between sets. */
  blockIndex: number | null;
  itemId: string | null;
  round: number | null;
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
  /** An EMOM or a Tabata: how many intervals it has (each step's `round` is its interval). */
  intervals?: number;
  /** How long an EMOM's interval is. Its clock runs over the interval's steps, whose rests have no time of their own (`seconds` 0). */
  intervalSeconds?: number;
  steps: Step[];
}

function measureOf(item: WorkoutItem): StepMeasure {
  // Item's measure; if unset, infer from whichever target field is filled.
  const mt = item.measure;
  if (mt === 'time' || (mt == null && item.workSeconds != null)) return 'time';
  if (mt === 'distance' || (mt == null && item.distanceMeters != null)) return 'distance';
  return 'reps';
}

/**
 * What an exercise's mark measures: what the line prescribed (reps, a time, a
 * distance); a bare name, what the exercise itself is measured in (a hold in
 * time, a run in metres, else reps). A Tabata's «Plancha» asks seconds held.
 */
export function scoreMeasureOf(item: WorkoutItem): StepMeasure {
  if (item.reps != null) return 'reps';
  if (item.workSeconds != null) return 'time';
  if (item.distanceMeters != null) return 'distance';
  return item.exercise?.measure ?? (item.measure === 'distance' ? 'distance' : 'reps');
}

let counter = 0;
const nextKey = () => `s${counter++}`;

function exerciseStep(
  block: BlockGroup,
  blockIndex: number,
  item: WorkoutItem,
  set: number | null,
  totalSets: number | null,
  opts?: { measure?: StepMeasure; scoreMeasure?: StepMeasure; targetSeconds?: number | null; round?: number; rounds?: number },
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
    scoreMeasure: opts?.scoreMeasure ?? scoreMeasureOf(item),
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
    last: item.exercise?.lastResult ?? null,
  };
}

const restStep = (
  seconds: number,
  nextName: string | null,
  at?: { blockIndex: number; itemId: string; round: number | null },
): RestStep => ({
  type: 'rest',
  key: nextKey(),
  seconds,
  nextName,
  blockIndex: at?.blockIndex ?? null,
  itemId: at?.itemId ?? null,
  round: at?.round ?? null,
});

/** Exercise items across all (group) blocks, in order (one circuit pass). */
function circuit(workout: PlayView): WorkoutItem[] {
  return workout.blocks
    .filter((b) => b.kind !== 'rest')
    .flatMap((b) => b.items)
    .filter((it) => it.kind === 'exercise');
}

function firstName(workout: PlayView, fromBlock: number, fromItem: number): string | null {
  const b = workout.blocks[fromBlock];
  return b?.items[fromItem]?.exercise?.name ?? null;
}

/** Sequential formats: expand blocks → rounds → items → sets, honouring rests. */
function buildSequential(workout: PlayView, defaultRounds: number): Step[] {
  const steps: Step[] = [];
  workout.blocks.forEach((block, bi) => {
    // A rest block: a single rest between groups.
    if (block.kind === 'rest') {
      const first = block.items[0];
      if (first?.workSeconds) steps.push(restStep(first.workSeconds, firstName(workout, bi + 1, 0), { blockIndex: bi, itemId: first.id, round: null }));
      return;
    }
    const rounds = block.rounds && block.rounds > 0 ? block.rounds : defaultRounds;
    for (let r = 0; r < rounds; r += 1) {
      block.items.forEach((item, ii) => {
        if (item.kind === 'rest') {
          // A rest closing the block («3 rondas, descanso 45s») is between rounds: none after the last.
          if (ii === block.items.length - 1 && r === rounds - 1) return;
          if (item.workSeconds) steps.push(restStep(item.workSeconds, null, { blockIndex: bi, itemId: item.id, round: rounds > 1 ? r + 1 : null }));
          return;
        }
        const totalSets = item.sets && item.sets > 1 ? item.sets : 1;
        for (let s = 0; s < totalSets; s += 1) {
          steps.push(exerciseStep(block, bi, item, totalSets > 1 ? s + 1 : null, totalSets > 1 ? totalSets : null, { round: r + 1, rounds }));
          if (item.restBetweenSeconds && s < totalSets - 1) {
            // Between-set rest names the upcoming set (read as a round): "Sentadilla · Ronda 3".
            const nm = item.exercise?.name ?? null;
            // Placed after its exercise, so the player's list shows it once as a rest row.
            steps.push(
              restStep(item.restBetweenSeconds, nm ? `${nm} · ${rounds > 1 ? 'Serie' : 'Ronda'} ${s + 2}` : null, {
                blockIndex: bi,
                itemId: `${item.id}:rest`,
                round: rounds > 1 ? r + 1 : null,
              }),
            );
          }
        }
      });
    }
  });
  // Nothing to rest for once the last exercise is done.
  while (steps.length && steps[steps.length - 1]!.type === 'rest') steps.pop();
  return steps;
}

function config<T extends FormatConfig['format']>(
  workout: PlayView,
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

export function buildSession(workout: PlayView): Session {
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
        // Each interval is a round of the Tabata: 20 s on the clock, scored by the reps done in them (a hold, by the seconds held).
        steps.push(
          exerciseStep(b, workout.blocks.indexOf(b), item, null, null, { measure: 'time', scoreMeasure: scoreMeasureOf(item), targetSeconds: work, round: r + 1, rounds }),
        );
        if (rest > 0 && r < rounds - 1) {
          const nextItem = items[(r + 1) % Math.max(1, items.length)];
          steps.push({ ...restStep(rest, nextItem?.exercise?.name ?? null), round: r + 1 });
        }
      }
      return { ...base, mode: 'sequential', capSeconds: null, circuitLength: 0, intervals: rounds, steps };
    }

    case 'emom': {
      const cfg = config(workout, 'emom');
      const steps: Step[] = [];
      const total = cfg?.rounds && cfg.rounds > 0 ? cfg.rounds : 1;
      const seconds = cfg?.intervalSeconds && cfg.intervalSeconds > 0 ? cfg.intervalSeconds : 60;
      // One SLOT per interval, rotating: a slot is a group ("min 2:" + its exercises) or a loose exercise.
      // Its exercises go one after the other on the interval's clock, and what is left of it is the rest.
      const slots = workout.blocks
        .map((b) => ({ b, items: b.items.filter((it) => it.kind === 'exercise' && it.exercise) }))
        .filter((s) => s.items.length > 0)
        .map((s, i) => ({ ...s, slot: s.items[0]!.intervalIndex ?? i }))
        .sort((a, b) => a.slot - b.slot);
      for (let i = 0; slots.length && i < total; i += 1) {
        const s = slots[i % slots.length]!;
        const bi = workout.blocks.indexOf(s.b);
        for (const item of s.items) steps.push({ ...exerciseStep(s.b, bi, item, null, null), round: i + 1, rounds: total });
        // Nothing to rest for after the last one.
        if (i < total - 1) steps.push({ ...restStep(0, slots[(i + 1) % slots.length]!.items[0]!.exercise!.name), round: i + 1 });
      }
      return { ...base, mode: 'sequential', capSeconds: null, circuitLength: 0, intervals: total, intervalSeconds: seconds, steps };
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
