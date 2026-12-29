import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View, useWindowDimensions } from 'react-native';
import { QuitQuestion } from './quit-question';
import { BottomSheet, type BottomSheetHandle } from './bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { Button, Rail, Thumb } from './ui';
import { MarksSheet, type MarkValues } from './marks-sheet';
import { ExerciseSheet } from './exercise-sheet';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  FrameIcon,
  GearIcon,
  ListIcon,
  PauseIcon,
  PlayIcon,
} from './icons';
import { useColors } from '../theme';
import { mmss, tempoCompact } from '../lib/format';
import {
  PREP_SECONDS,
  setPlayerSetting,
  usePlayerSettings,
  type PlayerSettings,
} from '../lib/player-settings';
import { useUnits } from '../lib/units-context';
import { formatWeight, weightPrefill, weightToKg, type Units } from '../lib/units';
import type { ExerciseStep, RestStep, Session, Step } from '../lib/session';

/** What the member did on an exercise, reported when they move on from it. */
export interface StepResult {
  reps?: number;
  loadKg?: number;
  seconds?: number;
  distanceMeters?: number;
}

const COUNTDOWN = 3;
/** To turn round between the two sides of an exercise on the clock. */
const SIDE_CHANGE_SECONDS = 3;

interface Asking {
  step: ExerciseStep;
  round: number;
  background: boolean;
  at: number;
  queue: ExerciseStep[];
}

/** One pass of one exercise, as it went (the list shows them under each exercise). */
export interface DoneEntry {
  itemId: string;
  round: number;
  /** The set, for an exercise done in sets («3 × 5»). */
  set: number | null;
  result: StepResult | null;
}

/** Where the player stands, reported as it goes so a session can be picked up where it was. */
export interface StepsState {
  index: number;
  round: number;
  elapsed: number;
  done: DoneEntry[];
  entered: Record<string, Partial<MarkValues>>;
  /** What is left of an EMOM's interval; null in any other session. */
  left: number | null;
}

/** Whether anything was done yet (a step passed, a mark entered): then leaving may keep it. */
export const hasProgress = (st: Pick<StepsState, 'done' | 'round'>) => st.done.length > 0 || st.round > 1;

function setMuted(player: VideoPlayer, muted: boolean) {
  player.muted = muted;
}

/** One pass as done: «5 reps @60 kg», «5 reps», «0:45», «400 m»; «–» when moved on without a mark. */
function passText(s: ExerciseStep, r: StepResult | null, units: Units): string {
  if (!r) return '–';
  if (s.scoreMeasure === 'time') return r.seconds != null ? mmss(r.seconds) : '–';
  if (s.scoreMeasure === 'distance') return r.distanceMeters != null ? `${Math.round(r.distanceMeters)} m` : '–';
  if (r.reps == null) return '–';
  return r.loadKg ? `${r.reps} reps @${formatWeight(r.loadKg, units.weight)}` : `${r.reps} reps`;
}

/**
 * The passes of an exercise in one or two lines: «5 reps @60 kg» when they were
 * all the same; «5 reps @20-40-60 kg» when only the weight changed; «5-4-3 reps»
 * and «60-50-40 kg» when both did (times and distances: «0:30-0:45», «400-800 m»).
 */
function marksSummary(s: ExerciseStep, results: (StepResult | null)[], units: Units): string[] {
  const same = <T,>(xs: T[]) => xs.every((x) => x === xs[0]);
  if (s.scoreMeasure === 'time') {
    const xs = results.map((r) => (r?.seconds != null ? mmss(r.seconds) : '–'));
    return [same(xs) ? xs[0]! : xs.join('-')];
  }
  if (s.scoreMeasure === 'distance') {
    const xs = results.map((r) => (r?.distanceMeters != null ? String(Math.round(r.distanceMeters)) : '–'));
    return [`${same(xs) ? xs[0]! : xs.join('-')} m`];
  }
  const reps = results.map((r) => (r?.reps != null ? String(r.reps) : '–'));
  const loads = results.map((r) => (r?.loadKg ? formatWeight(r.loadKg, units.weight).replace(/ \w+$/, '') : null));
  const anyLoad = loads.some((l) => l != null);
  const loadText = anyLoad ? `${same(loads) ? loads[0] : loads.map((l) => l ?? '–').join('-')} ${units.weight}` : null;
  if (same(reps)) return [`${reps[0]} reps${loadText ? ` @${loadText}` : ''}`];
  return loadText ? [`${reps.join('-')} reps`, loadText] : [`${reps.join('-')} reps`];
}

/** Something was marked (a Tabata's reps start at 0 until they are entered). */
const hasMark = (r: StepResult | null) => !!(r?.reps || r?.seconds || r?.distanceMeters);

/** An exercise done as written, when nothing says otherwise. */
const prescribed = (s: ExerciseStep): StepResult =>
  s.scoreMeasure === 'time' ? { seconds: s.targetSeconds ?? 0 } : s.scoreMeasure === 'distance' ? { distanceMeters: Math.round(s.targetDistance ?? 0) } : { reps: s.targetReps ?? 0 };

const distanceText = (s: ExerciseStep) => (s.targetDistance != null ? `${Math.round(s.targetDistance)} m` : '—');

/** «0:45», «0:30 cada lado», «12 reps/lado», «400 m». */
function targetText(s: ExerciseStep): string {
  const side = s.perSide ? ' cada lado' : '';
  if (s.measure === 'time') return `${mmss(s.targetSeconds ?? 0)}${side}`;
  if (s.measure === 'distance') return `${distanceText(s)}${side}`;
  return s.targetReps != null ? `${s.targetReps} reps${s.perSide ? '/lado' : ''}` : 'Reps libres';
}

/**
 * The guided player: the exercise's demo as large as it fits, and under it
 * where you are («Calentamiento · Ronda 1/2»), the exercise (tap it for the
 * detail) and its count. At the top: pause, the session's time and the
 * settings; at the bottom: back, the rutina's list and next. It opens with
 * 3-2-1. Opening the settings or an exercise's detail pauses the clock.
 *
 * An EMOM plays the same way on its interval's clock: the exercises of the
 * interval one after the other, then what is left of it as the rest, and the
 * next interval starts by itself, whatever was being done. A Tabata has its own
 * work and rest per interval, and moves on by itself too.
 *
 * An exercise on the clock «cada lado» runs its time twice, with a few seconds
 * in between to change sides (not in an EMOM or a Tabata: the interval rules).
 *
 * Marks: moving on from an exercise that counts opens a drawer asking what was
 * done (`MarksSheet`); what was entered for an exercise comes back prefilled
 * the next time it appears (reps: the higher of what was entered and the target).
 */
