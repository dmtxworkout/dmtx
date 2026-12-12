'use client';

// A rutina's «Objetivo» (a skill level's unlocks the next level): the marks the user works towards, each tied
// to its block (blocks are done and logged apart, so each block's goals are met in a session of it). Not written by hand: the panel lists the exercises the level's
// rutina uses (its main section) and each can be ticked with the mark to
// reach, so a goal can only be about something the level trains. The goals
// still live in the level's text (its "Objetivo" section, written back with
// `goalLine`), which is where the API reads them from.
import { Fragment, useEffect, useState } from 'react';
import type { ParsedBlock, ParsedItem, ParsedRutina } from '@dmtx/core';
import type { SkillGoal, SkillGoalMetric } from '@dmtx/schemas';
import { cn } from '@/lib/utils';
import { Checkbox } from '@/components/ui/checkbox';

const METRIC_LABEL: Record<SkillGoalMetric, string> = {
  reps: 'repeticiones',
  time_seconds: 'segundos',
  distance_meters: 'metros',
  load_kg: 'peso',
};
/** After the number: «12 reps», «45 seg», «800 m», «80 kg». */
const UNIT: Record<SkillGoalMetric, string> = {
  reps: 'reps',
  time_seconds: 'seg',
  distance_meters: 'm',
  load_kg: 'kg',
};

/** The marks a rutina line measures: «10 sentadillas» counts reps, «30s plancha» seconds, «400 m» metres, «8 @45 lb» reps and load. */
function metricsOf(it: ParsedItem): SkillGoalMetric[] {
  const out: SkillGoalMetric[] = [];
  if (it.reps) out.push('reps');
  if (it.workSeconds) out.push('time_seconds');
  if (it.distanceMeters) out.push('distance_meters');
  if (it.loadPrescription?.type === 'absolute' && it.loadPrescription.value > 0) out.push('load_kg');
  if (out.length) return out;
  // A bare name: the exercise's own measure.
  return [it.measure === 'time' ? 'time_seconds' : it.measure === 'distance' ? 'distance_meters' : 'reps'];
}

/**
 * What the goal measures: the rutina decides. An exercise with a load is always
 * reps at a weight (reps alone would be met with any weight); else its reps,
 * time or distance.
 */
const goalMetric = (metrics: SkillGoalMetric[]): SkillGoalMetric => (metrics.includes('load_kg') ? 'load_kg' : metrics[0]!);

/** A first guess at the goal for an exercise, from how the rutina prescribes it. */
function suggestion(it: ParsedItem): Pick<SkillGoal, 'metric' | 'value' | 'reps'> {
  const metric = goalMetric(metricsOf(it));
  if (metric === 'time_seconds') return { metric, value: it.workSeconds ?? 30, reps: null };
  if (metric === 'distance_meters') return { metric, value: it.distanceMeters ?? 100, reps: null };
  if (metric === 'load_kg') return { metric, ...loadGoal(it) };
  return { metric, value: it.reps ?? 1, reps: null };
}

/** The load in kg (and the reps done with it) a line prescribes. */
function loadGoal(it: ParsedItem): { value: number; reps: number } {
  const load = it.loadPrescription;
  const v = load?.type === 'absolute' ? load.value : 0;
  const kg = load?.type === 'absolute' && load.unit === 'lb' ? Math.round(v * 0.45359237 * 10) / 10 : v;
  return { value: kg || 1, reps: it.reps ?? 1 };
}

/** An exercise of the level's rutina: its suggested goal and the marks the rutina measures it by. */
export type RutinaExercise = SkillGoal & { metrics: SkillGoalMetric[]; item: ParsedItem };

/** The rutina's blocks by index: their names (null for an unnamed one); empty for a rutina of one block. */
export function blockNames(parsed: ParsedRutina): (string | null)[] {
  const out: (string | null)[] = [];
  for (const sg of parsed.segments) if (out[sg.index] === undefined) out[sg.index] = sg.label;
  return Array.from({ length: out.length }, (_, i) => out[i] ?? null);
}

