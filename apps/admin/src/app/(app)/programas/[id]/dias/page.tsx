import { EditPrograma } from '../edit-client';

// A program's weeks and days: the weeks in a sidebar, the open day beside them (`?dia=3` opens the third day).
export default async function ProgramaDiasPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ dia?: string }> }) {
  const { id } = await params;
  const { dia } = await searchParams;
  const day = Math.max(0, (parseInt(dia ?? '1', 10) || 1) - 1);
  return <EditPrograma id={id} page="days" day={day} />;
}
