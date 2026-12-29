import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useColors } from '../theme';
import { BottomSheet } from './bottom-sheet';
import { ChevronRightIcon } from './icons';
import { Button } from './ui';

/**
 * A drawer that comes up from the bottom over a dimmed screen: a title, what to
 * edit, and «Listo» when `onDone` is given. Tapping outside closes it.
 * Mount it conditionally so what it edits starts fresh on each open.
 */
export function Sheet({
  title,
  onClose,
  onDone,
  children,
}: {
  /** Left out, the content starts right under the handle (a picker that speaks for itself). */
  title?: string;
  onClose: () => void;
  onDone?: () => void;
  children: React.ReactNode;
}) {
  return (
    <BottomSheet
      onClose={onClose}
      panelClassName="rounded-t-3xl bg-bg px-5 pt-3"
      backdropClassName="bg-black/50"
    >
      {(close) => (
        <>
          {title ? <Text className="mb-4 font-subheading text-[18px] text-ink">{title}</Text> : null}
          {children}
          {onDone ? (
            <Button label="Listo" className="mt-5" onPress={() => close(onDone)} />
          ) : null}
        </>
      )}
    </BottomSheet>
  );
}

/** One thing to do, in a sheet that lists several: its icon, its name, a chevron. */
export function SheetOption({ icon, label, first = false, disabled = false, onPress }: { icon: ReactNode; label: string; first?: boolean; disabled?: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      className={`flex-row items-center gap-3.5 py-3.5 active:opacity-70 ${first ? '' : 'border-t border-line-2'} ${disabled ? 'opacity-50' : ''}`}
    >
      <View className="h-10 w-10 items-center justify-center rounded-full bg-surface-2">{icon}</View>
      <Text className="min-w-0 flex-1 font-semibold text-[16px] text-ink">{label}</Text>
      <ChevronRightIcon size={16} color={colors.ink4} />
    </Pressable>
  );
}
