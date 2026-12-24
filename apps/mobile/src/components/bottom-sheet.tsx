import { useEffect, useImperativeHandle, useState, type ReactNode, type Ref } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, View, type ModalProps } from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const EXIT_MS = 220;

/** What a parent holds to close the sheet with its exit animation (`sheet.current?.close(after)`). */
export type BottomSheetHandle = { close: (after?: () => void) => void };

/**
 * A drawer that comes up from the bottom: the dimmed backdrop fades in while
 * the panel slides up (and the reverse on the way out), instead of the whole
 * modal sliding as one. Every bottom sheet of the app is one of these.
 *
 * Mount it while open (or drive it with `visible`); it hands `close` to its
 * children, which plays the exit and then calls `onClose` — a parent that
 * unmounts it straight away skips the exit.
 */
export function BottomSheet({
  ref,
  visible = true,
  onClose,
  children,
  panelClassName = 'rounded-t-3xl bg-surface px-5 pt-3',
  backdropClassName = 'bg-black/60',
  overlay,
  supportedOrientations,
  avoidKeyboard = false,
}: {
  ref?: Ref<BottomSheetHandle>;
  visible?: boolean;
  onClose: () => void;
  children: ReactNode | ((close: (after?: () => void) => void) => ReactNode);
  /** The panel's look; the bottom inset is added. */
  panelClassName?: string;
  /** The dim over the screen (`bg-transparent` for none). */
  backdropClassName?: string;
  /** A question in the panel's place, in the middle of the screen: the panel slides away while it is there, and back after. */
  overlay?: ReactNode;
  supportedOrientations?: ModalProps['supportedOrientations'];
  /** The panel rises with the keyboard (a sheet with text fields). */
  avoidKeyboard?: boolean;
}) {
  const insets = useSafeAreaInsets();
  // `shown` plays the exit while the modal stays up; `mounted` takes the modal down after it.
  const [prevVisible, setPrevVisible] = useState(visible);
  const [mounted, setMounted] = useState(visible);
  const [shown, setShown] = useState(visible);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) setMounted(true);
    setShown(visible);
  }
  useEffect(() => {
    if (visible || !mounted) return;
    const t = setTimeout(() => setMounted(false), EXIT_MS);
    return () => clearTimeout(t);
  }, [visible, mounted]);
  const close = (then?: () => void) => {
    if (!shown) return;
    setShown(false);
    setTimeout(() => {
      setMounted(false);
      (then ?? onClose)();
    }, EXIT_MS);
  };
  useImperativeHandle(ref, () => ({ close }));
  // With the keyboard up the panel sits on it: the home indicator's inset no longer applies.
  const [keyboardUp, setKeyboardUp] = useState(false);
  useEffect(() => {
    if (!avoidKeyboard) return;
    const show = Keyboard.addListener('keyboardWillShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboardUp(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [avoidKeyboard]);
  if (!mounted) return null;
  return (
    <Modal
      transparent
      visible
      animationType="none"
      onRequestClose={() => close()}
      supportedOrientations={supportedOrientations}
    >
      <KeyboardAvoidingView
        className="flex-1 justify-end"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        enabled={avoidKeyboard}
      >
        {shown ? (
          <Animated.View
            entering={FadeIn.duration(200)}
            exiting={FadeOut.duration(EXIT_MS)}
            className={`absolute inset-0 ${backdropClassName}`}
          >
            <Pressable className="flex-1" onPress={() => close()} accessibilityLabel="Cerrar" />
          </Animated.View>
        ) : null}
        {shown && !overlay ? (
          <Animated.View
            entering={SlideInDown.duration(280)}
            exiting={SlideOutDown.duration(EXIT_MS)}
            className={panelClassName}
            style={{ paddingBottom: keyboardUp ? 8 : insets.bottom + 12 }}
          >
            <View className="mb-3 h-1 w-10 self-center rounded-full bg-line" />
            {typeof children === 'function' ? children(close) : children}
          </Animated.View>
        ) : null}
        {overlay ? (
          <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(EXIT_MS)} className="absolute inset-0">
            {overlay}
          </Animated.View>
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}
