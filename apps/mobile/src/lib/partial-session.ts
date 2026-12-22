// A session left half-way, as the API takes it: what was done so far, without
// an end (`completedAt: null`). It keeps the member's marks and shows in their
// history as incomplete, but counts for no day, no block and no «Hecho».
import type { CreateWorkoutLogInput, SetResultInput, WorkoutFormat } from '@dmtx/schemas';
import type { PartResult } from '../app/(app)/entrenar/[id]';
import { blockFields } from './blocks';
import type { PlayView } from './types';

/** The marks of the parts already done, then this part's so far, numbered in one list. */
export const joinResults = (previous: PartResult[], current: SetResultInput[]): SetResultInput[] => {
  let pos = 0;
  return [...previous.map((r) => r.results), current].flatMap((list) => list.map((x) => ({ ...x, position: pos++ })));
};

export function partialLog(input: {
  view: PlayView;
  programDayId: string | null;
  startedAt: number;
  /** Seconds trained so far (the parts done plus this one). */
  elapsed: number;
  format: WorkoutFormat | null;
  rounds: number | null;
  /** This part's marks so far. */
  results: SetResultInput[];
  /** The parts of the block already done. */
  previous: PartResult[];
}): CreateWorkoutLogInput {
  const results = joinResults(input.previous, input.results);
  const volume = results.reduce((s, r) => s + (r.reps ?? 0) * (r.loadKg ?? 0), 0) || null;
  return {
    workoutId: input.view.id,
    programDayId: input.programDayId,
    workoutName: input.view.name,
    ...blockFields(input.view),
    format: input.previous[0]?.format ?? input.format,
    mode: 'guided',
    startedAt: new Date(input.startedAt).toISOString(),
    completedAt: null,
    durationSeconds: input.previous.reduce((s, r) => s + r.durationSeconds, 0) + input.elapsed,
    roundsCompleted: input.rounds,
    totalVolume: volume,
    notes: null,
    results,
  };
}
