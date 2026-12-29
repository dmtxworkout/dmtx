import { useEffect, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** How long a notice stays. */
const VISIBLE_MS = 2200;
/** Room for the screens' top bar. */
const BAR = 56;

let current: { id: number; text: string } | null = null;
const listeners = new Set<() => void>();
const set = (next: typeof current) => {
  current = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** A short notice under the top bar (the bottom has the screens' main button) that leaves by itself; a new one takes the place of the last. */
export function showToast(text: string) {
  set({ id: (current?.id ?? 0) + 1, text });
  AccessibilityInfo.announceForAccessibility(text);
}

/** Where the notices show: once, over the app's screens. */
export function ToastHost() {
  const insets = useSafeAreaInsets();
  const toast = useSyncExternalStore(subscribe, () => current);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => set(null), VISIBLE_MS);
    return () => clearTimeout(t);
  }, [toast]);
  return (
    <View pointerEvents="none" className="absolute inset-x-0 top-0 items-center px-5" style={{ paddingTop: insets.top + BAR + 8 }}>
      {toast ? (
        // Not keyed by notice: «Descargando…» turns into «Descarga completa» in place.
        <Animated.View entering={FadeInUp.duration(200)} exiting={FadeOutUp.duration(150)}>
          <View className="rounded-full bg-ink px-5 py-3">
            <Text className="font-subheading text-[15px] text-bg">{toast.text}</Text>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}
