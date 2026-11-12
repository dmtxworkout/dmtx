import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { Paywall } from '../../components/paywall';
import { Loading } from '../../components/ui';
import { openOnWeb } from '../../lib/web-checkout';

/** The subscription screen, as a modal over whatever the member was looking at. */
export default function Suscripcion() {
  const router = useRouter();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const close = () => (router.canGoBack() ? router.back() : router.replace('/(app)/(tabs)/inicio'));
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Back from the web: what the member has now comes from /me.
  const recheck = async () => {
    const r = await me.refetch();
    if (r.data?.entitlement.active) {
      // Everything loaded without access (the rutinas without their videos) loads again.
      await qc.invalidateQueries();
      close();
    }
  };

  if (!me.data) {
    return (
      <View className="flex-1 bg-bg">
        <Loading />
      </View>
    );
  }
  return (
    <Paywall
      entitlement={me.data.entitlement}
      checking={me.isFetching}
      opening={opening}
      problem={problem}
      onClose={close}
      onRetry={() => void recheck()}
      onSubscribe={async () => {
        setProblem(null);
        setOpening(true);
        try {
          await openOnWeb('/pagar');
          await recheck();
        } catch (e) {
          setProblem(e instanceof Error ? e.message : 'No pudimos abrir la página.');
        } finally {
          setOpening(false);
        }
      }}
    />
  );
}
