import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { fetchMe } from '../../lib/me';
import { Subscribed } from '../../components/subscribed';
import { Loading } from '../../components/ui';

/**
 * Back from the payment page with the deed done (`useSubscribe`, lib/subscribe.tsx,
 * opens the page itself and comes here after): a word on what the member has
 * now. `estado`: `suscrito`, or `procesando` when the bank has not confirmed yet.
 */
export default function Suscripcion() {
  const router = useRouter();
  const { estado } = useLocalSearchParams<{ estado?: string }>();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const close = () => (router.canGoBack() ? router.back() : router.replace('/(app)/(tabs)/inicio'));

  if (!me.data) {
    return (
      <View className="flex-1 bg-bg">
        <Loading />
      </View>
    );
  }
  return <Subscribed entitlement={me.data.entitlement} processing={estado === 'procesando'} onClose={close} />;
}
