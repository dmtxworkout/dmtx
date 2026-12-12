'use client';

// «Músculos que trabaja» in a rutina's overview, and «Zonas que trabaja» under
// it. Worked out live from the exercises of the Rutina section (the API stores
// the same on save) — primary when at least a quarter of them work it — plus
// the muscles added by hand, which is all a rutina that is only a video has.
// «Cuerpo completo» once four zones are worked as primary. Both cards read the
// same muscles, so adding one by hand lights its zone at once.
import { useMemo, useRef, useState, type RefObject } from 'react';
import { deriveMuscles, isFullBody, FULL_BODY_ZONES, parseRutina, type Catalog } from '@dmtx/core';
import { MUSCLE_ZONE, MUSCLE_ZONE_LABEL, type BodyPart, type MuscleZone } from '@dmtx/schemas';
import { cn } from '@/lib/utils';
import { MusclePicker, useTaxonomy } from '@/components/tag-pickers';
import { BodyFigure } from '@/components/body-figure';

/** How the list is made, behind the heading's info icon. */
const HOW = `Se calculan solos de los ejercicios de los bloques principales: en negrita los principales (los trabaja al menos 1 de cada 4 ejercicios). Agrega a mano los que no salen de los ejercicios, como los de un video. Con ${FULL_BODY_ZONES} zonas o más es de cuerpo completo.`;

type Props = {
  /** The main blocks' texts, joined (the warm-up and the stretch don't count). */
  mainText: string;
  catalog: Catalog;
  exerciseMuscles: Map<string, string[]>;
  extra: string[];
};

/** The muscles a rutina works, from its text and the ones added by hand, with what the taxonomy says of each. */
function useWorkoutMuscles({ mainText, catalog, exerciseMuscles, extra }: Props) {
  const { data: taxonomy } = useTaxonomy();
  const byId = useMemo(() => new Map((taxonomy?.muscles ?? []).map((m) => [m.id, m])), [taxonomy]);
  const derived = useMemo(() => {
    const parsed = parseRutina(mainText, { catalog });
    const ids: string[] = [];
    const walk = (groups: typeof parsed.groups) => {
      for (const b of groups) {
        for (const it of b.items) if (it.kind === 'exercise' && it.match) ids.push(it.match.id);
        if (b.children) walk(b.children);
      }
    };
    walk(parsed.groups);
    return deriveMuscles(ids, (id) => exerciseMuscles.get(id) ?? []);
  }, [mainText, catalog, exerciseMuscles]);
  const byHand = deriveMuscles([], () => [], extra);
  const fromExercises = derived.filter((m) => !extra.includes(m.muscleId));
  const all = [...fromExercises, ...byHand];
  const zoneOf = (id: string): MuscleZone | null => byId.get(id)?.zone ?? null;
  return {
    taxonomy,
    fromExercises,
    all,
    fullBody: isFullBody(all, zoneOf),
    nameOf: (id: string) => byId.get(id)?.name ?? '…',
    zoneOf,
    partOf: (id: string): BodyPart | null => byId.get(id)?.bodyPart ?? null,
  };
}

export const InfoIcon = ({ text }: { text: string }) => (
  <span className="group/info relative inline-flex">
    <span tabIndex={0} aria-label={text} className="flex h-4 w-4 cursor-help items-center justify-center rounded-full text-faint hover:text-ink-2 focus:text-ink-2 focus:outline-none">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 16v-4M12 8h.01" />
      </svg>
    </span>
    <span
      role="tooltip"
      className="pointer-events-none invisible absolute left-1/2 top-full z-30 mt-1.5 w-60 -translate-x-1/2 whitespace-normal rounded-lg border border-line-2 bg-surface px-3 py-2 text-left text-[12px] font-normal normal-case leading-5 tracking-normal text-ink-2 opacity-0 shadow-lg transition-opacity group-hover/info:visible group-hover/info:opacity-100 group-focus-within/info:visible group-focus-within/info:opacity-100"
    >
      {text}
    </span>
  </span>
);

/** The muscles card's heading: its title, the info icon saying how the list is made. */
export const MUSCLES_TITLE = 'Músculos que trabaja';
export const MUSCLES_INFO = HOW;
export const ZONES_TITLE = 'Zonas que trabaja';
export const ZONES_INFO = 'Las zonas de los músculos de arriba, en el cuerpo. Se actualizan solas al cambiar la rutina o los músculos agregados a mano.';

