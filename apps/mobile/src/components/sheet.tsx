import { Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
  title: string;
  onClose: () => void;
  onDone?: () => void;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 justify-end">
        <Pressable
          className="absolute inset-0 bg-black/50"
          onPress={onClose}
          accessibilityLabel="Cerrar"
        />
        <View
          className="rounded-t-3xl bg-bg px-5 pt-3"
          style={{ paddingBottom: insets.bottom + 12 }}
        >
          <View className="mb-3 h-1 w-10 self-center rounded-full bg-line" />
          <Text className="mb-4 font-bold text-[18px] text-ink">{title}</Text>
          {children}
          {onDone ? (
            <Pressable
              onPress={onDone}
              className="mt-5 h-[52px] items-center justify-center rounded-xl bg-accent active:opacity-80"
            >
              <Text className="font-bold text-[16px] text-white">Listo</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}
