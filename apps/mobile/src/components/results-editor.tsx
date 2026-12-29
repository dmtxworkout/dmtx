import { useState, type ReactNode } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SetResultInput } from '@dmtx/schemas';
import { BottomSheet } from './bottom-sheet';
import { MarkEditor, type MarkSpec, type MarkValues } from './marks-sheet';
import { Button } from './ui';
import { CheckIcon, ChevronRightIcon, CloseIcon } from './icons';
import { amrapItems, amrapLines, amrapPerRound, amrapResults, amrapSummary, amrapTotal, amrapWeights, type AmrapItem } from './amrap-score';
import { buildSession, scoreMeasureOf, type ExerciseStep } from '../lib/session';
import { flattenGroups } from '../lib/blocks';
import { mmss } from '../lib/format';
import { partTitle, partsOf } from '../lib/parts';
import { formatWeight, weightPrefill, weightToKg, type Units } from '../lib/units';
import { useUnits } from '../lib/units-context';
import { useColors } from '../theme';
import type { PlayView, SessionResult, WorkoutItem } from '../lib/types';

/**
 * The results of a session as a list to correct: one row per pass of an
 * exercise («Peso muerto · Ronda 1 — 5 reps @60 kg»), or per exercise when the
 * session only has totals (an AMRAP's, an EMOM's). Tapping a row opens its mark
 * in a drawer; ticking rows brings up a selection bar that sets one part (the
 * reps, the weight, both, the time, the metres) on all of them at once. Used by
 * «Nueva sesión» and by every player's summary.
 */

/** One mark to ask for or correct: an exercise (on one pass, when the session has passes). */
export interface Entry {
  key: string;
  exerciseId: string;
  name: string;
  spec: MarkSpec;
  round: number | null;
  setNumber: number | null;
  /** The group of the block it sits in (a new session; a stored one has none). */
  blockIndex: number | null;
  /** The block's line it is a pass of, saved with the mark. */
  itemId?: string | null;
  /** What the editor opens with: the prescription, or the mark as stored. */
  initial: MarkValues;
  /** The part of the rutina it belongs to (index in the list's parts). */
  part?: number;
  /** The heading of its part, on the first row of it («AMRAP 6 min», and the round as written). */
  section?: { title: string; note?: string; foot?: string } | null;
  /** The pass's own label after the name («Min 3»), instead of the counted «Ronda n» / «Serie n». */
  pass?: string | null;
  /** A second line under the name, from the mark as it stands («3 rondas + 5 reps»). */
  sub?: ((v: MarkValues) => string) | null;
  /** The editor opens for this part of the mark only (an AMRAP's weights). */
  only?: 'reps' | 'weight';
  /** Nothing was marked for it: it reads «–», opens on the prescription, and is not saved until it is entered. */
  pending?: boolean;
}

/**
 * A part of a session's results: a format's slice of the rutina. An AMRAP's
 * score is its total of reps and the weights used (`amrap` holds the round as
 * written); any other part is a list of marks. `entries` gives the rows of a
 * part that has no marks yet (a new session, from the prescription); else they
 * are read from `results`.
 */
export interface ResultsPart {
  /** Its heading when the list has several parts (an AMRAP's always shows). */
  title: string;
  amrap: AmrapItem[] | null;
  results: (SessionResult | SetResultInput)[];
  entries?: Entry[];
  /** Under the heading: the part as written (an AMRAP's round, an EMOM's minutes) and a last line about it. */
  note?: string;
  foot?: string;
  /** An EMOM: its interval, in seconds. Its rows are one per interval, labelled «Min n» (`round` is the interval). */
  interval?: number;
  /** An AMRAP without a score yet. */
  pending?: boolean;
}

/** «Min 3» on a minute EMOM, «Intervalo 3» on any other interval. */
const intervalLabel = (every: number, k: number) => (every === 60 ? `Min ${k}` : `Intervalo ${k}`);

/** One exercise as written: «8 Sentadilla», «Plancha 0:30», «400 m Correr», «Peso muerto 5 @60 kg». */
const itemLine = (it: WorkoutItem, units: Units): string => {
  const kg = loadKgOf(it);
  const load = kg != null ? ` @${formatWeight(kg, units.weight)}` : '';
  const name = it.exercise?.name ?? '';
  if (it.measure === 'distance') return `${it.distanceMeters ?? 0} m ${name}${load}`;
  if (it.measure === 'time') return `${name} ${mmss(it.workSeconds ?? 0)}${load}`;
  return `${it.reps ?? 0} ${name}${it.perSide ? ' c/lado' : ''}${load}`;
};