/** Where a goal belongs: its block (or -1 on a rutina of one block), the version of it, and its exercise. */
export const goalKey = (g: { segmentIndex?: number | null; segmentVariant?: string | null; exerciseId: string }) => `${g.segmentIndex ?? -1}:${g.segmentVariant ?? ''}:${g.exerciseId}`;

/**
 * The exercises of the main section, block by block (and version by version: each version of a block has its
 * own goals), once each, with a suggested goal.
 */
export function rutinaExercises(parsed: ParsedRutina): RutinaExercise[] {
  const many = parsed.segments.length > 0;
  const out = new Map<string, RutinaExercise>();
  const walk = (blocks: ParsedBlock[], seg: ParsedBlock['segment']) => {
    for (const b of blocks) {
      if (b.section !== 'main') continue;
      const at = b.segment ?? seg;
      for (const it of b.items) {
        if (it.kind !== 'exercise' || !it.match) continue;
        const block = many && at ? { segmentIndex: at.index, segmentLabel: at.label, ...(at.variant ? { segmentVariant: at.variant } : {}) } : {};
        const k = goalKey({ ...block, exerciseId: it.match.id });
        const seen = out.get(k);
        if (!seen) {
          out.set(k, { exerciseId: it.match.id, exerciseName: it.match.name, ...block, ...suggestion(it), metrics: metricsOf(it), item: it });
        } else {
          // The same exercise written twice (different sets): any mark either line measures.
          for (const m of metricsOf(it)) if (!seen.metrics.includes(m)) seen.metrics.push(m);
          if (!seen.item.loadPrescription && it.loadPrescription) seen.item = it;
        }
      }
      if (b.children) walk(b.children, at);
    }
  };
  walk(parsed.blocks, null);
  return [...out.values()];
}

/** Why a goal no longer fits the level's rutina, or null when it does. */
export function goalProblem(g: SkillGoal, exercises: RutinaExercise[]): string | null {
  const e = exercises.find((x) => goalKey(x) === goalKey(g));
  if (!e) return g.segmentLabel ? `ya no está en el bloque ${g.segmentLabel}` : 'ya no está en su rutina';
  if (!e.metrics.includes(g.metric)) return `su rutina ya no lo mide en ${METRIC_LABEL[g.metric]}`;
  return null;
}

/** The goal brought back to what the rutina measures now (after the line changed): the rutina's own numbers. */
function refit(e: RutinaExercise): Pick<SkillGoal, 'metric' | 'value' | 'reps'> {
  const it = e.item;
  const metric = goalMetric(e.metrics);
  if (metric === 'load_kg') return { metric, ...loadGoal(it) };
  if (metric === 'time_seconds') return { metric, value: it.workSeconds ?? 30, reps: null };
  if (metric === 'distance_meters') return { metric, value: it.distanceMeters ?? 100, reps: null };
  return { metric, value: it.reps ?? 1, reps: null };
}

/** A positive number typed in Spanish or English style ("2,5" or "2.5"); null while it is not one. */
const toNumber = (s: string) => {
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** A number field that lets the admin type freely and reports only valid values. */
function NumberField({ value, onChange, label, integer = false }: { value: number; onChange: (n: number) => void; label: string; integer?: boolean }) {
  const [text, setText] = useState(String(value).replace('.', ','));
  // Follow the value when it changes from outside (undo, another level).
  useEffect(() => {
    setText((t) => (toNumber(t) === value ? t : String(value).replace('.', ',')));
  }, [value]);
  const invalid = toNumber(text) === null || (integer && !Number.isInteger(toNumber(text)));
  return (
    <input
      inputMode="decimal"
      aria-label={label}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = toNumber(e.target.value);
        if (n !== null && (!integer || Number.isInteger(n))) onChange(n);
      }}
      className={cn(
        'h-8 w-16 rounded-md border bg-surface px-2 text-right font-mono text-[13px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/20',
        invalid ? 'border-accent' : 'border-line-2',
      )}
    />
  );
}

