import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { useAccess } from './access';
import type { MyProgram, ProgramDay } from './types';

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

/** The program day that falls on a calendar day (null before the start or after the end). */
export function dayOn(p: MyProgram, date: Date): ProgramDay | null {
  const pos = p.startPosition + daysBetween(parseDay(p.startDate), date);
  if (pos < p.startPosition) return null;
  return p.days.find((d) => d.position === pos) ?? null;
}

/** The calendar day a program day falls on. */
export function dateOf(p: MyProgram, position: number): Date {
  return addDays(parseDay(p.startDate), position - p.startPosition);
}

/** "S1 · D2" for a program day. */
export const dayCode = (d: ProgramDay) => `S${d.week} · D${d.position + 1}`;

/** Done rutinas over the rutinas from the start day on, 0–100. */
export function progressOf(p: MyProgram): number {
  const days = p.days.filter((d) => d.position >= p.startPosition && d.workout && !d.isRestDay);
  if (!days.length) return 0;
  return Math.round((days.filter((d) => d.done).length / days.length) * 100);
}

/** The program the member follows (null when none, or without a subscription). */
export function useMyProgram() {
  const active = useAccess();
  return useQuery({
    queryKey: ['my-program', active],
    queryFn: () => (active ? api.myProgram() : Promise.resolve<{ program: MyProgram | null }>({ program: null })),
    select: (r) => r.program,
  });
}