/** An EMOM's minutes, one per slot («Min 1 · 8 Sentadilla»; just the exercises when every minute is the same), and how many. */
export function emomHeading(part: PlayView, units: Units): { note: string; foot: string; interval: number } {
  const cfg = part.formatConfig as { intervalSeconds?: number; rounds?: number } | null;
  const every = cfg?.intervalSeconds && cfg.intervalSeconds > 0 ? cfg.intervalSeconds : 60;
  const total = cfg?.rounds && cfg.rounds > 0 ? cfg.rounds : 1;
  const slots = flattenGroups(part.blocks)
    .map((b, i) => {
      const items = b.items.filter((it) => it.kind === 'exercise' && it.exercise);
      return { items, slot: items[0]?.intervalIndex ?? i };
    })
    .filter((s) => s.items.length > 0)
    .sort((a, b) => a.slot - b.slot);
  const note =
    slots.length > 1
      ? slots.map((s, k) => `${intervalLabel(every, k + 1)} · ${s.items.map((it) => itemLine(it, units)).join(', ')}`).join('\n')
      : (slots[0]?.items ?? []).map((it) => itemLine(it, units)).join('\n');
  const foot = `${total} intervalos de ${every % 60 === 0 ? `${every / 60} min` : mmss(every)}${slots.length > 1 ? ', alternando' : ''}`;
  return { note, foot, interval: every };
}

/** A Tabata's exercises as written (they alternate, one per interval) and its intervals: «8 intervalos de 0:20, descanso 0:10». */
export function tabataHeading(part: PlayView, units: Units): { note: string; foot: string; interval: number } {
  const cfg = part.formatConfig as { rounds?: number; workSeconds?: number; restSeconds?: number } | null;
  const rounds = cfg?.rounds ?? 8;
  const work = cfg?.workSeconds ?? 20;
  const rest = cfg?.restSeconds ?? 10;
  const items = flattenGroups(part.blocks).flatMap((b) => b.items.filter((it) => it.kind === 'exercise' && it.exercise));
  const note = items.map((it) => (it.reps != null || it.workSeconds != null || it.distanceMeters != null ? itemLine(it, units) : (it.exercise?.name ?? ''))).join('\n');
  const foot = `${rounds} intervalos de ${mmss(work)}${rest ? `, descanso ${mmss(rest)}` : ''}${items.length > 1 ? ', alternando' : ''}`;
  return { note, foot, interval: work + rest };
}

/** An EMOM's slots in order: the work of each interval, repeating (`k` is 1-based). */
export function emomSlots(part: PlayView): { items: WorkoutItem[]; blockIndex: number }[] {
  return flattenGroups(part.blocks)
    .map((b, i) => {
      const items = b.items.filter((it) => it.kind === 'exercise' && it.exercise && it.exerciseId);
      return { items, slot: items[0]?.intervalIndex ?? i, blockIndex: i };
    })
    .filter((s) => s.items.length > 0)
    .sort((a, b) => a.slot - b.slot);
}
export const emomIntervals = (part: PlayView): number => {
  const cfg = part.formatConfig as { rounds?: number } | null;
  return cfg?.rounds && cfg.rounds > 0 ? cfg.rounds : 1;
};

const prefixed = (e: Entry, i: number, section: Entry['section']): Entry => ({ ...e, key: `${i}:${e.key}`, part: i, section });

/** The rows of an AMRAP: the total of reps (what it makes in rounds under it) and the weight of each loaded exercise. */
export function amrapEntries(items: AmrapItem[], total: number, weights: Record<string, number>, units: Units): Entry[] {
  const none = { round: null, setNumber: null, blockIndex: null };
  return [
    {
      key: 'total',
      exerciseId: 'total',
      name: 'Reps en total',
      spec: { measure: 'reps', perSide: false, withWeight: false },
      ...none,
      initial: valuesOf({ reps: total }, units),
      sub: (v) => amrapSummary(items, v.reps),
    },
    ...items
      .filter((it) => it.loadKg != null)
      .map(
        (it): Entry => ({
          key: `w:${it.key}`,
          exerciseId: it.exerciseId,
          name: `${it.name} · peso`,
          spec: { measure: 'reps', perSide: false, withWeight: true },
          only: 'weight',
          ...none,
          initial: valuesOf({ reps: it.perRound, loadKg: weights[it.key] ?? it.loadKg }, units),
        }),
      ),
  ];
}

