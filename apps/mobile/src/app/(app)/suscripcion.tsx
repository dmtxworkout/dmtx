import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { Paywall } from '../../components/paywall';
import { Loading } from '../../components/ui';

/** The subscription screen, as a modal over whatever the member was looking at. */
export default function Suscripcion() {
  const router = useRouter();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const close = () => (router.canGoBack() ? router.back() : router.replace('/(app)/(tabs)/inicio'));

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
      onClose={close}
      onRetry={async () => {
        const r = await me.refetch();
        if (r.data?.entitlement.active) {
          // Everything loaded without access (the rutinas without their videos) loads again.
          await qc.invalidateQueries();
          close();
        }
      }}
    />
  );
}
