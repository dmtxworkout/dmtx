// The session being played, kept on the phone as it goes: which block, when it
// started, what was marked so far and where the player stands. One at a time.
// Leaving the player (or the app closing on it) keeps it: Inicio shows it under
// «Sesión en progreso» until the member goes on with it, finishes it there or
// drops it. Starting another one sends it to their history as it stands (a
// session without an end). One with nothing done yet is not kept.
import { useSyncExternalStore } from 'react';
import { File, Paths } from 'expo-file-system';
import type { CreateWorkoutLogInput } from '@dmtx/schemas';
import type { PartResult } from '../app/(app)/entrenar/[id]';
import { keepLog } from './pending-logs';
import { setResumePosition } from './resume';

/** Where the guided player (StepPlayer) stands, to resume there. */
export interface StepsSnapshot {
  kind: 'steps';
  index: number;
  round: number;
  elapsed: number;
  /** What was marked for each step, by its key (the same keys come back from `buildSession`). */
  marks: Record<string, { reps?: number; loadKg?: number; seconds?: number; distanceMeters?: number }>;
  /** Each pass as it went, for the player's list. */
  done: { itemId: string; round: number; set: number | null; result: { reps?: number; loadKg?: number; seconds?: number; distanceMeters?: number } | null }[];
  /** The last values entered per exercise (the drawer prefills them). */
  entered: Record<string, { reps?: number; weight?: number; meters?: number; seconds?: number }>;
  /** What was left of an EMOM's interval. */
  left: number | null;
}
/** Where the AMRAP player stands. */
export interface AmrapSnapshot {
  kind: 'amrap';
  rounds: number;
  remaining: number;
  elapsed: number;
}
/** Where a video class stands (its own player picks the place up from `resume.ts`). */
export interface ClassSnapshot {
  kind: 'class';
  seconds: number;
}
export type PlayerSnapshot = StepsSnapshot | AmrapSnapshot | ClassSnapshot;

export interface InProgress {
  workoutId: string;
  variantId: string | null;
  blockId: string;
  programDayId: string | null;
  /** The skill it is trained as a level of (null outside a skill). */
  skillId: string | null;
  /** The program, skill or rutina it belongs to («Fuerza base», «Core en casa»). */
  title: string;
  thumbnailUrl: string | null;
  startedAt: number;
  updatedAt: number;
  /** A block of several parts: the parts already done, and which one is playing. */
  partIndex: number;
  partResults: PartResult[];
  player: PlayerSnapshot | null;
  /** The session as it stands, without an end: what goes to the history. */
  partial: CreateWorkoutLogInput;
}

const file = () => new File(Paths.document, 'in-progress.json');

let current: InProgress | null = null;
let loaded = false;
// True while a player is on screen with it: nothing offers it meanwhile.
let active = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const f = file();
    if (f.exists) current = JSON.parse(f.textSync()) as InProgress;
  } catch {
    current = null;
  }
}
function persist() {
  try {
    const f = file();
    if (!current) {
      if (f.exists) f.delete();
      return;
    }
    if (!f.exists) f.create({ intermediates: true });
    f.write(JSON.stringify(current));
  } catch {
    // Disk trouble: it lives on in memory for this run.
  }
}

/** A class counts as begun from here on (opening it and leaving is not training). */
export const CLASS_BEGUN_SECONDS = 30;

/** Whether anything was done in it: without that there is nothing to go on with, nor to save. */
export function hasWork(s: InProgress): boolean {
  if (s.partResults.length) return true;
  const p = s.player;
  if (!p) return false;
  if (p.kind === 'steps') return p.done.length > 0 || p.round > 1;
  if (p.kind === 'amrap') return p.rounds > 0;
  return p.seconds >= CLASS_BEGUN_SECONDS;
}

/** The session kept on the phone, if any. */
export function getInProgress(): InProgress | null {
  load();
  return current;
}

/** A player took a session on (new, or picked up): it is the one kept; another one there was goes to the history. */
export function beginInProgress(s: InProgress) {
  load();
  if (current && (current.startedAt !== s.startedAt || current.blockId !== s.blockId)) void setAside();
  current = s;
  active = true;
  persist();
  emit();
}

/** The player moved on: what changed is written down. */
export function updateInProgress(patch: Partial<InProgress>) {
  if (!current) return;
  current = { ...current, ...patch, updatedAt: Date.now() };
  persist();
}

/** Finished, saved or dropped: nothing left to pick up. */
export function clearInProgress() {
  load();
  // A class left on purpose starts over next time.
  if (current?.player?.kind === 'class') setResumePosition(classKey(current.workoutId, current.blockId), null);
  current = null;
  active = false;
  persist();
  emit();
}

/** Where a class's place is kept (see `resume.ts`). */
export const classKey = (workoutId: string, blockId: string) => `${workoutId}#${blockId}`;

/** Nobody goes on with it: what was done goes to the history as incomplete (or waits on the phone without a connection). */
export async function setAside() {
  const s = getInProgress();
  clearInProgress();
  if (s && hasWork(s)) await keepLog(s.partial);
}

/** The player left the screen without finishing: it stays in progress, unless nothing was done. */
export function releaseInProgress() {
  if (current && !hasWork(current)) return clearInProgress();
  active = false;
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const kept = () => {
  const s = getInProgress();
  return s && hasWork(s) ? s : null;
};

/** The session in progress, to go on with (null while a player has it on screen). */
export function useKeptSession(): InProgress | null {
  return useSyncExternalStore(subscribe, () => (active ? null : kept()), () => null);
}

/** The rutina of the session in progress, on screen or not: the home does not recommend it. */
export function useRutinaInProgress(): string | null {
  return useSyncExternalStore(subscribe, () => kept()?.workoutId ?? null, () => null);
}

/** Back into it: the player opens at the step, round, clock and marks it was left at. */
export const hrefToResume = (s: InProgress) => ({
  pathname: '/(app)/entrenar/[id]' as const,
  params: {
    id: s.workoutId,
    block: s.blockId,
    resume: '1',
    ...(s.variantId ? { variant: s.variantId } : {}),
    ...(s.programDayId ? { day: s.programDayId } : {}),
    ...(s.skillId ? { skill: s.skillId } : {}),
  },
});