/** The list's rows, part by part (the heading on each part's first row when there are several, or on an AMRAP). */
export function entriesOfParts(parts: ResultsPart[], units: Units): Entry[] {
  return parts.flatMap((p, i) => {
    const titled = parts.length > 1 || !!p.amrap || !!p.note;
    let rows = p.amrap
      ? amrapEntries(p.amrap, amrapTotal(p.amrap, p.results), amrapWeights(p.amrap, p.results), units).map((e) => (p.pending ? { ...e, pending: true } : e))
      : (p.entries ?? entriesOfResults(p.results, units));
    // An EMOM's rows say their interval.
    if (p.interval) rows = rows.map((e) => ({ ...e, pass: e.round ? intervalLabel(p.interval!, e.round) : null }));
    return rows.map((e, j) =>
      prefixed(
        e,
        i,
        titled && j === 0
          ? {
              title: p.title,
              note: p.note ?? (p.amrap ? amrapLines(p.amrap, units).join('\n') : undefined),
              foot: p.foot ?? (p.amrap ? amrapPerRound(p.amrap) : undefined),
            }
          : null,
      ),
    );
  });
}

/** Each part's marks as the API stores them, from the rows as they stand (`values` over their initial); a row still without its mark has none. */
export function resultsOfParts(parts: ResultsPart[], entries: Entry[], values: Record<string, MarkValues>, units: Units): SetResultInput[][] {
  return parts.map((p, i) => {
    const rows = entries.filter((e) => e.part === i && (!e.pending || values[e.key]));
    if (!rows.length) return [];
    const valueOf = (e: Entry) => values[e.key] ?? e.initial;
    if (p.amrap) {
      const total = rows.find((e) => e.key === `${i}:total`);
      const weights: Record<string, number> = {};
      for (const e of rows) if (e.key.startsWith(`${i}:w:`)) weights[e.key.slice(`${i}:w:`.length)] = weightToKg(valueOf(e).weight, units.weight);
      return amrapResults(p.amrap, total ? valueOf(total).reps : 0, weights);
    }
    return rows.map((e, j) => toResult(e, valueOf(e), j, units));
  });
}

/** The parts of a new session of a block, each on its prescription. */
/** A part as written, to read: its title («Tabata 8 × 20/10»), its exercises one per line, and a last line about it. */
export function partText(part: PlayView, units: Units): { title: string; lines: string[]; foot: string | null } {
  const title = partTitle(part);
  if (part.format === 'amrap') {
    const items = amrapItems(part);
    return { title, lines: amrapLines(items, units), foot: amrapPerRound(items) };
  }
  if (part.format === 'emom' || part.format === 'tabata') {
    const h = part.format === 'emom' ? emomHeading(part, units) : tabataHeading(part, units);
    return { title, lines: h.note.split('\n').filter(Boolean), foot: h.foot };
  }
  const lines = flattenGroups(part.blocks).flatMap((b) => {
    const items = b.items.filter((it) => it.kind === 'exercise' && it.exercise).map((it) => itemLine(it, units));
    return b.rounds && b.rounds > 1 && items.length ? [`${b.rounds} rondas`, ...items.map((l) => `  ${l}`)] : items;
  });
  return { title, lines, foot: null };
}

export function partsOfWorkout(workout: PlayView, units: Units): ResultsPart[] {
  return partsOf(workout).map((part) => {
    const title = partTitle(part);
    if (part.format === 'amrap') return { title, amrap: amrapItems(part), results: [] };
    if (part.format === 'emom') return { title, amrap: null, results: [], entries: emomEntries(part, units), ...emomHeading(part, units) };
    if (part.format === 'tabata') return { title, amrap: null, results: [], entries: entriesOfWorkout(part, units), ...tabataHeading(part, units) };
    return { title, amrap: null, results: [], entries: entriesOfWorkout(part, units) };
  });
}

/**
 * The parts of a stored session, carved out of its flat results by what each
 * part of the rutina saves (an AMRAP or an EMOM one total per exercise, the
 * rest one mark per pass). When the results no longer line up with the rutina
 * (it was edited since), the session is one part, as stored.
 */
