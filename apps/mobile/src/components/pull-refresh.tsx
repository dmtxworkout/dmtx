import { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, View } from 'react-native';
import { useColors } from '../theme';

/**
 * Pull to refresh with a plain spinner of our own. iOS's didn't show (it sat
 * under the status bar on Inicio, and ignored its color elsewhere), so it's made
 * invisible and keeps only the gesture; while the refresh runs, a spinner in ink
 * shows at the top of the list (`RefreshSpinner`). Only a pull shows it, not the
 * refetches that happen by themselves.
 */
export function usePullRefresh(refresh: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    // At least a moment, so a quick answer doesn't just flash the spinner.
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

/**
 * The spinner centered in the space the pull opens at the top of a list (iOS
 * holds the list about 60 pt down while refreshing); `top` is where that space
 * starts, `height` how tall it is.
 */
export function RefreshSpinner({
  visible,
  top = 0,
  height = 64,
}: {
  visible: boolean;
  top?: number;
  height?: number;
}) {
  const colors = useColors();
  if (!visible) return null;
  return (
    <View
      pointerEvents="none"
      className="absolute inset-x-0 items-center justify-center"
      style={{ top, height }}
    >
      <ActivityIndicator size="large" color={colors.ink} />
    </View>
  );
}
