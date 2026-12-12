'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { SavedBlockEditor } from '@/components/builder/saved-block-page';
import { es } from '@/i18n/es';
import { Loader } from '@/components/ui/gorilla-loader';

export function EditBloque({ id }: { id: string }) {
  const { data, isFetchedAfterMount, isError } = useQuery({ queryKey: ['saved-block', id], queryFn: () => api.savedBlocks.get(id) });
  if (!isFetchedAfterMount && !isError) return <Loader className="flex-1" />;
  if (isError || !data) return <div className="p-6 text-sm text-accent-dark">{es.app.error}</div>;
  return <SavedBlockEditor key={data.updatedAt} saved={data} />;
}
