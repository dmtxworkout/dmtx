// The icons a list's points can have, drawn the same by the portal and the app:
// one stroked path on a 24×24 box (`fill`: filled instead).
export interface AnyIcon {
  label: string;
  d: string;
  fill?: true;
}
export const WELCOME_ICONS = {
  check: { label: 'Visto', d: 'M20 6 9 17l-5-5' },
  dot: { label: 'Punto', d: 'M12 6.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z', fill: true },
  arrow: { label: 'Flecha', d: 'M5 12h14M12 5l7 7-7 7' },
  chevron: { label: 'Punta', d: 'm9 18 6-6-6-6' },
  plus: { label: 'Más', d: 'M5 12h14M12 5v14' },
  star: { label: 'Estrella', d: 'm12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z', fill: true },
  heart: { label: 'Corazón', d: 'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z' },
  bolt: { label: 'Rayo', d: 'M13 2 3 14h9l-1 8 10-12h-9z' },
  flame: { label: 'Fuego', d: 'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z' },
  dumbbell: { label: 'Pesa', d: 'M7 4.5v15M17 4.5v15M2.5 8v8M21.5 8v8M7 12h10' },
  activity: { label: 'Pulso', d: 'M22 12h-4l-3 9L9 3l-3 9H2' },
  target: { label: 'Objetivo', d: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0zM14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0z' },
  trophy: { label: 'Trofeo', d: 'M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0z' },
  trend: { label: 'Progreso', d: 'm22 7-8.5 8.5-5-5L2 17M16 7h6v6' },
  bars: { label: 'Barras', d: 'M6 20v-6M12 20V4M18 20V10' },
  calendar: { label: 'Calendario', d: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z' },
  clock: { label: 'Reloj', d: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM12 6v6l4 2' },
  timer: { label: 'Cronómetro', d: 'M10 2h4M12 14l3-3M20 14a8 8 0 1 1-16 0 8 8 0 0 1 16 0z' },
  play: { label: 'Reproducir', d: 'm6 3 14 9-14 9z', fill: true },
  video: { label: 'Video', d: 'm16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 10.5M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z' },
  phone: { label: 'Teléfono', d: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM12 18h.01' },
  download: { label: 'Descarga', d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3' },
  home: { label: 'Casa', d: 'm3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10' },
  people: { label: 'Personas', d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75' },
  shield: { label: 'Escudo', d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4' },
  gift: { label: 'Regalo', d: 'M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z' },
} as const satisfies Record<string, AnyIcon>;
/** `number` counts the points instead of drawing an icon. */
export type WelcomeIcon = keyof typeof WELCOME_ICONS | 'number';
export const WELCOME_ICON: WelcomeIcon[] = [...(Object.keys(WELCOME_ICONS) as (keyof typeof WELCOME_ICONS)[]), 'number'];
