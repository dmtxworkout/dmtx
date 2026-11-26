import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Fade, Thumb } from './ui';
import { CheckIcon, ChevronRightIcon } from './icons';
import { useColors } from '../theme';
import type { MyProgram, ProgramDay } from '../lib/types';
import {
  addDays,
  dayCode,
  dayOn,
  daysBetween,
  isoDay,
  parseDay,
  progressOf,
  relativeDay,
  shortDate,
  today,
  weekStart,
  weekdayLetter,
} from '../lib/program';

/**
 * A week, Monday to Sunday, as seven pills: the weekday letter and the date,
 * and above them what the program has that day — a dot for a rutina, a check
 * once it is done, a dash for a rest day.
 */
export function WeekStrip({
  start,
  selected,
  program,
  onSelect,
}: {
  start: Date;
  selected: Date | null;
  program: MyProgram | null;
  onSelect: (d: Date) => void;
}) {
  const colors = useColors();
  const now = today();
  return (
    <View className="flex-row justify-between">
      {Array.from({ length: 7 }, (_, i) => {
        const d = addDays(start, i);
        const day = program ? dayOn(program, d) : null;
        const isSelected = selected !== null && daysBetween(selected, d) === 0;
        const isToday = daysBetween(now, d) === 0;
        const past = daysBetween(now, d) < 0;
        return (
          <Pressable
            key={i}
            onPress={() => onSelect(d)}
            hitSlop={4}
            className={`w-[44px] items-center gap-1 rounded-full border py-2.5 ${isSelected ? 'border-accent bg-surface-3' : 'border-line bg-surface'}`}
          >
            <View className="h-3 items-center justify-center">
              {day?.done ? (
                <CheckIcon size={11} color={colors.success} />
              ) : day?.workout && !day.isRestDay ? (
                <View className={`h-[5px] w-[5px] rounded-full ${past ? 'bg-ink-4' : 'bg-accent'}`} />
              ) : day ? (
                <View className="h-[2px] w-2 rounded-full bg-ink-4" />
              ) : null}
            </View>
            <Text className={`font-semibold text-[13px] ${isToday ? 'text-accent' : past ? 'text-ink-3' : 'text-ink'}`}>{weekdayLetter(d)}</Text>
            <Text className={`font-mono text-[12px] ${isToday ? 'text-accent' : 'text-ink-3'}`}>{d.getDate()}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A program day's rutina as a big 16:9 card: opens the rutina. */
export function DayCard({ day, program }: { day: ProgramDay; program: string }) {
  const colors = useColors();
  const router = useRouter();
  const w = day.workout!;
  return (
    <Pressable onPress={() => router.push({ pathname: '/(app)/rutinas/[id]', params: { id: w.id, day: day.id } })} className="relative aspect-video w-full overflow-hidden rounded-2xl bg-surface">
      <Thumb uri={w.thumbnailUrl} className="absolute inset-0 h-full w-full" radius={0} />
      <Fade className="absolute inset-x-0 bottom-0 h-3/4" />
      {day.done ? (
        <View className="absolute right-3 top-3 flex-row items-center gap-1 rounded-full bg-black/70 px-2.5 py-1">
          <CheckIcon size={12} color={colors.success} />
          <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-white">Hecho</Text>
        </View>
      ) : null}
      <View className="absolute inset-x-0 bottom-0 gap-1 px-4 pb-3.5">
        <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-ink-2">
          {dayCode(day)} · {program}
        </Text>
        <Text numberOfLines={2} className="font-extrabold text-[20px] leading-tight text-ink">
          {w.name}
        </Text>
        {w.meta ? <Text className="font-mono text-[11px] text-ink-2">{w.meta}</Text> : null}
      </View>
    </Pressable>
  );
}

/** What a calendar day holds: its rutina, a rest day, or nothing. */
export function DayContent({ program, date }: { program: MyProgram; date: Date }) {
  const day = dayOn(program, date);
  const start = parseDay(program.startDate);
  if (day?.workout && !day.isRestDay) return <DayCard day={day} program={program.name} />;
  const [title, body] = day
    ? ['Descanso', `${dayCode(day)} · Recupera para lo que viene.`]
    : daysBetween(start, date) < 0
      ? ['Aún no empiezas', `${program.name} empieza el ${shortDate(start)}.`]
      : ['Programa terminado', `Ya completaste los días de ${program.name}.`];
  return (
    <View className="gap-1 rounded-2xl border border-line bg-surface px-4 py-4">
      <Text className="font-bold text-[15px] text-ink">{title}</Text>
      <Text className="font-sans text-[13px] leading-5 text-ink-3">{body}</Text>
    </View>
  );
}

/**
 * Inicio's «Hoy» for a member following a program: the program (with how far
 * they are), this week's strip (a day opens it in the calendar) and today.
 */
export function TodaySection({ program }: { program: MyProgram }) {
  const colors = useColors();
  const router = useRouter();
  const now = today();
  const day = dayOn(program, now);
  const start = parseDay(program.startDate);
  const where = day
    ? `Semana ${day.week} · Día ${day.position + 1}`
    : daysBetween(start, now) < 0
      ? `Empieza ${relativeDay(start).toLowerCase()}`
      : 'Terminado';
  const pct = progressOf(program);
  const openDay = (d: Date) => router.push({ pathname: '/(app)/(tabs)/calendario', params: { date: isoDay(d) } });
  return (
    <View className="gap-3 px-5">
      <Text className="font-bold text-[16px] tracking-tight text-ink">Hoy</Text>
      <Pressable
        onPress={() => router.push(`/(app)/programas/${program.id}`)}
        className="flex-row items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3"
      >
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row items-center gap-1">
            <Text numberOfLines={1} className="shrink font-bold text-[15px] text-ink">
              {program.name}
            </Text>
            <ChevronRightIcon size={16} color={colors.ink3} />
          </View>
          <Text className="font-mono text-[11px] text-ink-3">{where}</Text>
        </View>
        <View className="h-12 w-12 items-center justify-center rounded-full border-2 border-line">
          <Text className="font-mono-semibold text-[12px] text-ink">{pct}%</Text>
        </View>
      </Pressable>
      <WeekStrip start={weekStart(now)} selected={now} program={program} onSelect={openDay} />
      <DayContent program={program} date={now} />
    </View>
  );
}
