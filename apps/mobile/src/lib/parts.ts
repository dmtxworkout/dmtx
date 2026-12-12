import { flattenGroups } from './blocks';
import { mmss } from './format';
import { formatLabel } from '../i18n';
import type { PlayView } from './types';

/**
 * A block as a list of PARTS, each a view with its own format: part groups
 * (AMRAP/EMOM/… holding groups) become one part each; groups outside any part
 * are grouped into format-less parts (a plain sequential walk). The players
 * play them one after the other, and «Nueva sesión» and the summaries list
 * their results one section each.
 */
export const partsOf = (v: PlayView): PlayView[] => {
  const parts: PlayView[] = [];
  let loose: PlayView['blocks'] = [];
  const flushLoose = () => {
    if (loose.length) parts.push({ ...v, format: 'circuit', formatConfig: null, blocks: loose });
    loose = [];
  };
  for (const g of v.blocks) {
    if (g.kind === 'part') {
      flushLoose();
      parts.push({ ...v, format: g.format ?? 'circuit', formatConfig: g.formatConfig, blocks: flattenGroups(g.groups) });
    } else loose.push(...flattenGroups([g]));
  }
  flushLoose();
  return parts;
};

const minutes = (seconds: number) => (seconds % 60 === 0 ? `${seconds / 60} min` : mmss(seconds));

/** A part's heading in a list of results: «AMRAP 6 min», «EMOM 10 min», «Fuerza». */
export function partTitle(part: PlayView): string {
  const cfg = (part.formatConfig ?? {}) as {
    totalSeconds?: number;
    intervalSeconds?: number;
    rounds?: number;
    timeCapSeconds?: number;
    workSeconds?: number;
    restSeconds?: number;
  };
  const label = formatLabel(part.format) || 'Rutina';
  if (part.format === 'tabata' && cfg.rounds) return `${label} ${cfg.rounds} × ${cfg.workSeconds ?? 20}/${cfg.restSeconds ?? 10}`;
  if (part.format === 'amrap' && cfg.totalSeconds) return `${label} ${minutes(cfg.totalSeconds)}`;
  // «EMOM 10 min» on the minute; else the intervals as written, «EMOM 6 × 1:30».
  if (part.format === 'emom' && cfg.rounds) {
    const every = cfg.intervalSeconds || 60;
    return every === 60 ? `${label} ${minutes(every * cfg.rounds)}` : `${label} ${cfg.rounds} × ${mmss(every)}`;
  }
  if (part.format === 'for_time' && cfg.timeCapSeconds) return `${label} · tope ${minutes(cfg.timeCapSeconds)}`;
  return label;
}
