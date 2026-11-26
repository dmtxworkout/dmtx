import { flattenBlocks } from './blocks';
import { mmss } from './format';
import { formatLabel } from '../i18n';
import type { WorkoutDetail } from './types';

/**
 * A rutina's section as a list of PARTS, each a workout-shaped slice with its
 * own format: part blocks (AMRAP/EMOM/… holding blocks) become one part each;
 * blocks outside any part are grouped into format-less parts (a plain
 * sequential walk). The players play them one after the other, and «Nueva
 * sesión» and the summaries list their results one section each.
 */
export const sectionParts = (w: WorkoutDetail, section: 'warmup' | 'main' | 'cooldown'): WorkoutDetail[] => {
  const blocks = w.blocks.filter((b) => (b.section ?? 'main') === section);
  const parts: WorkoutDetail[] = [];
  let loose: WorkoutDetail['blocks'] = [];
  const flushLoose = () => {
    if (loose.length) parts.push({ ...w, format: 'circuit', formatConfig: null, blocks: loose });
    loose = [];
  };
  for (const b of blocks) {
    if (b.kind === 'part') {
      flushLoose();
      parts.push({ ...w, format: b.format ?? 'circuit', formatConfig: b.formatConfig, blocks: flattenBlocks(b.blocks) });
    } else loose.push(...flattenBlocks([b]));
  }
  flushLoose();
  return parts;
};

const minutes = (seconds: number) => (seconds % 60 === 0 ? `${seconds / 60} min` : mmss(seconds));

/** A part's heading in a list of results: «AMRAP 6 min», «EMOM 10 min», «Fuerza». */
export function partTitle(part: WorkoutDetail): string {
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
