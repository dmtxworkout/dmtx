import type { MediaUsageItem } from '@dmtx/api-client';

/** How a reference to a media asset is named and where it is edited. */
export const USAGE_LABEL: Record<MediaUsageItem['type'], string> = {
  exercise: 'Ejercicio',
  workout: 'Rutina',
  program: 'Programa',
  skill: 'Skill',
  skillLevel: 'Nivel de skill',
  savedBlock: 'Bloque',
  welcome: 'App',
  brand: 'App',
};
export const USAGE_LABEL_PLURAL: Record<MediaUsageItem['type'], string> = {
  exercise: 'Ejercicios',
  workout: 'Rutinas',
  program: 'Programas',
  skill: 'Skills',
  skillLevel: 'Niveles de skill',
  savedBlock: 'Bloques',
  welcome: 'App',
  brand: 'App',
};
const PATH: Record<MediaUsageItem['type'], string> = {
  exercise: '/ejercicios',
  workout: '/rutinas',
  program: '/programas',
  skill: '/skills',
  skillLevel: '/skills',
  savedBlock: '/bloques',
  welcome: '/configuracion/bienvenida',
  brand: '/configuracion/marca',
};
/** The page that edits it (the welcome screen and the brand are one page each, without an id). */
export const usageHref = (u: Pick<MediaUsageItem, 'type' | 'id'>) => (u.type === 'welcome' || u.type === 'brand' ? PATH[u.type] : `${PATH[u.type]}/${u.id}`);
export const usageFieldLabel = (field: MediaUsageItem['field']) =>
  ({ video: 'video', thumbnail: 'portada', background: 'fondo', image: 'imagen', logo: 'logo' })[field];
