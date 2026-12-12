import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { CreateWorkoutLogInput, SetResultInput, TrainingMode } from '@dmtx/schemas';
import { Loading } from '../../../components/ui';
import { SummaryScreen } from '../../../components/player';
import { entriesOfSteps, partHeading, toResult, valuesOf } from '../../../components/results-editor';
import { amrapItems } from '../../../components/amrap-score';
import { partTitle, sectionParts } from '../../../lib/parts';
import { scopeToSegment, segmentFields, segmentsOf } from '../../../lib/segments';
import type { PhotoContext } from '../../../components/photo-share';
import { StepPlayer, type StepResult } from '../../../components/step-player';
import { AmrapPlayer } from '../../../components/player-amrap';
import { EmomPlayer } from '../../../components/player-emom';
import { CooldownFlow, SectionIntro, SegmentPlayer } from '../../../components/player-guided';
import { VideoPhase } from '../../../components/video-phase';
import { ModeChoice } from '../../../components/mode-choice';
import { localVideoUri, segmentVideoKey, useDownload, withLocalDemos } from '../../../lib/downloads';
import type { WorkoutDetail } from '../../../lib/types';
import { api } from '../../../lib/api';
import { saveLog } from '../../../lib/pending-logs';
import { useSessionSave } from '../../../lib/session-save';
import { useTrackActivity } from '../../../lib/activity';
import { applySwaps, useSwaps } from '../../../lib/swaps';
import { buildSession, type ExerciseStep } from '../../../lib/session';
import { mmss } from '../../../lib/format';
import { useUnits } from '../../../lib/units-context';
import { formatWeight } from '../../../lib/units';
import { es, formatLabel } from '../../../i18n';


export default function Entrenar() {
  // `mode`: picked on the rutina screen (its «Clase en video» or a guided tab), so no choice here.
  // `day`: the program day this is trained from, saved with the session so that day counts as done.
  // `segment`: the segment («bloque») of a rutina with several to play, on its own; `variant`: the version of it picked.
  const { id, mode, day, segment, variant } = useLocalSearchParams<{ id: string; mode?: TrainingMode; day?: string; segment?: string; variant?: string }>();
  const q = useQuery({ queryKey: ['workout', id], queryFn: () => api.workout(id) });
  useTrackActivity('start_workout', id);
  // Saved for offline use: without the API it plays from the copy kept with
  // the download, and the demos play from the phone either way.
  const download = useDownload(id);
  const saved = download?.status === 'done' ? download : undefined;
  const loaded = q.data ?? saved?.workout;
  // The exercises the member swapped for an alternative on the rutina screen.
  const swaps = useSwaps(id);
  const workout = useMemo(() => {
    if (!loaded) return null;
    const full = applySwaps(withLocalDemos(loaded, saved), swaps);
    // One segment of several: its main work, the warm-up when it is the first of the day, the stretch when it is the last left.
    const segments = segmentsOf(full, day ?? null);
    const index = segment == null ? 0 : Number(segment);
    const seg = segments.find((s) => s.index === index);
    if (!seg || (segments.length < 2 && !seg.variants.length)) return full;
    const others = segments.filter((s) => s.index !== index);
    return scopeToSegment(full, index, {
      warmup: others.every((s) => !s.done),
      cooldown: others.every((s) => s.done),
      variant: variant === undefined ? undefined : variant || null,
    });
  }, [loaded, saved, swaps, segment, variant, day]);

  if (q.isLoading && !saved) return <Loading />;
  if (!workout) {
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        <Text className="text-center font-sans text-[15px] text-ink-3">{es.common.error}</Text>
      </View>
    );
  }
  return <Session workout={workout} initialMode={mode === 'class' || mode === 'guided' ? mode : null} programDayId={day ?? null} />;
}

/** The session on the photo card: the rutina, and the program or skill it belongs to. */
const photoContext = (w: WorkoutDetail, durationSeconds: number): PhotoContext => ({
  title: w.name,
  subtitle: w.partOf ? [w.partOf.name, w.partOf.label].filter(Boolean).join(' · ') : null,
  durationSeconds,
});

/** Out of the session: back where it was opened from, or to the rutina when there is no way back (a deep link). */
const leave = (router: ReturnType<typeof useRouter>, workoutId: string) =>
  router.canGoBack() ? router.back() : router.replace(`/(app)/rutinas/${workoutId}`);

