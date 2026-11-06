import { forwardRef, useState } from 'react';
import {
  ActivityIndicator,
  PixelRatio,
  Pressable,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { Image } from 'expo-image';
import Svg, { Path } from 'react-native-svg';
import { colors } from '../theme';
import { GorillaWalk } from './gorilla-walk';

const whiteLogo = require('../../assets/images/logo-white.png');

/** Full DMTX logo (gorilla + wordmark), white — for dark backgrounds. */
export function Logo({ height = 28 }: { height?: number }) {
  return (
    <Image
      source={whiteLogo}
      style={{ height, width: height * (191 / 150) }}
      contentFit="contain"
    />
  );
}

type ButtonVariant = 'primary' | 'light' | 'secondary' | 'surface';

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
  icon?: string;
  className?: string;
}) {
  const bg = {
    primary: 'bg-accent',
    light: 'bg-ink',
    secondary: 'border border-line bg-transparent',
    surface: 'bg-surface-2',
  }[variant];
  const fg = {
    primary: 'text-white',
    light: 'text-bg',
    secondary: 'text-ink',
    surface: 'text-ink',
  }[variant];
  const spinnerColor = variant === 'primary' ? colors.white : variant === 'light' ? colors.bg : colors.ink;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      className={`h-[54px] flex-row items-center justify-center gap-2 rounded-xl active:opacity-80 ${bg} ${
        disabled ? 'opacity-50' : ''
      } ${className}`}
    >
      {loading ? (
        <ActivityIndicator color={spinnerColor} size="small" />
      ) : (
        <>
          {icon ? <Text className={`text-[16px] ${fg}`}>{icon}</Text> : null}
          <Text className={`font-bold text-[16px] ${fg}`}>{label}</Text>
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
            <Text className={`font-semibold text-[14px] ${active ? 'text-white' : 'text-ink-3'}`}>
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
      <Text className="mt-3 font-extrabold text-[30px] tracking-tight text-ink">{title}</Text>
    </View>
  );
}

/**
 * Sign-up progress over the questions: one segment per step, filled up to this one,
 * and under it the back arrow from the second step on (its row stays on the first,
 * so the title doesn't jump) and, at the right, whatever `end` is.
 */
export function StepHeader({ step, total, onBack, end }: { step: number; total: number; onBack?: () => void; end?: React.ReactNode }) {
  return (
    <View className="mt-2">
      <View className="flex-row gap-1.5">
        {Array.from({ length: total }, (_, i) => (
          <View key={i} className={`h-1 flex-1 rounded-full ${i < step ? 'bg-accent' : 'bg-surface-2'}`} />
        ))}
      </View>
      <View className="mt-3 h-10 flex-row items-center justify-between">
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
    </View>
  );
}

/** Placeholder for media that hasn't loaded (approximates the comp's hatch). */
export function Placeholder({ className = '' }: { className?: string }) {
  return <View className={`bg-[#1c1c21] ${className}`} />;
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

/** Thumbnail with graceful fallback to a placeholder. */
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
  if (!uri) return <Placeholder className={className} />;
  return (
    <Image
      source={{ uri: width ? sizedImageUrl(uri, width) : undefined }}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      style={{ borderRadius: radius }}
      className={className}
      contentFit="cover"
      transition={150}
    />
  );
}

export function Pill({ label, tone = 'accent' }: { label: string; tone?: 'accent' | 'dark' }) {
  return (
    <View
      className={`self-start rounded-md px-2 py-1 ${tone === 'accent' ? 'bg-accent' : 'bg-black/75'}`}
    >
      <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-white">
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
