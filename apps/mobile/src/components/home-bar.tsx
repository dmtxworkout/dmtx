import type { ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Room the bar takes under the status bar. */
export const HOME_BAR = 52;

/**
 * Inicio's top bar, pinned: it floats on the cover and, before anything reaches
 * it (`contentTop`: where the first text or poster starts on the page), gains a
 * background, so nothing shows under the clock. A pull takes it down with the
 * page, which leaves the refresh spinner its place.
 */
export function useHomeBar(contentTop: number, children: ReactNode) {
  const insets = useSafeAreaInsets();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  // The scroll at which the content touches the bar: opaque by then.
  const touch = Math.max(8, contentTop - insets.top - HOME_BAR);
  const fade = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [Math.max(0, touch - 40), touch], [0, 1], Extrapolation.CLAMP),
  }));
  const pulled = useAnimatedStyle(() => ({ transform: [{ translateY: Math.max(0, -scrollY.value) }] }));
  const bar = (
    <Animated.View pointerEvents="box-none" style={pulled} className="absolute inset-x-0 top-0 z-10">
      <Animated.View pointerEvents="none" style={fade} className="absolute inset-0 border-b border-line-2 bg-bg" />
      <View pointerEvents="box-none" className="flex-row items-center gap-3 px-5" style={{ marginTop: insets.top, height: HOME_BAR }}>
        {children}
      </View>
    </Animated.View>
  );
  return { bar, onScroll };
}