const hasExercises = (w: WorkoutDetail) =>
  w.blocks.some((b) => b.items.some((it) => it.kind === 'exercise' && it.exercise));

/** What one tracked part reports when it ends, merged into a single log at the end. */
export interface PartResult {
  format: WorkoutDetail['format'];
  durationSeconds: number;
  roundsCompleted: number | null;
  totalVolume: number | null;
  results: SetResultInput[];
}

/** The stretch: its video (if it has one), then its guided exercises (if any). */
function CooldownSequence({
  workout,
  view,
  parts,
  videoUri,
  offline,
  onDone,
}: {
  workout: WorkoutDetail;
  view: WorkoutDetail;
  parts: WorkoutDetail[];
  videoUri: string | null;
  offline: boolean;
  onDone: () => void;
}) {
  const [step, setStep] = useState<'video' | 'parts'>(videoUri ? 'video' : 'parts');
  if (step === 'video' && videoUri) {
    return (
      <VideoPhase
        name={workout.name}
        uri={videoUri}
        offline={offline}
        durationSeconds={workout.cooldownVideoDurationSeconds}
        aspect={workout.cooldownVideoAspect ?? null}
        captions={workout.cooldownVideoCaptions ?? false}
        resumeKey={`${workout.id}#cooldown`}
        doneLabel={parts.length ? 'Continuar' : 'Terminar'}
        onDone={() => (parts.length ? setStep('parts') : onDone())}
        onExit={onDone}
      />
    );
  }
  return <CooldownFlow workout={view} parts={parts} onDone={onDone} />;
}

/**
 * Sequences the optional warmup and cooldown around the tracked main workout.
 * Warmup/cooldown are guided but not recorded and never appear in the results.
 */
