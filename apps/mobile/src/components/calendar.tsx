import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Fade, Thumb } from './ui';
import { CheckIcon, ChevronRightIcon } from './icons';
import { useColors } from '../theme';
import type { MyProgram, ProgramDay } from '../lib/types';
import {
  addDays,
  dayInWeek,
  dayLabel,
  dayWorkouts,
  daysBetween,
  isoDay,
  logDay,
  nextDay,
  progressOf,
  programTitle,
  restBefore,
  today,
  useRecentLogs,
  variantsLabel,
  weekdayLetter,
  weeksOf,
} from '../lib/program';

/**
 * A calendar week, Monday to Sunday, as seven pills: the weekday letter and
 * the date, and a dot above the days the member trained (`trained` holds
 * their YYYY-MM-DD). Program days are not placed on dates: only what was done.
 */
export function WeekStrip({
  start,
  selected,
  trained,
  onSelect,
}: {
  start: Date;
  selected: Date | null;
  trained: Set<string>;
  onSelect: (d: Date) => void;
}) {
  const now = today();
  return (
    <View className="flex-row justify-between">
      {Array.from({ length: 7 }, (_, i) => {
        const d = addDays(start, i);
        const isSelected = selected !== null && daysBetween(selected, d) === 0;
        const isToday = daysBetween(now, d) === 0;
        const past = daysBetween(now, d) < 0;
        return (
          <Pressable
            key={i}
            onPress={() => onSelect(d)}
            hitSlop={4}
            className={`relative w-[44px] items-center gap-1 rounded-full border py-2.5 ${isSelected ? 'border-accent bg-surface-3' : 'border-line bg-surface'}`}
          >
            {/* Trained that day: a dot in the pill's top, over its padding (no room of its own) */}
            {trained.has(isoDay(d)) && !isSelected ? (
              <View pointerEvents="none" className="absolute left-0 right-0 top-[5px] items-center">
                <View className="h-[4px] w-[4px] rounded-full bg-accent" />
              </View>
            ) : null}
            <Text className={`font-semibold text-[13px] ${isToday ? 'text-accent' : past ? 'text-ink-3' : 'text-ink'}`}>{weekdayLetter(d)}</Text>
            <Text className={`font-mono text-[12px] ${isToday ? 'text-accent' : 'text-ink-3'}`}>{d.getDate()}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * The week of the program the member is in, day by day (its own length, 1–7
 * days): a check once done, a dot for a rutina, a dash for a rest day; the
 * next day ringed. A rutina opens with its day, so training it marks that day
 * (doing a later day first is allowed).
 */
export function WeekProgress({ program, week, next }: { program: MyProgram; week: number; next: ProgramDay | null }) {
  const colors = useColors();
  const router = useRouter();
  const days = weeksOf(program.days).find((w) => w.week === week)?.days ?? [];
  return (
    <View className="flex-row gap-2">
      {days.map((d) => {
        const before = d.position < program.startPosition;
        const isNext = next?.id === d.id;
        const w = d.isRestDay ? null : d.workout;
        return (
          <Pressable
            key={d.id}
            disabled={!w}
            onPress={() => w && router.push({ pathname: '/(app)/rutinas/[id]', params: { id: w.id, day: d.id } })}
            hitSlop={4}
            className={`w-[44px] items-center gap-1 rounded-full border py-2.5 ${isNext ? 'border-accent bg-surface-3' : 'border-line bg-surface'} ${before ? 'opacity-40' : ''}`}
          >
            <View className="h-3 items-center justify-center">
              {d.done ? (
                <CheckIcon size={11} color={colors.success} />
              ) : w ? (
                <View className="h-[5px] w-[5px] rounded-full bg-accent" />
              ) : (
                <View className="h-[2px] w-2 rounded-full bg-ink-4" />
              )}
            </View>
            <Text className={`font-semibold text-[13px] ${isNext ? 'text-accent' : 'text-ink'}`}>D{dayInWeek(program.days, d)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * A program day's rutina as a big 16:9 card: opens the rutina. A day with
 * alternatives (one per place, «Gym» / «Casa») shows them as pills under the
 * card; the member picks where they are.
 */
export function DayCard({ day, program }: { day: ProgramDay; program: MyProgram }) {
  const colors = useColors();
  const router = useRouter();
  const alts = dayWorkouts(day);
  const [pick, setPick] = useState(0);
  const w = alts[Math.min(pick, alts.length - 1)] ?? day.workout!;
  const open = () => router.push({ pathname: '/(app)/rutinas/[id]', params: { id: w.id, day: day.id } });
  return (
    <View className="gap-2.5">
    {alts.length > 1 ? (
      <View className="flex-row gap-2">
        {alts.map((a, i) => {
          const on = i === Math.min(pick, alts.length - 1);
          return (
            <Pressable key={a.id} onPress={() => setPick(i)} accessibilityRole="button" accessibilityState={{ selected: on }} className={`h-8 justify-center rounded-full px-3.5 ${on ? 'bg-ink' : 'bg-surface-2'}`}>
              <Text className={`font-semibold text-[12px] ${on ? 'text-bg' : 'text-ink'}`}>{variantsLabel(a) === a.name ? `Opción ${i + 1}` : variantsLabel(a)}</Text>
            </Pressable>
          );
        })}
      </View>
    ) : null}
    <Pressable onPress={open} className="relative aspect-video w-full overflow-hidden rounded-2xl bg-surface">
      <Thumb uri={w.thumbnailUrl} className="absolute inset-0 h-full w-full" radius={0} />
      <Fade className="absolute inset-x-0 bottom-0 h-3/4" />
      {day.done ? (
        <View className="absolute right-3 top-3 flex-row items-center gap-1 rounded-full bg-black/70 px-2.5 py-1">
          <CheckIcon size={12} color={colors.success} />
          <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-white">Hecho</Text>
        </View>
      ) : day.blocksDone ? (
        // Some of the day's blocks done, not all yet.
        <View className="absolute right-3 top-3 rounded-full bg-black/70 px-2.5 py-1">
          <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-white">
            {day.blocksDone} de {day.blocks} bloques
          </Text>
        </View>
      ) : null}
      <View className="absolute inset-x-0 bottom-0 gap-1 px-4 pb-3.5">
        <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-ink-2">
          {dayLabel(program.days, day)} · {programTitle(program)}
        </Text>
        <Text numberOfLines={2} className="font-extrabold text-[20px] leading-tight text-ink">
          {w.name}
        </Text>
        {w.meta ? <Text className="font-mono text-[11px] text-ink-2">{w.meta}</Text> : null}
      </View>
    </Pressable>
    </View>
  );
}

function Note({ title, body }: { title: string; body: string }) {
  return (
    <View className="gap-1 rounded-2xl border border-line bg-surface px-4 py-4">
      <Text className="font-bold text-[15px] text-ink">{title}</Text>
      <Text className="font-sans text-[13px] leading-5 text-ink-3">{body}</Text>
    </View>
  );
}

/**
 * «Te toca» for a member following a program (Inicio, Calendario): the
 * program with how far they are, the week they are in and the next day's
 * rutina. The days go in order, whenever the member wants: no dates, nothing
 * missed. After training today, a rest day before the next one is suggested,
 * but the next day stays a tap away. A member following several programs
 * gets one section each (`title` only on the first).
 */
export function NextSection({ program, title = 'Te toca' }: { program: MyProgram; title?: string | null }) {
  const colors = useColors();
  const router = useRouter();
  const logs = useRecentLogs();
  const next = nextDay(program);
  const pct = progressOf(program);
  const trainedToday = (logs.data ?? []).some((l) => daysBetween(today(), logDay(l)) === 0);
  const rest = next !== null && trainedToday && restBefore(program, next);
  // The week shown: the next day's, else (all done) the last one.
  const weeks = weeksOf(program.days);
  const week = next?.week ?? weeks[weeks.length - 1]?.week ?? 1;
  return (
    <View className="gap-3 px-5">
      {title ? <Text className="font-bold text-[16px] tracking-tight text-ink">{title}</Text> : null}
      <Pressable
        onPress={() => router.push(`/(app)/programas/${program.id}`)}
        className="flex-row items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3"
      >
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row items-center gap-1">
            <Text numberOfLines={1} className="shrink font-bold text-[15px] text-ink">
              {programTitle(program)}
            </Text>
            <ChevronRightIcon size={16} color={colors.ink3} />
          </View>
          <Text numberOfLines={1} className="font-mono text-[11px] text-ink-3">
            {next ? `${dayLabel(program.days, next)} — ${next.workout?.name ?? ''}` : 'Terminado'}
            {program.enrollment.outdated ? ' · Hay una versión nueva' : ''}
          </Text>
        </View>
        <View className="h-12 w-12 items-center justify-center rounded-full border-2 border-line">
          <Text className="font-mono-semibold text-[12px] text-ink">{pct}%</Text>
        </View>
      </Pressable>
      <WeekProgress program={program} week={week} next={next} />
      {rest ? <Note title="Hoy toca descanso" body="Ya entrenaste hoy. Recupera y sigue con el próximo día cuando quieras." /> : null}
      {next ? (
        <DayCard day={next} program={program} />
      ) : (
        <Note title="Programa terminado" body={`Ya completaste los días de ${programTitle(program)}.`} />
      )}
    </View>
  );
}
