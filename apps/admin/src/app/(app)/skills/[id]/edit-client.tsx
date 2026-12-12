'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { SkillBuilder } from '@/components/builder/skill-builder';
import { es } from '@/i18n/es';
import { Loader } from '@/components/ui/gorilla-loader';

export function EditSkill({ id }: { id: string }) {
  const { data, isFetchedAfterMount, isError } = useQuery({
    queryKey: ['skill', id],
    queryFn: () => api.skills.get(id),
  });
  if (!isFetchedAfterMount && !isError) return <Loader className="flex-1" />;
  if (isError || !data) return <div className="p-6 text-sm text-accent-dark">{es.app.error}</div>;
  return <SkillBuilder key={data.updatedAt} skill={data} />;
}
