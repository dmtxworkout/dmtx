import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SetResultInput } from '@dmtx/schemas';
import { useSessionSave } from '../lib/session-save';
import { saveLog } from '../lib/pending-logs';
import { beginInProgress, clearInProgress, releaseInProgress, updateInProgress, type EmomSnapshot } from '../lib/in-progress';
import { partialLog } from '../lib/partial-session';
import { QuitQuestion } from './step-player';
import { SummaryScreen } from './player';
import { BottomSheet } from './bottom-sheet';
import { MarkEditor, type MarkSpec, type MarkValues } from './marks-sheet';
import { emomHeading, markText, valuesOf } from './results-editor';
import { Button } from './ui';
import { mmss } from '../lib/format';
import { partTitle } from '../lib/parts';
import { blockFields } from '../lib/blocks';
import { weightToKg } from '../lib/units';
import { useUnits } from '../lib/units-context';
import { CircuitView } from './circuit-view';
import type { PlayView, WorkoutItem } from '../lib/types';
import type { Keep, PartResult } from '../app/(app)/entrenar/[id]';
import { ChevronRightIcon, CloseIcon } from './icons';
import { useColors } from '../theme';

/** What an EMOM's exercise asks for: its measure, and the weight when it carries a load. */
const specOf = (it: WorkoutItem): MarkSpec => ({
  measure: it.measure === 'time' ? 'time' : it.measure === 'distance' ? 'distance' : 'reps',
  perSide: !!it.perSide,
  withWeight: it.loadPrescription?.type === 'absolute',
});
const loadKgOf = (it: WorkoutItem): number | null => {
  const l = it.loadPrescription;
  return l?.type === 'absolute' ? weightToKg(l.value, l.unit) : null;
};

/**
 * EMOM player: a per-interval countdown that resets each interval and auto-
 * advances, for N intervals. Shows the work to do (like AMRAP) — the athlete
 * does it and rests whatever's left of the interval.
 */