export function partsOfSession(workout: PlayView, results: SessionResult[], units: Units): ResultsPart[] {
  const parts = partsOf(workout);
  const out: ResultsPart[] = [];
  let pos = 0;
  for (const part of parts) {
    const expected = expectedIds(part, units);
    const slice = results.slice(pos, pos + expected.length);
    if (slice.length !== expected.length || slice.some((r, i) => r.exerciseId !== expected[i])) return [{ title: 'Resultados', amrap: null, results }];
    out.push({
      title: partTitle(part),
      amrap: part.format === 'amrap' ? amrapItems(part) : null,
      results: slice,
      ...partHeading(part, units),
    });
    pos += expected.length;
  }
  if (pos !== results.length) return [{ title: 'Resultados', amrap: null, results }];
  return out;
}

/** The heading under a part's title, for the formats that have one (an EMOM's minutes, a Tabata's intervals). */
export function partHeading(part: PlayView, units: Units): Partial<Pick<ResultsPart, 'note' | 'foot' | 'interval'>> {
  if (part.format === 'emom') return emomHeading(part, units);
  if (part.format === 'tabata') return tabataHeading(part, units);
  return {};
}

/**
 * A session with every pass of its block: the marked ones with their mark, the rest without one (`pending`).
 * Null when nothing is missing.
 */
export function partsCompleted(workout: PlayView, results: (SessionResult | SetResultInput)[], units: Units): ResultsPart[] | null {
  // The marks not placed yet; each goes to the line of the block it was made on.
  const pool = results.filter((r) => !!r.exerciseId);
  const take = (exerciseId: string, itemId: string | null | undefined, pass?: { round: number | null; setNumber: number | null }) => {
    const i = pool.findIndex(
      (r) => r.exerciseId === exerciseId && (!r.blockItemId || r.blockItemId === itemId) && (!pass || ((r.round ?? null) === pass.round && (r.setNumber ?? null) === pass.setNumber)),
    );
    return i < 0 ? null : pool.splice(i, 1)[0]!;
  };
  let missing = 0;
  const parts = partsOfWorkout(workout, units).map((p) => {
    if (p.amrap) {
      const own = p.amrap.map((it) => take(it.exerciseId, it.key)).filter((r) => r != null);
      if (!own.length) missing += 1;
      return { ...p, results: own, pending: !own.length };
    }
    const entries = (p.entries ?? []).map((e) => {
      const r = take(e.exerciseId, e.itemId, e);
      if (!r) {
        missing += 1;
        return { ...e, pending: true };
      }
      const m = entriesOfResults([r], units)[0]!;
      return { ...e, spec: { ...e.spec, withWeight: e.spec.withWeight || m.spec.withWeight }, initial: m.initial };
    });
    return { ...p, entries };
  });
  // A mark that is on no line of the block as it is now would be lost: left as it stands.
  return missing && !pool.length ? parts : null;
}

/** The exercise of each result a part of the rutina saves, in order. */
function expectedIds(part: PlayView, units: Units): string[] {
  if (part.format === 'amrap') return amrapItems(part).map((it) => it.exerciseId);
  if (part.format === 'emom') return emomEntries(part, units).map((e) => e.exerciseId);
  return entriesOfWorkout(part, units).map((e) => e.exerciseId);
}

/** An EMOM's rows for a new session: one per exercise per interval (`round` is the interval), on the prescription. */
function emomEntries(part: PlayView, units: Units): Entry[] {
  const slots = emomSlots(part);
  if (!slots.length) return [];
  const out: Entry[] = [];
  for (let k = 1; k <= emomIntervals(part); k += 1) {
    const s = slots[(k - 1) % slots.length]!;
    for (const it of s.items) {
      out.push({
        key: `${k}:${it.id}`,
        exerciseId: it.exerciseId!,
        name: it.exercise!.name,
        spec: { measure: scoreMeasureOf(it), perSide: it.perSide, withWeight: loadKgOf(it) != null },
        round: k,
        setNumber: null,
        blockIndex: s.blockIndex,
        itemId: it.id,
        initial: valuesOf({ reps: it.reps, loadKg: loadKgOf(it), distanceMeters: it.distanceMeters, seconds: it.workSeconds }, units),
      });
    }
  }
  return out;
}

const loadKgOf = (it: WorkoutItem): number | null => {
  const l = it.loadPrescription;
  return l?.type === 'absolute' ? weightToKg(l.value, l.unit) : null;
};

/** The prescription of a pass (or a mark as stored) as the editor's values. */
export const valuesOf = (
  r: { reps?: number | null; loadKg?: number | null; distanceMeters?: number | null; seconds?: number | null },
  units: Units,
): MarkValues => ({
  reps: r.reps ?? 0,
  weight: weightPrefill(r.loadKg ?? 0, units.weight),
  meters: Math.round(r.distanceMeters ?? 0),
  seconds: r.seconds ?? 0,
});

