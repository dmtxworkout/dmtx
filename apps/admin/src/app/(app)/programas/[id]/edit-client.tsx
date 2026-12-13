'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { ProgramBuilder } from '@/components/builder/program-builder';
import { es } from '@/i18n/es';
import { Loader } from '@/components/ui/gorilla-loader';

/**
 * The program builder. Opens on what the server has now, never on a cached copy; `?v=<id>` opens
 * one of its versions in progress instead of the live one (the builder remounts per version).
 */
export function EditPrograma({ id }: { id: string }) {
  const v = useSearchParams().get('v');
  const { data, isFetchedAfterMount, isError } = useQuery({
    queryKey: ['program', id],
    queryFn: () => api.programs.get(id),
  });
  const draft = useQuery({
    queryKey: ['draft', 'program', id, v],
    queryFn: () => api.drafts.get('program', id, v!),
    enabled: !!v,
  });
  if ((!isFetchedAfterMount && !isError) || (v && draft.isPending)) return <Loader className="flex-1" />;
  if (isError || !data) return <div className="p-6 text-sm text-accent-dark">{es.app.error}</div>;
  // A version that no longer exists (deleted elsewhere): the live one shows.
  return <ProgramBuilder key={`${data.id}:${draft.data?.id ?? 'live'}`} program={data} draft={draft.data ?? null} />;
}
