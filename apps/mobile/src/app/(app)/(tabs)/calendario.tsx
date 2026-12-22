import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Loading } from '../../../components/ui';
import { WeekStrip } from '../../../components/calendar';
import { RefreshSpinner, usePullRefresh } from '../../../components/pull-refresh';
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from '../../../components/icons';
import {
  addDays,
  dayLabel,
  daysBetween,
  isoDay,
  logDay,
  monthLabel,
  projectedDay,
  relativeDay,
  today,
  useMyPrograms,
  useRecentLogs,
  weekStart,
} from '../../../lib/program';
import { durationLabel } from '../../../lib/format';
import { resultLines } from '../../../components/results-editor';
import { useUnits } from '../../../lib/units-context';
import { useColors } from '../../../theme';

/**
 * The member's calendar: what they trained, on the days they trained it — a
 * week at a time (the arrows move between weeks), and under it the sessions of
 * the picked day. A program's days have no dates (they go in order, whenever
 * the member wants), so each program followed shows as its next day, not on the weeks.
 */
export default function CalendarioTab() {
  const colors = useColors();
  const { units } = useUnits();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const programs = useMyPrograms();
  const logs = useRecentLogs();
  const pull = usePullRefresh(() => Promise.all([programs.refetch(), logs.refetch()]));
  const [selected, setSelected] = useState(() => today());
  const start = weekStart(selected);
  const sessions = useMemo(() => logs.data ?? [], [logs.data]);
  const trained = useMemo(() => new Set(sessions.map((l) => isoDay(logDay(l)))), [sessions]);

  if (programs.isLoading || logs.isLoading) return <Loading />;

  if (!programs.data?.length && sessions.length === 0) {
    return (
      <View className="flex-1 bg-bg px-6" style={{ paddingTop: insets.top }}>
        <View className="flex-1 items-center justify-center gap-4">
          <View className="h-16 w-16 items-center justify-center rounded-2xl bg-surface-2">
            <CalendarIcon size={30} color={colors.ink3} />
          </View>
          <Text className="text-center font-bold text-[18px] text-ink">Aún no entrenas</Text>
          <Text className="max-w-[280px] text-center font-sans text-[14px] leading-6 text-ink-3">
            Empieza un programa o una rutina y lo que entrenes aparecerá aquí, día por día.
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
  const dayTitle = rel.charAt(0).toUpperCase() + rel.slice(1);
  const ofDay = sessions.filter((l) => daysBetween(selected, logDay(l)) === 0);
  // What each program puts on this date (today and on): its next day left, then the ones after, one per date.
  const planned = (programs.data ?? []).flatMap((p) => {
    const d = projectedDay(p, selected);
    return d ? [{ program: p, day: d }] : [];
  });
  return (
    <View className="flex-1 bg-bg" style={{ paddingTop: insets.top }}>
      {/* No heading: the month row says where we are, with the week's arrows; «Hoy» appears beside them
          when another day is picked (the month stays put on the left, so nothing shifts). */}
      <View className="gap-3 border-b border-line-2 px-5 pb-4 pt-3">
        <View className="flex-row items-center gap-1">
          <Text numberOfLines={1} className="min-w-0 flex-1 font-bold text-[22px] tracking-tight capitalize text-ink">
            {monthLabel(start)}
          </Text>
          {!isToday ? (
            <Pressable onPress={() => setSelected(today())} hitSlop={8} className="mr-1 rounded-full bg-surface-2 px-3 py-1.5">
              <Text className="font-semibold text-[13px] text-ink">Hoy</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => setSelected(addDays(selected, -7))}
            hitSlop={10}
            className="h-8 w-8 items-center justify-center"
          >
            <ChevronLeftIcon color={colors.ink2} />
          </Pressable>
          <Pressable
            onPress={() => setSelected(addDays(selected, 7))}
            hitSlop={10}
            className="h-8 w-8 items-center justify-center"
          >
            <ChevronRightIcon color={colors.ink2} />
          </Pressable>
        </View>
        <WeekStrip start={start} selected={selected} trained={trained} onSelect={setSelected} />
      </View>

      <View className="flex-1">
        <ScrollView contentContainerClassName="gap-6 pb-8 pt-5" refreshControl={pull.control}>
          <View className="gap-3 px-5">
            <Text className="font-bold text-[16px] tracking-tight text-ink">{dayTitle}</Text>
            {/* The program's day for this date: the rutina to do (opens it), or a rest day */}
            {planned.length ? (
              <View className="overflow-hidden rounded-2xl border border-line bg-surface">
                {planned.map(({ program, day }, i) => (
                  <Pressable
                    key={program.id}
                    disabled={day.isRestDay || !day.workout}
                    onPress={() => day.workout && router.push({ pathname: '/(app)/rutinas/[id]', params: { id: day.workout.id, day: day.id } })}
                    className={`flex-row items-center gap-3 px-4 py-3 ${i ? 'border-t border-line-2' : ''}`}
                  >
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text numberOfLines={1} className="font-mono-semibold text-[10px] uppercase tracking-widest text-accent">
                        {program.name}
                      </Text>
                      <Text numberOfLines={1} className="font-semibold text-[15px] text-ink">
                        {day.isRestDay ? 'Descanso' : (day.workout?.name ?? 'Rutina')}
                      </Text>
                      <Text className="font-mono text-[11px] text-ink-3">{dayLabel(program.days, day)}</Text>
                    </View>
                    {!day.isRestDay && day.workout ? <ChevronRightIcon size={18} color={colors.ink4} /> : null}
                  </Pressable>
                ))}
              </View>
            ) : null}
            {ofDay.length ? (
              <View className="overflow-hidden rounded-2xl border border-line bg-surface">
                {ofDay.map((l, i) => (
                  <Pressable
                    key={l.id}
                    disabled={!l.workoutId}
                    onPress={() =>
                      l.workoutId &&
                      router.push({
                        pathname: '/(app)/sesiones/[workoutId]',
                        params: { workoutId: l.workoutId, session: l.id },
                      })
                    }
                    className={`flex-row items-start gap-3 px-4 py-3 ${i ? 'border-t border-line-2' : ''}`}
                  >
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text numberOfLines={1} className="font-semibold text-[15px] text-ink">
                        {l.workoutName}
                      </Text>
                      {l.blockName || l.durationSeconds || !l.completedAt ? (
                        <Text className="font-mono text-[11px] text-ink-3">
                          {[l.blockName, durationLabel(l.durationSeconds), l.completedAt ? '' : 'Incompleta'].filter(Boolean).join(' · ')}
                        </Text>
                      ) : null}
                      {/* Its marks, as «Tus sesiones» reads them: the exercise and its pass, the mark on the right */}
                      {l.results.length ? (
                        <View className="pt-1">
                          {resultLines(l.results, units, l.format).map((r, j) => (
                            <View key={j} className="flex-row items-baseline gap-3 py-[2px]">
                              <Text numberOfLines={1} className="min-w-0 flex-1 font-sans text-[13px] text-ink-2">
                                {r.name}
                                {r.pass ? <Text className="text-ink-4"> · {r.pass}</Text> : null}
                              </Text>
                              <Text className="font-mono-semibold text-[13px] text-ink">{r.mark}</Text>
                            </View>
                          ))}
                        </View>
                      ) : null}
                    </View>
                    {l.workoutId ? (
                      <View className="h-5 justify-center">
                        <ChevronRightIcon size={18} color={colors.ink4} />
                      </View>
                    ) : null}
                  </Pressable>
                ))}
              </View>
            ) : planned.length ? null : (
              <View className="gap-1 rounded-2xl border border-line bg-surface px-4 py-4">
                <Text className="font-sans text-[13px] leading-5 text-ink-3">
                  {daysBetween(today(), selected) > 0 ? 'Nada programado para este día.' : 'No entrenaste este día.'}
                </Text>
              </View>
            )}
          </View>
        </ScrollView>
        <RefreshSpinner visible={pull.refreshing} />
      </View>
    </View>
  );
}
