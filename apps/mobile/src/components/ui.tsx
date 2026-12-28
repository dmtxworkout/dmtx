import { forwardRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  PixelRatio,
  Pressable,
  Text,
  TextInput,
  StyleSheet,
  View,
  type TextInputProps,
} from 'react-native';
import { Image } from 'expo-image';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { isDark } from '@dmtx/schemas';
import { useAppBrand, useButtonLook } from '../lib/brand';
import { useColors } from '../theme';
import { GorillaWalk } from './gorilla-walk';

const whiteLogo = require('../../assets/images/logo-white.png');
const logoMark = require('../../assets/images/logo-mark.png');

/** The brand's logo or icon: the one set in the portal, else the app's own. One flat color (the page's text), or the picture as it is. */
function BrandPicture({ which, height, color, dark }: { which: 'logo' | 'mark'; height: number; color?: string; /** On a dark background; the phone's mode when not said. */ dark?: boolean }) {
  const colors = useColors();
  const { brand, images } = useAppBrand();
  const night = dark ?? isDark(colors.bg);
  const tint = which === 'logo' ? brand.logoTint : brand.markTint;
  const own = which === 'logo' ? images.logo : images.mark;
  const picture = own && !tint && night ? ((which === 'logo' ? images.logoDark : images.markDark) ?? own) : own;
  // Until its size is known (an old upload may not have it) it is measured as it loads.
  const [measured, setMeasured] = useState<number | null>(null);
  const aspect = picture ? (picture.aspect ?? measured ?? 1) : which === 'logo' ? 191 / 150 : 466 / 356;
  return (
    <Image
      source={picture ? { uri: sizedImageUrl(picture.url, height * aspect) } : which === 'logo' ? whiteLogo : logoMark}
      style={{ height, width: height * aspect, maxWidth: '100%' }}
      contentFit="contain"
      tintColor={!picture || tint ? (color ?? colors.ink) : undefined}
      onLoad={picture && !picture.aspect ? (e) => setMeasured(e.source.width / e.source.height) : undefined}
    />
  );
}

/** The full logo, with the name. */
export function Logo({ height = 28, color, dark }: { height?: number; /** Over a picture; otherwise the page's ink. */ color?: string; dark?: boolean }) {
  return <BrandPicture which="logo" height={height} color={color} dark={dark} />;
}

/** The icon alone, without the name. */
export function LogoMark({ height = 32 }: { height?: number }) {
  return <BrandPicture which="mark" height={height} />;
}

type ButtonVariant = 'primary' | 'secondary' | 'surface';