function Session({ workout, initialMode, programDayId }: { workout: WorkoutDetail; initialMode: TrainingMode | null; programDayId: string | null }) {
  const router = useRouter();
  const { units } = useUnits();
  const warmupParts = useMemo(() => sectionParts(workout, 'warmup').filter(hasExercises), [workout]);
  const mainParts = useMemo(() => sectionParts(workout, 'main'), [workout]);
  const cooldownParts = useMemo(() => sectionParts(workout, 'cooldown').filter(hasExercises), [workout]);
  // Whole-section views for the intros (all parts, flattened by CircuitView).
  const warmupView = useMemo<WorkoutDetail>(
    () => ({ ...workout, blocks: workout.blocks.filter((b) => b.section === 'warmup') }),
    [workout],
  );
  const mainView = useMemo<WorkoutDetail>(
    () => ({ ...workout, blocks: workout.blocks.filter((b) => (b.section ?? 'main') === 'main') }),
    [workout],
  );
  const cooldownView = useMemo<WorkoutDetail>(
    () => ({ ...workout, blocks: workout.blocks.filter((b) => b.section === 'cooldown') }),
    [workout],
  );
  // Each section may be written, a video, or both. With both somewhere, the
  // user chooses once: follow the class (each section's video where it has
  // one) or be guided (each section's exercises where it has them). A section
  // with only one of the two plays that one either way.
  const download = useDownload(workout.id);
  const warmupUrl = workout.warmupVideoUrl ? (localVideoUri(download, 'warmup') ?? workout.warmupVideoUrl) : null;
  // A segment's class is kept under its own key in a download.
  const mainVideo = workout.videoUrl ? (localVideoUri(download, workout.segment ? segmentVideoKey(workout.segment.index, workout.segment.variant ?? null) : 'main') ?? workout.videoUrl) : null;
  const cooldownUrl = workout.cooldownVideoUrl ? (localVideoUri(download, 'cooldown') ?? workout.cooldownVideoUrl) : null;
  const mainGuided = workout.isGuided && mainParts.length > 0;
  const canChoose =
    (!!warmupUrl && warmupParts.length > 0) || (workout.hasVideo && mainGuided) || (!!cooldownUrl && cooldownParts.length > 0);
  const [mode, setMode] = useState<TrainingMode | null>(initialMode);
  const classMode = mode === 'class';
  const warmupVideo = warmupUrl && (classMode || warmupParts.length === 0) ? warmupUrl : null;
  const warmupGuidedParts = warmupVideo ? [] : warmupParts;
  const cooldownVideo = cooldownUrl && (classMode || cooldownParts.length === 0) ? cooldownUrl : null;
  const cooldownGuidedParts = cooldownVideo ? [] : cooldownParts;
  // The video class replaces the tracked work (a pending video still counts: it shows «se está preparando»).
  const mainIsVideo = workout.hasVideo && (classMode || !mainGuided);
  const hasWarmup = warmupGuidedParts.length > 0;
  const hasCooldown = cooldownGuidedParts.length > 0 || !!cooldownVideo;
  // What gets recorded: how the main work was done, whether or not there was a choice.
  const loggedMode: TrainingMode = mainIsVideo ? 'class' : 'guided';

  type Phase = 'choose' | 'warmup-video' | 'warmup-intro' | 'warmup' | 'warmup-done' | 'main-video' | 'main' | 'cooldown' | 'summary' | 'finished';
  const firstPhase = (wv: boolean, hw: boolean, mv: boolean): Phase => (wv ? 'warmup-video' : hw ? 'warmup-intro' : mv ? 'main-video' : 'main');
  const [phase, setPhase] = useState<Phase>(() =>
    canChoose && !initialMode ? 'choose' : firstPhase(!!warmupVideo, hasWarmup, mainIsVideo),
  );
  const goMain = () => setPhase(mainIsVideo ? 'main-video' : 'main');
  const [warmupIdx, setWarmupIdx] = useState(0);
  const [mainIdx, setMainIdx] = useState(0);
  const [results, setResults] = useState<PartResult[]>([]);
  // The parts' marks, as corrected on the combined summary; saved as one list.
  const [edited, setEdited] = useState<SetResultInput[][] | null>(null);
  const flat = (lists: SetResultInput[][]) => {
    let pos = 0;
    return lists.flatMap((list) => list.map((x) => ({ ...x, position: pos++ })));
  };
  const combinedResults = () => flat(edited ?? results.map((r) => r.results));
  const startRef = useRef(0);
  useEffect(() => {
    startRef.current = Date.now();
  }, []);
  const exit = () => leave(router, workout.id);

  // Saved as soon as the combined summary shows.
  const combinedSave = useSessionSave(phase === 'summary', () => ({
    workoutId: workout.id,
    programDayId,
    workoutName: workout.name,
    ...segmentFields(workout),
    format: mainParts[0]?.format ?? workout.format,
    mode: 'guided',
    startedAt: new Date(startRef.current).toISOString(),
    completedAt: new Date().toISOString(),
    durationSeconds: results.reduce((s, r) => s + r.durationSeconds, 0),
    roundsCompleted: results.find((r) => r.roundsCompleted != null)?.roundsCompleted ?? null,
    totalVolume: results.reduce((s, r) => s + (r.totalVolume ?? 0), 0) || null,
    results: combinedResults(),
  }));
  // A class has no marks, but finishing it is still a session: logged as soon as the finish screen shows.
  const classLog = useMutation({ mutationFn: (payload: CreateWorkoutLogInput) => saveLog(payload) });
  const classLogged = useRef(false);
  useEffect(() => {
    if (phase !== 'finished' || classLogged.current) return;
    classLogged.current = true;
    classLog.mutate({
      workoutId: workout.id,
      programDayId,
      workoutName: workout.name,
      ...segmentFields(workout),
      format: null,
      mode: loggedMode,
      startedAt: new Date(startRef.current).toISOString(),
      completedAt: new Date().toISOString(),
      durationSeconds: Math.round((Date.now() - startRef.current) / 1000),
      results: [],
    });
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  if (phase === 'choose') {
    return (
      <ModeChoice
        name={workout.name}
        videoSeconds={workout.videoDurationSeconds}
        onChoose={(m) => {
          setMode(m);
          const cls = m === 'class';
          const wv = !!warmupUrl && (cls || warmupParts.length === 0);
          const hw = !wv && warmupParts.length > 0;
          const mv = workout.hasVideo && (cls || !mainGuided);
          setPhase(firstPhase(wv, hw, mv));
        }}
        onExit={exit}
      />
    );
  }

  if (phase === 'warmup-video' && warmupVideo) {
    return (
      <VideoPhase
        name={workout.name}
        uri={warmupVideo}
        offline={!!localVideoUri(download, 'warmup')}
        durationSeconds={workout.warmupVideoDurationSeconds}
        aspect={workout.warmupVideoAspect ?? null}
        captions={workout.warmupVideoCaptions ?? false}
        resumeKey={`${workout.id}#warmup`}
        doneLabel={hasWarmup ? 'Continuar' : 'Empezar rutina'}
        onDone={() => (hasWarmup ? setPhase('warmup-intro') : goMain())}
        onExit={exit}
      />
    );
  }
  if (phase === 'warmup-intro') {
    return (
      <SectionIntro
        workout={warmupView}
        title="Calentamiento"
        note="Calentar reduce el riesgo de lesión y te prepara para rendir mejor."
        doLabel="Hacer calentamiento"
        skipLabel="Saltar calentamiento"
        onDo={() => setPhase('warmup')}
        onSkip={goMain}
        onExit={exit}
      />
    );
  }
  if (phase === 'warmup') {
    const part = warmupGuidedParts[warmupIdx]!;
    return (
      <SegmentPlayer
        key={`w${warmupIdx}`}
        workout={part}
        section="Calentamiento"
        onComplete={() => {
          if (warmupIdx + 1 < warmupGuidedParts.length) setWarmupIdx(warmupIdx + 1);
          else setPhase('warmup-done');
        }}
        onExit={exit}
      />
    );
  }
  if (phase === 'warmup-done') {
    return (
      <SectionIntro
        workout={mainView}
        title="Calentamiento completo"
        note="Ahora empieza la rutina."
        doLabel="Empezar rutina"
        onDo={goMain}
        onExit={exit}
      />
    );
  }

  // The stretch runs after the work but before the results: its video first, then its exercises.
  const renderCooldown = hasCooldown
    ? (onDone: () => void) => (
        <CooldownSequence
          workout={workout}
          view={cooldownView}
          parts={cooldownGuidedParts}
          videoUri={cooldownVideo}
          offline={!!localVideoUri(download, 'cooldown')}
          onDone={onDone}
        />
      )
    : undefined;

  // A video class: nothing to track, so the stretch (if any) and a plain finish follow it.
  if (phase === 'main-video' && mainIsVideo) {
    if (!mainVideo) {
      return (
        <View className="flex-1 items-center justify-center gap-4 bg-bg px-8">
          <Text className="text-center font-extrabold text-[20px] text-ink">{workout.name}</Text>
          <Text className="text-center font-sans text-[14px] leading-6 text-ink-3">El video todavía se está preparando. Vuelve en unos minutos.</Text>
          <Pressable onPress={exit} className="h-12 items-center justify-center rounded-xl bg-surface-2 px-6">
            <Text className="font-semibold text-[15px] text-ink">Volver</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <VideoPhase
        name={workout.name}
        uri={mainVideo}
        offline={!!localVideoUri(download, 'main')}
        durationSeconds={workout.videoDurationSeconds}
        aspect={workout.videoAspect ?? null}
        captions={workout.videoCaptions ?? false}
        resumeKey={`${workout.id}#main`}
        doneLabel={hasCooldown ? 'Continuar' : 'Terminar'}
        onDone={() => setPhase(hasCooldown ? 'cooldown' : 'finished')}
        onExit={exit}
      />
    );
  }
  if (phase === 'finished') {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-bg px-8">
        <Text className="text-center font-extrabold text-[24px] text-ink">¡Rutina completada!</Text>
        <Text className="text-center font-sans text-[14px] leading-6 text-ink-3">{workout.name}</Text>
        <Pressable onPress={exit} className="h-12 items-center justify-center rounded-xl bg-accent px-8">
          <Text className="font-bold text-[15px] text-white">Volver</Text>
        </Pressable>
      </View>
    );
  }

  // One main part: the players own their summary and save, as before.
  if (!mainIsVideo && mainParts.length <= 1) {
    const main = mainParts[0] ?? { ...workout, blocks: [] };
    if (main.format === 'amrap') return <AmrapPlayer workout={main} programDayId={programDayId} onFinish={exit} renderCooldown={renderCooldown} />;
    if (main.format === 'emom') return <EmomPlayer workout={main} programDayId={programDayId} onFinish={exit} renderCooldown={renderCooldown} />;
    return <Player workout={main} programDayId={programDayId} onFinish={exit} renderCooldown={renderCooldown} />;
  }

  // Several parts: each player reports its result; one combined summary + log.
  if (phase === 'main') {
    const part = mainParts[mainIdx]!;
    const onPartDone = (r: PartResult) => {
      const next = [...results, r];
      setResults(next);
      if (mainIdx + 1 < mainParts.length) setMainIdx(mainIdx + 1);
      else setPhase(hasCooldown ? 'cooldown' : 'summary');
    };
    const key = `m${mainIdx}`;
    if (part.format === 'amrap') return <AmrapPlayer key={key} workout={part} partIndex={mainIdx + 1} partCount={mainParts.length} onPartDone={onPartDone} />;
    if (part.format === 'emom') return <EmomPlayer key={key} workout={part} partIndex={mainIdx + 1} partCount={mainParts.length} onPartDone={onPartDone} />;
    return <Player key={key} workout={part} partIndex={mainIdx + 1} partCount={mainParts.length} onPartDone={onPartDone} />;
  }
  if (phase === 'cooldown' && renderCooldown) {
    return <>{renderCooldown(() => setPhase(mainIsVideo ? 'finished' : 'summary'))}</>;
  }

  // Combined summary.
  const elapsed = results.reduce((s, r) => s + r.durationSeconds, 0);
  const volume = results.reduce((s, r) => s + (r.totalVolume ?? 0), 0);
  const rounds = results.find((r) => r.roundsCompleted != null)?.roundsCompleted ?? null;
  const stats: { k: string; v: string }[] = [{ k: 'Partes', v: String(results.length) }];
  if (rounds != null) stats.push({ k: 'Rondas', v: String(rounds) });
  stats.push({ k: 'Tiempo', v: mmss(elapsed) });
  if (volume > 0) stats.push({ k: 'Volumen', v: workout.format === 'strength' ? formatWeight(volume, units.weight) : `${volume}` });
  return (
    <SummaryScreen
      title={results.map((r) => formatLabel(r.format) || 'Parte').join(' + ')}
      name={workout.name}
      stats={stats}
      parts={results.map((r, i) => ({
        title: partTitle(mainParts[i]!),
        amrap: r.format === 'amrap' ? amrapItems(mainParts[i]!) : null,
        results: edited?.[i] ?? r.results,
        ...partHeading(mainParts[i]!, units),
      }))}
      onParts={(next) => {
        setEdited(next);
        combinedSave.update(flat(next));
      }}
      photo={photoContext(workout, elapsed)}
      save={combinedSave.state}
      onRetry={combinedSave.retry}
      onDone={exit}
    />
  );
}

function Player({
  workout,
  programDayId = null,
  onFinish,
  renderCooldown,
  onPartDone,
  partIndex,
  partCount,
}: {
  workout: NonNullable<Awaited<ReturnType<typeof api.workout>>>;
  /** The program day this is trained from, saved with the session. */
  programDayId?: string | null;
  onFinish?: () => void;
  renderCooldown?: (onDone: () => void) => ReactNode;
  /** Multi-part session: report instead of showing the summary. */
  onPartDone?: (r: PartResult) => void;
  partIndex?: number;
  partCount?: number;
}) {
  const router = useRouter();
  const { units } = useUnits();
  const session = useMemo(() => buildSession(workout), [workout]);

  const [phase, setPhase] = useState<'active' | 'cooldown' | 'summary'>('active');
  // What the drawer asked for, by step (a strength rutina, a skill level, or with «Registrar reps y peso» on).
  const [marks, setMarks] = useState<Record<string, StepResult>>({});
  // AMRAP: rounds completed when the time ran out.
  const [rounds, setRounds] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  // The results as corrected on the summary.
  const [edited, setEdited] = useState<SetResultInput[] | null>(null);
  const startRef = useRef(0);
  useEffect(() => {
    startRef.current = Date.now();
  }, []);

  // The session's results: every pass of every exercise, as marked, else as prescribed (the summary lets
  // them be corrected, so a session played without the drawer still has its marks).
  const resultsList = (): SetResultInput[] => {
    if (edited) return edited;
    const steps = session.steps.filter((s): s is ExerciseStep => s.type === 'exercise');
    return entriesOfSteps(steps, units).map((e, i) => {
      const m = marks[e.key];
      if (!m) return toResult(e, e.initial, i, units);
      // A weight entered where none was prescribed (strength) counts too.
      const entry = m.loadKg != null ? { ...e, spec: { ...e.spec, withWeight: true } } : e;
      return toResult(
        entry,
        valuesOf({ reps: m.reps ?? e.initial.reps, loadKg: m.loadKg, distanceMeters: m.distanceMeters ?? e.initial.meters, seconds: m.seconds ?? e.initial.seconds }, units),
        i,
        units,
      );
    });
  };
  // The part's outcome from the current marks (shared by summary and onPartDone).
  const partResult = (secs: number, roundsDone: number): PartResult => {
    const list = resultsList();
    const isStrength = session.format === 'strength';
    const tonnage = list.reduce((sum, m) => sum + (m.reps || 0) * (m.loadKg || 0), 0);
    const repVolume = list.reduce((sum, m) => sum + (m.reps || 0), 0);
    const volume = isStrength ? tonnage : repVolume;
    return {
      format: session.format,
      durationSeconds: secs,
      roundsCompleted: session.mode === 'amrap' ? roundsDone : null,
      totalVolume: volume || null,
      results: list,
    };
  };

  // Saved as soon as the summary shows; «Listo» then leaves.
  const done = () => (onFinish ? onFinish() : leave(router, workout.id));
  const { state: saveState, retry, update } = useSessionSave(phase === 'summary', () => {
    const r = partResult(elapsed, rounds);
    return {
      workoutId: session.workoutId,
      programDayId,
      workoutName: session.name,
      ...segmentFields(workout),
      format: session.format,
      mode: 'guided',
      startedAt: startRef.current ? new Date(startRef.current).toISOString() : null,
      completedAt: new Date().toISOString(),
      durationSeconds: elapsed,
      roundsCompleted: r.roundsCompleted,
      totalVolume: r.totalVolume,
      results: r.results,
    };
  });

  const finish = (secs: number, roundsDone: number) => {
    setElapsed(secs);
    setRounds(roundsDone);
    if (onPartDone) {
      onPartDone(partResult(secs, roundsDone));
      return;
    }
    setPhase(renderCooldown ? 'cooldown' : 'summary');
  };

  // What the drawer got for a step (the weight as entered, else the prescribed one, in decimal kg).
  const logExercise = (s: ExerciseStep, r: StepResult) =>
    setMarks((m) => ({ ...m, [s.key]: { ...r, loadKg: r.loadKg ?? s.loadKg ?? undefined } }));

  if (session.steps.length === 0) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-bg px-8">
        <Text className="text-center font-extrabold text-[20px] text-ink">{workout.name}</Text>
        <Text className="text-center font-sans text-[14px] leading-6 text-ink-3">
          Esta rutina es un video, no tiene reproductor por pasos.
        </Text>
        <Pressable
          onPress={() => leave(router, workout.id)}
          className="h-12 items-center justify-center rounded-xl bg-surface-2 px-6"
        >
          <Text className="font-semibold text-[15px] text-ink">Volver</Text>
        </Pressable>
      </View>
    );
  }

  if (phase === 'cooldown' && renderCooldown) {
    return <>{renderCooldown(() => setPhase('summary'))}</>;
  }

  if (phase === 'summary') {
    const r = partResult(elapsed, rounds);
    const stats: { k: string; v: string }[] = [];
    if (r.roundsCompleted != null) stats.push({ k: 'Rondas', v: String(r.roundsCompleted) });
    stats.push({ k: 'Tiempo', v: mmss(elapsed) });
    stats.push({ k: 'Ejercicios', v: String(r.results.length) });
    if (r.totalVolume)
      stats.push({ k: 'Volumen', v: session.format === 'strength' ? formatWeight(r.totalVolume, units.weight) : `${r.totalVolume}` });

    return (
      <SummaryScreen
        title={`${formatLabel(session.format) || 'Rutina'} completada`}
        name={workout.name}
        stats={stats}
        parts={[{ title: partTitle(workout), amrap: null, results: r.results, ...partHeading(workout, units) }]}
        onParts={([next]) => {
          setEdited(next!);
          update(next!);
        }}
        photo={photoContext(workout, elapsed)}
        save={saveState}
        onRetry={retry}
        onDone={done}
      />
    );
  }

  return (
    <StepPlayer
      session={session}
      section={partCount && partCount > 1 ? `Rutina · Parte ${partIndex}/${partCount}` : 'Rutina'}
      track
      mustLog={workout.partOf?.kind === 'skill'}
      onStepDone={logExercise}
      onFinish={finish}
      onExit={() => leave(router, workout.id)}
    />
  );
}
