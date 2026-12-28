import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { addDays, isoDay } from '../lib/program';
import { ChevronLeftIcon, ChevronRightIcon } from './icons';
import { useColors } from '../theme';

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const monthTitle = (d: Date) =>
  d
    .toLocaleDateString('es', { month: 'long', year: 'numeric' })
    .replace(/^\w/, (c) => c.toUpperCase());

/**
 * A month to pick a day from, weeks starting on Monday: arrows change the
 * month, today is ringed in the accent, the chosen day is filled with it.
 * Days before `min` (or after `max`) are not offered. Always six rows, so
 * every month takes the same height.
 */
export function MonthCalendar({
  value,
  onChange,
  min,
  max,
}: {
  value: Date;
  onChange: (d: Date) => void;
  min: Date;
  max?: Date;
}) {
  const colors = useColors();
  const [month, setMonth] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  // Monday-first offset of the month's first day.
  const lead = (first.getDay() + 6) % 7;
  // Always six full rows, so every month takes the same height: the gaps before and after
  // are the neighbouring months' days, dimmed (a tap on one moves there).
  const cells = Array.from({ length: 42 }, (_, i) => addDays(first, i - lead));
  const inMonth = (d: Date) => d.getMonth() === month.getMonth();
  const minIso = isoDay(min);
  const maxIso = max ? isoDay(max) : null;
  const allowed = (d: Date) => isoDay(d) >= minIso && (!maxIso || isoDay(d) <= maxIso);
  const prevMonth = new Date(month.getFullYear(), month.getMonth() - 1, 1);
  const nextMonth = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const canPrev = isoDay(new Date(month.getFullYear(), month.getMonth(), 0)) >= minIso;
  const canNext = !maxIso || isoDay(nextMonth) <= maxIso;
  const selected = isoDay(value);
  const todayIso = isoDay(new Date());

  return (
    <View className="gap-3">
      {/* The month, with round buttons to move: the title reads as a heading. */}
      <View className="flex-row items-center justify-between">
        <Pressable
          onPress={() => canPrev && setMonth(prevMonth)}
          hitSlop={8}
          className={`h-9 w-9 items-center justify-center rounded-full ${canPrev ? 'bg-surface-2' : ''}`}
          disabled={!canPrev}
          accessibilityLabel="Mes anterior"
        >
          <ChevronLeftIcon size={18} color={canPrev ? colors.ink : colors.ink4} />
        </Pressable>
        <Text className="font-subheading text-[17px] tracking-tight text-ink">{monthTitle(month)}</Text>
        <Pressable
          onPress={() => canNext && setMonth(nextMonth)}
          hitSlop={8}
          className={`h-9 w-9 items-center justify-center rounded-full ${canNext ? 'bg-surface-2' : ''}`}
          disabled={!canNext}
          accessibilityLabel="Mes siguiente"
        >
          <ChevronRightIcon size={18} color={canNext ? colors.ink : colors.ink4} />
        </Pressable>
      </View>
      <View className="flex-row">
        {WEEKDAYS.map((w, i) => (
          <Text key={i} className="flex-1 text-center font-semibold text-[12px] text-ink-3">
            {w}
          </Text>
        ))}
      </View>
      <View className="flex-row flex-wrap">
        {cells.map((d) => {
          const iso = isoDay(d);
          const on = iso === selected;
          const ok = allowed(d);
          const here = inMonth(d);
          const isToday = iso === todayIso;
          // Only this month's days are drawn; the neighbours' leave their cells empty.
          return (
            <Pressable
              key={iso}
              onPress={() => ok && onChange(d)}
              disabled={!ok || !here}
              style={{ width: `${100 / 7}%` }}
              className="aspect-square items-center justify-center p-1"
            >
              {here ? (
                <View
                  className={`h-full w-full items-center justify-center rounded-full ${on ? 'bg-accent' : isToday ? 'border border-accent' : ''}`}
                >
                  <Text
                    className={`text-[16px] ${on ? 'font-bold text-on-accent' : !ok ? 'font-sans text-ink-4' : isToday ? 'font-bold text-accent' : 'font-semibold text-ink'}`}
                  >
                    {d.getDate()}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** «Sábado 15 de noviembre». */
export const longDay = (d: Date) =>
  d
    .toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })
    .replace(/^\w/, (c) => c.toUpperCase());
