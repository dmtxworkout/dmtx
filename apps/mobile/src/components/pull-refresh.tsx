import { useCallback, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { GorillaWalk } from './gorilla-walk';

/**
 * Pull to refresh with our loader. iOS's own spinner didn't show (it sat under
 * the status bar on Inicio, and ignored its color elsewhere), so it's made
 * invisible and keeps only the gesture; while the refresh runs, the walking
 * gorilla shows at the top of the list (`RefreshGorilla`). Only a pull shows it,
 * not the refetches that happen by themselves.
 */
export function usePullRefresh(refresh: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    // At least a moment, so a quick answer doesn't just flash the gorilla.
    void Promise.all([
      refresh().catch(() => undefined),
      new Promise((r) => setTimeout(r, 700)),
    ]).finally(() => setRefreshing(false));
  }, [refresh]);
  const control = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      tintColor="transparent"
      colors={['transparent']}
      progressBackgroundColor="transparent"
    />
  );
  return { refreshing, control };
}

/** The gorilla over the top of a list while it refreshes; `top` from that list's top edge. */
export function RefreshGorilla({ visible, top = 10 }: { visible: boolean; top?: number }) {
  if (!visible) return null;
  return (
    <View pointerEvents="none" className="absolute inset-x-0 items-center" style={{ top }}>
      <GorillaWalk size={36} />
    </View>
  );
}
