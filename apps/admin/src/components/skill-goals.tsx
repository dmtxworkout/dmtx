'use client';

// A block's «Objetivo» (a skill level's unlocks the next level): the marks the
// user works towards. Not written by hand: the panel lists the exercises the
// block uses and each can be ticked with the mark to reach, so a goal can only
// be about something the block trains. The goals still live in the block's text
// (its "Objetivo" section, written back with `goalsText`), which is where the
// API reads them from.
import { useEffect, useState } from 'react';
import type { ParsedGroup, ParsedItem, ParsedRutina } from '@dmtx/core';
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

/** The marks a line measures: «10 sentadillas» counts reps, «30s plancha» seconds, «400 m» metres, «8 @45 lb» reps and load. */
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
 * What the goal measures: the block decides. An exercise with a load is always
 * reps at a weight (reps alone would be met with any weight); else its reps,
 * time or distance.
 */
const goalMetric = (metrics: SkillGoalMetric[]): SkillGoalMetric => (metrics.includes('load_kg') ? 'load_kg' : metrics[0]!);

/** A first guess at the goal for an exercise, from how the block prescribes it. */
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

/** An exercise of the block: its suggested goal and the marks the block measures it by. */
export type RutinaExercise = SkillGoal & { metrics: SkillGoalMetric[]; item: ParsedItem };

/** The exercises of the block, once each, with a suggested goal. */
export function rutinaExercises(parsed: ParsedRutina): RutinaExercise[] {
  const out = new Map<string, RutinaExercise>();
  const walk = (groups: ParsedGroup[]) => {
    for (const b of groups) {
      for (const it of b.items) {
        if (it.kind !== 'exercise' || !it.match) continue;
        const seen = out.get(it.match.id);
        if (!seen) out.set(it.match.id, { exerciseId: it.match.id, exerciseName: it.match.name, ...suggestion(it), metrics: metricsOf(it), item: it });
        else {
          // The same exercise written twice (different sets): any mark either line measures.
          for (const m of metricsOf(it)) if (!seen.metrics.includes(m)) seen.metrics.push(m);
          if (!seen.item.loadPrescription && it.loadPrescription) seen.item = it;
        }
      }
      if (b.children) walk(b.children);
    }
  };
  walk(parsed.groups);
  return [...out.values()];
}

/** Why a goal no longer fits the block, or null when it does. */
export function goalProblem(g: SkillGoal, exercises: RutinaExercise[]): string | null {
  const e = exercises.find((x) => x.exerciseId === g.exerciseId);
  if (!e) return 'ya no está en el bloque';
  if (!e.metrics.includes(g.metric)) return `el bloque ya no lo mide en ${METRIC_LABEL[g.metric]}`;
  return null;
}