export function StepPlayer({
  session,
  section,
  track,
  mustLog = false,
  initial,
  onProgress,
  onStepDone,
  onFinish,
  onExit,
}: {
  session: Session;
  /** Where in the rutina this is: «Calentamiento», «Rutina», «Circuito»… */
  section: string;
  /** The marks count (the main work): ask for them when the settings say so, and report them. */
  track: boolean;
  /** The marks are always asked (a skill level: its goals are read from them); the setting is locked on. */
  mustLog?: boolean;
  /** Picking a session up where it was left: the player opens there. */
  initial?: StepsState | null;
  /** Where the player stands, each time it moves (and every few seconds of the clock). */
  onProgress?: (state: StepsState) => void;
  onStepDone?: (step: ExerciseStep, result: StepResult, round: number) => void;
  onFinish: (elapsedSeconds: number, rounds: number) => void;
  /** Leaving before the end. */
  onExit: () => void;
}) {
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const settings = usePlayerSettings();
  const { units } = useUnits();
  const steps = session.steps;
  const [index, setIndex] = useState(() => Math.min(initial?.index ?? 0, Math.max(0, steps.length - 1)));
  // An AMRAP goes round the circuit again until its time is up.
  const [round, setRound] = useState(initial?.round ?? 1);
  const [count, setCount] = useState(COUNTDOWN);
  const [paused, setPaused] = useState(false);
  // Paused from the top bar: the same drawer as the video player (resume, mark done, leave).
  const [pauseMenu, setPauseMenu] = useState<null | 'paused' | 'quit'>(null);
  const [sheet, setSheet] = useState<null | 'settings' | 'detail' | 'quit'>(null);
  const [listOpen, setListOpen] = useState(false);
  const [listY, setListY] = useState(0);
  const [elapsed, setElapsed] = useState(initial?.elapsed ?? 0);
  const elapsedRef = useRef(elapsed);
  // An EMOM's clock: what is left of the interval.
  const interval = session.intervalSeconds ?? null;
  const [left, setLeft] = useState<number | null>(interval ? (initial?.left ?? interval) : null);
  const leftRef = useRef(left);
  const [cap, setCap] = useState(session.capSeconds == null ? null : Math.max(0, session.capSeconds - (initial?.elapsed ?? 0)));
  // The exercise being asked about (the drawer), and what was entered per exercise this session. When
  // its clock ended the exercise, the session goes on behind the drawer (`background`: the rest counts
  // down, and the drawer closes on its own, as a skip, once the step after that one starts). An EMOM asks
  // in its rest for each exercise of the interval (`queue`: the ones still to ask), until the next one starts.
  const [asking, setAsking] = useState<Asking | null>(null);
  const askRef = useRef<BottomSheetHandle>(null);
  // What the stage's clock shows, for the drawer asking in the background.
  const [stageLeft, setStageLeft] = useState<number | null>(null);
  const [entered, setEntered] = useState<Record<string, Partial<MarkValues>>>(initial?.entered ?? {});
  const [done, setDone] = useState<DoneEntry[]>(initial?.done ?? []);
  const running = count === 0 && !paused && sheet === null && (asking === null || asking.background);
  // Where it stands, for whoever keeps the session: on every move, and every ten seconds of the clock.
  const progressRef = useRef(onProgress);
  useEffect(() => {
    progressRef.current = onProgress;
  });
  useEffect(() => {
    if (count > 0) return;
    progressRef.current?.({ index, round, elapsed, done, entered, left });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, round, done, entered, count]);
  useEffect(() => {
    if (count > 0 || elapsed % 10 !== 0) return;
    progressRef.current?.({ index, round, elapsed, done, entered, left });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elapsed]);
  // Something was done and someone keeps it: leaving says it stays in progress.
  const kept = !!onProgress && track && hasProgress({ done, round });
  const leave = () => {
    onProgress?.({ index, round, elapsed, done, entered, left });
    onExit();
  };
  const step: Step | undefined = steps[index];
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  });
  const strength = session.format === 'strength';
  const asks = (s: ExerciseStep) => track && (settings.logMarks || mustLog || strength);
  const withWeight = (s: ExerciseStep) => strength || s.loadKg != null;

  // 3, 2, 1…
  useEffect(() => {
    if (count <= 0) return;
    const t = setTimeout(() => setCount(count - 1), 1000);
    return () => clearTimeout(t);
  }, [count]);

  // An EMOM or a Tabata ends with the interval it is on.
  const finish = () => onFinish(elapsedRef.current, session.intervals ? (step?.round ?? 1) : session.mode === 'amrap' ? Math.max(0, round - 1) : round);
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });

  // The pass a step is: the circuit's round (AMRAP), else the block's.
  const roundOf = (s: ExerciseStep) => (session.mode === 'amrap' ? round : (s.round ?? 1));
  // What a pass came to: reported up, and kept for the list (null: moved on without a mark).
  const record = (s: ExerciseStep, r: number, result: StepResult | null) => {
    if (result && track) onStepDone?.(s, result, r);
    const set = s.set ?? null;
    setDone((d) => [
      ...d.filter((x) => !(x.itemId === s.itemId && x.round === r && x.set === set)),
      { itemId: s.itemId, round: r, set, result },
    ]);
  };
  /** To another step; into another interval of an EMOM, with its whole time. */
  const go = (i: number) => {
    if (interval && steps[i]?.round !== step?.round) {
      leftRef.current = interval;
      setLeft(interval);
    }
    setIndex(i);
  };
  // The interval ran out: what was not reached of it is passed as written, and the next one starts.
  const intervalOver = () => {
    if (!step) return;
    for (const s of steps.slice(index)) {
      if (s.round !== step.round) break;
      if (s.type === 'exercise') record(s, roundOf(s), asks(s) ? null : prescribed(s));
    }
    const following = steps.findIndex((s) => s.round === (step.round ?? 1) + 1);
    if (following < 0) finish();
    else go(following);
  };
  const intervalOverRef = useRef(intervalOver);
  useEffect(() => {
    intervalOverRef.current = intervalOver;
  });

  // The session's clock, and its cap when it has one (it ends the session), or an EMOM's interval.
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      elapsedRef.current += 1;
      setElapsed(elapsedRef.current);
      if (leftRef.current != null) {
        leftRef.current = Math.max(0, leftRef.current - 1);
        setLeft(leftRef.current);
        if (leftRef.current === 0) intervalOverRef.current();
      }
      setCap((c) => {
        if (c == null) return c;
        if (c <= 1) {
          finishRef.current();
          return 0;
        }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [running]);

  const advance = (result: StepResult | null) => {
    if (step?.type === 'exercise') record(step, roundOf(step), result);
    if (index + 1 < steps.length) setIndex(index + 1);
    else if (session.mode === 'amrap' && (cap ?? 0) > 0) {
      setRound(round + 1);
      setIndex(0);
    } else finish();
  };
  // In an EMOM the clock never waits: the marks are asked in the rest, for every exercise of the interval
  // (over the end of the last one, which has no rest).
  const nextInInterval = (from: Step, result: StepResult | null) => {
    if (from.type === 'exercise') record(from, roundOf(from), asks(from) && from.scoreMeasure !== 'time' ? null : result);
    const following = steps[index + 1];
    const toAsk =
      from.type === 'exercise' && following?.type !== 'exercise' ? steps.filter((s): s is ExerciseStep => s.type === 'exercise' && s.round === from.round && asks(s)) : [];
    if (toAsk.length) setAsking({ step: toAsk[0]!, round: roundOf(toAsk[0]!), background: !!following, at: index, queue: toAsk.slice(1) });
    if (following) go(index + 1);
    else if (!toAsk.length) finish();
  };
  // The drawer was answered or skipped: the next one it has to ask, if any; else on with the session.
  const answered = (a: Asking, result: StepResult | null) => {
    setAsking(null);
    const [following, ...queue] = a.queue;
    // Asked with the step already left: its mark is kept, when there is one.
    if ((a.background || interval) && result) record(a.step, a.round, result);
    // Once the drawer is gone: another one opens.
    if (following) setTimeout(() => (!a.background || stepRef.current?.round === following.round) && setAsking({ ...a, step: following, round: roundOf(following), queue }), 60);
    else if (interval) !a.background && finishRef.current();
    else if (!a.background) advance(result);
  };
  // Moving on: an exercise that counts asks first (the drawer), the rest go straight on. When its clock
  // ended it (`auto`), or in a Tabata, the session does not wait: the drawer asks over the rest that follows. A hold the
  // clock ended counts as held the whole time meanwhile (the drawer's answer replaces it).
  const next = (result: StepResult | null, auto = false) => {
    if (interval && step) return nextInInterval(step, result);
    if (step?.type === 'exercise' && asks(step)) {
      // Nothing follows the last one: the drawer waits for its answer.
      const background = (auto || !!session.intervals) && (index + 1 < steps.length || session.mode === 'amrap');
      setAsking({ step, round: roundOf(step), background, at: index, queue: [] });
      if (background) advance(step.scoreMeasure === 'time' ? result : null);
    } else advance(result);
  };
  // The drawer asking in the background closes, as a skip, once the step after the exercise's own is left.
  useEffect(() => {
    const a = asking;
    if (!a?.background || (interval ? step?.round === a.step.round : index >= a.at && index <= a.at + 1)) return;
    askRef.current?.close(() => setAsking((cur) => (cur === a ? null : cur)));
  }, [index, asking, interval, step]);
  // What the drawer opens with: the last thing entered for this exercise in the session (another
  // round, or coming back to it); the first time, the prescription (reps, weight, metres or time).
  const prefill = (s: ExerciseStep): MarkValues => {
    const prev = entered[s.exerciseId];
    return {
      reps: prev?.reps ?? s.targetReps ?? s.last?.reps ?? 0,
      weight: prev?.weight ?? weightPrefill(s.loadKg ?? s.last?.loadKg ?? 0, units.weight),
      meters: prev?.meters ?? Math.round(s.targetDistance ?? s.last?.distanceMeters ?? 0),
      seconds: prev?.seconds ?? s.targetSeconds ?? s.last?.seconds ?? 0,
    };
  };
  const whereOf = (s: ExerciseStep) =>
    [
      session.intervals ? null : (s.blockTitle ?? section),
      session.intervals ? `Intervalo ${s.round} de ${s.rounds}` : session.mode === 'amrap' ? `Ronda ${round}` : s.round ? `Ronda ${s.round}/${s.rounds}` : null,
      // Sets read as rounds («Ronda 2/3»); only inside real rounds do they keep their own word.
      s.set ? `${s.round ? 'Serie' : 'Ronda'} ${s.set}/${s.totalSets}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
  const beforeOf = (s: ExerciseStep): string | null => {
    const l = s.last;
    if (!l) return null;
    if (s.scoreMeasure === 'distance') return l.distanceMeters != null ? `${Math.round(l.distanceMeters)} m` : null;
    if (l.reps == null) return null;
    return l.loadKg != null ? `${l.reps} × ${formatWeight(l.loadKg, units.weight)}` : `${l.reps} reps`;
  };
  const itemIds = [...new Set(steps.filter((s): s is ExerciseStep => s.type === 'exercise').map((s) => s.itemId))];
  const numberOf = (s: ExerciseStep) => itemIds.indexOf(s.itemId) + 1;
  // Back to the previous exercise (rests are passed over).
  let prevIndex = index - 1;
  while (prevIndex >= 0 && steps[prevIndex]?.type === 'rest') prevIndex -= 1;

  // Into an earlier interval of an EMOM: from its start.
  if (interval && prevIndex >= 0 && steps[prevIndex]!.round !== step?.round) prevIndex = steps.findIndex((s) => s.round === steps[prevIndex]!.round);

  if (!step) return null;
  const current = step.type === 'exercise' ? step : null;
  const progress = steps.length ? index / steps.length : 0;
  // What the drawer says is running meanwhile.
  const clock = interval ? left : stageLeft;

  return (
    <View className="flex-1 bg-bg">
      {/* Top: pause, the time, settings */}
      <View style={{ paddingTop: insets.top + 4 }} className="px-4">
        <View className="h-12 flex-row items-center">
          <Pressable
            onPress={() => {
              setPaused(!paused);
              setPauseMenu(paused ? null : 'paused');
            }}
            hitSlop={8}
            accessibilityLabel={paused ? 'Reanudar' : 'Pausa'}
            className="h-11 w-11 items-center justify-center"
          >
            {paused ? (
              <PlayIcon size={24} color={colors.accent} />
            ) : (
              <PauseIcon size={24} color={colors.accent} />
            )}
          </Pressable>
          <View className="flex-1 items-center">
            {cap != null ? (
              <Text className="font-mono-semibold text-[18px] text-accent">{mmss(cap)}</Text>
            ) : (
              <Text className="font-mono-semibold text-[18px] text-ink">{mmss(elapsed)}</Text>
            )}
          </View>
          <Pressable
            onPress={() => setSheet('settings')}
            hitSlop={8}
            accessibilityLabel="Ajustes de la sesión"
            className="h-11 w-11 items-center justify-center"
          >
            <GearIcon size={24} color={colors.accent} />
          </Pressable>
        </View>
        {session.intervals && session.intervals <= 30 ? (
          // One piece per interval.
          <View className="mx-1 mt-1 flex-row gap-1">
            {Array.from({ length: session.intervals }, (_, i) => (
              <View key={i} className={`h-1 flex-1 rounded-full ${i < (step.round ?? 1) ? 'bg-accent' : 'bg-surface-2'}`} />
            ))}
          </View>
        ) : (
          <View className="mx-1 mt-1 h-1 overflow-hidden rounded-full bg-surface-2">
            <View
              className="h-full rounded-full bg-accent"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </View>
        )}
      </View>

      <Stage
        key={`${step.key}:${round}`}
        step={step}
        session={session}
        index={index}
        section={section}
        amrapRound={session.mode === 'amrap' ? round : null}
        intervalLeft={left}
        done={done}
        settings={settings}
        running={running}
        // The «En pausa» veil only when nothing else says so (the pause drawer already does).
        paused={paused && count === 0 && pauseMenu === null}
        listOpen={listOpen}
        listY={listY}
        onListY={setListY}
        canGoBack={prevIndex >= 0}
        onResume={() => setPaused(false)}
        onBack={() => prevIndex >= 0 && go(prevIndex)}
        onNext={next}
        onRemaining={setStageLeft}
        // Tapping an exercise in the list goes to it, back or forward; the list stays open.
        onJump={go}
        onToggleList={() => setListOpen(!listOpen)}
        onDetail={() => current?.exercise && setSheet('detail')}
      />

      {count > 0 ? (
        <View className="absolute inset-0 items-center justify-center bg-black/80">
          <View className="h-40 w-40 items-center justify-center rounded-full border-2 border-white/30">
            <Text className="font-sans text-[72px] text-white">{count}</Text>
          </View>
          {current ? (
            <View className="mt-6 items-center gap-1">
              <Text className="font-mono text-[11px] uppercase tracking-widest text-ink-3">
                Empiezas con
              </Text>
              <Text className="font-semibold text-[16px] text-white">{current.name}</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {sheet === 'detail' && current?.exercise ? (
        <ExerciseSheet
          exercise={current.exercise}
          lines={(() => {
            // What was done so far in this session, one line per pass; before any, the prescription.
            const passes = done
              .filter((d) => d.itemId === current.itemId)
              .sort((a, b) => a.round - b.round || (a.set ?? 0) - (b.set ?? 0))
              .map((d) => passText(current, d.result, units));
            const load = current.loadKg != null ? `@${formatWeight(current.loadKg, units.weight)}` : current.loadLabel;
            const prescription = [targetText(current), load].filter(Boolean).join(' ');
            return [...(passes.length ? passes : [prescription]), current.tempo ? `Tempo ${tempoCompact(current.tempo)}` : ''].filter(Boolean);
          })()}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {asking ? (
        <MarksSheet
          ref={askRef}
          step={asking.step}
          where={whereOf(asking.step)}
          number={numberOf(asking.step)}
          initial={prefill(asking.step)}
          withWeight={withWeight(asking.step)}
          before={beforeOf(asking.step)}
          // In the background: what the session is doing meanwhile («Descanso 0:07 · luego Flexiones»).
          timer={
            asking.background && clock != null
              ? step.type === 'rest'
                ? { seconds: clock, label: 'Descanso', next: step.nextName }
                : { seconds: clock, label: 'En curso', next: step.type === 'exercise' ? step.name : null }
              : null
          }
          onSkip={() => {
            answered(asking, null);
          }}
          onDone={(v) => {
            const a = asking;
            setEntered((e) => ({ ...e, [a.step.exerciseId]: v }));
            const result: StepResult =
              a.step.scoreMeasure === 'time'
                ? { seconds: v.seconds }
                : a.step.scoreMeasure === 'distance'
                  ? { distanceMeters: v.meters }
                  : withWeight(a.step)
                    ? { reps: v.reps, loadKg: weightToKg(v.weight, units.weight) }
                    : { reps: v.reps };
            answered(a, result);
          }}
        />
      ) : null}

      {/* Paused: what next (as in the video player). */}
      <BottomSheet
        visible={pauseMenu !== null}
        onClose={() => {
          setPauseMenu(null);
          setPaused(false);
        }}
        backdropClassName="bg-black/40"
        overlay={pauseMenu === 'quit' ? <QuitQuestion kept={kept} onStay={() => setPauseMenu('paused')} onLeave={leave} /> : null}
      >
        <View className="gap-3">
          <Text className="pb-2 text-center font-subheading text-[18px] text-ink">Sesión en pausa</Text>
          <Button
            label="Reanudar"
            onPress={() => {
              setPauseMenu(null);
              setPaused(false);
            }}
          />
          <Button
            label="Marcar como completada"
            variant="surface"
            onPress={() => {
              setPauseMenu(null);
              finish();
            }}
          />
          <Button label="Salir" variant="surface" onPress={() => setPauseMenu('quit')} />
        </View>
      </BottomSheet>

      <SettingsSheet
        visible={sheet === 'settings' || sheet === 'quit'}
        quitting={sheet === 'quit'}
        settings={settings}
        track={track}
        mustLog={mustLog}
        kept={kept}
        onClose={() => setSheet(null)}
        onQuit={(how) => (how === 'leave' ? leave() : setSheet(how === 'ask' ? 'quit' : 'settings'))}
      />
    </View>
  );
}

/**
 * The demo, looping (or the exercise's picture when the video is off, missing,
 * or can't load: say the connection dropped and it isn't downloaded).
 */
function Demo({
  step,
  settings,
  running,
}: {
  step: ExerciseStep | null;
  settings: PlayerSettings;
  running: boolean;
}) {
  const wanted = settings.showVideo ? (step?.demoVideoUrl ?? null) : null;
  // The demo that failed to load, so the picture stands in for it.
  const [failed, setFailed] = useState<string | null>(null);
  const uri = wanted && wanted !== failed ? wanted : null;
  const player = useVideoPlayer(uri ? { uri, contentType: 'hls' } : null, (p) => {
    p.loop = true;
  });
  useEffect(() => {
    const sub = player.addListener('statusChange', ({ status }) => {
      if (status === 'error' && uri) setFailed(uri);
    });
    return () => sub.remove();
  }, [player, uri]);
  useEffect(() => {
    setMuted(player, settings.muteVideo);
  }, [player, settings.muteVideo]);
  useEffect(() => {
    if (running) player.play();
    else player.pause();
  }, [player, running, uri]);
  return uri ? (
    <VideoView player={player} style={{ flex: 1 }} contentFit="contain" nativeControls={false} />
  ) : (
    <Thumb
      uri={step?.thumbnailUrl ?? step?.exercise?.thumbnailUrl}
      className="h-full w-full"
      radius={0}
    />
  );
}

/** One step on screen: its demo, where it is, its count and the buttons. Remounted per step. */
function Stage({
  step,
  session,
  index,
  section,
  amrapRound,
  intervalLeft,
  done,
  settings,
  running,
  paused,
  listOpen,
  listY,
  onListY,
  canGoBack,
  onResume,
  onBack,
  onNext,
  onRemaining,
  onJump,
  onToggleList,
  onDetail,
}: {
  step: Step;
  session: Session;
  index: number;
  section: string;
  amrapRound: number | null;
  /** An EMOM: what is left of the interval, which is the clock of an exercise in reps and of the rest. */
  intervalLeft: number | null;
  done: DoneEntry[];
  settings: PlayerSettings;
  running: boolean;
  paused: boolean;
  listOpen: boolean;
  /** How far down the list is, kept from one step to the next. */
  listY: number;
  onListY: (y: number) => void;
  canGoBack: boolean;
  onResume: () => void;
  onBack: () => void;
  /** `auto`: the step's clock ran out (not a tap). */
  onNext: (result: StepResult | null, auto?: boolean) => void;
  /** What the clock shows (null when the step has none), for the drawer asking in the background. */
  onRemaining: (seconds: number | null) => void;
  onJump: (index: number) => void;
  onToggleList: () => void;
  onDetail: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { units } = useUnits();
  const ex = step.type === 'exercise' ? step : null;
  // During a rest the demo shows what comes next.
  const upcoming =
    ex ??
    (session.steps.slice(index + 1).find((s): s is ExerciseStep => s.type === 'exercise') || null);
  const emom = intervalLeft != null;
  const listRef = useRef<ScrollView>(null);
  const [listFrom] = useState(listY);
  const timed = (step.type === 'rest' && !emom) || ex?.measure === 'time';
  const total = step.type === 'rest' ? step.seconds : (ex?.targetSeconds ?? 30);
  const [prep, setPrep] = useState(ex?.measure === 'time' && settings.prepTime && !session.intervals ? PREP_SECONDS : 0);
  const [remaining, setRemaining] = useState(total);
  // Each side has the whole time: the first, a few seconds to turn round (`change`), then the second. `held`: how long the first was.
  const twoSides = !!ex?.perSide && ex.measure === 'time' && !session.intervals;
  const [side, setSide] = useState<1 | 2>(1);
  const [change, setChange] = useState(0);
  const [held, setHeld] = useState(total);
  const toSecondSide = (seconds: number) => {
    setPrep(0);
    setHeld(seconds || total);
    setSide(2);
    setRemaining(total);
    setChange(SIDE_CHANGE_SECONDS);
  };
  const toFirstSide = () => {
    setSide(1);
    setRemaining(total);
    setChange(0);
  };

  // What moving on reports when nothing is asked: the prescription as done.
  // (When the marks are asked, the player opens the drawer instead.)
  const result = (): StepResult | null => {
    if (!ex) return null;
    if (ex.scoreMeasure === 'time' && timed) {
      const seconds = Math.max(0, total - remaining) || total;
      // Prescribed per side: what both sides held.
      return { seconds: twoSides ? Math.min(held, seconds) : seconds };
    }
    return prescribed(ex);
  };
  const nextRef = useRef(() => onNext(result(), true));
  useEffect(() => {
    nextRef.current = () => onNext(result(), true);
  });

  // The count: the few seconds to get ready, then the time (twice when it is per side); at zero it moves on (when set to).
  const autoForward = settings.autoForward || !!session.intervals;
  const tick = () => {
    if (prep > 0) setPrep(prep - 1);
    else if (change > 0) setChange(change - 1);
    else if (twoSides && side === 1 && remaining <= 1) toSecondSide(total);
    else setRemaining(Math.max(0, remaining - 1));
  };
  const tickRef = useRef(tick);
  useEffect(() => {
    tickRef.current = tick;
  });
  useEffect(() => {
    if (!running || !timed) return;
    const t = setInterval(() => tickRef.current(), 1000);
    return () => clearInterval(t);
  }, [running, timed]);
  // The buttons go side by side too: on to the second one (or straight into it while changing), and back to the first.
  const onForward = () => {
    if (twoSides && side === 1) toSecondSide(total - remaining);
    else if (change > 0) setChange(0);
    else onNext(result());
  };
  const onBackward = () => (side === 2 ? toFirstSide() : onBack());
  const canGoBackward = canGoBack || side === 2;
  useEffect(() => {
    onRemaining(timed && prep === 0 ? remaining : null);
  }, [onRemaining, timed, prep, remaining]);
  const timeUp = timed && prep === 0 && change === 0 && remaining === 0;
  useEffect(() => {
    if (timeUp && running && autoForward) nextRef.current();
  }, [timeUp, running, autoForward]);

  // «Calentamiento · Ronda 1/2 · Serie 2/4»
  const where = [
    step.type === 'rest' ? 'Descanso' : session.intervals ? section : (ex?.blockTitle ?? section),
    session.intervals
      ? `Intervalo ${step.round} de ${session.intervals}`
      : amrapRound != null
      ? `Ronda ${amrapRound}`
      : ex?.round
        ? `Ronda ${ex.round}/${ex.rounds}`
        : null,
    ex?.set ? `${ex.round ? 'Serie' : 'Ronda'} ${ex.set}/${ex.totalSets}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const items = [
    ...new Set(
      session.steps.filter((s): s is ExerciseStep => s.type === 'exercise').map((s) => s.itemId),
    ),
  ];
  const number = (s: ExerciseStep) => items.indexOf(s.itemId) + 1;

  // The bottom shows the exercise: during a rest, the one coming (its rest counts down over the video).
  const resting = step.type === 'rest';
  const shown = resting ? upcoming : ex;
  const bigText =
    prep > 0
      ? String(prep)
      : !resting && timed
        ? mmss(remaining)
        : !shown
          ? '—'
          : shown.measure === 'time'
            ? mmss(shown.targetSeconds ?? 0)
            : shown.measure === 'distance'
              ? distanceText(shown)
              : shown.targetReps != null
                ? String(shown.targetReps)
                : '—';
  // The load goes with the reps on the same line: «5 reps @60 kg» (always visible, list open or not).
  const loadText = shown ? (shown.loadKg != null ? `@${formatWeight(shown.loadKg, units.weight)}` : shown.loadLabel || null) : null;
  const bigUnit =
    (resting || !timed) && shown?.measure === 'reps' && shown.targetReps != null
      ? [`reps${shown.perSide ? '/lado' : ''}`, loadText].filter(Boolean).join(' ')
      : null;
  const extra = shown
    ? [
        // An exercise with its own time: what the interval has left beside it.
        emom && ex && timed ? `Quedan ${mmss(intervalLeft)} del intervalo` : null,
        // Reps say it on their own line («10 reps/lado»), and a clock that runs once per side, which one it is on.
        shown.perSide && shown.measure !== 'reps' && !twoSides ? 'Cada lado' : null,
        shown.tempo ? `Tempo ${tempoCompact(shown.tempo)}` : null,
        // A load on a timed or distance exercise has no reps line to sit on.
        shown.measure !== 'reps' ? loadText : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  // With the list open, a tap anywhere outside it (the video, this block) closes it, as a drawer would.
  const closeList = listOpen ? onToggleList : undefined;
  const info = (
    <Pressable onPress={closeList} disabled={!listOpen} className="gap-1 px-5 pt-3">
      <Text className="font-sans text-[14px] text-ink-3">{where}</Text>
      {resting ? (
        upcoming ? (
          <Text numberOfLines={1} className="font-subheading text-[21px] leading-7 text-ink">
            Sigue: {upcoming.name}
          </Text>
        ) : null
      ) : (
        <Pressable
          onPress={onDetail}
          disabled={!ex?.exercise}
          className="flex-row items-center gap-2 self-start"
        >
          <Text numberOfLines={2} className="shrink font-subheading text-[21px] leading-7 text-ink">
            {ex!.name}
          </Text>
          {ex?.exercise ? <ChevronDownIcon size={20} color={colors.accent} /> : null}
        </Pressable>
      )}
      {prep > 0 ? (
        <Text className="pt-1 font-mono text-[11px] uppercase tracking-widest text-accent">
          Prepárate
        </Text>
      ) : null}
      {/* A count with its unit and load («5 reps @60 kg») reads as one line, one size; a bare number or a clock goes big. */}
      <View className="flex-row items-end justify-between gap-4">
        <Text
          className={`shrink font-heading leading-none tracking-tight ${bigUnit ? 'text-[26px]' : listOpen ? 'text-[34px]' : 'text-[52px]'} ${prep > 0 ? 'text-accent' : 'text-ink'}`}
        >
          {bigText}
          {bigUnit ? ` ${bigUnit}` : ''}
        </Text>
        {twoSides ? <Text className="pb-1 font-subheading text-[16px] text-ink-2">Lado {side} de 2</Text> : null}
        {/* An EMOM's exercise in reps: beside them, the interval's clock. */}
        {emom && ex && !timed ? (
          <Text className={`font-heading leading-none tracking-tight ${intervalLeft <= 5 ? 'text-accent' : 'text-ink'} ${listOpen ? 'text-[34px]' : 'text-[52px]'}`}>{mmss(intervalLeft)}</Text>
        ) : null}
      </View>
      {extra && !listOpen ? (
        <Text className="font-mono text-[12px] text-ink-3">{extra}</Text>
      ) : null}
    </Pressable>
  );

  const roundBtn = 'h-14 w-14 items-center justify-center rounded-full';
  const buttons = (
    <View
      className="flex-row items-center gap-3 px-5"
      style={{ paddingBottom: insets.bottom + 10 }}
    >
      {listOpen ? null : (
        <Pressable
          onPress={onBackward}
          disabled={!canGoBackward}
          accessibilityLabel="Anterior"
          className={`${roundBtn} border border-line bg-surface ${canGoBackward ? '' : 'opacity-40'}`}
        >
          <ArrowLeftIcon size={24} color={colors.ink2} />
        </Pressable>
      )}
      <View className="flex-1" />
      <Pressable
        onPress={onToggleList}
        accessibilityLabel={listOpen ? 'Volver al ejercicio' : 'Ver todos los ejercicios'}
        className={`${roundBtn} border border-line bg-surface`}
      >
        {listOpen ? (
          <FrameIcon size={22} color={colors.accent} />
        ) : (
          <ListIcon size={22} color={colors.accent} />
        )}
      </Pressable>
      <Pressable
        onPress={onForward}
        accessibilityLabel="Siguiente"
        className={`${roundBtn} bg-accent active:opacity-85`}
      >
        <ArrowRightIcon size={26} color={colors.onAccent} />
      </Pressable>
    </View>
  );

  return (
    <View className="flex-1">
      <View
        className="relative bg-black"
        style={listOpen ? { height: Math.round(height * 0.3) } : { flex: 1 }}
      >
        <Demo step={upcoming} settings={settings} running={running} />
        {resting || change > 0 ? (
          // The rest counts down over the video (which already shows what comes next), so it reads as a rest; so does changing sides.
          <View pointerEvents="none" className="absolute inset-0 items-center justify-center bg-black/40">
            <Text className="font-mono-semibold text-[12px] uppercase tracking-[0.2em] text-white/80">{resting ? 'Descanso' : 'Cambia de lado'}</Text>
            <Text className={`font-heading leading-none tracking-tight text-white ${listOpen ? 'text-[56px]' : 'text-[88px]'}`}>
              {resting ? mmss(emom ? intervalLeft : remaining) : change}
            </Text>
          </View>
        ) : null}
        {paused ? (
          <Pressable
            onPress={onResume}
            accessibilityLabel="Reanudar"
            className="absolute inset-0 items-center justify-center bg-black/45"
          >
            <View className="h-20 w-20 items-center justify-center rounded-full bg-white/90">
              <PlayIcon size={34} color={colors.bg} />
            </View>
            <Text className="mt-3 font-semibold text-[14px] text-white">En pausa</Text>
          </Pressable>
        ) : null}
        {listOpen && !paused ? (
          <Pressable onPress={closeList} accessibilityLabel="Volver al ejercicio" className="absolute inset-0" />
        ) : null}
      </View>

      {info}

      {listOpen ? (
        <>
          <View className="mt-3 h-px bg-line" />
          <ScrollView
            ref={listRef}
            className="flex-1"
            // Each step mounts its own: it opens where the last one was left.
            contentOffset={{ x: 0, y: listFrom }}
            onScrollEndDrag={(e) => onListY(e.nativeEvent.contentOffset.y)}
            onMomentumScrollEnd={(e) => onListY(e.nativeEvent.contentOffset.y)}
            contentContainerStyle={{ paddingBottom: insets.bottom + 90 }}
          >
            <ExerciseList
              session={session}
              current={step}
              index={index}
              number={number}
              done={done}
              onJump={onJump}
              onCurrentAt={(y) => {
                listRef.current?.scrollTo({ y, animated: listFrom > 0 });
                onListY(y);
              }}
            />
          </ScrollView>
          <View pointerEvents="box-none" className="absolute inset-x-0 bottom-0">
            {buttons}
          </View>
        </>
      ) : (
        <View className="pt-4">{buttons}</View>
      )}
    </View>
  );
}

/**
 * Every exercise of this part on a timeline, block by block: a dot and the
 * block's heading («3 rondas · Bloque 1»), then each exercise on the line with
 * its number, its target and, underneath, what each pass came to so far
 * («1. 10 reps», «2. –»). The one being done is marked; tapping one goes to it
 * (in the round being done). An EMOM or a Tabata lists its intervals one by one, each with
 * its work («Intervalo 1», Burpees; «Intervalo 2», Mountain climbers).
 */
function ExerciseList({
  session,
  current,
  index,
  number,
  done,
  onJump,
  onCurrentAt,
}: {
  session: Session;
  current: Step;
  index: number;
  number: (s: ExerciseStep) => number;
  done: DoneEntry[];
  onJump: (index: number) => void;
  /** Where the current interval (EMOM, Tabata) sits in the list, once known. */
  onCurrentAt: (y: number) => void;
}) {
  const { units } = useUnits();
  // Every step written in the rutina (exercises, and the rests on their own line); a rest between sets has no place of its own.
  const placed = session.steps
    .map((s, i) => ({ s, i }))
    .filter((x): x is { s: ExerciseStep | (RestStep & { itemId: string; blockIndex: number }); i: number } => x.s.itemId != null && x.s.blockIndex != null);
  const round = current.round;
  // The one being done; during a rest, the one coming.
  const coming = session.steps.slice(index).find((s) => s.type === 'exercise') as ExerciseStep | undefined;
  const currentItem = current.itemId ?? coming?.itemId;
  const isCurrent = (s: ExerciseStep | RestStep) => s.itemId === currentItem && (!session.intervals || s.round === coming?.round);
  // One row per item, in the order of the first pass. Every exercise block gets a heading («3 rondas · Bloque 1»,
  // or «3 series» for one exercise done in sets); a rest block (between groups) is a row with no heading.
  const blocks: { label: string | null; rounds: number; heading: boolean; items: typeof placed }[] = [];
  for (const x of placed) {
    let b = blocks.find((bl) => (session.intervals ? bl.items[0]?.s.round === x.s.round : bl.items[0]?.s.blockIndex === x.s.blockIndex));
    if (!b) {
      b =
        x.s.type === 'exercise'
          ? { label: x.s.blockLabel, rounds: x.s.rounds ?? 1, heading: true, items: [] }
          : { label: null, rounds: 1, heading: false, items: [] };
      blocks.push(b);
    }
    if (!b.items.some((it) => it.s.itemId === x.s.itemId)) b.items.push(x);
  }
  const headingText = (b: (typeof blocks)[number]) => {
    if (session.intervals) return `Intervalo ${b.items[0]!.s.round}`;
    if (b.rounds > 1) return `${b.rounds} rondas`;
    const exs = b.items.filter((it): it is { s: ExerciseStep; i: number } => it.s.type === 'exercise');
    const sets = exs.length === 1 ? (exs[0]!.s.totalSets ?? 1) : 1;
    // Sets read as rounds to the member («3 rondas»), the same word everywhere.
    return sets > 1 ? `${sets} rondas` : '1 ronda';
  };
  // «3 × 5 reps» for an exercise done in sets inside real rounds; when the sets stand as the block's
  // rounds (the heading already says «3 rondas»), just «5 reps».
  const listTarget = (s: ExerciseStep) => {
    const base = s.totalSets && s.totalSets > 1 && s.round ? `${s.totalSets} × ${targetText(s)}` : targetText(s);
    // With its load: «5 reps @60 kg» (or the prescription as written: «@80%», «RPE 8»).
    return s.loadKg != null ? `${base} @${formatWeight(s.loadKg, units.weight)}` : s.loadLabel ? `${base} · ${s.loadLabel}` : base;
  };
  // In the round being done when it has that step; else its first time.
  const target = (itemId: string) =>
    (placed.find((x) => x.s.itemId === itemId && x.s.round === round) ??
      placed.find((x) => x.s.itemId === itemId))!.i;
  const passes = (s: ExerciseStep) =>
    done.filter((d) => d.itemId === s.itemId && (!session.intervals || (d.round === s.round && hasMark(d.result)))).sort((a, b) => a.round - b.round || (a.set ?? 0) - (b.set ?? 0));

  return (
    <View className="px-5 pt-5">
      {blocks.map((b, bi) => (
        <View
          key={bi}
          className="pb-4"
          onLayout={session.intervals && b.items.some((it) => isCurrent(it.s)) ? (e) => onCurrentAt(Math.max(0, e.nativeEvent.layout.y - 14)) : undefined}
        >
          {b.heading ? (
            <View className="-mx-2 flex-row items-center gap-3 px-2">
              <Rail bottom>
                <View className="h-3.5 w-3.5 rounded-full bg-ink-2" />
              </Rail>
              <Text className="py-1 font-subheading text-[17px] text-ink">{headingText(b)}</Text>
              {b.label && !session.intervals ? <Text className="font-mono-semibold text-[11px] uppercase tracking-widest text-accent">{b.label}</Text> : null}
            </View>
          ) : null}
          {b.items.map(({ s, i }, ii) => {
            const on = isCurrent(s);
            const rowClass = `-mx-2 flex-row gap-3 rounded-2xl px-2 ${on ? 'bg-surface' : ''}`;
            const top = b.heading || ii > 0;
            const bottom = ii < b.items.length - 1;
            if (s.type === 'rest') {
              return (
                <Pressable key={s.itemId} onPress={() => onJump(target(s.itemId))} className={`${rowClass} items-center`}>
                  <Rail top={top} bottom={bottom}>
                    <View className={`h-3 w-3 rounded-full border-2 border-ink-3 ${on ? 'bg-surface' : 'bg-bg'}`} />
                  </Rail>
                  <View className="flex-row items-baseline gap-2 py-2">
                    <Text className="font-mono-semibold text-[11px] uppercase tracking-wider text-ink-3">Descanso</Text>
                    <Text className="font-mono-semibold text-[13px] text-ink-3">{mmss(s.seconds)}</Text>
                  </View>
                </Pressable>
              );
            }
            const went = passes(s);
            return (
              <Pressable
                key={s.itemId}
                onPress={() => onJump(session.intervals ? i : target(s.itemId))}
                // The one being done sits on a soft grey; the rail runs through it.
                className={rowClass}
              >
                <Rail top={top} bottom={bottom}>
                  <View className={`my-2.5 self-start rounded-full border-2 ${on ? 'border-surface bg-surface' : 'border-bg bg-bg'}`}>
                    <Thumb uri={s.thumbnailUrl ?? s.exercise?.thumbnailUrl} className="h-12 w-12" radius={24} />
                  </View>
                </Rail>
                <View className="min-w-0 flex-1 gap-0.5 py-2.5 pt-3.5">
                  <Text numberOfLines={2} className={`text-[16px] ${on ? 'font-bold text-ink' : 'font-semibold text-ink-2'}`}>
                    {s.name}
                  </Text>
                  <Text className="font-mono text-[12px] text-ink-3">{listTarget(s)}</Text>
                  {went.length ? (
                    // What was done so far, under the prescription, labelled «Score» so the two read apart.
                    <View className="flex-row items-baseline gap-1.5 pt-1">
                      <Text className="font-mono-semibold text-[10px] uppercase tracking-widest text-success">Score</Text>
                      <View>
                        {marksSummary(s, went.map((d) => d.result), units).map((line, li) => (
                          <Text key={li} className="font-mono-semibold text-[13px] text-ink">
                            {line}
                          </Text>
                        ))}
                      </View>
                    </View>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const SETTINGS: { key: 'autoForward' | 'logMarks' | 'showVideo' | 'muteVideo' | 'prepTime'; label: string; help?: string; trackOnly?: boolean }[] =
  [
    {
      key: 'autoForward',
      label: 'Avance automático',
      help: 'Al terminar el tiempo pasa solo al siguiente',
    },
    {
      key: 'logMarks',
      label: 'Registrar reps y peso',
      help: 'Pregunta en cada ejercicio; si no, lo corriges al final',
      trackOnly: true,
    },
    { key: 'showVideo', label: 'Mostrar video' },
    { key: 'muteVideo', label: 'Silenciar video' },
    {
      key: 'prepTime',
      label: 'Tiempo de preparación',
      help: `${PREP_SECONDS} segundos antes de cada ejercicio con tiempo`,
    },
  ];

function SettingsSheet({
  visible,
  quitting,
  settings,
  track,
  mustLog,
  kept,
  onClose,
  onQuit,
}: {
  visible: boolean;
  /** «Salir de la sesión» was tapped: ask first. */
  quitting: boolean;
  settings: PlayerSettings;
  track: boolean;
  /** The marks are always asked here (a skill level): the switch is on and locked. */
  mustLog: boolean;
  /** Something was done: it stays in progress. */
  kept: boolean;
  onClose: () => void;
  /** `ask`: the question; `stay`: back to the settings. */
  onQuit: (how: 'ask' | 'stay' | 'leave') => void;
}) {
  const colors = useColors();
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      backdropClassName="bg-black/40"
      overlay={quitting ? <QuitQuestion kept={kept} onStay={() => onQuit('stay')} onLeave={() => onQuit('leave')} /> : null}
    >
      <View className="gap-2.5">
        <Text className="pb-1 text-center font-subheading text-[18px] text-ink">
          Ajustes de la sesión
        </Text>
        {SETTINGS.filter((s) => track || !s.trackOnly).map((s) => {
          const locked = s.key === 'logMarks' && mustLog;
          return (
            <View
              key={s.key}
              className={`flex-row items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3 ${locked ? 'opacity-60' : ''}`}
            >
              <View className="min-w-0 flex-1">
                <Text className="font-semibold text-[15px] text-ink">{s.label}</Text>
                <Text className="font-sans text-[12px] text-ink-3">
                  {locked ? 'Necesario en un skill: así se sabe si cumples el objetivo del nivel' : s.help}
                </Text>
              </View>
              <Switch
                value={locked || settings[s.key]}
                disabled={locked}
                onValueChange={(v) => setPlayerSetting(s.key, v)}
                trackColor={{ true: colors.success }}
              />
            </View>
          );
        })}
        <Pressable onPress={() => onQuit('ask')} className="items-center py-3">
          <Text className="font-semibold text-[14px] text-ink-3">Salir de la sesión</Text>
        </Pressable>
      </View>
    </BottomSheet>
  );
}
