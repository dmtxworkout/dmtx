import type { SetResultInput } from '@dmtx/schemas';
import { flattenBlocks } from '../lib/blocks';
import { mmss } from '../lib/format';
import { formatWeight, weightToKg, type Units } from '../lib/units';
import type { SessionResult, WorkoutDetail } from '../lib/types';

/**
 * An AMRAP's score is one number: the reps done in all. From it, and the
 * round as written, come the rounds completed and the reps of the one left
 * half-way, and from those what each exercise got (the extra reps fall on
 * the exercises in order). A run or a hold counts as one rep of the round
 * (a 400 m run done three times is 1200 m). Exercises with a load keep the
 * weight used, which can be changed. The results it stores are one total per
 * exercise; the rows that ask for the total and the weights are built in
 * results-editor.tsx (`amrapEntries`).
 */

export interface AmrapItem {
  key: string;
  exerciseId: string;
  name: string;
  measure: 'reps' | 'time' | 'distance';
  /** Reps of this exercise in one round (a run or a hold: once per round). */
  perRound: number;
  /** What one of them is worth: metres of the run, seconds of the hold; 1 for reps. */
  unit: number;
  perSide: boolean;
  loadKg: number | null;
}

/** The round as written in the main work, in order (a block's rounds multiply its exercises). */
export function amrapItems(w: WorkoutDetail): AmrapItem[] {
  const out: AmrapItem[] = [];
  for (const b of flattenBlocks(w.blocks).filter((b) => (b.section ?? 'main') === 'main')) {
    const br = b.rounds && b.rounds > 0 ? b.rounds : 1;
    for (const it of b.items) {
      if (it.kind !== 'exercise' || !it.exercise || !it.exerciseId) continue;
      const measure = it.measure === 'time' ? 'time' : it.measure === 'distance' ? 'distance' : 'reps';
      const l = it.loadPrescription;
      out.push({
        key: it.id,
        exerciseId: it.exerciseId,
        name: it.exercise.name,
        measure,
        perRound: measure === 'reps' ? (it.reps ?? 0) * br : br,
        unit: measure === 'distance' ? (it.distanceMeters ?? 0) : measure === 'time' ? (it.workSeconds ?? 0) : 1,
        perSide: it.perSide,
        loadKg: l?.type === 'absolute' ? weightToKg(l.value, l.unit) : null,
      });
    }
  }
  return out;
}

export const roundReps = (items: AmrapItem[]) => items.reduce((s, it) => s + it.perRound, 0);

/** The AMRAP's time cap, in seconds: the rutina's, or its part's (a rutina with parts keeps it on the block). */
export function amrapCap(w: WorkoutDetail): number | null {
  const of = (c: unknown) => (c as { totalSeconds?: number } | null)?.totalSeconds ?? null;
  return of(w.formatConfig) ?? w.blocks.map((b) => (b.kind === 'part' && b.format === 'amrap' ? of(b.formatConfig) : null)).find((c) => c != null) ?? null;
}

/** Rounds completed, the reps of the last one, and each exercise's count, from the total. */
export function splitTotal(items: AmrapItem[], total: number): { rounds: number; extra: number; counts: number[] } {
  const per = roundReps(items);
  const rounds = per > 0 ? Math.floor(total / per) : 0;
  let extra = per > 0 ? total - rounds * per : total;
  const counts = items.map((it) => {
    const took = Math.min(it.perRound, extra);
    extra -= took;
    return rounds * it.perRound + took;
  });
  return { rounds, extra: per > 0 ? total - rounds * per : total, counts };
}

/** The total from the per-exercise totals of a session (reps, or runs and holds done). */
export function amrapTotal(items: AmrapItem[], results: (SessionResult | SetResultInput)[]): number {
  return items.reduce((sum, it, i) => {
    const r = results[i] ?? results.find((x) => x.exerciseId === it.exerciseId);
    if (!r) return sum;
    if (it.measure === 'distance') return sum + (it.unit ? Math.round((r.distanceMeters ?? 0) / it.unit) : 0);
    if (it.measure === 'time') return sum + (it.unit ? Math.round((r.seconds ?? 0) / it.unit) : 0);
    return sum + (r.reps ?? 0);
  }, 0);
}

/** The weights used, by item, as a session stored them (the prescribed where none). */
export function amrapWeights(items: AmrapItem[], results: (SessionResult | SetResultInput)[]): Record<string, number> {
  const out: Record<string, number> = {};
  items.forEach((it, i) => {
    const r = results[i] ?? results.find((x) => x.exerciseId === it.exerciseId);
    if (r?.loadKg != null) out[it.key] = r.loadKg;
  });
  return out;
}

/** One total per exercise, as stored. `weights`: the kg used, by item (the prescribed where none). */
export function amrapResults(items: AmrapItem[], total: number, weights: Record<string, number>): SetResultInput[] {
  const { counts } = splitTotal(items, total);
  return items.map((it, i) => ({
    exerciseId: it.exerciseId,
    exerciseName: it.name,
    position: i,
    measure: it.measure,
    reps: it.measure === 'reps' ? counts[i]! : null,
    seconds: it.measure === 'time' ? counts[i]! * it.unit : null,
    distanceMeters: it.measure === 'distance' ? counts[i]! * it.unit : null,
    loadKg: it.loadKg != null ? (weights[it.key] ?? it.loadKg) : null,
  }));
}

/** The round as written, one exercise per line: «5 Flexiones cerradas», «400 m Correr», «Plancha 0:30 @20 kg». */
export function amrapLines(items: AmrapItem[], units: Units): string[] {
  return items.map((it) => {
    const load = it.loadKg != null ? ` @${formatWeight(it.loadKg, units.weight)}` : '';
    if (it.measure === 'distance') return `${it.unit} m ${it.name}${load}`;
    if (it.measure === 'time') return `${it.name} ${mmss(it.unit)}${load}`;
    return `${it.perRound} ${it.name}${it.perSide ? ' c/lado' : ''}${load}`;
  });
}

/** What a total makes: «3 rondas + 5 reps». */
export function amrapSummary(items: AmrapItem[], total: number): string {
  const { rounds, extra } = splitTotal(items, total);
  return `${rounds} ${rounds === 1 ? 'ronda' : 'rondas'}${extra ? ` + ${extra} reps` : ''}`;
}

/** The round's worth, under the rutina as written: «15 reps por ronda» (and what a run or a hold counts as, when it has one). */
export function amrapPerRound(items: AmrapItem[]): string {
  const note = items.some((it) => it.measure !== 'reps') ? ' · una carrera o un aguante es 1 rep' : '';
  return `${roundReps(items)} reps por ronda${note}`;
}