/** The brand's button: its shape for all of them, its colors for the main and the secondary one (the gray ones are secondary too once it has its own). */
export function Button({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  icon,
  className = '',
}: {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
  className?: string;
}) {
  const colors = useColors();
  const { brand } = useAppBrand();
  const look = useButtonLook(variant === 'primary' ? 'primary' : 'secondary');
  const { bg, color, border } = brand.button.secondary;
  const plain = variant === 'surface' && !bg && !color && !border ? { bg: colors.surface2, color: colors.ink } : null;
  const text = plain?.color ?? look.color;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      className={`flex-row items-center justify-center gap-2 px-5 active:opacity-80 ${disabled ? 'opacity-50' : ''} ${className}`}
      style={{ height: look.height, borderRadius: look.radius, backgroundColor: plain?.bg ?? look.bg, borderWidth: plain ? 0 : look.borderWidth, borderColor: look.border }}
    >
      {loading ? (
        <ActivityIndicator color={text} size="small" />
      ) : (
        <>
          {icon}
          <Text numberOfLines={1} adjustsFontSizeToFit className="shrink font-button" style={{ fontSize: look.size, color: text }}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

interface FieldProps extends TextInputProps {
  label: string;
  toggleSecure?: boolean;
}

/** Labeled text field with a mono uppercase label and terracotta focus ring. */
export const Field = forwardRef<TextInput, FieldProps>(function Field(
  { label, toggleSecure, secureTextEntry, ...props },
  ref,
) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  const isSecure = toggleSecure ? hidden : secureTextEntry;
  return (
    <View className="gap-2">
      <Text className="font-mono-medium text-[11px] uppercase tracking-wider text-ink-3">
        {label}
      </Text>
      <View
        className={`h-[52px] flex-row items-center rounded-xl border bg-surface px-4 ${
          focused ? 'border-accent' : 'border-line'
        }`}
      >
        <TextInput
          ref={ref}
          className="h-full flex-1 font-sans text-[16px] text-ink"
          placeholderTextColor={colors.ink4}
          selectionColor={colors.accent}
          secureTextEntry={isSecure}
          autoCapitalize="none"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          {...props}
        />
        {toggleSecure ? (
          <Pressable onPress={() => setHidden((h) => !h)} hitSlop={10}>
            <Text className="font-mono text-[13px] text-accent">{hidden ? 'Ver' : 'Ocultar'}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
});

/** Segmented toggle (e.g. kg | lb, or the three download qualities). */
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <View className="flex-row rounded-xl bg-surface-2 p-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            onPress={() => onChange(o.value)}
            className={`flex-1 items-center justify-center rounded-lg py-2 ${active ? 'bg-accent' : ''}`}
          >
            <Text className={`font-semibold text-[14px] ${active ? 'text-on-accent' : 'text-ink-3'}`}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A back chevron with the screen's title on the line below it. */
export function BackTitle({ title, onBack, className = '' }: { title: string; onBack: () => void; className?: string }) {
  const colors = useColors();
  return (
    <View className={`mt-2 ${className}`}>
      <Pressable
        onPress={onBack}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Volver"
        className="-ml-2 h-10 w-10 items-center justify-center"
      >
        <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
          <Path d="M15 5l-7 7 7 7" stroke={colors.ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Pressable>
      <Text className="mt-3 font-heading text-[30px] tracking-tight text-ink">{title}</Text>
    </View>
  );
}

/**
 * Sign-up progress over the questions: a row with the back arrow (from the second
 * step on; the row stays on the first, so nothing jumps) and `end` at the right,
 * then one segment per step, filled up to this one.
 */
export function StepHeader({ step, total, onBack, end }: { step: number; total: number; onBack?: () => void; end?: React.ReactNode }) {
  const colors = useColors();
  return (
    <View className="mt-2">
      <View className="h-10 flex-row items-center justify-between">
        {onBack ? (
          <Pressable
            onPress={onBack}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Volver"
            className="-ml-2 h-10 w-10 items-center justify-center"
          >
            <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
              <Path d="M15 5l-7 7 7 7" stroke={colors.ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
          </Pressable>
        ) : (
          <View />
        )}
        {end}
      </View>
      <View className="mt-3 flex-row gap-1.5">
        {Array.from({ length: total }, (_, i) => (
          <View key={i} className={`h-1 flex-1 rounded-full ${i < step ? 'bg-accent' : 'bg-surface-2'}`} />
        ))}
      </View>
    </View>
  );
}

/** A picture's bottom melting into the page: transparent at the top, the background at the bottom. */
export function Fade({ className = '' }: { className?: string }) {
  const colors = useColors();
  return (
    <View pointerEvents="none" className={className}>
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 1 1" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.bg} stopOpacity={0} />
            <Stop offset="0.85" stopColor={colors.bg} stopOpacity={1} />
            <Stop offset="1" stopColor={colors.bg} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width={1} height={1} fill="url(#fade)" />
      </Svg>
    </View>
  );
}

/** Placeholder for media that hasn't loaded (approximates the comp's hatch). */
export function Placeholder({ className = '' }: { className?: string }) {
  return <View className={`bg-placeholder ${className}`} />;
}

// Cloudflare Images resizes on request: the API sends `w=1200` and the thumb
// asks for the width it is actually drawn at (times the screen's pixel
// ratio), so a 62 px cell does not download a hero.
const WIDTHS = [240, 360, 480, 640, 800, 1200, 1600];
export function sizedImageUrl(uri: string, layoutWidth: number): string {
  if (!uri.includes('imagedelivery.net/')) return uri;
  const px = layoutWidth * Math.min(3, PixelRatio.get());
  const w = WIDTHS.find((x) => x >= px) ?? WIDTHS[WIDTHS.length - 1]!;
  return uri.replace(/\bw=\d+/, `w=${w}`);
}

/**
 * Thumbnail with graceful fallback to a placeholder. The size comes from the
 * wrapper (expo-image doesn't read className); the image fills it once its
 * width is known, so it asks Cloudflare for that width.
 */
export function Thumb({
  uri,
  className = '',
  radius = 10,
}: {
  uri: string | null | undefined;
  className?: string;
  radius?: number;
}) {
  const [width, setWidth] = useState(0);
  if (!uri) return <View className={`bg-placeholder ${className}`} style={{ borderRadius: radius }} />;
  return (
    <View
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      className={`overflow-hidden bg-placeholder ${className}`}
      style={{ borderRadius: radius }}
    >
      {width ? (
        <Image source={{ uri: sizedImageUrl(uri, width) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
      ) : null}
    </View>
  );
}

export function Pill({ label, tone = 'accent' }: { label: string; tone?: 'accent' | 'dark' }) {
  return (
    <View
      className={`self-start rounded-md px-2 py-1 ${tone === 'accent' ? 'bg-accent' : 'bg-black/75'}`}
    >
      <Text className={`font-mono-semibold text-[10px] uppercase tracking-wider ${tone === 'accent' ? 'text-on-accent' : 'text-white'}`}>
        {label}
      </Text>
    </View>
  );
}

export function Center({ children }: { children: React.ReactNode }) {
  return <View className="flex-1 items-center justify-center gap-3 px-8">{children}</View>;
}

/**
 * Something still loading: the walking gorilla. `boot` is the app opening: the size
 * and place of the splash screen's gorilla (app.json, imageWidth 196: the figure is
 * 460 of the image's 1024 px, 88 pt), so the one picks up where the other stood.
 */
export function Loading({ boot = false }: { boot?: boolean }) {
  return (
    <Center>
      <GorillaWalk size={boot ? 97 : 55} />
    </Center>
  );
}

/**
 * The left column of a timeline row: what sits on the line (a dot, a picture,
 * a ring), with the line itself running up to it and down from it as asked.
 */
export function Rail({ top = false, bottom = false, children }: { top?: boolean; bottom?: boolean; children: ReactNode }) {
  return (
    <View className="w-14 items-center justify-center self-stretch">
      {top ? <View className="absolute left-1/2 top-0 h-1/2 w-0.5 -ml-px bg-ink-2/60" /> : null}
      {bottom ? <View className="absolute bottom-0 left-1/2 h-1/2 w-0.5 -ml-px bg-ink-2/60" /> : null}
      {children}
    </View>
  );
}
