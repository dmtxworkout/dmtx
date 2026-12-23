'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { ProgramBuilder } from '@/components/builder/program-builder';
import { useCanvasKey } from '@/components/builder/use-versioning';
import { es } from '@/i18n/es';
import { Loader } from '@/components/ui/gorilla-loader';

/**
 * The program builder. Opens on what the server has now, never on a cached copy; `?v=<id>` opens
 * one of its versions in progress and `?r=<id>` a published one instead of the live one (the builder remounts per version, see useCanvasKey).
 */
export function EditPrograma({ id }: { id: string }) {
  const params = useSearchParams();
  const v = params.get('v');
  const r = params.get('r');
  const { data, isFetchedAfterMount, isError } = useQuery({
    queryKey: ['program', id],
    queryFn: () => api.programs.get(id),
  });
  const draft = useQuery({
    queryKey: ['draft', 'program', id, v],
    queryFn: () => api.drafts.get('program', id, v!),
    enabled: !!v,
  });
  const revision = useQuery({
    queryKey: ['revision', 'program', id, r],
    queryFn: () => api.revisions.get('program', id, r!),
    enabled: !!r,
  });
  const canvas = useCanvasKey(v ? (draft.isPending ? v : (draft.data?.id ?? null)) : (r ?? null));
  if ((!isFetchedAfterMount && !isError) || (v && draft.isPending) || (r && revision.isPending)) return <Loader className="flex-1" />;
  if (isError || !data) return <div className="p-6 text-sm text-accent-dark">{es.app.error}</div>;
  // A version that no longer exists (deleted elsewhere): the live one shows.
  return <ProgramBuilder key={`${data.id}:${canvas}`} program={data} draft={draft.data ?? null} revision={revision.data ?? null} openSettings={params.has('nuevo')} />;
}
