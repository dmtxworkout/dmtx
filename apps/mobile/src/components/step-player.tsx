import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Switch, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { Button, Thumb } from './ui';
import { NumPad } from './num-pad';
import { ExerciseSheet } from './exercise-sheet';
import { ArrowLeftIcon, ArrowRightIcon, ChevronDownIcon, FrameIcon, GearIcon, ListIcon, PauseIcon, PlayIcon } from './icons';
import { useColors } from '../theme';
import { mmss, tempoCompact } from '../lib/format';
import { PREP_SECONDS, setPlayerSetting, usePlayerSettings, type PlayerSettings } from '../lib/player-settings';
import { useUnits } from '../lib/units-context';
import { fmtNum, formatWeight, weightPrefill, weightStep, weightToKg } from '../lib/units';
import type { ExerciseStep, Session, Step } from '../lib/session';

/** What the member did on an exercise, reported when they move on from it. */
export interface StepResult {
  reps?: number;
  loadKg?: number;
  seconds?: number;
  distanceMeters?: number;
}

const COUNTDOWN = 3;

function setMuted(player: VideoPlayer, muted: boolean) {
  player.muted = muted;
}

/** «45 s», «1:30», «12 reps/lado», «400 m». */
function targetText(s: ExerciseStep): string {
  if (s.measure === 'time') {
    const t = s.targetSeconds ?? 0;
    return t >= 60 ? mmss(t) : `${t} s`;
  }
  if (s.measure === 'distance') return s.targetDistance != null ? `${Math.round(s.targetDistance)} m` : '—';
  return s.targetReps != null ? `${s.targetReps} reps${s.perSide ? '/lado' : ''}` : 'Reps libres';
}

/**
 * The guided player: the exercise's demo as large as it fits, and under it
 * where you are («Calentamiento · Ronda 1/2»), the exercise (tap it for the
 * detail) and its count. At the top: pause, the session's time and the
 * settings; at the bottom: back, the rutina's list and next. It opens with
 * 3-2-1. Opening the settings or an exercise's detail pauses the clock.
 */
