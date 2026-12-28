import { useRef, useState } from 'react';
import { Image, Modal, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';
import { Button } from './ui';
import { ConfirmDialog } from './confirm';
import { BackIcon } from './icons';
import { mmss } from '../lib/format';
import { useColors } from '../theme';

const whiteLogo = require('../../assets/images/logo-white.png');

/** What the card says about the session, under the photo. */
export interface PhotoContext {
  /** The rutina. */
  title: string;
  /** The program or skill it belongs to, with its day or level («Fuerza base · Semana 1 · Día 3»). */
  subtitle: string | null;
  durationSeconds: number;
  /** When it was done; now by default. */
  at?: Date;
}

/**
 * Ask for the picture: the camera, or one from the library (the simulator has
 * no camera; so does a member who took one already). Resolves with its uri, or
 * null when nothing was picked.
 */
async function pickPhoto(source: 'camera' | 'library'): Promise<string | null> {
  const ask = source === 'camera' ? ImagePicker.requestCameraPermissionsAsync : ImagePicker.requestMediaLibraryPermissionsAsync;
  const perm = await ask();
  if (!perm.granted) return null;
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.9, allowsEditing: false };
  const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  return res.canceled ? null : (res.assets[0]?.uri ?? null);
}

/**
 * The photo of the finished session, with the logo and what was done on it,
 * to keep or share: «Tomar foto» on the summary opens it. First the question
 * (camera or library), then the card over the picture with «Guardar» (to the
 * photo library) and «Compartir» (the system share sheet).
 */
export function PhotoShare({ context, onClose }: { context: PhotoContext; onClose: () => void }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [uri, setUri] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const card = useRef<View>(null);
  // The dialog closes before it runs the option pressed: only a dismissal (no option) closes this.
  const chose = useRef(false);

  const pick = async (source: 'camera' | 'library') => {
    chose.current = true;
    setPicking(true);
    try {
      const picked = await pickPhoto(source);
      if (picked) setUri(picked);
      else onClose();
    } catch {
      onClose();
    } finally {
      setPicking(false);
    }
  };

  // The card as an image file (what gets saved or shared).
  const render = async () => captureRef(card, { format: 'jpg', quality: 0.92, result: 'tmpfile' });
  const save = async () => {
    setBusy('save');
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(true);
      if (!perm.granted) {
        setNotice('Sin permiso para guardar en tus fotos.');
        return;
      }
      await MediaLibrary.saveToLibraryAsync(await render());
      setNotice('Guardada en tus fotos.');
    } catch {
      setNotice('No pudimos guardar la foto.');
    } finally {
      setBusy(null);
    }
  };
  const share = async () => {
    setBusy('share');
    try {
      if (!(await Sharing.isAvailableAsync())) {
        setNotice('Compartir no está disponible en este dispositivo.');
        return;
      }
      await Sharing.shareAsync(await render(), { mimeType: 'image/jpeg', dialogTitle: 'Compartir' });
    } catch {
      setNotice('No pudimos compartir la foto.');
    } finally {
      setBusy(null);
    }
  };

  // Still choosing where the picture comes from.
  if (!uri) {
    return (
      <ConfirmDialog
        visible={!picking}
        title="Foto de tu entrenamiento"
        message="Le ponemos el logo y lo que hiciste, para guardarla o compartirla."
        stacked
        actions={[
          { label: 'Tomar foto', style: 'default', onPress: () => void pick('camera') },
          { label: 'Elegir de la galería', style: 'cancel', onPress: () => void pick('library') },
        ]}
        onClose={() =>
          queueMicrotask(() => {
            if (!chose.current) onClose();
          })
        }
      />
    );
  }

  const at = context.at ?? new Date();
  const when = `${at.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' })} · ${at.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}`;
  const cardWidth = width - 40;
  const cardHeight = Math.round((cardWidth * 16) / 9);

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 bg-bg" style={{ paddingTop: insets.top + 4, paddingBottom: insets.bottom + 16 }}>
        <View className="h-12 flex-row items-center px-3">
          <Pressable onPress={onClose} hitSlop={10} className="h-11 w-11 items-center justify-center" accessibilityLabel="Volver">
            <BackIcon size={24} color={colors.accent} />
          </Pressable>
          <Text className="flex-1 text-center font-subheading text-[17px] text-ink">Tu foto</Text>
          <Pressable onPress={onClose} hitSlop={10} className="h-11 items-center justify-center px-2">
            <Text className="font-semibold text-[15px] text-accent">Listo</Text>
          </Pressable>
        </View>

        <View className="flex-1 items-center justify-center px-5">
          {/* The card: captured as is. */}
          <View
            ref={card}
            collapsable={false}
            className="overflow-hidden rounded-3xl bg-black"
            style={{ width: cardWidth, height: cardHeight }}
          >
            <Image source={{ uri }} style={{ width: cardWidth, height: cardHeight }} resizeMode="cover" />
            <Svg pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0 }} width={cardWidth} height={cardHeight}>
              <Defs>
                <LinearGradient id="top" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor="#000" stopOpacity={0.45} />
                  <Stop offset="1" stopColor="#000" stopOpacity={0} />
                </LinearGradient>
                <LinearGradient id="bottom" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor="#000" stopOpacity={0} />
                  <Stop offset="1" stopColor="#000" stopOpacity={0.7} />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={0} width={cardWidth} height={cardHeight * 0.3} fill="url(#top)" />
              <Rect x={0} y={cardHeight * 0.5} width={cardWidth} height={cardHeight * 0.5} fill="url(#bottom)" />
            </Svg>
            <View pointerEvents="none" className="absolute inset-x-0 top-7 items-center">
              <Image source={whiteLogo} style={{ height: 56, width: 56 * (191 / 150) }} resizeMode="contain" />
            </View>
            <View pointerEvents="none" className="absolute bottom-7 left-6 right-6 items-end gap-3">
              <View className="items-end">
                {context.subtitle ? (
                  <Text numberOfLines={2} className="text-right font-semibold text-[15px] text-white/85">
                    {context.subtitle}
                  </Text>
                ) : null}
                <Text numberOfLines={2} className="text-right font-heading text-[24px] leading-7 text-white">
                  {context.title}
                </Text>
                <Text className="pt-1 text-right font-sans text-[12px] text-white/80">{when}</Text>
              </View>
              <View className="items-end">
                <Text className="font-heading text-[30px] leading-none text-white">{mmss(context.durationSeconds)}</Text>
                <Text className="font-sans text-[12px] text-white/80">Duración</Text>
              </View>
            </View>
          </View>
        </View>

        {notice ? <Text className="pb-2 text-center font-medium text-[13px] text-ink-3">{notice}</Text> : null}
        <View className="flex-row gap-2.5 px-5">
          <Button label="Guardar" variant="surface" className="flex-1" loading={busy === 'save'} disabled={busy !== null} onPress={() => void save()} />
          <Button label="Compartir" variant="primary" className="flex-1" loading={busy === 'share'} disabled={busy !== null} onPress={() => void share()} />
        </View>
      </View>
    </Modal>
  );
}
