import { Suspense } from 'react';
import { EditPrograma } from './edit-client';
import { Loader } from '@/components/ui/gorilla-loader';

export default async function EditProgramaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // The client reads `?v=` (a version in progress): Suspense keeps the page itself static.
  return (
    <Suspense fallback={<Loader className="flex-1" />}>
      <EditPrograma id={id} />
    </Suspense>
  );
}
