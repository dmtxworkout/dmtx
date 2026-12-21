'use client';

import { useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import type { Workout } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { RutinaBuilder } from '@/components/builder/rutina-builder';
import { es } from '@/i18n/es';
import { Loader } from '@/components/ui/gorilla-loader';

/** The family's other rutinas once every one is here (a stable array: it changes only when one of them does); one that fails to load is left out. */
const whole = (rs: UseQueryResult<Workout>[]) => (rs.every((r) => r.data || r.isError) ? rs.flatMap((r) => (r.data ? [r.data] : [])) : null);

/**
 * The rutina builder. Opens on what the server has now, never on a cached copy; `?v=<id>` opens
 * one of its versions in progress and `?r=<id>` a published one instead of the live one (the builder remounts per version).
 * The rest of the rutina's family («Casa» to its «Gym») is loaded whole too: the page edits and saves them together.
 */
export function EditRutina({ id }: { id: string }) {
  const params = useSearchParams();
  const v = params.get('v');
  const r = params.get('r');
  const { data, isFetchedAfterMount, isError } = useQuery({
    queryKey: ['workout', id],
    queryFn: () => api.workouts.get(id),
  });
  const siblings = useQueries({
    queries: (data?.siblings ?? []).map((s) => ({ queryKey: ['workout', s.id], queryFn: () => api.workouts.get(s.id) })),
    combine: whole,
  });
  const draft = useQuery({
    queryKey: ['draft', 'workout', id, v],
    queryFn: () => api.drafts.get('workout', id, v!),
    enabled: !!v,
  });
  const revision = useQuery({
    queryKey: ['revision', 'workout', id, r],
    queryFn: () => api.revisions.get('workout', id, r!),
    enabled: !!r,
  });
  if ((!isFetchedAfterMount && !isError) || (v && draft.isPending) || (r && revision.isPending) || (data && !siblings)) return <Loader className="flex-1" />;
  if (isError || !data || !siblings) return <div className="p-6 text-sm text-accent-dark">{es.app.error}</div>;
  // A version that no longer exists (deleted elsewhere): the live one shows.
  return <RutinaBuilder key={`${data.id}:${draft.data?.id ?? revision.data?.id ?? 'live'}`} workout={data} siblings={siblings} draft={draft.data ?? null} revision={revision.data ?? null} openSettings={params.has('nueva')} />;
}
