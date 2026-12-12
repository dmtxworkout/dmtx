'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { RutinaForm } from '@/components/rutina-form';
import { es } from '@/i18n/es';
import { Loader } from '@/components/ui/gorilla-loader';

/** A program's details page, or (`page: 'days'`) its weeks and days page: each publishes its own changes. */
export function EditPrograma({ id, page = 'details', day = 0 }: { id: string; page?: 'details' | 'days'; day?: number }) {
  // The editor opens on what the server has now (its autosaved draft included), never on a cached copy:
  // the form takes its state once, when it mounts.
  const { data, isFetchedAfterMount, isError } = useQuery({
    queryKey: ['program', id],
    queryFn: () => api.programs.get(id),
  });
  if (!isFetchedAfterMount && !isError) return <Loader className="flex-1" />;
  if (isError || !data) return <div className="p-6 text-sm text-accent-dark">{es.app.error}</div>;
  return <RutinaForm key={page} program={data} programPage={page} initialDay={day} />;
}
