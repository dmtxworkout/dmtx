import { Suspense } from 'react';
import { WorkoutList } from '@/components/workout-list';
import { es } from '@/i18n/es';

export default function RutinasPage() {
  return (
    // The list reads the URL (useSearchParams), which needs a Suspense boundary for the build's static pass.
    <Suspense fallback={null}>
      <WorkoutList
        basePath="/rutinas"
        title={es.workouts.title}
        newLabel={es.workouts.new}
        newHref="/rutinas/nueva"
        empty={es.workouts.empty}
        searchPlaceholder="Buscar rutina, formato o ejercicio"
      />
    </Suspense>
  );
}