export function StepPlayer({
  session,
  section,
  track,
  onStepDone,
  onFinish,
  onExit,
}: {
  session: Session;
  /** Where in the rutina this is: «Calentamiento», «Rutina», «Circuito»… */
  section: string;
  /** The marks count (the main work): ask for them when the settings say so, and report them. */
  track: boolean;
  onStepDone?: (step: ExerciseStep, result: StepResult, round: number) => void;
  onFinish: (elapsedSeconds: number, rounds: number) => void;
  onExit: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const settings = usePlayerSettings();
  const steps = session.steps;
  const [index, setIndex] = useState(0);
  // An AMRAP goes round the circuit again until its time is up.
  const [round, setRound] = useState(1);
  const [count, setCount] = useState(COUNTDOWN);
  const [paused, setPaused] = useState(false);
  const [sheet, setSheet] = useState<null | 'settings' | 'detail' | 'quit'>(null);
  const [listOpen, setListOpen] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [cap, setCap] = useState(session.capSeconds);
  const running = count === 0 && !paused && sheet === null;
  const step: Step | undefined = steps[index];

  // 3, 2, 1…
  useEffect(() => {
    if (count <= 0) return;
    const t = setTimeout(() => setCount(count - 1), 1000);
    return () => clearTimeout(t);
  }, [count]);

  const finish = () => onFinish(elapsed, session.mode === 'amrap' ? Math.max(0, round - 1) : round);
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });

  // The session's clock, and its cap when it has one (it ends the session).
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      setElapsed((e) => e + 1);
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

  const next = (result: StepResult | null) => {
    if (step?.type === 'exercise' && result && track) onStepDone?.(step, result, round);
    if (index + 1 < steps.length) setIndex(index + 1);
    else if (session.mode === 'amrap' && (cap ?? 0) > 0) {
      setRound(round + 1);
      setIndex(0);
    } else finish();
  };
  // Back to the previous exercise (rests are passed over).
  let prevIndex = index - 1;
  while (prevIndex >= 0 && steps[prevIndex]?.type === 'rest') prevIndex -= 1;

  if (!step) return null;
  const current = step.type === 'exercise' ? step : null;
  const progress = steps.length ? index / steps.length : 0;

  return (
    <View className="flex-1 bg-bg">
      {/* Top: pause, the time, settings */}
      <View style={{ paddingTop: insets.top + 4 }} className="px-4">
        <View className="h-12 flex-row items-center">
          <Pressable
            onPress={() => setPaused(!paused)}
            hitSlop={8}
            accessibilityLabel={paused ? 'Reanudar' : 'Pausa'}
            className="h-11 w-11 items-center justify-center"
          >
            {paused ? <PlayIcon size={24} color={colors.accent} /> : <PauseIcon size={24} color={colors.accent} />}
          </Pressable>
          <View className="flex-1 items-center">
            {cap != null ? (
              <>
                <Text className="font-mono-semibold text-[18px] text-accent">{mmss(cap)}</Text>
                <Text className="font-mono text-[9px] uppercase tracking-widest text-ink-4">Restante</Text>
              </>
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
        <View className="mx-1 mt-1 h-1 overflow-hidden rounded-full bg-surface-2">
          <View className="h-full rounded-full bg-accent" style={{ width: `${Math.round(progress * 100)}%` }} />
        </View>
      </View>

      <Stage
        key={`${step.key}:${round}`}
        step={step}
        session={session}
        index={index}
        section={section}
        amrapRound={session.mode === 'amrap' ? round : null}
        track={track}
        settings={settings}
        running={running}
        paused={paused && count === 0}
        listOpen={listOpen}
        canGoBack={prevIndex >= 0}
        onResume={() => setPaused(false)}
        onBack={() => prevIndex >= 0 && setIndex(prevIndex)}
        onNext={next}
        onJump={setIndex}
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
              <Text className="font-mono text-[11px] uppercase tracking-widest text-ink-3">Empiezas con</Text>
              <Text className="font-semibold text-[16px] text-white">{current.name}</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {sheet === 'detail' && current?.exercise ? (
        <ExerciseSheet
          exercise={current.exercise}
          lines={[targetText(current), current.tempo ? `Tempo ${tempoCompact(current.tempo)}` : '', current.loadLabel].filter(Boolean)}
          onClose={() => setSheet(null)}
        />
      ) : null}

      <SettingsSheet
        visible={sheet === 'settings' || sheet === 'quit'}
        quitting={sheet === 'quit'}
        settings={settings}
        track={track}
        onClose={() => setSheet(null)}
        onQuit={(sure) => (sure ? onExit() : setSheet(sure === null ? 'quit' : 'settings'))}
      />
    </View>
  );
}

/**
 * The demo, looping (or the exercise's picture when the video is off, missing,
 * or can't load: say the connection dropped and it isn't downloaded).
 */
function Demo({ step, settings, running }: { step: ExerciseStep | null; settings: PlayerSettings; running: boolean }) {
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
    <Thumb uri={step?.thumbnailUrl ?? step?.exercise?.thumbnailUrl} className="h-full w-full" radius={0} />
  );
}

