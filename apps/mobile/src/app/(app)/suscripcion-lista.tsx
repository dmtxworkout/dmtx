import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Loading } from '../../components/ui';

/**
 * Where the subscription page comes back to. On iOS the in-app browser takes
 * the link itself and this never shows; Android may deliver it as a deep link
 * instead, so this reloads the member's access and steps back.
 */
export default function SuscripcionLista() {
  const router = useRouter();
  const qc = useQueryClient();
  useEffect(() => {
    void qc.invalidateQueries();
    if (router.canGoBack()) router.back();
    else router.replace('/(app)/(tabs)/inicio');
  }, [qc, router]);
  return <Loading />;
}
