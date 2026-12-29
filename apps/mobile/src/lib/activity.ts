import { useEffect } from 'react';
import type { TrackActivityInput } from '@dmtx/schemas';
import { api } from './api';

/** Tells the API the member opened this screen. Losing one (offline) doesn't matter. */
export function useTrackActivity(kind: Exclude<TrackActivityInput['kind'], 'start_workout'>, contentId: string) {
  useEffect(() => {
    api.track({ kind, contentId }).catch(() => undefined);
  }, [kind, contentId]);
}

/** Tells the API the member started this block (also kept when they leave with nothing done); not when they go on with one. */
export function useTrackStart(contentId: string, blockName: string | null, programDayId: string | null, resuming: boolean) {
  useEffect(() => {
    if (!resuming) api.track({ kind: 'start_workout', contentId, blockName, programDayId }).catch(() => undefined);
  }, [contentId, blockName, programDayId, resuming]);
}
