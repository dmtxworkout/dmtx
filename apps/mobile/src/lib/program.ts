import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { useAccess } from './access';
import type { MyProgram, ProgramDay, SessionLog } from './types';

/** A followed program's name. */
export const programTitle = (p: Pick<MyProgram, 'name'>) => p.name;

// Calendar days are the member's local days, written YYYY-MM-DD.

/** A local date → "2026-11-08". */
export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "2026-11-08" → that day, local midnight. */
export function parseDay(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Whole days from `a` to `b` (daylight-saving safe). */
export function daysBetween(a: Date, b: Date): number {
  return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000);
}

/** The Monday of the week `d` falls in. */
export function weekStart(d: Date): Date {
  return addDays(d, -((d.getDay() + 6) % 7));
}

export const today = () => parseDay(isoDay(new Date()));

const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const LETTERS = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "lun 9 nov". */
export const shortDate = (d: Date) => `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
/** "noviembre 2026". */
export const monthLabel = (d: Date) => `${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;
/** "L", "M", "X"… */
export const weekdayLetter = (d: Date) => LETTERS[d.getDay()]!;

/** "Hoy", "Mañana" or "lun 9 nov". */
export function relativeDay(d: Date): string {
  const diff = daysBetween(today(), d);
  return diff === 0 ? 'Hoy' : diff === 1 ? 'Mañana' : shortDate(d);
}

// A program has no dates: the member does its days in order, whenever they
// want, and nothing is ever "missed". Weeks are the program's own (1–7 days
// each, rest days included), not seven-day blocks. A member may follow several
// programs at once, each on the revision they started.

/** A day with a rutina to train (not a rest day). */
const trains = (d: ProgramDay) => Boolean(d.workout) && !d.isRestDay;

/** A day's rutina as a list (empty on a rest day), for what takes several. */
export const dayWorkouts = (d: ProgramDay) => (d.workout ? [d.workout] : []);

/** «Gym · Casa»: where a rutina is done (its variants' tags, each once); empty when it has no tags. */
export const variantsLabel = (w: { variants?: { tags: { id: string; name: string }[] }[] }) => [...new Map((w.variants ?? []).flatMap((v) => v.tags).map((t) => [t.id, t.name])).values()].join(' · ');

/**
 * The day to do next: the first rutina from the start day on not done yet.
 * Rest days never block; null once every rutina is done.
 */
export function nextDay(p: MyProgram): ProgramDay | null {
  return p.days.find((d) => d.position >= p.startPosition && trains(d) && !d.done) ?? null;
}

/**
 * The program laid over the calendar from today on: the days left (from the next one to do,
 * rest days included) take one date each, today first. Nothing for a past date, or past the end.
 * Skipping a day shifts everything by one: the projection always starts from what is left.
 */
export function projectedDay(p: MyProgram, date: Date): ProgramDay | null {
  const offset = daysBetween(today(), date);
  if (offset < 0) return null;
  const next = nextDay(p);
  if (!next) return null;
  const left = p.days.filter((d) => d.position >= next.position).sort((a, b) => a.position - b.position);
  return left[offset] ?? null;
}

/**
 * A rest day right before the next day (after the start): what to suggest
 * between the last day done and the next one. Guidance only — the next day
 * stays playable.
 */
export function restBefore(p: MyProgram, next: ProgramDay): boolean {
  const prev = p.days.find((d) => d.position === next.position - 1);
  return !!prev && prev.position >= p.startPosition && prev.isRestDay;
}

/** The days of a program by its weeks, in order. */
export function weeksOf(days: ProgramDay[]): { week: number; days: ProgramDay[] }[] {
  const weeks: { week: number; days: ProgramDay[] }[] = [];
  for (const d of [...days].sort((a, b) => a.position - b.position)) {
    const last = weeks[weeks.length - 1];
    if (last?.week === d.week) last.days.push(d);
    else weeks.push({ week: d.week, days: [d] });
  }
  return weeks;
}

/** A day's number within its week, 1-based (rest days count). */
export function dayInWeek(days: ProgramDay[], d: ProgramDay): number {
  return days.filter((x) => x.week === d.week && x.position <= d.position).length;
}

/** "S1 · D2" for a program day. */
export const dayCode = (days: ProgramDay[], d: ProgramDay) => `S${d.week} · D${dayInWeek(days, d)}`;

/** "Semana 1 · Día 2" for a program day. */
export const dayLabel = (days: ProgramDay[], d: ProgramDay) => `Semana ${d.week} · Día ${dayInWeek(days, d)}`;

/** The position of the first day of a week (where «Empezar desde la semana N» starts). */
export function weekStartPosition(days: ProgramDay[], week: number): number {
  return weeksOf(days).find((w) => w.week === week)?.days[0]?.position ?? 0;
}

/** Done rutinas over the rutinas from the start day on, 0–100. */
export function progressOf(p: MyProgram): number {
  const days = p.days.filter((d) => d.position >= p.startPosition && trains(d));
  if (!days.length) return 0;
  return Math.round((days.filter((d) => d.done).length / days.length) * 100);
}

/** The local day a session happened on (when it ended, else when it began or was saved). */
export const logDay = (l: SessionLog) => parseDay(isoDay(new Date(l.completedAt ?? l.startedAt ?? l.createdAt)));

/** The member's latest sessions (the API's last 30), for the calendar and «trained today». */
export function useRecentLogs() {
  const active = useAccess();
  return useQuery({
    queryKey: ['logs', 'recent', active],
    queryFn: () => (active ? api.recentLogs() : Promise.resolve<{ data: SessionLog[] }>({ data: [] })),
    select: (r) => r.data,
  });
}

/** The programs the member follows (empty when none, or without a subscription). */
export function useMyPrograms() {
  const active = useAccess();
  return useQuery({
    queryKey: ['my-programs', active],
    queryFn: () => (active ? api.myPrograms() : Promise.resolve<{ programs: MyProgram[] }>({ programs: [] })),
    select: (r) => r.programs,
  });
}
