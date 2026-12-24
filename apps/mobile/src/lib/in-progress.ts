// The session being played, kept on the phone as it goes: which block, when it
// started, what was marked so far and where the player stands. If the app is
// closed or crashes half-way, the next launch offers to pick it up where it was,
// to save what was done (a session without an end), or to drop it. One at a
// time: a new session replaces whatever was left. Cleared when the session is
// saved or the member leaves it on purpose.
import { useSyncExternalStore } from 'react';
import { File, Paths } from 'expo-file-system';
import type { CreateWorkoutLogInput } from '@dmtx/schemas';
import type { PartResult } from '../app/(app)/entrenar/[id]';
import type { MarkValues } from '../components/marks-sheet';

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
}
/** Where the AMRAP player stands. */
export interface AmrapSnapshot {
  kind: 'amrap';
  rounds: number;
  remaining: number;
  elapsed: number;
}
/** Where the EMOM player stands. */
export interface EmomSnapshot {
  kind: 'emom';
  current: number;
  remaining: number;
  elapsed: number;
  marks: Record<string, MarkValues>;
}
export type PlayerSnapshot = StepsSnapshot | AmrapSnapshot | EmomSnapshot;

export interface InProgress {
  workoutId: string;
  variantId: string | null;
  blockId: string;
  programDayId: string | null;
  /** The skill it is trained as a level of (missing in sessions kept before this was written down). */
  skillId?: string | null;
  /** For the prompt: the program, skill or rutina it belongs to («Fuerza base», «Core en casa»). */
  title: string;
  startedAt: number;
  updatedAt: number;
  /** A block of several parts: the parts already done, and which one is playing. */
  partIndex: number;
  partResults: PartResult[];
  player: PlayerSnapshot | null;
  /** What «Guardar lo que llevaba» sends: the session as it stands, without an end. */
  partial: CreateWorkoutLogInput;
}

const file = () => new File(Paths.document, 'in-progress.json');

let current: InProgress | null = null;
let loaded = false;
// True while a player is on screen with it: the prompt stays quiet.
let active = false;
// The member saw the prompt and went to the rutina's screen («Continuar»): the prompt
// stays quiet until the session is picked up or dropped; the screen offers «Reanudar».
let seen = false;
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

/** The session left half-way, if any. */
export function getInProgress(): InProgress | null {
  load();
  return current;
}

/** A player took a session on (new, or resumed): it is the one kept, and the prompt keeps quiet. */
export function beginInProgress(s: InProgress) {
  load();
  current = s;
  active = true;
  seen = false;
  persist();
  emit();
}

/** The player moved on: what changed is written down. */
export function updateInProgress(patch: Partial<InProgress>) {
  if (!current) return;
  current = { ...current, ...patch, updatedAt: Date.now() };
  persist();
}

/** Saved, or dropped on purpose: nothing left to pick up. */
export function clearInProgress() {
  load();
  current = null;
  active = false;
  seen = false;
  persist();
  emit();
}

/** The prompt was answered with «Continuar»: it is not shown again for this session; the rutina's screen takes over. */
export function acknowledgeInProgress() {
  seen = true;
  emit();
}

/** The player left the screen without finishing (back gesture, a crash caught late): what is kept may be offered again. */
export function releaseInProgress() {
  active = false;
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Whether the kept session is one to prompt for (there is one, no player has it on screen, and the prompt was not answered yet). */
export function useLeftover(): InProgress | null {
  return useSyncExternalStore(subscribe, () => (active || seen ? null : getInProgress()), () => null);
}

/** The kept session, for the rutina's screen to offer «Reanudar» (null while a player has it on screen). */
export function useKeptSession(): InProgress | null {
  return useSyncExternalStore(subscribe, () => (active ? null : getInProgress()), () => null);
}
