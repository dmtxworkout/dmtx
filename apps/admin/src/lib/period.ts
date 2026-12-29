// The period of the Panel and of the «Ingresos» report: a preset or two chosen days, kept in the URL so it can be
// linked and survives going back. Days are Ecuador's, like the reports'.

const DAY_MS = 86_400_000;
const parse = (d: string) => new Date(`${d}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(new Date(parse(d).getTime() + n * DAY_MS));

export const PRESETS = [
  { key: 'hoy', label: 'Hoy' },
  { key: 'ayer', label: 'Ayer' },
  { key: '7d', label: 'Últimos 7 días' },
  { key: '30d', label: 'Últimos 30 días' },
  { key: '90d', label: 'Últimos 90 días' },
  { key: 'mes', label: 'Este mes' },
  { key: 'mes-pasado', label: 'Mes pasado' },
  { key: 'trimestre', label: 'Este trimestre' },
  { key: 'ano', label: 'Este año' },
  { key: '12m', label: 'Últimos 12 meses' },
] as const;
export type Preset = (typeof PRESETS)[number]['key'];
export interface Period {
  preset: Preset | null;
  from: string;
  to: string;
}

/** The day a moment falls on there. */
export const dayInEcuador = (at: string | Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date(at));
export const todayInEcuador = () => dayInEcuador(new Date());

const isDay = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s).getTime());

export function periodFromUrl(params: { get(name: string): string | null }, otherwise: Preset = '30d'): Period {
  const today = todayInEcuador();
  const from = params.get('desde');
  const to = params.get('hasta');
  if (isDay(from) && isDay(to) && from <= to && from <= today) return { preset: null, from, to: to < today ? to : today };
  const preset = PRESETS.find((p) => p.key === params.get('periodo'))?.key ?? otherwise;
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  const first = (m: number) => iso(new Date(Date.UTC(year, m, 1)));
  const yesterday = addDays(today, -1);
  const [start, end = today] = {
    hoy: [today],
    ayer: [yesterday, yesterday],
    '7d': [addDays(today, -6)],
    '30d': [addDays(today, -29)],
    '90d': [addDays(today, -89)],
    mes: [first(month)],
    'mes-pasado': [first(month - 1), addDays(first(month), -1)],
    trimestre: [first(month - (month % 3))],
    ano: [first(0)],
    // Twelve calendar months, this one included.
    '12m': [first(month - 11)],
  }[preset] as [string, string?];
  return { preset, from: start, to: end };
}

/** How far back the calendar goes: the reports take up to three years. */
export const earliestDay = () => addDays(todayInEcuador(), -1095);

const format = (d: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es', { timeZone: 'UTC', ...options }).format(parse(d));

/** «12 dic». */
export const shortDay = (d: string) => format(d, { day: 'numeric', month: 'short' });

/** «1 – 28 dic 2026», «29 nov – 28 dic 2026», «jue, 12 dic 2026». */
export function rangeLabel(from: string, to: string): string {
  const year = to.slice(0, 4);
  if (from === to) return `${format(from, { weekday: 'short', day: 'numeric', month: 'short' })} ${year}`;
  const start = from.slice(0, 7) === to.slice(0, 7) ? String(Number(from.slice(8))) : from.slice(0, 4) === year ? shortDay(from) : `${shortDay(from)} ${from.slice(0, 4)}`;
  return `${start} – ${shortDay(to)} ${year}`;
}

/** The tick under a part of the chart: its first day, or its month («ene 27» when the year turns). */
export const tickLabel = (from: string, bucket: 'day' | 'week' | 'month') =>
  bucket !== 'month' ? shortDay(from) : from.slice(5, 7) === '01' ? `${format(from, { month: 'short' })} ${from.slice(2, 4)}` : format(from, { month: 'short' });