export function SkillGoals({
  parsed,
  goals,
  onChange,
  isLast,
  inline = false,
  segment,
  variant = null,
  kind = 'level',
}: {
  /** The whole level (all its sections), parsed. */
  parsed: ParsedRutina;
  goals: SkillGoal[];
  onChange: (goals: SkillGoal[]) => void;
  /** The last level unlocks nothing: its goal is optional, the skill's final mark. */
  isLast: boolean;
  /** On the level's page: just the list (the page draws the heading above it), no panel padding. */
  inline?: boolean;
  /** One block's goals only (the block's editor, «Objetivo»): its exercises; the other blocks' goals are kept as they are. */
  segment?: number | null;
  /** With `segment`: the version of the block open (null for the block itself); each version has its own goals. */
  variant?: string | null;
  /** A skill level's goals unlock the next level; a rutina's are the user's to work towards. */
  kind?: 'level' | 'rutina';
}) {
  const names = blockNames(parsed);
  // One block (or version) of several: its exercises and its goals; the rest go back untouched with every change.
  const oneBlock = segment != null && parsed.segments.length > 0;
  const mine = (g: { segmentIndex?: number | null; segmentVariant?: string | null }) => !oneBlock || (g.segmentIndex === segment && (g.segmentVariant ?? null) === (variant ?? null));
  const exercises = rutinaExercises(parsed).filter(mine);
  const others = goals.filter((g) => !mine(g));
  const shownGoals = goals.filter(mine);
  const inRutina = new Set(exercises.map(goalKey));
  const goalOf = new Map(shownGoals.map((g) => [goalKey(g), g]));
  // Goals about an exercise the rutina (or its block) no longer has: shown so they can be removed (saving refuses them).
  const orphans = shownGoals.filter((g) => !inRutina.has(goalKey(g)));
  const emit = (next: SkillGoal[]) => onChange([...others, ...next]);

  const toggle = (e: RutinaExercise, on: boolean) =>
    emit(
      on
        ? [
            ...shownGoals,
            {
              exerciseId: e.exerciseId,
              exerciseName: e.exerciseName,
              metric: e.metric,
              value: e.value,
              reps: e.reps,
              ...(e.segmentIndex != null ? { segmentIndex: e.segmentIndex, segmentLabel: e.segmentLabel ?? null } : {}),
              ...(e.segmentVariant ? { segmentVariant: e.segmentVariant } : {}),
            },
          ]
        : shownGoals.filter((g) => goalKey(g) !== goalKey(e)),
    );
  const update = (key: string, patch: Partial<SkillGoal>) => emit(shownGoals.map((g) => (goalKey(g) === key ? { ...g, ...patch } : g)));
  /** A block's name as the admin sees it: its own, or «Bloque N». */
  const blockTitle = (i: number) => names[i] || `Bloque ${i + 1}`;

  return (
    <div className={inline ? undefined : 'h-full overflow-y-auto px-6 py-5'}>
      <div className={inline ? undefined : 'max-w-2xl'}>
        {!inline && (
          <>
            <h2 className="text-[15px] font-bold text-ink">{kind === 'rutina' ? 'Objetivo' : isLast ? 'Meta final del skill' : 'Para pasar al siguiente nivel'}</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-3">
              {kind === 'rutina'
                ? `Marca los ejercicios ${oneBlock ? 'de este bloque' : 'de la rutina'} que el usuario tiene como meta, y la marca a alcanzar. La app se los muestra como su objetivo.`
                : isLast
                  ? 'Es el último nivel: no desbloquea otro. Si quieres, marca la meta que corona el skill; es opcional.'
                  : `Marca los ejercicios ${oneBlock ? 'de este bloque' : 'de este nivel'} que el usuario tiene que lograr, y la marca a alcanzar. Tiene que cumplirlos todos en una misma sesión ${oneBlock ? 'de este bloque' : 'del nivel'}.`}
            </p>
          </>
        )}

        {exercises.length === 0 && orphans.length === 0 ? (
          <div className={cn('rounded-xl border border-dashed border-line-2 px-5 py-8 text-center text-[13px] text-muted', inline ? 'bg-surface' : 'mt-4 bg-surface-2/40')}>
            {oneBlock ? 'Este bloque' : 'La rutina'} todavía no tiene ejercicios. Escríbelos en <strong className="font-semibold text-ink-2">Texto</strong> y aquí podrás elegir el objetivo.
          </div>
        ) : (
          <ul className={cn('divide-y divide-line-3 overflow-hidden rounded-xl border border-line-2 bg-surface shadow-card', !inline && 'mt-4')}>
            {exercises.map((e, n) => {
              const g = goalOf.get(goalKey(e));
              // On a rutina of several blocks, each block's exercises under its name: its goals are met in a session of it.
              const prev = exercises[n - 1];
              const head =
                !oneBlock &&
                e.segmentIndex != null &&
                (names.length > 1 || !!e.segmentVariant) &&
                (prev?.segmentIndex !== e.segmentIndex || (prev?.segmentVariant ?? null) !== (e.segmentVariant ?? null));
              return (
                <Fragment key={goalKey(e)}>
                  {head && (
                    <li className="bg-surface-2 px-4 py-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-ink-3">
                      {blockTitle(e.segmentIndex!)}
                      {e.segmentVariant ? ` · ${e.segmentVariant}` : ''}
                    </li>
                  )}
                  <li className={cn('flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2', g && 'bg-accent-tint/30')}>
                    <Checkbox checked={!!g} onChange={(on) => toggle(e, on)} label={`Objetivo: ${e.exerciseName}`} />
                    <button type="button" onClick={() => toggle(e, !g)} className={cn('min-w-0 flex-1 truncate text-left text-[13.5px]', g ? 'font-semibold text-ink' : 'text-ink-2')}>
                      {e.exerciseName}
                    </button>
                    {g && (
                      <div className="flex items-center gap-2 text-[12.5px] text-ink-3">
                        {/* The mark, as the athlete reads it: «5 reps @ 80 kg», «12 reps», «45 seg», «800 m». */}
                        {g.metric === 'load_kg' ? (
                          <>
                            <NumberField label={`Repeticiones con esa carga en ${e.exerciseName}`} value={g.reps ?? 1} integer onChange={(reps) => update(goalKey(e), { reps })} />
                            reps @
                            <NumberField label={`Carga de ${e.exerciseName}`} value={g.value} onChange={(value) => update(goalKey(e), { value })} />
                            kg
                          </>
                        ) : (
                          <>
                            <NumberField label={`Marca de ${e.exerciseName}`} value={g.value} integer onChange={(value) => update(goalKey(e), { value })} />
                            {UNIT[g.metric]}
                          </>
                        )}
                      </div>
                    )}
                    {/* The rutina's line changed since (it no longer measures what the goal says): one click brings the goal along. */}
                    {g && g.metric !== goalMetric(e.metrics) && (
                      <p className="flex w-full items-center gap-2 pl-8 text-[12px] font-medium text-accent-dark">
                        La rutina ya no lo mide en {METRIC_LABEL[g.metric]}, sino en {METRIC_LABEL[goalMetric(e.metrics)]}.
                        <button type="button" onClick={() => update(goalKey(e), refit(e))} className="rounded-md border border-accent/40 px-2 py-0.5 font-semibold hover:bg-accent-tint">
                          Ajustar
                        </button>
                      </p>
                    )}
                  </li>
                </Fragment>
              );
            })}
            {orphans.map((g) => (
              <li key={goalKey(g)} className="flex min-h-12 items-center gap-3 bg-accent-tint/30 px-4 py-2">
                <span className="min-w-0 flex-1 text-[13.5px]">
                  <span className="text-ink-3 line-through">{g.exerciseName}</span>
                  <span className="ml-2 text-[12px] font-medium text-accent-dark">{g.segmentLabel ? `Ya no está en el bloque ${g.segmentLabel}` : 'Ya no está en la rutina'}</span>
                </span>
                <button
                  type="button"
                  onClick={() => emit(shownGoals.filter((x) => goalKey(x) !== goalKey(g)))}
                  className="rounded-md px-2 py-1 text-[12.5px] font-semibold text-accent-dark hover:bg-accent-tint"
                >
                  Quitar
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
