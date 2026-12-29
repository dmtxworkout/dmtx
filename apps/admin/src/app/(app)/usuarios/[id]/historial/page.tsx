import { Suspense } from 'react';
import { UserHistory } from './user-history';

export default async function UserHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <UserHistory userId={id} />
    </Suspense>
  );
}
