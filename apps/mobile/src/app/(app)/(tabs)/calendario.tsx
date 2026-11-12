import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Loading } from '../../../components/ui';
import { DayContent, WeekStrip } from '../../../components/calendar';
import { RefreshSpinner, usePullRefresh } from '../../../components/pull-refresh';
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from '../../../components/icons';
import {
  addDays,
  daysBetween,
  monthLabel,
  parseDay,
  relativeDay,
  today,
  useMyProgram,
  weekStart,
} from '../../../lib/program';
import { useColors } from '../../../theme';

/**
 * The member's calendar: the program they follow laid on the days from its
 * start. A week at a time (the arrows move between weeks), and under it what
 * the picked day holds. Inicio's week strip opens a day here (`?date=`).
 */
export default function CalendarioTab() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string }>();
  const q = useMyProgram();
  const pull = usePullRefresh(() => q.refetch());
  const [selected, setSelected] = useState(() => (params.date ? parseDay(params.date) : today()));
  // A day opened from Inicio (a new `?date=`) becomes the picked day.
  const [openedDate, setOpenedDate] = useState(params.date);
  if (params.date !== openedDate) {
    setOpenedDate(params.date);
    if (params.date) setSelected(parseDay(params.date));
  }
  const start = weekStart(selected);
  const program = q.data ?? null;

  if (q.isLoading) return <Loading />;

  if (!program) {
    return (
      <View className="flex-1 bg-bg px-6" style={{ paddingTop: insets.top }}>
        <Text className="pt-2 font-extrabold text-[26px] tracking-tight text-ink">Calendario</Text>
        <View className="flex-1 items-center justify-center gap-4">
          <View className="h-16 w-16 items-center justify-center rounded-2xl bg-surface-2">
            <CalendarIcon size={30} color={colors.ink3} />
          </View>
          <Text className="text-center font-bold text-[18px] text-ink">
            Aún no sigues un programa
          </Text>
          <Text className="max-w-[280px] text-center font-sans text-[14px] leading-6 text-ink-3">
            Empieza un programa y sus rutinas aparecerán aquí, día por día.
          </Text>
          <Button
            label="Explorar programas"
            variant="surface"
            onPress={() => router.push('/(app)/(tabs)/explorar')}
          />
        </View>
      </View>
    );
  }

  const isToday = daysBetween(today(), selected) === 0;
  const rel = relativeDay(selected);
  const dayLabel = rel.charAt(0).toUpperCase() + rel.slice(1);
  return (
    <View className="flex-1 bg-bg" style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center px-5 pt-2">
        <Text className="font-extrabold text-[26px] tracking-tight text-ink">Calendario</Text>
        {!isToday ? (
          <Pressable
            onPress={() => setSelected(today())}
            hitSlop={8}
            className="ml-auto rounded-full bg-surface-2 px-3 py-1.5"
          >
            <Text className="font-semibold text-[13px] text-ink">Hoy</Text>
          </Pressable>
        ) : null}
      </View>

      <View className="gap-3 border-b border-line-2 px-5 pb-4 pt-3">
        <View className="flex-row items-center">
          <Pressable
            onPress={() => setSelected(addDays(selected, -7))}
            hitSlop={10}
            className="h-8 w-8 items-center justify-center"
          >
            <ChevronLeftIcon color={colors.ink2} />
          </Pressable>
          <Text className="flex-1 text-center font-semibold text-[14px] capitalize text-ink">
            {monthLabel(start)}
          </Text>
          <Pressable
            onPress={() => setSelected(addDays(selected, 7))}
            hitSlop={10}
            className="h-8 w-8 items-center justify-center"
          >
            <ChevronRightIcon color={colors.ink2} />
          </Pressable>
        </View>
        <WeekStrip start={start} selected={selected} program={program} onSelect={setSelected} />
      </View>

      <View className="flex-1">
        <ScrollView contentContainerClassName="gap-3 px-5 pb-8 pt-5" refreshControl={pull.control}>
          <Text className="font-bold text-[16px] tracking-tight text-ink">{dayLabel}</Text>
          <DayContent program={program} date={selected} />
          <Pressable
            onPress={() => router.push(`/(app)/programas/${program.id}`)}
            className="flex-row items-center gap-1 self-start py-2"
          >
            <Text className="font-semibold text-[13px] text-ink-2">Ver {program.name}</Text>
            <ChevronRightIcon size={16} color={colors.ink3} />
          </Pressable>
        </ScrollView>
        <RefreshSpinner visible={pull.refreshing} />
      </View>
    </View>
  );
}
