import { Fragment } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackIcon, ChevronRightIcon } from './icons';
import { useColors } from '../theme';

// Lists like the iPhone's Settings: rounded groups of rows split by thin lines,
// an optional small title above and a note below.

export function Group({
  title,
  note,
  children,
}: {
  title?: string;
  note?: string;
  children: React.ReactNode;
}) {
  const rows = (Array.isArray(children) ? children : [children]).flat().filter(Boolean);
  return (
    <View className="mt-7">
      {title ? (
        <Text className="mb-2 px-4 font-mono-medium text-[11px] uppercase tracking-wider text-ink-3">
          {title}
        </Text>
      ) : null}
      <View className="overflow-hidden rounded-2xl bg-surface">
        {rows.map((row, i) => (
          <Fragment key={i}>
            {i ? <View className="ml-4 h-px bg-line" /> : null}
            {row}
          </Fragment>
        ))}
      </View>
      {note ? (
        <Text className="mt-2 px-4 font-sans text-[12px] leading-5 text-ink-3">{note}</Text>
      ) : null}
    </View>
  );
}

/**
 * One row: an optional icon on a small tile, the label (and a line under it),
 * then a value or a control at the right. With `onPress` it ends in a chevron
 * (unless `plain`); `inset` pushes it in, as an option under the row above.
 */
export function Row({
  icon,
  label,
  detail,
  value,
  end,
  onPress,
  destructive = false,
  plain = false,
  inset = false,
}: {
  icon?: React.ReactNode;
  label: string;
  detail?: string;
  value?: string;
  end?: React.ReactNode;
  onPress?: () => void;
  destructive?: boolean;
  plain?: boolean;
  inset?: boolean;
}) {
  const colors = useColors();
  const body = (
    <View
      className={`min-h-[52px] flex-row items-center gap-3 py-2.5 pr-4 ${inset ? 'pl-8' : 'pl-4'}`}
    >
      {icon ? (
        <View className="h-8 w-8 items-center justify-center rounded-lg bg-surface-2">{icon}</View>
      ) : null}
      <View className="flex-1">
        <Text className={`font-medium text-[15px] ${destructive ? 'text-accent' : 'text-ink'}`}>
          {label}
        </Text>
        {detail ? (
          <Text numberOfLines={1} className="mt-0.5 font-sans text-[12px] text-ink-3">
            {detail}
          </Text>
        ) : null}
      </View>
      {value ? <Text className="font-sans text-[15px] text-ink-3">{value}</Text> : null}
      {end}
      {onPress && !destructive && !plain ? (
        <ChevronRightIcon size={18} color={colors.ink4} />
      ) : null}
    </View>
  );
  return onPress ? (
    <Pressable onPress={onPress} className="active:bg-surface-2">
      {body}
    </Pressable>
  ) : (
    body
  );
}

/** A small segmented control that fits at the right of a row (lb | kg). */
export function MiniSegmented<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T | null;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <View className="flex-row rounded-lg bg-surface-2 p-0.5">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            onPress={() => onChange(o.value)}
            className={`min-w-[44px] items-center rounded-md px-2.5 py-1.5 ${active ? 'bg-accent' : ''}`}
          >
            <Text className={`font-semibold text-[13px] ${active ? 'text-on-accent' : 'text-ink-3'}`}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The top of a pushed settings screen: the back button (or `start` in its place), the title (if any) and `end`. */
export function ScreenHeader({
  title,
  center,
  start,
  end,
}: {
  title?: string;
  /** In place of the title: something of the screen's own (a title that changes as it scrolls). */
  center?: React.ReactNode;
  start?: React.ReactNode;
  end?: React.ReactNode;
}) {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View
      className="min-h-[56px] flex-row items-center gap-3 px-5 pb-1 pt-2"
      style={{ marginTop: insets.top }}
    >
      {start ?? (
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(app)/(tabs)/inicio'))}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Volver"
          className="h-10 w-10 items-center justify-center rounded-full bg-surface-2"
        >
          <BackIcon size={22} color={colors.ink} />
        </Pressable>
      )}
      {center ?? (
        <Text className="flex-1 font-heading text-[22px] tracking-tight text-ink">
          {title ?? ''}
        </Text>
      )}
      {end}
    </View>
  );
}

/** The header of a screen with unsaved changes: «Cancelar» and «Guardar» in place of the back button and title (or around a short `title`). */
export function EditHeader({
  title,
  onCancel,
  onSave,
  saving = false,
}: {
  title?: string;
  onCancel: () => void;
  onSave: () => void;
  saving?: boolean;
}) {
  const colors = useColors();
  return (
    <ScreenHeader
      center={
        title ? (
          <Text numberOfLines={1} className="flex-1 text-center font-subheading text-[16px] tracking-tight text-ink">
            {title}
          </Text>
        ) : undefined
      }
      start={
        <Pressable
          onPress={onCancel}
          disabled={saving}
          className="h-10 items-center justify-center rounded-full bg-surface-2 px-5 active:opacity-80"
        >
          <Text className="font-semibold text-[15px] text-ink">Cancelar</Text>
        </Pressable>
      }
      end={
        <Pressable
          onPress={onSave}
          disabled={saving}
          className="h-10 min-w-[96px] items-center justify-center rounded-full bg-accent px-5 active:opacity-80"
        >
          {saving ? (
            <ActivityIndicator color={colors.onAccent} size="small" />
          ) : (
            <Text className="font-semibold text-[15px] text-on-accent">Guardar</Text>
          )}
        </Pressable>
      }
    />
  );
}
