import type { LoadPrescription, Tempo } from '@dmtx/schemas';
import type { WorkoutItem } from './types';
import {
  formatDistance,
  formatWeight,
  weightToKg,
  type DistanceUnit,
  type WeightUnit,
} from './units';

/** Seconds → "M:SS". */
export function mmss(total: number): string {
  const s = Math.max(0, Math.round(total));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

/** Seconds → "18 min" (rounded, min 1). */
export function durationLabel(seconds: number | null | undefined): string {
  if (!seconds) return '';
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

const phase = (v: number | 'X'): string => (v === 'X' ? 'X' : String(v));

/** Tempo → "0-3-1-X" (holdTop-eccentric-holdBottom-concentric). */
/** «hace 5 min», «hace 3 h», «ayer», «hace 6 días». */
export function agoLabel(at: number): string {
  const minutes = Math.floor((Date.now() - at) / 60_000);
  if (minutes < 2) return 'hace un momento';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'ayer' : `hace ${days} días`;
}

export function tempoDash(t: Tempo | null | undefined): string {
  if (!t) return '';
  return [t.holdTop, t.eccentric, t.holdBottom, t.concentric].map(phase).join('-');
}

/** Tempo → compact "31X" (drops a leading 0), used in the small player card. */
export function tempoCompact(t: Tempo | null | undefined): string {
  if (!t) return '';
  const joined = [t.holdTop, t.eccentric, t.holdBottom, t.concentric].map(phase).join('');
  return joined.length === 4 && joined.startsWith('0') ? joined.slice(1) : joined;
}

/**
 * Load prescription → short label, e.g. "+10 kg", "corp", "RPE 8", "70%".
 * Pass `weightUnit` to render absolute/added weight in the user's unit.
 */
export function loadLabel(load: LoadPrescription | null | undefined, weightUnit?: WeightUnit): string {
  if (!load) return '';
  switch (load.type) {
    case 'bodyweight': {
      if (!load.addedValue) return 'corp';
      const kg = weightToKg(load.addedValue, load.unit ?? 'kg');
      return weightUnit ? `+${formatWeight(kg, weightUnit)}` : `+${load.addedValue} ${load.unit ?? 'kg'}`;
    }
    case 'absolute': {
      // Dual prescription ("135/95 lb") shows both; men's first.
      if (load.womenValue != null) {
        if (!weightUnit) return `${load.value}/${load.womenValue} ${load.unit}`;
        const men = formatWeight(weightToKg(load.value, load.unit), weightUnit);
        const women = formatWeight(weightToKg(load.womenValue, load.unit), weightUnit);
        return `${men.replace(/\s*\S+$/, '')}/${women}`;
      }
      const kg = weightToKg(load.value, load.unit);
      return weightUnit ? formatWeight(kg, weightUnit) : `${load.value} ${load.unit}`;
    }
    case 'percent_1rm':
      return `${load.value}%`;
    case 'rpe':
      return `RPE ${load.value}`;
    default:
      return '';
  }
}

/** The prescription target shown next to an exercise, e.g. "3 reps", "2 × 45 s". */
export function targetLabel(item: WorkoutItem, distanceUnit?: DistanceUnit): string {
  const mt = item.measure;
  const sets = item.sets && item.sets > 1 ? item.sets : null;
  if (mt === 'time' && item.workSeconds != null) {
    const unit = mmss(item.workSeconds);
    return sets ? `${sets} × ${unit}` : unit;
  }
  if (mt === 'distance' && item.distanceMeters != null) {
    const d = distanceUnit ? formatDistance(item.distanceMeters, distanceUnit) : `${item.distanceMeters} m`;
    return sets ? `${sets} × ${d}` : d;
  }
  if (item.reps != null) {
    return sets ? `${sets} × ${item.reps}` : `${item.reps} reps`;
  }
  if (item.workSeconds != null) return mmss(item.workSeconds);
  return sets ? `${sets} series` : '';
}

/**
 * An exercise name for a count above one: "20 Sentadillas", "Flexiones de
 * pecho". Only the first word changes, and only when the Spanish rule is safe
 * (vowel ending → "s", "-ón" → "-ones"); English names stay as they are.
 */
export function pluralName(name: string, count: number | null | undefined): string {
  if (!count || count <= 1) return name;
  const [head, ...rest] = name.trim().split(/\s+/);
  if (!head) return name;
  const p = /ón$/i.test(head) ? head.slice(0, -2) + 'ones' : /[aeiou]$/i.test(head) && !/[áéíóú]$/i.test(head) ? head + 's' : head;
  return [p, ...rest].join(' ');
}
