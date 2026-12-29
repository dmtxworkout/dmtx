// Sessions finished without a connection. Saving a session tries the API; when
// the request can't get through (no network, not an answer from the server),
// the session is kept in a JSON file in the app's documents and sent when the
// app comes back to the front or starts again. The API keeps a session sent
// twice once (same rutina, same start and end), so a retry after a lost answer
// is harmless.
import { AppState } from 'react-native';
import { File, Paths } from 'expo-file-system';
import type { QueryClient } from '@tanstack/react-query';
import type { CreateWorkoutLogInput, SkillGoal } from '@dmtx/schemas';
import { ApiError, api } from './api';
import type { LevelUnlocked, SkillCompleted } from './types';

let queue: CreateWorkoutLogInput[] = [];
let initialized = false;
let flushing = false;
let client: QueryClient | null = null;
const file = () => new File(Paths.document, 'pending-logs.json');

function save() {
  try {
    const f = file();
    if (!f.exists) f.create({ intermediates: true });
    f.write(JSON.stringify(queue));
  } catch {
    // Disk trouble: the sessions live on in memory for this run.
  }
}

function load() {
  try {
    const f = file();
    if (f.exists) {
      const p = JSON.parse(f.textSync()) as unknown;
      if (Array.isArray(p)) queue = p as CreateWorkoutLogInput[];
    }
  } catch {
    // Unreadable file: nothing pending.
  }
}

/**
 * Save a finished session. Resolves `{ queued: true }` when it was kept on the
 * phone to send later; an answer from the server that refuses it still throws.
 * Sent at once, it brings what the session opened (a skill level) or completed (a skill), and the
 * screens that follow sessions (progress, skills, programs, home) refetch.
 */
export async function saveLog(
  payload: CreateWorkoutLogInput,
): Promise<{ queued: boolean; id: string | null; unlocked: LevelUnlocked | null; completed: SkillCompleted | null; goalsReached: SkillGoal[] }> {
  try {
    const res = await api.saveLog(payload);
    void client?.invalidateQueries();
    return { queued: false, id: res.id, unlocked: res.unlocked ?? null, completed: res.completed ?? null, goalsReached: res.goalsReached ?? [] };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    queue = [...queue, payload];
    save();
    return { queued: true, id: null, unlocked: null, completed: null, goalsReached: [] };
  }
}

/** Save a session nobody is looking at: when the server is having trouble it waits on the phone too, instead of being lost. */
export async function keepLog(payload: CreateWorkoutLogInput): Promise<void> {
  try {
    await saveLog(payload);
  } catch (e) {
    if (!(e instanceof ApiError) || (e.status < 500 && e.status !== 401)) return;
    queue = [...queue, payload];
    save();
  }
}

/**
 * Correct a session still waiting on the phone (its marks, say, from the
 * summary): the one with that rutina and start is replaced with the patch
 * applied. True when one was found.
 */
export function amendPendingLog(
  match: { workoutId: string; workoutBlockId?: string | null; startedAt: string | null | undefined },
  patch: Partial<CreateWorkoutLogInput>,
): boolean {
  const i = queue.findIndex(
    (p) => p.workoutId === match.workoutId && (p.workoutBlockId ?? null) === (match.workoutBlockId ?? null) && (p.startedAt ?? null) === (match.startedAt ?? null),
  );
  if (i < 0) return false;
  queue = queue.map((p, k) => (k === i ? { ...p, ...patch } : p));
  save();
  return true;
}

/** Send what is waiting, oldest first; stops at the first one that can't get through. */
export async function flushPendingLogs() {
  if (flushing || !queue.length) return;
  flushing = true;
  let sent = 0;
  try {
    while (queue.length) {
      try {
        await api.saveLog(queue[0]!);
      } catch (e) {
        // Still offline, or the server is having trouble (or the session ran out): later.
        if (!(e instanceof ApiError) || e.status >= 500 || e.status === 401) break;
        // Refused for good (bad data): dropping it keeps the rest moving.
      }
      queue = queue.slice(1);
      save();
      sent += 1;
    }
  } finally {
    flushing = false;
  }
  // Progress, programs, skills and the home follow the sessions just sent.
  if (sent) void client?.invalidateQueries();
}

/** Read what was left waiting and send it, now and each time the app comes back. Once per launch. */
export function initPendingLogs(qc: QueryClient) {
  client = qc;
  if (initialized) return;
  initialized = true;
  load();
  void flushPendingLogs();
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void flushPendingLogs();
  });
}

export const pendingLogCount = () => queue.length;
