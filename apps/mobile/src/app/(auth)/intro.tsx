import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme, useWindowDimensions, type TextStyle } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  boldOf,
  brandPalette,
  welcomeButton,
  welcomeGap,
  welcomeLayer,
  welcomePicture,
  welcomeTone,
  welcomeType,
  withAlpha,
  type AppPicture,
  type AppWelcome,
  type BrandPalette,
  type BrandStyle,
  type Mode,
  type WelcomeAlign,
  type WelcomeButtonBlock,
  type WelcomeList,
  type WelcomeParagraph,
  type WelcomeTextBlock,
} from '@dmtx/schemas';
import { Logo, sizedImageUrl } from '../../components/ui';
import { CheckIcon } from '../../components/icons';
import { useAppBrand } from '../../lib/brand';
import { faceName, loadFaces, type AppFont, type Wanted } from '../../lib/fonts';
import { useWelcome } from '../../lib/welcome';

/** What the blocks are drawn with; the portal's preview (welcome-phone.tsx) draws the same. */
interface Look {
  brand: BrandStyle;
  fonts: AppFont[];
  /** The colors for what is behind: a picture's, the background's, or the phone's mode. */
  palette: BrandPalette;
  over: boolean;
}

const SELF: Record<WelcomeAlign, 'flex-start' | 'center' | 'flex-end'> = { left: 'flex-start', center: 'center', right: 'flex-end' };

function Paragraph({ p, look }: { p: WelcomeParagraph; look: Look }) {
  const t = welcomeType(look.brand, p);
  const face = (weight: number, italic = false) => faceName({ family: t.family, weight, italic }, look.fonts);
  return (
    <Text style={{ fontFamily: face(t.weight), fontSize: t.size, lineHeight: t.lineHeight, letterSpacing: t.track, textAlign: p.align ?? 'left', color: look.palette.ink, minHeight: t.lineHeight }}>
      {p.runs.map((r, i) => {
        const style: TextStyle = {};
        if (r.bold || r.italic) style.fontFamily = face(r.bold ? boldOf(t.weight) : t.weight, r.italic);
        if (r.color) style.color = r.color;
        if (r.highlight) style.backgroundColor = r.highlight;
        const line = [(r.underline || r.link) && 'underline', r.strike && 'line-through'].filter(Boolean).join(' ');
        if (line) style.textDecorationLine = line as TextStyle['textDecorationLine'];
        const { link } = r;
        return (
          <Text key={i} style={style} {...(link && { accessibilityRole: 'link', onPress: () => void Linking.openURL(link).catch(() => undefined) })}>
            {r.text}
          </Text>
        );
      })}
    </Text>
  );
}

function List({ list, gap, look }: { list: WelcomeList; gap: number; look: Look }) {
  const c = look.palette;
  return (
    // Its marks stay in a column: it is the whole of it that goes to the middle.
    <View style={{ gap, alignSelf: SELF[list.align ?? 'left'], maxWidth: '100%' }}>
      {list.items.map((p, i) => {
        const t = welcomeType(look.brand, p);
        const color = p.runs[0]?.color;
        const check = list.marker === 'check';
        return (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: check ? 12 : 8 }}>
            {check ? (
              <View style={{ height: Math.max(24, t.lineHeight), justifyContent: 'center' }}>
                <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: look.over ? withAlpha(c.ink, 0.2) : c.surface2 }}>
                  <CheckIcon size={14} color={color ?? (look.over ? c.ink : c.accent)} />
                </View>
              </View>
            ) : (
              <Text style={{ fontFamily: faceName(t, look.fonts), fontSize: t.size, lineHeight: t.lineHeight, color: color ?? c.ink, textAlign: 'right', minWidth: list.marker === 'number' ? t.size * 1.2 : t.size * 0.6 }}>{list.marker === 'number' ? `${i + 1}.` : '•'}</Text>
            )}
            <View style={{ flexShrink: 1, justifyContent: 'center', minHeight: check ? 24 : undefined }}>
              <Paragraph p={p} look={look} />
            </View>
          </View>
        );
      })}
    </View>
  );
}

const TextBlock = ({ b, look }: { b: WelcomeTextBlock; look: Look }) => (
  <View style={{ gap: b.gap }}>{b.doc.map((n, i) => (n.kind === 'list' ? <List key={i} list={n} gap={b.gap} look={look} /> : <Paragraph key={i} p={n} look={look} />))}</View>
);

