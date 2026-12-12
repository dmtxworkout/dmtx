'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { RutinaBuilder } from '@/components/builder/rutina-builder';
import { es } from '@/i18n/es';
import { Loader } from '@/components/ui/gorilla-loader';

export function EditRutina({ id }: { id: string }) {
  const { data, isFetchedAfterMount, isError } = useQuery({
    queryKey: ['workout', id],
    queryFn: () => api.workouts.get(id),
  });
  if (!isFetchedAfterMount && !isError) return <Loader className="flex-1" />;
  if (isError || !data) return <div className="p-6 text-sm text-accent-dark">{es.app.error}</div>;
  return <RutinaBuilder key={data.updatedAt} workout={data} />;
}
