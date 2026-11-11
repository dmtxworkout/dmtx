import { EditSkill } from './edit-client';

export default async function EditSkillPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditSkill id={id} />;
}
