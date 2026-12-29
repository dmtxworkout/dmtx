import type { ContentLink, UserHistoryItem } from '@dmtx/api-client';
import { formatDateEs, many } from '@/lib/utils';

// How the things a member did are said, on their page and in their whole history.

export const CONTENT_LABEL = { workout: 'Rutina', program: 'Programa', skill: 'Skill' } as const;
const PATH = { workout: '/rutinas', program: '/programas', skill: '/skills' } as const;
export const hrefOf = (link: ContentLink | null) => (link ? `${PATH[link.type]}/${link.id}` : null);

const DID = { session: 'Terminó', start: 'Empezó', view: 'Abrió', search: 'Buscó' } as const;
export const didOf = (i: UserHistoryItem) => (i.type === 'session' && !i.completed ? 'Incompleta' : DID[i.type]);

export const titleOf = (i: UserHistoryItem) => (i.type === 'search' ? (i.query ?? i.filters.join(', ')) : (i.title ?? '—'));

/** What goes beside the title: where a session or a start comes from and its block, what kind of thing was opened, what a search found. */
export function detailOf(i: UserHistoryItem): string {
  if (i.type === 'session' || i.type === 'start') return [i.origin ? `${CONTENT_LABEL[i.origin.type]} ${i.origin.name}` : 'Rutina suelta', i.block && `Bloque ${i.block}`].filter(Boolean).join(' · ');
  if (i.type === 'search') return [i.results ? many(i.results, 'resultado', 'resultados') : 'Sin resultados', ...(i.query ? i.filters : [])].join(' · ');
  return i.about ? CONTENT_LABEL[i.about] : '';
}

export function ago(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 60) return minutes < 2 ? 'hace un momento' : `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${many(hours, 'hora', 'horas')}`;
  const days = Math.floor(hours / 24);
  return days < 30 ? `hace ${many(days, 'día', 'días')}` : formatDateEs(iso);
}

export function trained(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60 ? `${minutes % 60} min` : ''}`.trim();
}