/** The block's passes as the player goes through them, each opening on the prescription. */
export function entriesOfWorkout(workout: PlayView, units: Units): Entry[] {
  // Parts (a format holding groups) are flattened first, as the player does; else their groups are missed.
  const main = buildSession({ ...workout, blocks: flattenGroups(workout.blocks) });
  return entriesOfSteps(main.steps.filter((s): s is ExerciseStep => s.type === 'exercise'), units);
}

/** A session's exercise steps (every round and set), each opening on the prescription. */
export function entriesOfSteps(steps: ExerciseStep[], units: Units): Entry[] {
  return steps
    .filter((s) => !!s.exerciseId)
    .map((s) => ({
      key: s.key,
      exerciseId: s.exerciseId,
      name: s.name,
      spec: { measure: s.scoreMeasure, perSide: s.perSide, withWeight: s.loadKg != null },
      round: s.round,
      setNumber: s.set,
      blockIndex: s.blockIndex,
      itemId: s.itemId,
      initial: valuesOf({ reps: s.targetReps, loadKg: s.loadKg, distanceMeters: s.targetDistance, seconds: s.targetSeconds }, units),
    }));
}

/** Marks as stored or about to be (a session's, a player's), one entry each, to correct. */
export function entriesOfResults(results: (SessionResult | SetResultInput)[], units: Units): Entry[] {
  return results
    .filter((r) => !!r.exerciseId)
    .map((r, i) => ({
      key: `${r.exerciseId}-${i}`,
      exerciseId: r.exerciseId!,
      name: r.exerciseName,
      spec: {
        measure: r.measure ?? (r.seconds != null ? 'time' : r.distanceMeters != null ? 'distance' : 'reps'),
        perSide: false,
        withWeight: r.loadKg != null,
      },
      round: r.round ?? null,
      setNumber: r.setNumber ?? null,
      blockIndex: null,
      itemId: r.blockItemId ?? null,
      initial: valuesOf(r, units),
    }));
}

/** «12 reps @40 kg», «0:45», «800 m» — or just the part a row is about (`only`). */
export function markText(spec: MarkSpec, v: MarkValues, units: Units, only?: 'reps' | 'weight'): string {
  if (spec.measure === 'time') return mmss(v.seconds);
  if (spec.measure === 'distance') return `${v.meters} m`;
  if (only === 'weight') return formatWeight(weightToKg(v.weight, units.weight), units.weight);
  const reps = `${v.reps} reps${spec.perSide ? '/lado' : ''}`;
  return spec.withWeight && only !== 'reps' && v.weight > 0 ? `${reps} @${formatWeight(weightToKg(v.weight, units.weight), units.weight)}` : reps;
}

/**
 * «Peso muerto · Ronda 2»: a row's label, the pass's number among the exercise's passes in its block
 * (just the name with one; «Serie n» for sets of one exercise, «Min n» when the row says its own).
 */
export function entryLabeler(entries: Entry[]): { labelOf: (e: Entry) => string; passOf: (e: Entry) => string | null } {
  const passes = new Map<string, Entry[]>();
  for (const e of entries) {
    const k = `${e.blockIndex ?? 'all'}:${e.exerciseId}`;
    passes.set(k, [...(passes.get(k) ?? []), e]);
  }
  const bothWords = entries.some((e) => (e.round ?? 1) > 1) && entries.some((e) => (e.setNumber ?? 1) > 1);
  const passOf = (e: Entry) => {
    if (e.pass !== undefined) return e.pass;
    const list = passes.get(`${e.blockIndex ?? 'all'}:${e.exerciseId}`)!;
    if (list.length < 2) return null;
    if (bothWords && e.round && e.setNumber) return `R${e.round} · S${e.setNumber}`;
    // Sets of one exercise (strength: 3x5) are series; passes through a circuit, rounds.
    const sets = list.every((x) => (x.round ?? 1) === (list[0]!.round ?? 1)) && list.some((x) => (x.setNumber ?? 1) > 1);
    return `${sets ? 'Serie' : 'Ronda'} ${list.indexOf(e) + 1}`;
  };
  return { labelOf: (e: Entry) => [e.name, passOf(e)].filter(Boolean).join(' · '), passOf };
}

