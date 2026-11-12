import type { BodyFigure } from '@dmtx/schemas';
import type { Profile } from './types';

/** The body to draw: the member's choice, else their gender. */
export const figureOf = (p: Profile | undefined): BodyFigure => p?.bodyFigure ?? p?.gender ?? 'male';

/** Up to two initials for the avatar: «Jorge Francisco» → «JF». */
export const initials = (name: string): string =>
  name
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
