import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme, useWindowDimensions, type TextStyle } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  cornersStyle,
  WELCOME_RATIO,
  boldOf,
  brandPalette,
  welcomeButton,
  welcomeGradientLine,
  welcomeLayer,
  welcomeList,
  welcomePadding,
  welcomeMark,
  welcomeScene,
  welcomeTiles,
  welcomeTone,
  welcomeType,
  type AppPicture,
  type AppWelcomeImageBlock,
  type AppWelcomeScene,
  type BrandPalette,
  type BrandStyle,
  type GradientStop,
  type Mode,
  type WelcomeAlign,
  type WelcomeButtonBlock,
  type WelcomeListBlock,
  type WelcomeParagraph,
  type WelcomeTextBlock,
  type WelcomeTextList,
} from '@dmtx/schemas';
import { Logo, sizedImageUrl } from '../../components/ui';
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

/** Points within a text: a dot or its number. */
function TextList({ list, gap, look }: { list: WelcomeTextList; gap: number; look: Look }) {
  return (
    // Its marks stay in a column: it is the whole of it that goes to the middle.
    <View style={{ gap, alignSelf: SELF[list.align ?? 'left'], maxWidth: '100%' }}>
      {list.items.map((p, i) => {
        const t = welcomeType(look.brand, p);
        return (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <Text style={{ fontFamily: faceName(t, look.fonts), fontSize: t.size, lineHeight: t.lineHeight, color: p.runs[0]?.color ?? look.palette.ink, textAlign: 'right', minWidth: list.marker === 'number' ? t.size * 1.2 : t.size * 0.6 }}>{list.marker === 'number' ? `${i + 1}.` : '•'}</Text>
            <View style={{ flexShrink: 1 }}>
              <Paragraph p={p} look={look} />
            </View>
          </View>
        );
      })}
    </View>
  );
}