function ButtonBlock({ b, look }: { b: WelcomeButtonBlock; look: Look }) {
  const router = useRouter();
  const s = welcomeButton(look.brand, look.palette, b, look.over);
  const link = b.look === 'link';
  const wide = b.full && !link;
  return (
    <Pressable
      onPress={() => router.push(b.action === 'register' ? '/(auth)/register' : '/(auth)/login')}
      accessibilityRole={link ? 'link' : 'button'}
      hitSlop={4}
      className="items-center justify-center active:opacity-80"
      style={{ height: s.height, maxWidth: '100%', alignSelf: wide ? 'stretch' : SELF[b.align], paddingHorizontal: link ? 0 : wide ? 20 : b.padX, borderRadius: s.radius, backgroundColor: s.bg, borderWidth: s.borderWidth, borderColor: s.border }}
    >
      <Text numberOfLines={1} style={{ fontFamily: faceName(s, look.fonts), fontSize: s.size, color: s.color, textDecorationLine: link ? 'underline' : 'none' }}>
        {b.label}
      </Text>
    </Pressable>
  );
}

/** The picture where and as big as it was set, and the layer of color over it. */
function Background({ w, image }: { w: AppWelcome; image: AppPicture }) {
  const { width, height } = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const aspect = image.aspect ?? measured;
  const box = welcomePicture({ w: width, h: height }, aspect ?? width / height, w.background);
  const { color } = w.background.layer;
  return (
    <View style={StyleSheet.absoluteFill} className="overflow-hidden">
      <Image source={{ uri: sizedImageUrl(image.url, box.width) }} style={{ position: 'absolute', ...box, opacity: aspect ? 1 : 0 }} contentFit="fill" transition={250} onLoad={image.aspect ? undefined : (e) => setMeasured(e.source.width / e.source.height)} />
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 1 1" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="layer" x1="0" y1="0" x2="0" y2="1">
            {welcomeLayer(w).map((s) => (
              <Stop key={s.at} offset={s.at} stopColor={color} stopOpacity={s.opacity} />
            ))}
          </LinearGradient>
        </Defs>
        <Rect width={1} height={1} fill="url(#layer)" />
      </Svg>
    </View>
  );
}

/** Every face the blocks are written in. */
function facesIn(w: AppWelcome, look: Look): Wanted[] {
  return w.blocks.flatMap((b): Wanted[] => {
    if (b.type === 'button') return [welcomeButton(look.brand, look.palette, b, look.over)];
    return b.doc
      .flatMap((n) => (n.kind === 'list' ? n.items : [n]))
      .flatMap((p) => {
        const t = welcomeType(look.brand, p);
        return [t, ...p.runs.filter((r) => r.bold || r.italic).map((r) => ({ family: t.family, weight: r.bold ? boldOf(t.weight) : t.weight, italic: r.italic }))];
      });
  });
}

const PLACE = { top: 'justify-start', center: 'justify-center', bottom: 'justify-end' } as const;
const LOGO = { left: 'items-start', center: 'items-center', right: 'items-end' } as const;

/**
 * The first screen of someone who hasn't signed in, as built in the portal
 * («Bienvenida»): its blocks, in order, over its background. What it doesn't
 * set is the brand's.
 */
export default function Intro() {
  const latest = useWelcome();
  const { brand, fonts } = useAppBrand();
  const mode = useColorScheme() === 'light' ? 'light' : 'dark';

  // Drawn once its typefaces are loaded: iOS doesn't redraw a text whose typeface arrives later.
  const [drawn, setDrawn] = useState<{ w: AppWelcome; look: Look; tone: Mode | null } | null>(null);
  useEffect(() => {
    if (!latest) return;
    let left = false;
    const tone = welcomeTone(latest, !!latest.image);
    const look: Look = { brand, fonts, palette: brandPalette(brand, tone ?? mode), over: !!latest.image };
    void loadFaces(facesIn(latest, look), fonts).then(() => !left && setDrawn({ w: latest, look, tone }));
    return () => {
      left = true;
    };
  }, [latest, brand, fonts, mode]);

  // The status bar goes with what is behind it on this screen only: not on the forms opened over it.
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  if (!drawn) return <View className="flex-1 bg-surface" />;
  const { w, look, tone } = drawn;
  return (
    <View className="flex-1" style={{ backgroundColor: w.background.color ?? (w.image ? '#000000' : look.palette.surface) }}>
      {focused && tone ? <StatusBar style={tone === 'dark' ? 'light' : 'dark'} /> : null}
      {w.image ? <Background w={w} image={w.image} /> : null}
      <SafeAreaView edges={['top', 'bottom']} className="absolute inset-0">
        {/* It fits on the screen; on a small phone, or with the letters enlarged, it scrolls. */}
        <ScrollView alwaysBounceVertical={false} showsVerticalScrollIndicator={false} contentContainerClassName="grow px-6 pb-6 pt-4">
          {w.logo === 'none' ? null : (
            <View className={`pb-8 ${LOGO[w.logo]}`}>
              <Logo height={w.logoHeight} color={look.palette.ink} dark={(tone ?? mode) === 'dark'} />
            </View>
          )}
          <View className={`grow ${PLACE[w.position]}`}>
            {w.blocks.map((b, i) => (
              <View key={b.id} style={{ marginTop: welcomeGap(w.blocks[i - 1], b) }}>
                {b.type === 'text' ? <TextBlock b={b} look={look} /> : <ButtonBlock b={b} look={look} />}
              </View>
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
