import type { ReactNode } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { cornersStyle } from '@dmtx/schemas';
import { useButtonLook } from '../lib/brand';

export interface ConfirmAction {
  label: string;
  /** `primary` is the filled one; `cancel` just closes; `destructive` is drawn in the accent; `link` is text alone (stacked). */
  style?: 'primary' | 'cancel' | 'destructive' | 'default' | 'link';
  onPress?: () => void;
  /** The dialog stays up after the tap (there is something to wait for): the caller closes it. */
  stay?: boolean;
}

/**
 * A question before doing something, in place of the system alert (which can't
 * set a name in bold): a title, a message that may hold <Bold> parts, and its
 * buttons side by side.
 */
export function ConfirmDialog({
  visible,
  title,
  message,
  actions,
  stacked = false,
  busy = false,
  onClose,
}: {
  visible: boolean;
  title: string;
  message?: ReactNode;
  actions: ConfirmAction[];
  /** One action per row, in the order given (for long labels). */
  stacked?: boolean;
  /** Waiting on a `stay` action: nothing can be tapped, nor the dialog closed. */
  busy?: boolean;
  onClose: () => void;
}) {
  const look = useButtonLook('primary');
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={busy ? undefined : onClose}>
      <Pressable className="flex-1 items-center justify-center bg-black/60 px-8" onPress={busy ? undefined : onClose}>
        <Pressable className="w-full max-w-[340px] gap-4 rounded-3xl bg-surface-2 p-6" onPress={() => undefined}>
          <View className="gap-2">
            <Text className="text-center font-subheading text-[20px] leading-7 text-ink">{title}</Text>
            {message ? <Text className="text-center font-sans text-[14px] leading-6 text-ink-2">{message}</Text> : null}
          </View>
          <View className={stacked ? 'gap-2.5' : 'flex-row gap-3'}>
            {actions.map((a) => a.style === 'link' ? (
              <Pressable
                key={a.label}
                disabled={busy}
                accessibilityRole="button"
                onPress={() => {
                  if (!a.stay) onClose();
                  a.onPress?.();
                }}
                className={`items-center px-2 pb-1 pt-2.5 active:opacity-60 ${busy ? 'opacity-60' : ''}`}
              >
                <Text numberOfLines={2} className="text-center font-semibold text-[15px] text-accent">
                  {a.label}
                </Text>
              </Pressable>
            ) : (
              <Pressable
                key={a.label}
                disabled={busy}
                onPress={() => {
                  if (!a.stay) onClose();
                  a.onPress?.();
                }}
                className={`items-center justify-center px-2 active:opacity-80 ${busy ? 'opacity-60' : ''} ${stacked ? '' : 'flex-1'} ${a.style === 'primary' ? '' : a.style === 'cancel' ? 'bg-surface-3' : 'bg-surface'}`}
                style={{ height: look.height, ...cornersStyle(look.radius), ...(a.style === 'primary' && { backgroundColor: look.bg, borderWidth: look.borderWidth, borderColor: look.border }) }}
              >
                <Text numberOfLines={1} adjustsFontSizeToFit className={a.style === 'destructive' ? 'text-accent' : 'text-ink'} style={{ fontFamily: look.face, fontSize: look.size, ...(a.style === 'primary' && { color: look.color }) }}>
                  {a.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** A name inside a message, in bold. */
export function Bold({ children }: { children: ReactNode }) {
  return <Text className="font-bold text-ink">{children}</Text>;
}
