import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from './icons';
import { useColors } from '../theme';

export interface Day {
  year: number;
  month: number; // 0–11
  day: number;
}

const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const YEAR_ROW = 52;

const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
const key = (d: Day) => d.year * 10_000 + d.month * 100 + d.day;

/**
 * A month calendar to pick a day, weeks from Monday. Tapping the month's name
 * switches to a list of years, so a birth date decades back is two taps away.
 * Days after `max` can't be picked.
 */
export function Calendar({
  value,
  onChange,
  max,
}: {
  value: Day | null;
  onChange: (d: Day) => void;
  max: Day;
}) {
  const colors = useColors();
  const start = value ?? { year: max.year - 25, month: 0, day: 1 };
  const [view, setView] = useState({ year: start.year, month: start.month });
  const [years, setYears] = useState(false);

  const shift = (by: number) =>
    setView((v) => {
      const m = v.month + by;
      return { year: v.year + Math.floor(m / 12), month: ((m % 12) + 12) % 12 };
    });
  const atMax = view.year > max.year || (view.year === max.year && view.month >= max.month);

  const lead = (new Date(view.year, view.month, 1).getDay() + 6) % 7;
  const cells: (number | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysIn(view.year, view.month) }, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);

  const allYears = Array.from({ length: max.year - 1919 }, (_, i) => max.year - i);

  return (
    <View>
      <View className="mb-3 flex-row items-center">
        <Pressable
          onPress={() => setYears((y) => !y)}
          hitSlop={8}
          className="flex-row items-center gap-1.5"
        >
          <Text className="font-subheading text-[17px] capitalize text-ink">
            {MONTHS[view.month]} {view.year}
          </Text>
          <View style={{ transform: [{ rotate: years ? '180deg' : '0deg' }] }}>
            <ChevronDownIcon size={18} color={colors.accent} />
          </View>
        </Pressable>
        {years ? null : (
          <View className="ml-auto flex-row gap-1">
            <Pressable
              onPress={() => shift(-1)}
              hitSlop={6}
              className="h-9 w-9 items-center justify-center rounded-full active:bg-surface-2"
            >
              <ChevronLeftIcon color={colors.accent} />
            </Pressable>
            <Pressable
              onPress={() => shift(1)}
              disabled={atMax}
              hitSlop={6}
              className={`h-9 w-9 items-center justify-center rounded-full active:bg-surface-2 ${atMax ? 'opacity-30' : ''}`}
            >
              <ChevronRightIcon color={colors.accent} />
            </Pressable>
          </View>
        )}
      </View>

      {years ? (
        <ScrollView
          style={{ height: YEAR_ROW * 6 }}
          contentOffset={{
            x: 0,
            y: Math.max(0, Math.floor((max.year - view.year) / 4) - 2) * YEAR_ROW,
          }}
        >
          <View className="flex-row flex-wrap">
            {allYears.map((y) => {
              const on = y === view.year;
              return (
                <View key={y} className="w-1/4 p-1" style={{ height: YEAR_ROW }}>
                  <Pressable
                    onPress={() => {
                      setView((v) => ({
                        year: y,
                        month: y === max.year ? Math.min(v.month, max.month) : v.month,
                      }));
                      setYears(false);
                    }}
                    className={`flex-1 items-center justify-center rounded-xl ${on ? 'bg-accent' : 'bg-surface'}`}
                  >
                    <Text className={`font-semibold text-[15px] ${on ? 'text-on-accent' : 'text-ink'}`}>
                      {y}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        </ScrollView>
      ) : (
        <View style={{ minHeight: YEAR_ROW * 6 }}>
          <View className="flex-row">
            {WEEKDAYS.map((w) => (
              <Text
                key={w}
                className="flex-1 pb-1 text-center font-mono-medium text-[11px] text-ink-3"
              >
                {w}
              </Text>
            ))}
          </View>
          <View className="flex-row flex-wrap">
            {cells.map((d, i) => {
              if (d === null) return <View key={i} className="h-11 w-[14.2857%]" />;
              const day = { year: view.year, month: view.month, day: d };
              const on = value !== null && key(value) === key(day);
              const future = key(day) > key(max);
              return (
                <View key={i} className="h-11 w-[14.2857%] items-center justify-center">
                  <Pressable
                    onPress={() => onChange(day)}
                    disabled={future}
                    className={`h-10 w-10 items-center justify-center rounded-full ${on ? 'bg-accent' : 'active:bg-surface-2'}`}
                  >
                    <Text
                      className={`font-medium text-[16px] ${on ? 'text-on-accent' : future ? 'text-ink-4' : 'text-ink'}`}
                    >
                      {d}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        </View>
      )}
    </View>
  );
}
