import { useRef, type ReactNode } from 'react';
import { Pressable, View, type Text as TextType } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { BackIcon } from './icons';
import { useColors } from '../theme';

/**
 * The bar pinned to the top of a detail screen with a cover: the round back
 * button and the round action buttons (`right`) are always there, floating on
 * the cover at first; once the page's own title scrolls away the bar gains a
 * background, a bottom line and the title. Use it with
 * `Animated.ScrollView onScroll={onScroll}` and put `titleRef` on the title.
 */
export function useStickyHeader(title: string, right?: ReactNode) {
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const router = useRouter();
  const scrollY = useSharedValue(0);
  // Where the title starts on the page (its top edge, in content coordinates).
  const titleTop = useSharedValue(200);
  const titleRef = useRef<TextType>(null);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  // Measured when the title lays out; the page is at the top then, so its window position is its page position.
  const onTitleLayout = () => {
    titleRef.current?.measureInWindow((_x, y, _w, h) => {
      if (Number.isFinite(y) && h > 0) titleTop.value = y + scrollY.value;
    });
  };
  // The bar's bottom edge, in window coordinates.
  const barBottom = insets.top + 52;
  // The background and the title fade in together over the 40 px before the title reaches the bar, so it is opaque by the time the name slides under it.
  const fade = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [titleTop.value - barBottom - 40, titleTop.value - barBottom],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));
  const header = (
    // `box-none`: the bar itself lets touches through to the cover; only its buttons take them.
    <View pointerEvents="box-none" className="absolute inset-x-0 top-0 z-10">
      <Animated.View
        pointerEvents="none"
        style={fade}
        className="absolute inset-0 border-b border-line-2 bg-bg"
      />
      {/* 52 px: the 40 px round buttons keep 6 px to the top and to the bottom line. */}
      <View
        pointerEvents="box-none"
        className="h-[52px] flex-row items-center gap-2 px-5"
        style={{ marginTop: insets.top }}
      >
        <Pressable
          // Opened from a link (nothing behind it): Inicio.
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(app)/(tabs)/inicio'))}
          hitSlop={10}
          className="h-10 w-10 items-center justify-center rounded-full bg-bg shadow-sm"
          accessibilityLabel="Volver"
        >
          <BackIcon size={22} color={colors.ink} />
        </Pressable>
        <Animated.Text
          pointerEvents="none"
          numberOfLines={1}
          style={fade}
          className="flex-1 text-center font-subheading text-[16px] text-ink"
        >
          {title}
        </Animated.Text>
        {/* Keeps the title centred when there are no actions. */}
        {right ? <View className="flex-row items-center gap-2">{right}</View> : <View className="w-10" />}
      </View>
    </View>
  );
  return { onScroll, titleRef, onTitleLayout, header };
}
