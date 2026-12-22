'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Catalog } from '@dmtx/core';
import { api } from '@/lib/api';
import type { ExerciseMedia } from '@/components/rutina-preview';

/** The exercise catalog the builder parses against, with each exercise's muscles and demo media. */
export function useCatalog() {
  const q = useQuery({
    queryKey: ['exercises', 'catalog'],
    queryFn: () => api.exercises.list({ pageSize: 500, archived: 'all' }),
    staleTime: 60_000,
  });
  const list = q.data?.data;
  const catalog = useMemo(() => new Catalog((list ?? []).map((e) => ({ id: e.id, name: e.name, aliases: e.aliases, archived: !!e.archivedAt, measure: e.measure }))), [list]);
  const exerciseMuscles = useMemo(() => new Map((list ?? []).map((e) => [e.id, e.muscleIds])), [list]);
  const exerciseMedia = useMemo<ExerciseMedia>(() => new Map((list ?? []).map((e) => [e.id, { thumbnailAssetId: e.thumbnailAssetId, demoVideoAssetId: e.demoVideoAssetId }])), [list]);
  return { catalog, exerciseMuscles, exerciseMedia, ready: !!list, refetch: q.refetch };
}
