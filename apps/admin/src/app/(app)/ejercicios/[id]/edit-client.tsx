'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ExerciseForm, useExerciseFormLoading } from '@/components/exercise-form';
import { es } from '@/i18n/es';
import { Loader } from '@/components/ui/gorilla-loader';

export function EditExercise({ id }: { id: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['exercise', id],
    queryFn: () => api.exercises.get(id),
  });
  const formLoading = useExerciseFormLoading();

  if (isLoading || formLoading) return <Loader className="flex-1" />;
  if (isError || !data) return <div className="p-6 text-sm text-red-600">{es.app.error}</div>;
  return <ExerciseForm exercise={data} />;
}
