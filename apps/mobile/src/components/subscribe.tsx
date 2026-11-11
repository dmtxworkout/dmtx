import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAccess } from '../lib/access';

/**
 * Without a subscription: a small pill floating just above the tab bar, on
 * every tab, that opens the subscription screen. Nothing else in the catalog
 * is marked; it stays out of the way.
 */
export function SubscribePill({ bottom }: { bottom: number }) {
  const router = useRouter();
  const active = useAccess();
  if (active) return null;
  return (
    <View pointerEvents="box-none" className="absolute inset-x-0 items-center" style={{ bottom }}>
      <Pressable
        onPress={() => router.push('/(app)/suscripcion')}
        accessibilityRole="button"
        className="h-11 flex-row items-center rounded-full bg-accent px-6 active:opacity-85"
        style={{ shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } }}
      >
        <Text className="font-bold text-[14px] text-white">Suscríbete</Text>
      </Pressable>
    </View>
  );
}