/** The goal brought back to what the block measures now (after the line changed): the block's own numbers. */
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
  isLast = false,
  kind = 'rutina',
}: {
  /** The block's text, parsed. */
  parsed: ParsedRutina;
  goals: SkillGoal[];
  onChange: (goals: SkillGoal[]) => void;
  /** The last level unlocks nothing: its goal is what completes the skill. */
  isLast?: boolean;
  /** A skill level's goals unlock the next level; a rutina's are the user's to work towards. */
  kind?: 'level' | 'rutina';
}) {
  const exercises = rutinaExercises(parsed);
  const inBlock = new Set(exercises.map((e) => e.exerciseId));
  const goalOf = new Map(goals.map((g) => [g.exerciseId, g]));
  // Goals about an exercise the block no longer has: shown so they can be removed (saving refuses them).
  const orphans = goals.filter((g) => !inBlock.has(g.exerciseId));

  const toggle = (e: RutinaExercise, on: boolean) =>
    onChange(on ? [...goals, { exerciseId: e.exerciseId, exerciseName: e.exerciseName, metric: e.metric, value: e.value, reps: e.reps }] : goals.filter((g) => g.exerciseId !== e.exerciseId));
  const update = (exerciseId: string, patch: Partial<SkillGoal>) => onChange(goals.map((g) => (g.exerciseId === exerciseId ? { ...g, ...patch } : g)));

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[12.5px] leading-relaxed text-ink-3">
        {kind === 'rutina'
          ? 'Marca los ejercicios de este bloque que el usuario tiene como meta, y la marca a alcanzar. La app se los muestra como su objetivo.'
          : isLast
            ? 'Es el último nivel: marca lo que el usuario tiene que lograr para completar el skill. La app lo celebra cuando lo cumple todo en una misma sesión de este bloque.'
            : 'Marca los ejercicios que el usuario tiene que lograr para pasar al siguiente nivel, y la marca a alcanzar. Tiene que cumplirlos todos en una misma sesión de este bloque.'}
      </p>
      {exercises.length === 0 && orphans.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-2 bg-surface px-5 py-8 text-center text-[13px] text-muted">
          Este bloque todavía no tiene ejercicios. Escríbelos en <strong className="font-semibold text-ink-2">Texto</strong> y aquí podrás elegir el objetivo.
        </div>
      ) : (
        <ul className="divide-y divide-line-3 overflow-hidden rounded-xl border border-line-2 bg-surface">
          {exercises.map((e) => {
            const g = goalOf.get(e.exerciseId);
            return (
              <li key={e.exerciseId} className={cn('flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2', g && 'bg-accent-tint/30')}>
                <Checkbox checked={!!g} onChange={(on) => toggle(e, on)} label={`Objetivo: ${e.exerciseName}`} />
                <button type="button" onClick={() => toggle(e, !g)} className={cn('min-w-0 flex-1 truncate text-left text-[13.5px]', g ? 'font-semibold text-ink' : 'text-ink-2')}>
                  {e.exerciseName}
                </button>
                {g && (
                  <div className="flex items-center gap-2 text-[12.5px] text-ink-3">
                    {/* The mark, as the athlete reads it: «5 reps @ 80 kg», «12 reps», «45 seg», «800 m». */}
                    {g.metric === 'load_kg' ? (
                      <>
                        <NumberField label={`Repeticiones con esa carga en ${e.exerciseName}`} value={g.reps ?? 1} integer onChange={(reps) => update(e.exerciseId, { reps })} />
                        reps @
                        <NumberField label={`Carga de ${e.exerciseName}`} value={g.value} onChange={(value) => update(e.exerciseId, { value })} />
                        kg
                      </>
                    ) : (
                      <>
                        <NumberField label={`Marca de ${e.exerciseName}`} value={g.value} integer onChange={(value) => update(e.exerciseId, { value })} />
                        {UNIT[g.metric]}
                      </>
                    )}
                  </div>
                )}
                {/* The line changed since (it no longer measures what the goal says): one click brings the goal along. */}
                {g && g.metric !== goalMetric(e.metrics) && (
                  <p className="flex w-full items-center gap-2 pl-8 text-[12px] font-medium text-accent-dark">
                    El bloque ya no lo mide en {METRIC_LABEL[g.metric]}, sino en {METRIC_LABEL[goalMetric(e.metrics)]}.
                    <button type="button" onClick={() => update(e.exerciseId, refit(e))} className="rounded-md border border-accent/40 px-2 py-0.5 font-semibold hover:bg-accent-tint">
                      Ajustar
                    </button>
                  </p>
                )}
              </li>
            );
          })}
          {orphans.map((g) => (
            <li key={g.exerciseId} className="flex min-h-12 items-center gap-3 bg-accent-tint/30 px-4 py-2">
              <span className="min-w-0 flex-1 text-[13.5px]">
                <span className="text-ink-3 line-through">{g.exerciseName}</span>
                <span className="ml-2 text-[12px] font-medium text-accent-dark">Ya no está en el bloque</span>
              </span>
              <button type="button" onClick={() => onChange(goals.filter((x) => x.exerciseId !== g.exerciseId))} className="rounded-md px-2 py-1 text-[12.5px] font-semibold text-accent-dark hover:bg-accent-tint">
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
