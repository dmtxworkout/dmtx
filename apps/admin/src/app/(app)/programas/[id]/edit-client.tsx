'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ProgramBuilder } from '@/components/builder/program-builder';
import { es } from '@/i18n/es';
import { Loader } from '@/components/ui/gorilla-loader';

/** The program builder: opens on what the server has now (its autosaved draft included), never on a cached copy. */
export function EditPrograma({ id }: { id: string }) {
  const { data, isFetchedAfterMount, isError } = useQuery({
    queryKey: ['program', id],
    queryFn: () => api.programs.get(id),
  });
  if (!isFetchedAfterMount && !isError) return <Loader className="flex-1" />;
  if (isError || !data) return <div className="p-6 text-sm text-accent-dark">{es.app.error}</div>;
  return <ProgramBuilder key={data.id} program={data} />;
}
