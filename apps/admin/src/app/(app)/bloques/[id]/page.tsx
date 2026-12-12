import { EditBloque } from './edit-client';

export default async function BloquePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditBloque id={id} />;
}
