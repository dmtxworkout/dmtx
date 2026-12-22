import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SetResultInput } from '@dmtx/schemas';
import { useSessionSave } from '../lib/session-save';
import { saveLog } from '../lib/pending-logs';
import { beginInProgress, clearInProgress, releaseInProgress, updateInProgress, type AmrapSnapshot } from '../lib/in-progress';
import { partialLog } from '../lib/partial-session';
import { QuitQuestion } from './step-player';
import { SummaryScreen } from './player';
import { amrapItems, amrapResults, amrapTotal, amrapWeights, roundReps, splitTotal } from './amrap-score';
import { entriesOfParts, resultsOfParts, useResultsEditor, type ResultsPart } from './results-editor';
import type { MarkValues } from './marks-sheet';
import { partTitle } from '../lib/parts';
import { blockFields } from '../lib/blocks';
import { NumPad } from './num-pad';
import { mmss } from '../lib/format';
import { useUnits } from '../lib/units-context';
import { formatDistance, formatWeight, weightToKg } from '../lib/units';
import type { DistanceUnit } from '../lib/units';
import type { PlayView, WorkoutItem } from '../lib/types';
import type { Keep, PartResult } from '../app/(app)/entrenar/[id]';
import { ChevronRightIcon, CloseIcon } from './icons';
import { ExerciseSheet } from './exercise-sheet';
import { useColors } from '../theme';

const loadKgOf = (it: WorkoutItem): number | null => {
  const l = it.loadPrescription;
  return l?.type === 'absolute' ? weightToKg(l.value, l.unit) : null;
};

function targetText(it: WorkoutItem, du: DistanceUnit): string {
  const mt = it.measure;
  if (mt === 'time' && it.workSeconds != null)
    return mmss(it.workSeconds);
  if (mt === 'distance' && it.distanceMeters != null) return formatDistance(it.distanceMeters, du);
  if (it.reps != null) return `${it.reps}`;
  return '—';
}

/**
 * AMRAP player: a global countdown, a big round counter you tap to advance, the
 * circuit shown for reference. The score is the total of reps, typed on the
 * summary when the last round was left half-way (see amrap-score.tsx).
 */
