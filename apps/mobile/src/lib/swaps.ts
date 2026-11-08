import { useSyncExternalStore } from 'react';
import type { PlayerExercise, WorkoutBlock, WorkoutDetail } from './types';

// The exercises a member swapped for one of their alternatives, per rutina and
// item: the rutina screen sets them, the player plays (and logs) the swap.
// Kept while the app is open.
type Swaps = Record<string, PlayerExercise>;
const byWorkout = new Map<string, Swaps>();
const listeners = new Set<() => void>();
const EMPTY: Swaps = {};

function emit() {
  for (const l of listeners) l();
}

export function swapExercise(workoutId: string, itemId: string, exercise: PlayerExercise | null) {
  const next = { ...(byWorkout.get(workoutId) ?? {}) };
  if (exercise) next[itemId] = exercise;
  else delete next[itemId];
  byWorkout.set(workoutId, next);
  emit();
}

/** A rutina's swaps, item id → the exercise done instead. */
export function useSwaps(workoutId: string): Swaps {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => byWorkout.get(workoutId) ?? EMPTY,
  );
}

/** The rutina with each swapped item doing its alternative (same prescription). */
export function applySwaps(w: WorkoutDetail, swaps: Swaps): WorkoutDetail {
  if (Object.keys(swaps).length === 0) return w;
  const swapBlocks = (blocks: WorkoutBlock[]): WorkoutBlock[] =>
    blocks.map((b) => ({
      ...b,
      items: b.items.map((it) => {
        const ex = swaps[it.id];
        return ex ? { ...it, exerciseId: ex.id, exercise: { ...ex, alternatives: it.exercise?.alternatives } } : it;
      }),
      blocks: swapBlocks(b.blocks),
    }));
  return { ...w, blocks: swapBlocks(w.blocks) };
}
