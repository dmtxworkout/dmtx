import { Pressable, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { ApiError, api } from '../lib/api';
import { fetchMe } from '../lib/me';
import { useSubscribe } from '../lib/subscribe';

/**
 * The way to the subscription, in sight: a small pill floating just above the
 * tab bar, on every tab, that opens the payment page. Shown without a
 * subscription and during the free trial while no card is saved; gone once
 * there is a plan. Nothing else in the catalog is marked; it stays out of the
 * way. Not without network either: paying needs it.
 */
export function SubscribePill({ bottom }: { bottom: number }) {
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const { subscribe, opening, dialog } = useSubscribe();
  // Watches the home query Inicio fetches (never fetches itself): a failure that
  // is not an answer from the server means the API cannot be reached.
  const home = useQuery({ queryKey: ['home'], queryFn: api.home, enabled: false });
  const offline = home.isError && !(home.error instanceof ApiError);

  const e = me.data?.entitlement;
  // Nothing to offer while `/me` is on its way, with a plan already, or on a courtesy grant.
  if (!e || e.plan || offline) return null;
  const inTrial = e.active && e.source === 'trial';
  if (e.active && !inTrial) return null;

  return (
    <View pointerEvents="box-none" className="absolute inset-x-0 items-center" style={{ bottom }}>
      <Pressable
        onPress={() => void subscribe()}
        disabled={opening}
        accessibilityRole="button"
        className={`h-11 flex-row items-center rounded-full bg-accent px-6 active:opacity-85 ${opening ? 'opacity-50' : ''}`}
        style={{ shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } }}
      >
        <Text className="font-bold text-[14px] text-on-accent">{opening ? 'Cargando…' : 'Suscríbete'}</Text>
      </Pressable>
      {dialog}
    </View>
  );
}