function ListBlock({ b, look }: { b: WelcomeListBlock; look: Look }) {
  const { type: t, icon, ...s } = welcomeList(look.brand, look.palette, b, look.over);
  return (
    <View style={{ gap: b.gap, alignSelf: SELF[b.align], maxWidth: '100%' }}>
      {b.items.map((item, i) => {
        const mark = welcomeMark(b, i);
        return (
          <View key={item.id} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: s.indent }}>
            <View style={{ height: s.row, justifyContent: 'center' }}>
              <View style={{ minWidth: icon.box, height: icon.bg ? icon.box : s.row, ...cornersStyle(icon.radius), alignItems: 'center', justifyContent: 'center', backgroundColor: icon.bg ?? undefined }}>
                {'number' in mark ? (
                  <Text style={{ fontFamily: faceName({ family: t.family, weight: 700 }, look.fonts), fontSize: s.numberSize, lineHeight: icon.bg ? undefined : t.lineHeight, color: icon.color }}>{mark.number}</Text>
                ) : (
                  <Svg width={icon.size} height={icon.size} viewBox="0 0 24 24">
                    <Path d={mark.d} fill={mark.fill ? icon.color : 'none'} stroke={mark.fill ? 'none' : icon.color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
                  </Svg>
                )}
              </View>
            </View>
            <View style={{ flexShrink: 1, minHeight: s.row, justifyContent: 'center' }}>
              <Text style={{ fontFamily: faceName(t, look.fonts), fontSize: t.size, lineHeight: t.lineHeight, color: s.color }}>{item.text}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const TextBlock = ({ b, look }: { b: WelcomeTextBlock; look: Look }) => (
  <View style={{ gap: b.gap }}>{b.doc.map((n, i) => (n.kind === 'list' ? <TextList key={i} list={n} gap={b.gap} look={look} /> : <Paragraph key={i} p={n} look={look} />))}</View>
);

function ImageBlock({ b }: { b: AppWelcomeImageBlock }) {
  const { width } = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const own = b.image.aspect ?? measured;
  return (
    <Image
      source={{ uri: sizedImageUrl(b.image.url, (width * b.width) / 100) }}
      style={{ width: `${b.width}%`, aspectRatio: WELCOME_RATIO[b.ratio] ?? own ?? 1, alignSelf: SELF[b.align], ...cornersStyle(b.radius) }}
      contentFit="cover"
      transition={250}
      onLoad={own ? undefined : (e) => setMeasured(e.source.width / e.source.height)}
    />
  );
}

function ButtonBlock({ b, look }: { b: WelcomeButtonBlock; look: Look }) {
  const router = useRouter();
  const s = welcomeButton(look.brand, look.palette, b, look.over);
  const link = b.look === 'link';
  const wide = b.full && !link;
  const pad = (n: number) => Math.max(0, n - s.borderWidth);
  return (
    <Pressable
      onPress={() => router.push(b.action === 'register' ? '/(auth)/register' : '/(auth)/login')}
      accessibilityRole={link ? 'link' : 'button'}
      hitSlop={Math.max(4, (44 - s.height) / 2)}
      className="items-center justify-center active:opacity-80"
      style={{ height: s.height, maxWidth: '100%', alignSelf: wide ? 'stretch' : SELF[b.align], paddingTop: pad(s.inside.top), paddingRight: pad(s.inside.right), paddingBottom: pad(s.inside.bottom), paddingLeft: pad(s.inside.left), ...cornersStyle(s.radius), backgroundColor: s.bg, borderWidth: s.borderWidth, borderColor: s.border }}
    >
      <Text numberOfLines={1} style={{ fontFamily: faceName(s, look.fonts), fontSize: s.size, lineHeight: s.line, color: s.color, textDecorationLine: link ? 'underline' : 'none' }}>
        {b.label}
      </Text>
    </Pressable>
  );
}

/** One color into another, over the whole screen. */
function Gradient({ stops, angle }: { stops: GradientStop[]; angle: number }) {
  const { width, height } = useWindowDimensions();
  return (
    <Svg style={StyleSheet.absoluteFill} width={width} height={height}>
      <Defs>
        <LinearGradient id="gradient" gradientUnits="userSpaceOnUse" {...welcomeGradientLine({ w: width, h: height }, angle)}>
          {stops.map((s) => (
            <Stop key={s.at} offset={s.at} stopColor={s.color} stopOpacity={s.opacity} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect width={width} height={height} fill="url(#gradient)" />
    </Svg>
  );
}

/** The picture where and as big as it was set, and the layer of color over it. */
function Background({ w, image }: { w: AppWelcomeScene; image: AppPicture }) {
  const { width, height } = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const aspect = image.aspect ?? measured;
  const tiles = welcomeTiles({ w: width, h: height }, aspect ?? width / height, w.background);
  return (
    <View style={StyleSheet.absoluteFill} className="overflow-hidden">
      {tiles.map((box, i) => (
        <Image key={i} source={{ uri: sizedImageUrl(image.url, box.width) }} style={{ position: 'absolute', ...box, opacity: aspect ? 1 : 0 }} contentFit="fill" transition={250} onLoad={image.aspect ? undefined : (e) => setMeasured(e.source.width / e.source.height)} />
      ))}
      <Gradient {...welcomeLayer(w)} />
    </View>
  );
}

/** Every face the blocks are written in. */
function facesIn(w: AppWelcomeScene, look: Look): Wanted[] {
  return w.blocks.flatMap((b): Wanted[] => {
    if (b.type === 'image') return [];
    if (b.type === 'list') {
      const { type } = welcomeList(look.brand, look.palette, b, look.over);
      return [type, { family: type.family, weight: 700 }];
    }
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
  const [drawn, setDrawn] = useState<{ w: AppWelcomeScene; look: Look; /** Of what is behind the logo and the status bar. */ top: Mode | null } | null>(null);
  useEffect(() => {
    if (!latest) return;
    let left = false;
    // Each of the phone's modes has its background.
    const w = welcomeScene(latest, mode);
    const over = !!w.background.image;
    const look: Look = { brand, fonts, palette: brandPalette(brand, welcomeTone(w, over) ?? mode), over };
    void loadFaces(facesIn(w, look), fonts).then(() => !left && setDrawn({ w, look, top: welcomeTone(w, over, 'logo') }));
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
  const { w, look, top } = drawn;
  const { color, gradient, image } = w.background;
  return (
    <View className="flex-1" style={{ backgroundColor: color ?? (image ? '#000000' : look.palette.surface) }}>
      {focused && top ? <StatusBar style={top === 'dark' ? 'light' : 'dark'} /> : null}
      {color && gradient ? <Gradient angle={gradient.angle} stops={[{ at: 0, color, opacity: 1 }, { at: 1, color: gradient.to, opacity: 1 }]} /> : null}
      {image ? <Background w={w} image={image} /> : null}
      <SafeAreaView edges={['top', 'bottom']} className="absolute inset-0">
        {/* It fits on the screen; on a small phone, or with the letters enlarged, it scrolls. */}
        <ScrollView alwaysBounceVertical={false} showsVerticalScrollIndicator={false} contentContainerClassName="grow px-6 pb-6 pt-4">
          {w.logo === 'none' ? null : (
            <View className={`pb-8 ${LOGO[w.logo]}`}>
              <Logo height={w.logoHeight} color={brandPalette(look.brand, top ?? mode).ink} dark={(top ?? mode) === 'dark'} />
            </View>
          )}
          <View className={`grow ${PLACE[w.position]}`}>
            {w.blocks.map((b, i) => {
              const room = welcomePadding(w.blocks[i - 1], b);
              return (
                <View key={b.id} style={{ paddingTop: room.top, paddingRight: room.right, paddingBottom: room.bottom, paddingLeft: room.left }}>
                  {b.type === 'text' ? <TextBlock b={b} look={look} /> : b.type === 'list' ? <ListBlock b={b} look={look} /> : b.type === 'image' ? <ImageBlock b={b} /> : <ButtonBlock b={b} look={look} />}
                </View>
              );
            })}
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
