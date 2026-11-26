import { useEffect, useRef } from 'react';
import {
  Pressable,
  ScrollView,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

const VISIBLE = 5;

export type WheelOption<T> =
  | { value: T; label: string; muted?: boolean; header?: false }
  /** A heading between options («Semana 2»): shown in the wheel, never the choice. */
  | { header: true; label: string };

/**
 * A wheel to pick one of a few options, like iOS's: the options scroll and
 * snap row by row, the one in the middle band is the choice. Headings may sit
 * between options. With `loop`, the list wraps around: above the first option
 * the last one shows, and so on. `large` makes taller rows with big numbers
 * (the marks drawer). Pure JS, so it needs no native module.
 */
export function WheelPicker<T extends string | number>({
  options,
  value,
  onChange,
  loop = false,
  large = false,
  className,
}: {
  options: WheelOption<T>[];
  value: T;
  onChange: (v: T) => void;
  loop?: boolean;
  large?: boolean;
  className?: string;
}) {
  const ROW = large ? 52 : 44;
  const scroll = useRef<ScrollView>(null);
  const total = options.length;
  // With `loop` the rows are laid out three times and the wheel lives in the middle copy.
  const copies = loop ? 3 : 1;
  const base = loop ? total : 0;
  const rows = Array.from({ length: total * copies }, (_, i) => options[i % total]!);
  const index = Math.max(
    0,
    options.findIndex((o) => !o.header && o.value === value),
  );
  // Keep the wheel on the value when it changes from outside (or the options do).
  useEffect(() => {
    scroll.current?.scrollTo({ y: (base + index) * ROW, animated: false });
  }, [index, base, total, ROW]);

  /** The nearest option at or after a row (headings are skipped). */
  const optionAt = (row: number): number => {
    for (let k = 0; k < total; k += 1) {
      const r = (row + k) % total;
      if (!options[r]!.header) return r;
    }
    return 0;
  };
  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    let row = Math.round(e.nativeEvent.contentOffset.y / ROW);
    // Wrapped around: jump back into the middle copy, unseen.
    if (loop) {
      if (row < total * 0.5 || row >= total * 2.5) {
        row = total + (((row % total) + total) % total);
        scroll.current?.scrollTo({ y: row * ROW, animated: false });
      }
    } else row = Math.min(total - 1, Math.max(0, row));
    const r = optionAt(row % total);
    const target = loop ? total + r : r;
    if (target !== row) scroll.current?.scrollTo({ y: target * ROW, animated: true });
    const o = options[r]!;
    if (!o.header && o.value !== value) onChange(o.value);
  };
  const pad = ((VISIBLE - 1) / 2) * ROW;
  return (
    <View
      className={`relative overflow-hidden ${className ?? ''}`}
      style={{ height: ROW * VISIBLE }}
    >
      {/* The band the choice sits in. */}
      <View
        pointerEvents="none"
        className="absolute inset-x-0 rounded-xl bg-surface-2"
        style={{ top: pad, height: ROW }}
      />
      <ScrollView
        ref={scroll}
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW}
        decelerationRate="fast"
        onMomentumScrollEnd={settle}
        onScrollEndDrag={(e) => {
          // A drag that stops dead (no momentum) settles too.
          if (Math.abs(e.nativeEvent.velocity?.y ?? 0) < 0.01) settle(e);
        }}
        contentContainerStyle={{ paddingVertical: pad }}
        // Laid out after the first scrollTo (opening inside a drawer): land on the value again.
        onContentSizeChange={() => scroll.current?.scrollTo({ y: (base + index) * ROW, animated: false })}
        nestedScrollEnabled
      >
        {rows.map((o, i) => {
          if (o.header) {
            return (
              <View key={`h${i}`} className="items-center justify-center" style={{ height: ROW }}>
                <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-ink-4">
                  {o.label}
                </Text>
              </View>
            );
          }
          const on = i % total === index;
          return (
            <Pressable
              key={`${String(o.value)}-${i}`}
              onPress={() => {
                onChange(o.value);
                scroll.current?.scrollTo({ y: i * ROW, animated: true });
              }}
              className="items-center justify-center"
              style={{ height: ROW }}
            >
              <Text
                className={`${large ? (on ? 'text-[28px]' : 'text-[22px]') : 'text-[16px]'} ${on ? (large ? 'font-extrabold text-ink' : 'font-bold text-ink') : o.muted ? 'font-sans text-ink-4' : 'font-sans text-ink-3'}`}
                numberOfLines={1}
              >
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {/* The rows fade away from the band. */}
      <View
        pointerEvents="none"
        className="absolute inset-x-0 top-0 bg-surface/70"
        style={{ height: ROW }}
      />
      <View
        pointerEvents="none"
        className="absolute inset-x-0 bottom-0 bg-surface/70"
        style={{ height: ROW }}
      />
    </View>
  );
}