/** A stored session's marks as the list would show them, to read: «Plancha · Intervalo 1» and its mark «0:20», one per row. */
export function sessionLines(workout: PlayView, results: SessionResult[], units: Units): { name: string; pass: string | null; mark: string }[] {
  const entries = entriesOfParts(partsOfSession(workout, results, units), units);
  const { passOf } = entryLabeler(entries);
  return entries.map((e) => ({ name: e.name, pass: passOf(e), mark: e.sub ? e.sub(e.initial) : markText(e.spec, e.initial, units, e.only ?? undefined) }));
}

/**
 * A session's marks as stored, to read («Plancha · Intervalo 1» and «0:20»), when the rutina is not at hand:
 * a Tabata's or EMOM's rows are intervals (`round`), the rest count their passes.
 */
export function resultLines(results: SessionResult[], units: Units, format?: string | null): { name: string; pass: string | null; mark: string }[] {
  const entries = entriesOfResults(results, units);
  const interval = format === 'tabata' || format === 'emom';
  const { passOf } = entryLabeler(entries);
  return entries.map((e) => ({ name: e.name, pass: interval ? (e.round ? `Intervalo ${e.round}` : null) : passOf(e), mark: markText(e.spec, e.initial, units) }));
}

/** An entry with its values as the mark the API stores. */
export function toResult(e: Entry, v: MarkValues, position: number, units: Units): SetResultInput {
  return {
    exerciseId: e.exerciseId,
    exerciseName: e.name,
    blockItemId: e.itemId ?? null,
    position,
    round: e.round,
    setNumber: e.setNumber,
    measure: e.spec.measure,
    reps: e.spec.measure === 'reps' ? v.reps : null,
    seconds: e.spec.measure === 'time' ? v.seconds : null,
    distanceMeters: e.spec.measure === 'distance' ? v.meters : null,
    loadKg: e.spec.withWeight && v.weight > 0 ? weightToKg(v.weight, units.weight) : null,
  };
}

/** What an editor sets on the passes it is open for. */
type What = 'all' | 'reps' | 'weight' | 'both' | 'time' | 'distance';
const WHAT_LABEL: Record<Exclude<What, 'all'>, string> = {
  reps: 'Reps',
  weight: 'Peso',
  both: 'Reps y peso',
  time: 'Tiempo',
  distance: 'Metros',
};
/** Whether a pass has the part `what` names (a timed pass has no reps to set, and so on). */
const takes = (e: Entry, what: What) => {
  const reps = e.spec.measure === 'reps' && e.only !== 'weight';
  const weight = e.spec.measure === 'reps' && e.spec.withWeight && e.only !== 'reps';
  switch (what) {
    case 'all':
      return true;
    case 'reps':
      return reps;
    case 'both':
      return reps || weight;
    case 'weight':
      return weight;
    case 'time':
      return e.spec.measure === 'time';
    case 'distance':
      return e.spec.measure === 'distance';
  }
};

/**
 * The list, the selection bar and the drawers, to place where the screen wants
 * them: `list` goes in the page, `bar` where the screen's buttons sit when some
 * rows are ticked (null otherwise), `overlays` at the end of the screen.
 * `values` holds what was set (by key); the rest reads as the prescription,
 * muted — unless `stored`, when every row reads as a mark of its own. A row without a mark (`pending`) reads «–».
 */
