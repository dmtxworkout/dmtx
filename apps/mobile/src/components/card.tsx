import type { ReactNode } from 'react';
import { Pressable, Text, View, useColorScheme } from 'react-native';
import { ChevronRightIcon } from './icons';
import { useColors } from '../theme';

/** A white card raised by a soft shadow (a hairline keeps its edge; in the dark it is a lighter surface). */
export function Card({ children }: { children: ReactNode }) {
  // In the dark the shadow is lost: the card is a lighter surface instead.
  const dark = useColorScheme() !== 'light';
  return (
    <View
      // A hairline and a close, soft shadow, as Shopify's cards: the line draws the edge, the shadow lifts it a little.
      className={`rounded-[20px] border border-line-2 ${dark ? 'bg-surface' : 'bg-bg'}`}
      style={{ shadowColor: '#000', shadowOpacity: 0.07, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 }}
    >
      {/* Rounded clipping on its own: on iOS a clipping view loses its shadow. */}
      <View className="overflow-hidden rounded-[19px]">{children}</View>
    </View>
  );
}

/** A row of a card: the label, the value, and (when it can be changed) a chevron. */
export function CardRow({
  label,
  value,
  onPress,
  first,
  lead,
}: {
  label: string;
  value: string;
  onPress?: () => void;
  first?: boolean;
  /** The label is the row's subject (a session's day) and the value a detail: the weights swap. */
  lead?: boolean;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={`${label}: ${value}`}
      className={`min-h-[52px] flex-row items-center gap-3 px-4 py-3.5 ${first ? '' : 'border-t border-line-2'}`}
    >
      <Text className={`text-[15px] ${lead ? 'font-semibold text-ink' : 'font-sans text-ink-2'}`}>{label}</Text>
      <Text numberOfLines={1} className={`min-w-0 flex-1 text-right text-[15px] ${lead ? 'font-sans text-ink-3' : 'font-semibold text-ink'}`}>
        {value}
      </Text>
      {onPress ? <ChevronRightIcon size={16} color={colors.ink4} /> : null}
    </Pressable>
  );
}
