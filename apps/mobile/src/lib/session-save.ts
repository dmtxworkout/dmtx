import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { CreateWorkoutLogInput, SetResultInput, SkillGoal } from '@dmtx/schemas';
import { api } from './api';
import { amendPendingLog, saveLog } from './pending-logs';
import type { LevelUnlocked, SkillCompleted } from './types';

/** Where the finished session's saving stands, for the summary's button. */
export interface SaveState {
  saving: boolean;
  saved: boolean;
  error: string | null;
  /** A skill level this session opened (known once saved online). */
  unlocked: LevelUnlocked | null;
  /** A skill this session completed. */
  completed: SkillCompleted | null;
  /** The goals this session reached for the first time (a rutina's or a level's), celebrated after the summary. */
  goalsReached: SkillGoal[];
}

/**
 * Saving a finished session: sent once, as soon as its summary shows (`when`),
 * so looking at the marks or taking the photo risks nothing; a failure shows
 * on the summary and «Reintentar» sends it again. The payload is built when it
 * is sent, so it reads the session as it stands then. Without network the
 * session is queued (see pending-logs) and counts as saved.
 *
 * `update(results)` corrects the marks of the session once saved (the summary
 * lets them be edited): a PATCH when the API has it, the queued copy when it
 * is still on the phone. Before the first save, nothing to do: the save reads
 * the marks as they stand when it is sent.
 */
export function useSessionSave(when: boolean, build: () => CreateWorkoutLogInput) {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [unlocked, setUnlocked] = useState<LevelUnlocked | null>(null);
  const [completed, setCompleted] = useState<SkillCompleted | null>(null);
  const [goalsReached, setGoalsReached] = useState<SkillGoal[]>([]);
  // The session as saved: its id online, or what identifies it in the queue.
  const sentRef = useRef<{ id: string | null; payload: CreateWorkoutLogInput } | null>(null);
  const m = useMutation({
    mutationFn: async (payload: CreateWorkoutLogInput) => ({ payload, res: await saveLog(payload) }),
    onSuccess: ({ payload, res }) => {
      sentRef.current = { id: res.id, payload };
      setSaved(true);
      setUnlocked(res.unlocked);
      setCompleted(res.completed);
      setGoalsReached(res.goalsReached);
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'No se pudo guardar'),
  });
  const retry = () => {
    setError(null);
    m.mutate(build());
  };
  const sent = useRef(false);
  useEffect(() => {
    if (!when || sent.current) return;
    sent.current = true;
    retry();
  });
  const patch = useMutation({
    mutationFn: async (results: SetResultInput[]) => {
      const s = sentRef.current;
      if (!s) return;
      if (s.id) {
        // Corrected marks may reach a goal (or open the level) too.
        const res = await api.updateLog(s.id, { results });
        if (res.unlocked) setUnlocked(res.unlocked);
        if (res.completed) setCompleted(res.completed);
        if (res.goalsReached?.length) setGoalsReached(res.goalsReached);
        return;
      }
      amendPendingLog({ workoutId: s.payload.workoutId, workoutBlockId: s.payload.workoutBlockId, startedAt: s.payload.startedAt }, { results });
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'No se pudo guardar'),
  });
  const update = (results: SetResultInput[]) => {
    if (sentRef.current) patch.mutate(results);
  };
  const state: SaveState = { saving: m.isPending || patch.isPending, saved, error, unlocked, completed, goalsReached };
  return { state, retry, update };
}

/** The summary's button for a save state: «Guardando…», «Listo», or «Reintentar» after a failure. */
export const saveLabel = (s: SaveState) => (s.saving ? 'Guardando…' : s.error ? 'Reintentar' : 'Listo');