export function useResultsEditor({
  entries,
  values,
  onChange,
  stored = false,
  title = 'Resultados',
}: {
  entries: Entry[];
  values: Record<string, MarkValues>;
  onChange: (next: Record<string, MarkValues>) => void;
  stored?: boolean;
  title?: string;
}): { list: ReactNode; bar: ReactNode | null; overlays: ReactNode } {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { units } = useUnits();
  const valueOf = (e: Entry) => values[e.key] ?? e.initial;
  // The rows ticked, for setting one part on all of them.
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const chosen = entries.filter((e) => selected[e.key]);
  // `edit`: the passes an editor is open for, and `what` of their marks it sets: everything a single pass
  // asks for, or, on several at once, one part (the reps, the weight, both, the time, the metres).
  const [sub, setSub] = useState<{ edit: string[]; what: What } | null>(null);
  // The menu asking which part of the ticked passes to set.
  const [pickPart, setPickPart] = useState(false);

  const { labelOf, passOf } = entryLabeler(entries);

  const tick = (list: Entry[]) => {
    // All ticked already: untick them; else tick them all.
    const all = list.every((e) => selected[e.key]);
    setSelected((s) => ({ ...s, ...Object.fromEntries(list.map((e) => [e.key, !all])) }));
  };
  const checkbox = (e: Entry) => {
    const on = !!selected[e.key];
    return (
      <Pressable
        onPress={() => tick([e])}
        hitSlop={12}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on }}
        accessibilityLabel={`Seleccionar ${labelOf(e)}`}
        className={`h-[22px] w-[22px] items-center justify-center rounded-md border ${on ? 'border-accent bg-accent' : 'border-ink-4'}`}
      >
        {on ? <CheckIcon size={13} color={colors.onAccent} /> : null}
      </Pressable>
    );
  };

  // What the ticked passes offer to set at once: the reps, the weight, both (when both are there), the
  // time, the metres — each only when some pass takes it. Mixed selections get every part that applies.
  const bulk: Exclude<What, 'all'>[] = [];
  if (chosen.some((e) => takes(e, 'reps'))) bulk.push('reps');
  if (chosen.some((e) => takes(e, 'weight'))) bulk.push('weight', 'both');
  if (chosen.some((e) => takes(e, 'time'))) bulk.push('time');
  if (chosen.some((e) => takes(e, 'distance'))) bulk.push('distance');

  // The editor for one pass (all it asks for), or for the ticked passes that take the chosen part.
  const what: What = sub?.what ?? 'all';
  const editing = sub ? entries.filter((e) => sub.edit.includes(e.key) && takes(e, what)) : [];
  const first = editing[0];
  // The editor's shape: one pass as it is; a part on many, as a reps(+weight), timed or distance mark.
  const editSpec: MarkSpec | null = first
    ? what === 'all'
      ? first.spec
      : {
          measure: what === 'time' ? 'time' : what === 'distance' ? 'distance' : 'reps',
          perSide: editing.every((e) => e.spec.perSide),
          withWeight: what === 'weight' || what === 'both',
        }
    : null;
  const apply = (v: MarkValues) => {
    // Each pass takes the parts asked for that it has; the rest stays as it was.
    const sets = (part: Exclude<What, 'all' | 'both'>) =>
      what === 'all' || what === part || (what === 'both' && (part === 'reps' || part === 'weight'));
    const out = { ...values };
    for (const e of editing) {
      const cur = valueOf(e);
      out[e.key] = {
        reps: sets('reps') && takes(e, 'reps') ? v.reps : cur.reps,
        weight: sets('weight') && takes(e, 'weight') ? v.weight : cur.weight,
        meters: sets('distance') && takes(e, 'distance') ? v.meters : cur.meters,
        seconds: sets('time') && takes(e, 'time') ? v.seconds : cur.seconds,
      };
    }
    onChange(out);
    setSelected({});
    // The sheet closed on its own after the save (its `close` with a callback skips `onClose`): let go of it,
    // or the next tap finds it mounted and hidden and nothing opens.
    setSub(null);
  };
  const editChosen = (w: What) => setSub({ edit: chosen.map((e) => e.key), what: w });

  const list = entries.length ? (
    <View>
      {/* The section's title, and ticking every pass (or none) as a text action. */}
      <View className="flex-row items-center justify-between gap-3 pb-1">
        <Text className="font-subheading text-[17px] tracking-tight text-ink">{title}</Text>
        <Pressable onPress={() => tick(entries)} hitSlop={10} accessibilityRole="button" className="active:opacity-60">
          <Text className="font-semibold text-[14px] text-accent">
            {entries.every((e) => selected[e.key]) ? 'Quitar selección' : 'Seleccionar todo'}
          </Text>
        </Pressable>
      </View>
      {entries.map((e, i) => {
        // No divider under a part's last row: its next row opens with a heading.
        const divider = i < entries.length - 1 && !entries[i + 1]!.section;
        return (
          <View key={e.key}>
            {e.section ? (
              <View className={`gap-0.5 pb-1 ${i ? 'pt-6' : 'pt-2'}`}>
                <Text className="font-mono-semibold text-[11px] uppercase tracking-wider text-accent">{e.section.title}</Text>
                {e.section.note ? <Text className="font-sans text-[13px] leading-5 text-ink-3">{e.section.note}</Text> : null}
                {e.section.foot ? <Text className="pt-1 font-sans text-[13px] leading-5 text-ink-4">{e.section.foot}</Text> : null}
              </View>
            ) : null}
            <View className={`flex-row items-center gap-3 ${divider ? 'border-b border-line-2' : ''}`}>
              {checkbox(e)}
              <Pressable onPress={() => setSub({ edit: [e.key], what: 'all' })} className="min-w-0 flex-1 flex-row items-center gap-3 py-4">
                <View className="min-w-0 flex-1">
                  <Text numberOfLines={1} className="font-semibold text-[15px] text-ink">
                    {e.name}
                    {passOf(e) ? <Text className="font-sans text-ink-3"> · {passOf(e)}</Text> : null}
                  </Text>
                  {e.sub && (!e.pending || values[e.key]) ? <Text className="pt-0.5 font-sans text-[12px] leading-4 text-ink-3">{e.sub(valueOf(e))}</Text> : null}
                </View>
                {/* Entered (or stored): in ink; the prescription: muted. */}
                <Text className={`font-mono-semibold text-[14px] ${values[e.key] || (stored && !e.pending) ? 'text-ink' : 'text-ink-3'}`}>
                  {e.pending && !values[e.key] ? '–' : markText(e.spec, valueOf(e), units, e.only)}
                </Text>
                <ChevronRightIcon size={16} color={colors.ink4} />
              </Pressable>
            </View>
          </View>
        );
      })}
    </View>
  ) : null;

  const bar = chosen.length ? (
    // The selection bar, where the screen's buttons sit: a dark pill, leaving it (with the count) on the
    // left and, on the right, the parts the ticked passes can take at once.
    <View
      className="h-14 flex-row items-center gap-2 rounded-full bg-ink pl-2 pr-2"
      style={{ shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 }}
    >
      <Pressable
        onPress={() => setSelected({})}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Quitar la selección"
        className="h-10 flex-row items-center gap-2 rounded-full bg-bg/15 pl-2 pr-3.5"
      >
        <View className="h-6 w-6 items-center justify-center rounded-full border-[1.5px] border-bg">
          <CloseIcon size={13} color={colors.bg} />
        </View>
        <Text className="font-bold text-[16px] text-bg">{chosen.length}</Text>
      </Pressable>
      <View className="flex-1" />
      {/* Up to two parts fit as buttons of their own; more go behind «Editar», a menu over the bar. */}
      {(bulk.length <= 2 ? bulk : (['menu'] as const)).map((w) => (
        <Pressable
          key={w}
          onPress={() => (w === 'menu' ? setPickPart(true) : editChosen(w))}
          accessibilityRole="button"
          className="h-10 items-center justify-center rounded-full bg-bg px-4 active:opacity-80"
        >
          <Text className="font-semibold text-[15px] text-ink">{w === 'menu' ? 'Editar' : WHAT_LABEL[w]}</Text>
        </Pressable>
      ))}
    </View>
  ) : null;

  const overlays = (
    <>
      {/* The parts to pick from, as a menu popping up over the bar's button (as Shopify's «…» does). */}
      <Modal visible={pickPart} transparent animationType="fade" onRequestClose={() => setPickPart(false)}>
        <Pressable onPress={() => setPickPart(false)} className="flex-1 bg-black/10" accessibilityLabel="Cerrar">
          <View
            className="absolute right-5 w-[220px] overflow-hidden rounded-2xl bg-bg"
            style={{
              bottom: insets.bottom + 12 + 56 + 8,
              shadowColor: '#000',
              shadowOpacity: 0.18,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 6 },
              elevation: 8,
            }}
          >
            {bulk.map((w, i) => (
              <Pressable
                key={w}
                onPress={() => {
                  setPickPart(false);
                  editChosen(w);
                }}
                accessibilityRole="menuitem"
                className={`h-[50px] justify-center px-5 active:bg-surface-2 ${i ? 'border-t border-line-2' : ''}`}
              >
                <Text className="font-sans text-[17px] text-ink">{WHAT_LABEL[w]}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
      {first && editSpec ? (
        <BottomSheet onClose={() => setSub(null)} panelClassName="rounded-t-3xl bg-surface px-5 pt-3">
          {(close) => (
            // No heading: the rows behind say which passes, and the button how many.
            <View>
              <MarkEditor
                spec={editSpec}
                only={what === 'reps' ? 'reps' : what === 'weight' ? 'weight' : what === 'all' ? first.only : undefined}
                initial={valueOf(first)}
                footer={(get) => (
                  <Button label="Listo" variant="primary" className="min-w-[140px]" onPress={() => close(() => apply(get()))} />
                )}
              />
            </View>
          )}
        </BottomSheet>
      ) : null}
    </>
  );

  return { list, bar, overlays };
}
