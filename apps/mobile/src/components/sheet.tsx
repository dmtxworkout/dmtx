import { Pressable, Text } from 'react-native';
import { BottomSheet } from './bottom-sheet';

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
          {title ? <Text className="mb-4 font-bold text-[18px] text-ink">{title}</Text> : null}
          {children}
          {onDone ? (
            <Pressable
              onPress={() => close(onDone)}
              className="mt-5 h-12 items-center justify-center rounded-xl bg-accent active:opacity-80"
            >
              <Text className="font-bold text-[15px] text-white">Listo</Text>
            </Pressable>
          ) : null}
        </>
      )}
    </BottomSheet>
  );
}