export function EmomPlayer({
  workout,
  programDayId,
  keep,
  next = null,
  onFinish,
  renderCooldown,
  onPartDone,
  partIndex,
  partCount,
}: {
  workout: PlayView;
  /** The program day this is trained from, saved with the session (that day counts as done). */
  programDayId?: string | null;
  /** What is kept on the phone about the session, and where to pick it up. */
  keep: Keep;
  onFinish?: () => void;
  /** The next block to do after this one, offered on the summary. */
  next?: { label: string; onPress: () => void } | null;
  renderCooldown?: (onDone: () => void) => ReactNode;
  /** Multi-part session: report the result instead of showing the summary. */
  onPartDone?: (r: PartResult) => void;
  partIndex?: number;
  partCount?: number;
}) {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { units } = useUnits();

  const cfg = workout.formatConfig as { intervalSeconds?: number; rounds?: number } | null;
  const intervalSec = cfg?.intervalSeconds && cfg.intervalSeconds > 0 ? cfg.intervalSeconds : 60;
  const totalIntervals = cfg?.rounds && cfg.rounds > 0 ? cfg.rounds : 1;
  // The rotation: one SLOT per interval, repeating until the EMOM ends. A slot
  // is a group ("min 2:" + its exercises) or a single loose exercise; "min N:"
  // fixes its position, otherwise slots follow the written order.
  const rotation = useMemo(() => {
    const blocks = workout.blocks.flatMap((b) => (b.kind === 'part' ? b.groups : [b]));
    const slots = blocks
      .map((b, i) => {
        const items = b.items.filter((it) => it.kind === 'exercise' && it.exercise);
        return { items, slot: items[0]?.intervalIndex ?? i };
      })
      .filter((s) => s.items.length > 0);
    return slots.sort((a, b) => a.slot - b.slot).map((s) => s.items);
  }, [workout]);
  const slotOf = (interval: number) => (rotation.length ? rotation[(interval - 1) % rotation.length] : undefined);
  const slotText = (items: WorkoutItem[] | undefined) =>
    (items ?? []).map((it) => `${it.reps != null ? `${it.reps} ` : ''}${it.exercise?.name ?? ''}`).join(' · ');

  const resumed = keep.resume?.kind === 'emom' ? keep.resume : null;
  const [current, setCurrent] = useState(resumed?.current ?? 1);
  const [remaining, setRemaining] = useState(resumed?.remaining ?? intervalSec);
  const [phase, setPhase] = useState<'running' | 'cooldown' | 'summary'>('running');
  const [elapsed, setElapsed] = useState(0);
  // «¿Salir de la sesión?» open.
  const [quit, setQuit] = useState(false);
  const startRef = useRef(keep.base.startedAt);
  const currentRef = useRef(current);
  const remainingRef = useRef(remaining);
  useEffect(() => {
    if (!startRef.current) startRef.current = Date.now();
  }, []);
  // Time trained: the intervals done and what this one has run (the same after the app was closed and opened again).
  const elapsedNow = () => (currentRef.current - 1) * intervalSec + (intervalSec - remainingRef.current);

  // Marks set during the intervals (in the rest the minute leaves), by interval and exercise; what was
  // not marked counts as prescribed. The exercise's row in «Este intervalo» opens its editor.
  const [marks, setMarks] = useState<Record<string, MarkValues>>(resumed?.marks ?? {});
  const marksRef = useRef(marks);
  useEffect(() => {
    marksRef.current = marks;
  }, [marks]);
  const [marking, setMarking] = useState<{ interval: number; item: WorkoutItem } | null>(null);
  const markKey = (interval: number, it: WorkoutItem) => `${interval}:${it.id}`;
  const prescribed = (it: WorkoutItem) => valuesOf({ reps: it.reps, loadKg: loadKgOf(it), distanceMeters: it.distanceMeters, seconds: it.workSeconds }, units);
  // The session's results: one mark per exercise per interval done (`round` is the interval), as marked,
  // else as prescribed — or as corrected on the summary.
  const [edited, setEdited] = useState<SetResultInput[] | null>(null);
  const resultsList = (done: number): SetResultInput[] => {
    if (edited) return edited;
    const out: SetResultInput[] = [];
    for (let k = 1; k <= done; k += 1) {
      for (const it of slotOf(k) ?? []) {
        if (!it.exerciseId || !it.exercise) continue;
        const spec = specOf(it);
        const v = marks[markKey(k, it)] ?? prescribed(it);
        out.push({
          exerciseId: it.exerciseId,
          exerciseName: it.exercise.name,
          blockItemId: it.id,
          position: out.length,
          round: k,
          measure: spec.measure,
          reps: spec.measure === 'reps' ? v.reps : null,
          seconds: spec.measure === 'time' ? v.seconds : null,
          distanceMeters: spec.measure === 'distance' ? v.meters : null,
          loadKg: spec.withWeight && v.weight > 0 ? weightToKg(v.weight, units.weight) : null,
        });
      }
    }
    return out;
  };

  const finish = () => {
    const secs = elapsedNow();
    setElapsed(secs);
    // Done alone: nothing left to pick up (a part hands over to the next one).
    if (!onPartDone) clearInProgress();
    if (onPartDone) {
      onPartDone({
        format: 'emom',
        durationSeconds: secs,
        roundsCompleted: currentRef.current,
        totalVolume: null,
        results: resultsList(currentRef.current),
      });
      return;
    }
    setPhase(renderCooldown ? 'cooldown' : 'summary');
  };
  // --- Kept on the phone as it goes, in case the app closes; «Guardar lo que llevo» sends it as it stands:
  // the intervals done (marked, else as prescribed), not the one playing.
  const partial = () =>
    partialLog({ view: workout, programDayId: programDayId ?? null, startedAt: startRef.current, elapsed: elapsedNow(), format: 'emom', rounds: currentRef.current - 1, results: resultsList(currentRef.current - 1), previous: keep.partResults });
  const snapshot = (): EmomSnapshot => ({ kind: 'emom', current: currentRef.current, remaining: remainingRef.current, elapsed: elapsedNow(), marks: marksRef.current });
  const note = () => updateInProgress({ player: snapshot(), partial: partial() });
  useEffect(() => {
    beginInProgress({ ...keep.base, startedAt: startRef.current, updatedAt: Date.now(), partIndex: keep.partIndex, partResults: keep.partResults, player: snapshot(), partial: partial() });
    return () => releaseInProgress();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (phase === 'running') note();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, marks]);
  const leaveNow = () => (onFinish ? onFinish() : router.canGoBack() ? router.back() : router.replace(`/(app)/rutinas/${workout.id}`));
  const saveExit = () => {
    void saveLog(partial()).catch(() => undefined);
    clearInProgress();
    leaveNow();
  };
  const discard = () => {
    clearInProgress();
    leaveNow();
  };

  const finishRef = useRef(finish);
  const noteRef = useRef(note);
  useEffect(() => {
    finishRef.current = finish;
    noteRef.current = note;
  });

  // Interval countdown: reset + advance at zero, finish after the last interval.
  useEffect(() => {
    if (phase !== 'running') return;
    const id = setInterval(() => {
      const next = remainingRef.current - 1;
      if (next > 0) {
        remainingRef.current = next;
        setRemaining(next);
        if (next % 10 === 0) noteRef.current();
        return;
      }
      if (currentRef.current >= totalIntervals) {
        remainingRef.current = 0;
        setRemaining(0);
        clearInterval(id);
        finishRef.current();
        return;
      }
      currentRef.current += 1;
      remainingRef.current = intervalSec;
      setCurrent(currentRef.current);
      setRemaining(intervalSec);
    }, 1000);
    return () => clearInterval(id);
  }, [phase, intervalSec, totalIntervals]);

  // Saved as soon as the summary shows; «Listo» then leaves (after the level it opened, when it did).
  const { state: saveState, retry, update } = useSessionSave(phase === 'summary', () => {
    const results = resultsList(currentRef.current);
    return {
      workoutId: workout.id,
      programDayId: programDayId ?? null,
      workoutName: workout.name,
      ...blockFields(workout),
      mode: 'guided',
      format: 'emom',
      startedAt: startRef.current ? new Date(startRef.current).toISOString() : null,
      completedAt: new Date().toISOString(),
      durationSeconds: elapsed,
      roundsCompleted: currentRef.current,
      totalVolume: results.reduce((s, r) => s + (r.reps ?? 0), 0) || null,
      results,
    };
  });

  // ---- Cooldown (before results) -------------------------------------------
  if (phase === 'cooldown' && renderCooldown) {
    return <>{renderCooldown(() => setPhase('summary'))}</>;
  }

  // ---- Summary -------------------------------------------------------------
  if (phase === 'summary') {
    return (
      <SummaryScreen
        title="EMOM completado"
        name={workout.name}
        stats={[
          { k: 'Intervalos', v: `${current} / ${totalIntervals}` },
          { k: 'Tiempo', v: mmss(elapsed) },
        ]}
        parts={[{ title: partTitle(workout), amrap: null, results: resultsList(current), ...emomHeading(workout, units) }]}
        onParts={([next]) => {
          setEdited(next!);
          update(next!);
        }}
        save={saveState}
        onRetry={retry}
        onDone={leaveNow}
        next={next}
      />
    );
  }

  // ---- Running -------------------------------------------------------------
  return (
    <View className="flex-1 bg-bg" style={{ paddingTop: insets.top + 8 }}>
      <View className="flex-row items-center px-5">
        <Pressable onPress={() => setQuit(true)} hitSlop={12} className="h-10 w-10 items-center justify-center">
          <CloseIcon color={colors.ink3} />
        </Pressable>
        <Text numberOfLines={1} className="flex-1 text-center font-semibold text-[14px] text-ink">
          {workout.name} · EMOM{partCount && partCount > 1 ? ` · parte ${partIndex}/${partCount}` : ''}
        </Text>
        <View className="h-10 w-10" />
      </View>

      <View className="items-center pb-2 pt-2">
        <Text className="font-mono-medium text-[10px] uppercase tracking-widest text-ink-3">
          Intervalo {current} de {totalIntervals}
        </Text>
        <Text className="font-mono text-[72px] leading-none text-accent">{mmss(remaining)}</Text>
        <Text className="mt-1 font-mono text-[11px] text-ink-4">de {mmss(intervalSec)}</Text>
      </View>

      <View className="flex-row gap-1.5 px-5 pb-3">
        {Array.from({ length: Math.min(totalIntervals, 20) }).map((_, i) => (
          <View
            key={i}
            className={`h-1 flex-1 rounded-full ${i < current ? 'bg-accent' : 'bg-line'}`}
          />
        ))}
      </View>

      {rotation.length > 0 ? (
        <View className="mx-5 mb-3 rounded-2xl bg-surface p-4">
          <Text className="font-mono-medium text-[10px] uppercase tracking-widest text-ink-3">
            Este intervalo
          </Text>
          {/* Each exercise: tap it to mark what was done this interval (in the rest the minute leaves). */}
          {(slotOf(current) ?? []).map((it) => {
            const mark = marks[markKey(current, it)];
            return (
              <Pressable
                key={it.id}
                onPress={() => it.exercise && setMarking({ interval: current, item: it })}
                accessibilityRole="button"
                accessibilityLabel={`Marcar ${it.exercise?.name ?? ''}`}
                className="mt-1 flex-row items-center gap-2 active:opacity-60"
              >
                <Text numberOfLines={1} className="min-w-0 flex-1 font-extrabold text-[22px] leading-tight text-ink">
                  {it.reps != null ? `${it.reps} ` : ''}
                  {it.exercise?.name}
                </Text>
                {mark ? (
                  <Text className="font-mono-semibold text-[13px] text-accent">{markText(specOf(it), mark, units)}</Text>
                ) : (
                  <Text className="font-sans text-[13px] text-ink-3">Marcar</Text>
                )}
                <ChevronRightIcon size={14} color={colors.ink4} />
              </Pressable>
            );
          })}
          {current < totalIntervals && rotation.length > 1 ? (
            <Text className="mt-1.5 font-mono text-[11px] text-ink-3">Siguiente: {slotText(slotOf(current + 1))}</Text>
          ) : null}
        </View>
      ) : null}

      <Text className="px-5 pb-1 font-mono-medium text-[10px] uppercase tracking-widest text-ink-3">
        Rotación
      </Text>
      <ScrollView contentContainerClassName="gap-3 px-5 pb-4">
        <CircuitView workout={workout} />
      </ScrollView>

      <View className="px-5" style={{ paddingBottom: insets.bottom + 12 }}>
        <Pressable
          onPress={finish}
          className="h-12 items-center justify-center rounded-xl bg-surface-2"
        >
          <Text className="font-bold text-[15px] text-ink">Terminar</Text>
        </Pressable>
      </View>

      {marking ? (
        <BottomSheet onClose={() => setMarking(null)} panelClassName="rounded-t-3xl bg-surface px-5 pt-3">
          {(close) => (
            <View>
              <Text numberOfLines={1} className="pt-1 text-center font-bold text-[17px] text-ink">
                {marking.item.exercise?.name} · Intervalo {marking.interval}
              </Text>
              <MarkEditor
                spec={specOf(marking.item)}
                initial={marks[markKey(marking.interval, marking.item)] ?? prescribed(marking.item)}
                footer={(get) => (
                  <Button
                    label="Guardar"
                    variant="primary"
                    className="min-w-[140px]"
                    onPress={() =>
                      close(() => {
                        setMarks((m) => ({ ...m, [markKey(marking.interval, marking.item)]: get() }));
                        setMarking(null);
                      })
                    }
                  />
                )}
              />
            </View>
          )}
        </BottomSheet>
      ) : null}
      {quit ? <QuitQuestion canSave={current > 1 || Object.keys(marks).length > 0 || keep.partResults.length > 0} onStay={() => setQuit(false)} onSave={saveExit} onDiscard={discard} /> : null}
    </View>
  );
}