/** One step on screen: its demo, where it is, its count and the buttons. Remounted per step. */
function Stage({
  step,
  session,
  index,
  section,
  amrapRound,
  track,
  settings,
  running,
  paused,
  listOpen,
  canGoBack,
  onResume,
  onBack,
  onNext,
  onJump,
  onToggleList,
  onDetail,
}: {
  step: Step;
  session: Session;
  index: number;
  section: string;
  amrapRound: number | null;
  track: boolean;
  settings: PlayerSettings;
  running: boolean;
  paused: boolean;
  listOpen: boolean;
  canGoBack: boolean;
  onResume: () => void;
  onBack: () => void;
  onNext: (result: StepResult | null) => void;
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
  const upcoming = ex ?? (session.steps.slice(index + 1).find((s): s is ExerciseStep => s.type === 'exercise') || null);
  const timed = step.type === 'rest' || ex?.measure === 'time';
  const total = step.type === 'rest' ? step.seconds : (ex?.targetSeconds ?? 30);
  const [prep, setPrep] = useState(ex?.measure === 'time' && settings.prepTime ? PREP_SECONDS : 0);
  const [remaining, setRemaining] = useState(total);

  // What they did: asked when the settings say so (strength always asks).
  const strength = session.format === 'strength' && ex?.measure === 'reps';
  const asking = track && !!ex && ex.measure !== 'time' && (settings.logMarks || strength);
  const [reps, setReps] = useState(asking ? (ex?.last?.reps ?? ex?.targetReps ?? 0) : (ex?.targetReps ?? 0));
  const [weight, setWeight] = useState(weightPrefill(ex?.last?.loadKg ?? ex?.loadKg ?? 0, units.weight));
  const [meters, setMeters] = useState(Math.round(ex?.last?.distanceMeters ?? ex?.targetDistance ?? 0));
  const [pad, setPad] = useState<null | 'reps' | 'weight' | 'meters'>(null);

  const result = (): StepResult | null => {
    if (!ex) return null;
    if (ex.measure === 'time') return { seconds: Math.max(0, total - remaining) || total };
    if (ex.measure === 'distance') return { distanceMeters: meters };
    if (strength) return { reps, loadKg: weightToKg(weight, units.weight) };
    return { reps };
  };
  const nextRef = useRef(() => onNext(result()));
  useEffect(() => {
    nextRef.current = () => onNext(result());
  });

  // The count: the few seconds to get ready, then the time; at zero it moves on (when set to).
  const autoForward = settings.autoForward;
  useEffect(() => {
    if (!running || !timed) return;
    const t = setInterval(() => {
      if (prep > 0) return setPrep((p) => p - 1);
      setRemaining((r) => Math.max(0, r - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [running, timed, prep]);
  const timeUp = timed && prep === 0 && remaining === 0;
  useEffect(() => {
    if (timeUp && running && autoForward) nextRef.current();
  }, [timeUp, running, autoForward]);

  // «Calentamiento · Ronda 1/2 · Serie 2/4»
  const where = [
    step.type === 'rest' ? 'Descanso' : (ex?.blockTitle ?? section),
    amrapRound != null ? `Ronda ${amrapRound}` : ex?.round ? `Ronda ${ex.round}/${ex.rounds}` : null,
    ex?.set ? `Serie ${ex.set}/${ex.totalSets}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const items = [...new Set(session.steps.filter((s): s is ExerciseStep => s.type === 'exercise').map((s) => s.itemId))];
  const number = (s: ExerciseStep) => items.indexOf(s.itemId) + 1;

  const bigText =
    prep > 0
      ? String(prep)
      : timed
        ? mmss(remaining)
        : ex?.measure === 'distance'
          ? targetText(ex)
          : ex?.targetReps != null
            ? String(ex.targetReps)
            : '—';
  const bigUnit = !timed && ex?.measure === 'reps' && ex.targetReps != null ? `reps${ex.perSide ? '/lado' : ''}` : null;
  const extra = ex
    ? [ex.withinReps ? `${ex.withinReps} reps en el intervalo` : null, ex.tempo ? `Tempo ${tempoCompact(ex.tempo)}` : null, ex.loadKg != null ? formatWeight(ex.loadKg, units.weight) : ex.loadLabel || null]
        .filter(Boolean)
        .join(' · ')
    : '';
  const before =
    asking && ex?.last
      ? ex.measure === 'distance'
        ? ex.last.distanceMeters != null
          ? `${Math.round(ex.last.distanceMeters)} m`
          : null
        : ex.last.reps != null
          ? ex.last.loadKg != null
            ? `${ex.last.reps} × ${formatWeight(ex.last.loadKg, units.weight)}`
            : `${ex.last.reps} reps`
          : null
      : null;

  const info = (
    <View className="gap-1 px-5 pt-3">
      <Text className="font-sans text-[14px] text-ink-3">{where}</Text>
      {step.type === 'rest' ? (
        upcoming ? (
          <Text numberOfLines={1} className="font-bold text-[20px] text-ink">
            Sigue: {upcoming.name}
          </Text>
        ) : null
      ) : (
        <Pressable onPress={onDetail} disabled={!ex?.exercise} className="flex-row items-center gap-2 self-start">
          <Text numberOfLines={2} className="shrink font-bold text-[21px] leading-7 text-ink">
            {number(ex!)}. {ex!.name}
          </Text>
          {ex?.exercise ? <ChevronDownIcon size={20} color={colors.accent} /> : null}
        </Pressable>
      )}
      {prep > 0 ? <Text className="pt-1 font-mono text-[11px] uppercase tracking-widest text-accent">Prepárate</Text> : null}
      <View className="flex-row items-baseline gap-2">
        <Text className={`font-extrabold leading-none tracking-tight ${listOpen ? 'text-[34px]' : 'text-[52px]'} ${prep > 0 ? 'text-accent' : 'text-ink'}`}>
          {bigText}
        </Text>
        {bigUnit ? <Text className="font-semibold text-[17px] text-ink-2">{bigUnit}</Text> : null}
      </View>
      {extra && !listOpen ? <Text className="font-mono text-[12px] text-ink-3">{extra}</Text> : null}

      {asking && !listOpen ? (
        <View className="gap-2 pt-2">
          <View className="flex-row items-center justify-between">
            <Text className="font-mono-medium text-[10px] uppercase tracking-widest text-ink-3">Lo que hiciste</Text>
            {before ? <Text className="font-mono text-[11px] text-ink-4">Antes: {before}</Text> : null}
          </View>
          {ex?.measure === 'distance' ? (
            <Stepper value={String(meters)} unit="m" onDec={() => setMeters(Math.max(0, meters - 50))} onInc={() => setMeters(meters + 50)} onEdit={() => setPad('meters')} />
          ) : (
            <Stepper value={String(reps)} unit={ex?.perSide ? 'reps/lado' : 'reps'} onDec={() => setReps(Math.max(0, reps - 1))} onInc={() => setReps(reps + 1)} onEdit={() => setPad('reps')} />
          )}
          {strength ? (
            <Stepper
              value={fmtNum(weight)}
              unit={units.weight}
              onDec={() => setWeight(Math.max(0, Math.round((weight - weightStep(units.weight)) * 10) / 10))}
              onInc={() => setWeight(Math.round((weight + weightStep(units.weight)) * 10) / 10)}
              onEdit={() => setPad('weight')}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );

  const roundBtn = 'h-14 w-14 items-center justify-center rounded-full';
  const buttons = (
    <View className="flex-row items-center gap-3 px-5" style={{ paddingBottom: insets.bottom + 10 }}>
      {listOpen ? null : (
        <Pressable onPress={onBack} disabled={!canGoBack} accessibilityLabel="Anterior" className={`${roundBtn} border border-line bg-surface ${canGoBack ? '' : 'opacity-40'}`}>
          <ArrowLeftIcon size={24} color={colors.ink2} />
        </Pressable>
      )}
      <View className="flex-1" />
      <Pressable onPress={onToggleList} accessibilityLabel={listOpen ? 'Volver al ejercicio' : 'Ver todos los ejercicios'} className={`${roundBtn} border border-line bg-surface`}>
        {listOpen ? <FrameIcon size={22} color={colors.accent} /> : <ListIcon size={22} color={colors.accent} />}
      </Pressable>
      <Pressable onPress={() => onNext(result())} accessibilityLabel="Siguiente" className={`${roundBtn} bg-accent active:opacity-85`}>
        <ArrowRightIcon size={26} color={colors.white} />
      </Pressable>
    </View>
  );

  return (
    <View className="flex-1">
      <View className="relative bg-black" style={listOpen ? { height: Math.round(height * 0.3) } : { flex: 1 }}>
        <Demo step={upcoming} settings={settings} running={running} />
        {step.type === 'rest' ? (
          <View pointerEvents="none" className="absolute left-4 top-4 rounded-full bg-black/70 px-3 py-1">
            <Text className="font-mono-semibold text-[11px] uppercase tracking-widest text-white">Sigue</Text>
          </View>
        ) : null}
        {paused ? (
          <Pressable onPress={onResume} accessibilityLabel="Reanudar" className="absolute inset-0 items-center justify-center bg-black/45">
            <View className="h-20 w-20 items-center justify-center rounded-full bg-white/90">
              <PlayIcon size={34} color={colors.bg} />
            </View>
            <Text className="mt-3 font-semibold text-[14px] text-white">En pausa</Text>
          </Pressable>
        ) : null}
      </View>

      {info}

      {listOpen ? (
        <>
          <View className="mt-3 h-px bg-line" />
          <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: insets.bottom + 90 }}>
            <ExerciseList session={session} current={step} index={index} number={number} onJump={onJump} />
          </ScrollView>
          <View pointerEvents="box-none" className="absolute inset-x-0 bottom-0">
            {buttons}
          </View>
        </>
      ) : (
        <View className="pt-4">{buttons}</View>
      )}

      {pad ? (
        <NumPad
          initial={pad === 'reps' ? reps : pad === 'weight' ? weight : meters}
          unit={pad === 'reps' ? 'reps' : pad === 'weight' ? units.weight : 'm'}
          label={pad === 'reps' ? 'Reps' : pad === 'weight' ? 'Peso' : 'Distancia'}
          allowDecimal={pad === 'weight'}
          onClose={() => setPad(null)}
          onSubmit={(v) => {
            if (pad === 'reps') setReps(Math.max(0, Math.round(v)));
            else if (pad === 'weight') setWeight(Math.max(0, Math.round(v * 10) / 10));
            else setMeters(Math.max(0, Math.round(v)));
          }}
        />
      ) : null}
    </View>
  );
}

function Stepper({ value, unit, onDec, onInc, onEdit }: { value: string; unit: string; onDec: () => void; onInc: () => void; onEdit: () => void }) {
  return (
    <View className="flex-row items-center gap-2.5">
      <Pressable onPress={onDec} className="h-11 w-11 items-center justify-center rounded-xl bg-surface-2">
        <Text className="text-[20px] text-ink">−</Text>
      </Pressable>
      <Pressable onPress={onEdit} className="h-11 flex-1 flex-row items-center justify-center gap-1.5 rounded-xl border border-accent bg-surface">
        <Text className="font-extrabold text-[20px] text-ink">{value}</Text>
        <Text className="font-semibold text-[13px] text-ink-2">{unit}</Text>
      </Pressable>
      <Pressable onPress={onInc} className="h-11 w-11 items-center justify-center rounded-xl bg-surface-2">
        <Text className="text-[20px] text-ink">+</Text>
      </Pressable>
    </View>
  );
}

/**
 * Every exercise of this part, block by block, the one being done marked.
 * Tapping one goes to it (in the round being done).
 */
function ExerciseList({
  session,
  current,
  index,
  number,
  onJump,
}: {
  session: Session;
  current: Step;
  index: number;
  number: (s: ExerciseStep) => number;
  onJump: (index: number) => void;
}) {
  const exSteps = session.steps.map((s, i) => ({ s, i })).filter((x): x is { s: ExerciseStep; i: number } => x.s.type === 'exercise');
  const round = current.type === 'exercise' ? current.round : null;
  const currentItem = current.type === 'exercise' ? current.itemId : (session.steps.slice(index).find((s) => s.type === 'exercise') as ExerciseStep | undefined)?.itemId;
  const blocks: { label: string; rounds: number; items: { s: ExerciseStep; i: number }[] }[] = [];
  for (const x of exSteps) {
    let b = blocks.find((bl) => bl.items[0]?.s.blockIndex === x.s.blockIndex);
    if (!b) {
      b = { label: x.s.blockLabel, rounds: x.s.rounds ?? 1, items: [] };
      blocks.push(b);
    }
    if (!b.items.some((it) => it.s.itemId === x.s.itemId)) b.items.push(x);
  }
  // In the round being done when it has that exercise; else its first time.
  const target = (itemId: string) => (exSteps.find((x) => x.s.itemId === itemId && x.s.round === round) ?? exSteps.find((x) => x.s.itemId === itemId))!.i;

  return (
    <View className="px-3 pt-4">
      {blocks.map((b, bi) => (
        <View key={bi} className="pb-3">
          <View className="flex-row items-baseline gap-2.5 px-3 pb-2">
            <Text className="font-bold text-[16px] text-ink">{b.rounds === 1 ? '1 ronda' : `${b.rounds} rondas`}</Text>
            <Text className="font-mono-semibold text-[11px] uppercase tracking-widest text-accent">{b.label}</Text>
          </View>
          {b.items.map(({ s }) => {
            const on = s.itemId === currentItem;
            return (
              <Pressable key={s.itemId} onPress={() => onJump(target(s.itemId))} className={`flex-row items-center gap-3 rounded-2xl px-3 py-2 ${on ? 'bg-surface-2' : ''}`}>
                <Thumb uri={s.thumbnailUrl ?? s.exercise?.thumbnailUrl} className="h-14 w-14" radius={28} />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text numberOfLines={2} className={`text-[15px] ${on ? 'font-bold text-ink' : 'font-semibold text-ink-2'}`}>
                    {number(s)}. {s.name}
                  </Text>
                  <Text className="font-mono text-[12px] text-ink-3">{targetText(s)}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const SETTINGS: { key: keyof PlayerSettings; label: string; help?: string; trackOnly?: boolean }[] = [
  { key: 'autoForward', label: 'Avance automático', help: 'Al terminar el tiempo pasa solo al siguiente' },
  { key: 'logMarks', label: 'Registrar reps y peso', help: 'Anota lo que hiciste en cada ejercicio', trackOnly: true },
  { key: 'showVideo', label: 'Mostrar video' },
  { key: 'muteVideo', label: 'Silenciar video' },
  { key: 'prepTime', label: 'Tiempo de preparación', help: `${PREP_SECONDS} segundos antes de cada ejercicio con tiempo` },
];

function SettingsSheet({
  visible,
  quitting,
  settings,
  track,
  onClose,
  onQuit,
}: {
  visible: boolean;
  /** «Salir de la sesión» was tapped: ask first. */
  quitting: boolean;
  settings: PlayerSettings;
  track: boolean;
  onClose: () => void;
  /** null: ask; false: they stay; true: they leave. */
  onQuit: (sure: boolean | null) => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable className="flex-1 bg-black/40" onPress={onClose} />
      <View className="gap-2.5 rounded-t-3xl bg-surface px-5 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
        <View className="h-1 w-10 self-center rounded-full bg-line" />
        <Text className="pb-1 text-center font-bold text-[18px] text-ink">Ajustes de la sesión</Text>
        {SETTINGS.filter((s) => track || !s.trackOnly).map((s) => (
          <View key={s.key} className="flex-row items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3">
            <View className="min-w-0 flex-1">
              <Text className="font-semibold text-[15px] text-ink">{s.label}</Text>
              {s.help ? <Text className="font-sans text-[12px] text-ink-3">{s.help}</Text> : null}
            </View>
            <Switch value={settings[s.key]} onValueChange={(v) => setPlayerSetting(s.key, v)} trackColor={{ true: colors.success }} />
          </View>
        ))}
        <Pressable onPress={() => onQuit(null)} className="items-center py-3">
          <Text className="font-semibold text-[14px] text-ink-3">Salir de la sesión</Text>
        </Pressable>
      </View>
      {/* A second modal over this one misbehaves on iOS: the question is drawn inside it. */}
      {quitting ? (
        <View className="absolute inset-0 items-center justify-center bg-black/60 px-8">
          <View className="w-full max-w-[360px] gap-4 rounded-3xl bg-surface-2 p-6">
            <Text className="text-center font-bold text-[18px] text-ink">¿Salir de la sesión?</Text>
            <Text className="text-center font-sans text-[14px] leading-6 text-ink-2">Lo que llevas de esta sesión no se guarda.</Text>
            <View className="flex-row gap-3">
              <Button label="No" variant="surface" className="flex-1" onPress={() => onQuit(false)} />
              <Button label="Sí, salir" variant="light" className="flex-1" onPress={() => onQuit(true)} />
            </View>
          </View>
        </View>
      ) : null}
    </Modal>
  );
}