/**
 * «Músculos que trabaja» as a titled card: the heading above it (Shopify), with a ⊕ at its right once
 * there is a muscle — it opens the search, like Shopify's tags — and the field in the card.
 */
export function WorkoutMusclesCard({ cardClassName, ...props }: Props & { onExtraChange: (ids: string[]) => void; cardClassName: string }) {
  const { all } = useWorkoutMuscles(props);
  const [openSignal, setOpenSignal] = useState(0);
  const cardRef = useRef<HTMLElement>(null);
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <h3 className="flex items-center gap-1.5 text-[16px] font-semibold tracking-[-0.01em] text-ink">
          {MUSCLES_TITLE}
          <InfoIcon text={MUSCLES_INFO} />
        </h3>
        {all.length > 0 && (
          <button
            type="button"
            data-tag-opener
            onClick={() => setOpenSignal((n) => n + 1)}
            aria-label="Agregar músculos"
            title="Agregar músculos"
            className="flex h-7 w-7 items-center justify-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink"
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8v8M8 12h8" />
            </svg>
          </button>
        )}
      </div>
      <section ref={cardRef} className={cn(cardClassName, 'p-3.5')}>
        <WorkoutMuscles hideTitle openSignal={openSignal} coverRef={cardRef} {...props} />
      </section>
    </div>
  );
}

export function WorkoutMuscles({
  onExtraChange,
  hideTitle = false,
  openSignal,
  coverRef,
  ...props
}: Props & { onExtraChange: (ids: string[]) => void; hideTitle?: boolean; openSignal?: number; coverRef?: RefObject<HTMLElement | null> }) {
  const { taxonomy, fromExercises, fullBody } = useWorkoutMuscles(props);
  return (
    <div className="flex flex-col gap-2.5">
      {(!hideTitle || fullBody) && (
        <div className="flex items-center justify-between gap-2">
          {!hideTitle && (
            <div className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
              {MUSCLES_TITLE}
              <InfoIcon text={MUSCLES_INFO} />
            </div>
          )}
          {fullBody && <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] font-semibold text-surface">Cuerpo completo</span>}
        </div>
      )}

      {/* One field, Shopify's tags: the muscles from the exercises (bold the primary ones), then those added by hand; a click opens the search. */}
      {!taxonomy ? (
        <div className="h-11 animate-pulse rounded-lg bg-surface-2" />
      ) : (
        <MusclePicker value={props.extra} onChange={onExtraChange} openSignal={openSignal} coverRef={coverRef} fixed={fromExercises.map((m) => ({ id: m.muscleId, primary: m.role === 'primary' }))} />
      )}
    </div>
  );
}

/** The zones those muscles fall in, as chips and lit on the drawn body (front and back). */
export function WorkoutZones({ hideTitle = false, ...props }: Props & { hideTitle?: boolean }) {
  const { taxonomy, all, zoneOf, partOf } = useWorkoutMuscles(props);
  // A zone is primary when any of its muscles is.
  const zones = MUSCLE_ZONE.map((z) => {
    const mine = all.filter((m) => zoneOf(m.muscleId) === z);
    return { zone: z, worked: mine.length > 0, primary: mine.some((m) => m.role === 'primary') };
  }).filter((z) => z.worked);
  const lit = [...new Set(all.map((m) => partOf(m.muscleId)).filter((p): p is BodyPart => !!p))];
  return (
    <div className="flex flex-col gap-2.5">
      {!hideTitle && (
        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
          {ZONES_TITLE}
          <InfoIcon text={ZONES_INFO} />
        </div>
      )}
      {!taxonomy ? (
        <div className="h-[240px] animate-pulse rounded-lg bg-surface-2" />
      ) : (
        <BodyFigure
          lit={lit}
          size="sm"
          header={
            zones.length ? (
              <div className="flex flex-wrap gap-1.5">
                {zones.map((z) => (
                  <span
                    key={z.zone}
                    title={z.primary ? 'Principal' : 'Secundaria'}
                    className={cn('rounded-full border px-2 py-0.5 text-[12px]', z.primary ? 'border-ink/20 bg-surface font-semibold text-ink' : 'border-dashed border-line-2 text-ink-3')}
                  >
                    {MUSCLE_ZONE_LABEL[z.zone]}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[12px] leading-5 text-ink-3">Sin zonas todavía.</p>
            )
          }
        />
      )}
    </div>
  );
}