export function AmrapPlayer({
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

  // Blocks with their round count (a block is "these exercises, N rounds").
  const blocksView = useMemo(
    () =>
      workout.blocks
        .map((b) => ({
          name: b.label,
          kind: b.kind,
          rounds: b.rounds && b.rounds > 0 ? b.rounds : 1,
          items: b.items.filter((it) => it.kind === 'rest' || it.exercise),
        }))
        .filter((bv) => bv.items.length > 0),
    [workout],
  );
  // The round as written, for the score: the total of reps makes rounds and leftovers.
  const items = useMemo(() => amrapItems(workout), [workout]);
  const per = roundReps(items);
  const cap =
    (workout.formatConfig as { totalSeconds?: number } | null)?.totalSeconds ??
    workout.estimatedDurationSeconds ??
    600;

  const resumed = keep.resume?.kind === 'amrap' ? keep.resume : null;
  const [remaining, setRemaining] = useState(resumed?.remaining ?? cap);
  const remainingRef = useRef(remaining);
  const [rounds, setRounds] = useState(resumed?.rounds ?? 0);
  const roundsRef = useRef(rounds);
  useEffect(() => {
    roundsRef.current = rounds;
  }, [rounds]);
  // «¿Salir de la sesión?» open.
  const [quit, setQuit] = useState(false);
  // `score`: a part of a longer session sets its total before the next part; alone, the summary holds it.
  const [phase, setPhase] = useState<'running' | 'score' | 'cooldown' | 'summary'>('running');
  // The score: the reps in all (the rounds counted, until typed) and the weights used, by exercise.
  const [total, setTotal] = useState<number | null>(null);
  const [weights, setWeights] = useState<Record<string, number>>({});
  const totalReps = total ?? rounds * per;
  const roundsDone = splitTotal(items, totalReps).rounds;
  // The round count's keypad.
  const [pad, setPad] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  // An exercise up close (the clock keeps running: it is an AMRAP).
  const [detail, setDetail] = useState<WorkoutItem | null>(null);
  const startRef = useRef(keep.base.startedAt);
  useEffect(() => {
    if (!startRef.current) startRef.current = Date.now();
  }, []);
  // Time trained: what the clock has run (the same after the app was closed and opened again).
  const elapsedNow = () => cap - remainingRef.current;

  const stop = () => {
    setElapsed(elapsedNow());
    // Done alone: nothing left to pick up (a part hands over to the next one).
    if (!onPartDone) clearInProgress();
    setPhase(onPartDone ? 'score' : renderCooldown ? 'cooldown' : 'summary');
  };

  // --- Kept on the phone as it goes, in case the app closes; «Guardar lo que llevo» sends it as it stands.
  const partial = () =>
    partialLog({ view: workout, programDayId: programDayId ?? null, startedAt: startRef.current, elapsed: elapsedNow(), format: 'amrap', rounds: roundsRef.current, results: amrapResults(items, roundsRef.current * per, {}), previous: keep.partResults });
  const snapshot = (): AmrapSnapshot => ({ kind: 'amrap', rounds: roundsRef.current, remaining: remainingRef.current, elapsed: elapsedNow() });
  useEffect(() => {
    beginInProgress({ ...keep.base, startedAt: startRef.current, updatedAt: Date.now(), partIndex: keep.partIndex, partResults: keep.partResults, player: snapshot(), partial: partial() });
    return () => releaseInProgress();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const note = () => updateInProgress({ player: snapshot(), partial: partial() });
  useEffect(() => {
    if (phase === 'running') note();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rounds]);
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
  const stopRef = useRef(stop);
  const noteRef = useRef(note);
  useEffect(() => {
    stopRef.current = stop;
    noteRef.current = note;
  });

  // Global cap countdown.
  useEffect(() => {
    if (phase !== 'running') return;
    const t = setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          clearInterval(t);
          remainingRef.current = 0;
          stopRef.current();
          return 0;
        }
        remainingRef.current = r - 1;
        if ((r - 1) % 10 === 0) noteRef.current();
        return r - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [phase]);

  // The results: one total per exercise, from the total of reps and the round as written.
  const resultsList = (): SetResultInput[] => amrapResults(items, totalReps, weights);
  const reportPart = () =>
    onPartDone?.({
      format: 'amrap',
      durationSeconds: elapsed,
      roundsCompleted: roundsDone,
      totalVolume: totalReps,
      results: resultsList(),
    });
  // Saved as soon as the summary shows; «Listo» then leaves (after the level it opened, when it did).
  const { state: saveState, retry, update } = useSessionSave(phase === 'summary', () => ({
    workoutId: workout.id,
    programDayId: programDayId ?? null,
    workoutName: workout.name,
    ...blockFields(workout),
    mode: 'guided',
    format: 'amrap',
    startedAt: startRef.current ? new Date(startRef.current).toISOString() : null,
    completedAt: new Date().toISOString(),
    durationSeconds: elapsed,
    roundsCompleted: roundsDone,
    totalVolume: totalReps,
    results: resultsList(),
  }));
  // The score as the results list shows it (the total, what it makes in rounds, the weights used): a
  // correction, on the part's screen or the summary, goes to the saved session too.
  const parts: ResultsPart[] = [{ title: partTitle(workout), amrap: items, results: resultsList() }];
  const onParts = ([next]: SetResultInput[][]) => {
    setTotal(amrapTotal(items, next!));
    setWeights(amrapWeights(items, next!));
    update(next!);
  };
  // The score's list on the part's screen (the summary has its own).
  const scoreEntries = entriesOfParts(parts, units);
  const [scoreValues, setScoreValues] = useState<Record<string, MarkValues>>({});
  const scoreEditor = useResultsEditor({
    entries: scoreEntries,
    values: scoreValues,
    stored: true,
    title: 'Tu resultado',
    onChange: (next) => {
      setScoreValues({});
      onParts(resultsOfParts(parts, scoreEntries, next, units));
    },
  });

  // ---- Running -------------------------------------------------------------
  if (phase === 'running') {
    const last = workout.lastLog?.roundsCompleted;
    return (
      <View className="flex-1 bg-bg" style={{ paddingTop: insets.top + 8 }}>
        <View className="flex-row items-center px-5">
          <Pressable onPress={() => setQuit(true)} hitSlop={12} className="h-10 w-10 items-center justify-center">
            <CloseIcon color={colors.ink3} />
          </Pressable>
          <Text numberOfLines={1} className="flex-1 text-center font-semibold text-[14px] text-ink">
            {workout.name} · AMRAP{partCount && partCount > 1 ? ` · parte ${partIndex}/${partCount}` : ''}
          </Text>
          <View className="h-10 w-10" />
        </View>

        <View className="items-center pb-2 pt-1">
          <Text className="font-mono-medium text-[10px] uppercase tracking-widest text-ink-3">Restante</Text>
          <Text className="font-mono text-[68px] leading-none text-accent">{mmss(remaining)}</Text>
          {last != null ? (
            <Text className="mt-1 font-mono text-[11px] text-ink-4">Última vez: {last} rondas</Text>
          ) : null}
        </View>

        <View className="flex-row items-center justify-center gap-4 pb-3">
          <Pressable
            onPress={() => setRounds((r) => Math.max(0, r - 1))}
            className="h-12 w-12 items-center justify-center rounded-full bg-surface-2"
          >
            <Text className="text-[20px] text-ink">−</Text>
          </Pressable>
          <Pressable onPress={() => setPad(true)} className="items-center">
            <Text className="font-extrabold text-[52px] leading-none text-ink">{rounds}</Text>
            <Text className="font-mono-medium text-[10px] uppercase tracking-widest text-ink-3">Rondas</Text>
          </Pressable>
          <View className="h-12 w-12" />
        </View>

        <Pressable
          onPress={() => setRounds((r) => r + 1)}
          className="mx-5 mb-3 h-16 items-center justify-center rounded-2xl bg-accent active:opacity-80"
        >
          <Text className="font-bold text-[18px] text-white">+ Ronda completada</Text>
        </Pressable>

        <Text className="px-5 pb-1 font-mono-medium text-[10px] uppercase tracking-widest text-ink-3">
          El circuito
        </Text>
        <ScrollView contentContainerClassName="gap-3 px-5 pb-4">
          {blocksView.map((bv, i) => {
            const label = [bv.name, bv.rounds > 1 ? `× ${bv.rounds} rondas` : '']
              .filter(Boolean)
              .join('  ·  ');
            return (
            <View key={i} className="gap-0.5">
              {label ? (
                <Text className="pb-0.5 font-mono-semibold text-[11px] uppercase tracking-wider text-accent">
                  {label}
                </Text>
              ) : null}
              {bv.items.map((it) =>
                it.kind === 'rest' ? (
                  <View key={it.id} className="flex-row items-center gap-3 border-b border-line-2 py-2">
                    <Text className="w-14 font-mono-semibold text-[15px] text-ink-4">
                      {it.workSeconds != null
                        ? mmss(it.workSeconds)
                        : '—'}
                    </Text>
                    <Text numberOfLines={1} className="min-w-0 flex-1 font-semibold text-[15px] text-ink-3">
                      Descanso
                    </Text>
                  </View>
                ) : (
                  <Pressable key={it.id} onPress={() => setDetail(it)} className="flex-row items-center gap-3 border-b border-line-2 py-2 active:opacity-60">
                    <Text className="w-14 font-mono-semibold text-[15px] text-accent">
                      {targetText(it, units.distance)}
                    </Text>
                    <Text numberOfLines={1} className="min-w-0 flex-1 font-semibold text-[15px] text-ink">
                      {it.exercise?.name}
                    </Text>
                    {loadKgOf(it) != null ? (
                      <Text className="font-mono text-[12px] text-ink-3">
                        {formatWeight(loadKgOf(it), units.weight)}
                      </Text>
                    ) : null}
                    <ChevronRightIcon size={16} color={colors.ink4} />
                  </Pressable>
                ),
              )}
            </View>
            );
          })}
        </ScrollView>

        <View className="px-5" style={{ paddingBottom: insets.bottom + 12 }}>
          <Pressable
            onPress={stop}
            className="h-12 items-center justify-center rounded-xl bg-surface-2"
          >
            <Text className="font-bold text-[15px] text-ink">Terminar</Text>
          </Pressable>
        </View>

        {detail?.exercise ? (
          <ExerciseSheet
            exercise={detail.exercise}
            lines={[targetText(detail, units.distance) + (detail.measure !== 'time' && detail.measure !== 'distance' && detail.reps != null ? ' reps' : ''), loadKgOf(detail) != null ? formatWeight(loadKgOf(detail), units.weight) : ''].filter(Boolean)}
            notes={detail.notes}
            onClose={() => setDetail(null)}
          />
        ) : null}
        {pad ? (
          <NumPad
            initial={rounds}
            unit="rondas"
            label="Rondas"
            onClose={() => setPad(false)}
            onSubmit={(v) => setRounds(Math.max(0, Math.round(v)))}
          />
        ) : null}
        {quit ? <QuitQuestion canSave={rounds > 0 || keep.partResults.length > 0} onStay={() => setQuit(false)} onSave={saveExit} onDiscard={discard} /> : null}
      </View>
    );
  }

  // ---- The score, before the next part -------------------------------------
  if (phase === 'score') {
    return (
      <View className="flex-1 bg-bg" style={{ paddingTop: insets.top + 16 }}>
        <ScrollView contentContainerClassName="px-5 pb-6" showsVerticalScrollIndicator={false}>
          <Text className="pb-5 font-sans text-[14px] leading-6 text-ink-3">
            Las reps que hiciste en total, con la ronda que dejaste a medias. Lo puedes corregir al final.
          </Text>
          {scoreEditor.list}
        </ScrollView>
        <View className="px-5 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
          {scoreEditor.bar ?? (
            <Pressable onPress={reportPart} className="h-12 items-center justify-center rounded-xl bg-accent active:opacity-80">
              <Text className="font-bold text-[15px] text-white">Siguiente parte</Text>
            </Pressable>
          )}
        </View>
        {scoreEditor.overlays}
      </View>
    );
  }

  // ---- Cooldown (before results) -------------------------------------------
  if (phase === 'cooldown' && renderCooldown) {
    return <>{renderCooldown(() => setPhase('summary'))}</>;
  }

  // ---- Summary -------------------------------------------------------------
  // The rounds and the time, then the score card: the total to correct, the weights used.
  return (
    <SummaryScreen
      title="AMRAP completado"
      name={workout.name}
      stats={[
        { k: 'Rondas', v: String(roundsDone) },
        { k: 'Tiempo', v: mmss(elapsed) },
        { k: 'Reps', v: String(totalReps) },
      ]}
      parts={parts}
      onParts={onParts}
      save={saveState}
      onRetry={retry}
      onDone={leaveNow}
      next={next}
    />
  );
}
