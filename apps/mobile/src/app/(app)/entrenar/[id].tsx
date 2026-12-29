import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { CreateWorkoutLogInput, SetResultInput, TrainingMode } from '@dmtx/schemas';
import { Button, Loading } from '../../../components/ui';
import { SummaryScreen } from '../../../components/player';
import { entriesOfSteps, partHeading, toResult, valuesOf } from '../../../components/results-editor';
import { amrapItems } from '../../../components/amrap-score';
import { partTitle, partsOf } from '../../../lib/parts';
import { blockDone, blockFields, blockTitle, blockVideoUrl, hasExercises, headingOf, mainBlocks, playView, sectionBlocks, sessionTitle } from '../../../lib/blocks';
import type { PhotoContext } from '../../../components/photo-share';
import { StepPlayer, type StepResult } from '../../../components/step-player';
import { AmrapPlayer } from '../../../components/player-amrap';
import { SectionIntro, SegmentPlayer } from '../../../components/player-guided';
import { VideoPhase } from '../../../components/video-phase';
import { ModeChoice } from '../../../components/mode-choice';
import { blockVideoKey, localVideoUri, useDownload, withLocalDemos, type Download } from '../../../lib/downloads';
import type { PlayView, WorkoutBlock, WorkoutDetail } from '../../../lib/types';
import { api } from '../../../lib/api';
import { saveLog } from '../../../lib/pending-logs';
import { useSessionSave } from '../../../lib/session-save';
import { beginInProgress, classKey, clearInProgress, getInProgress, releaseInProgress, updateInProgress, type InProgress, type StepsSnapshot } from '../../../lib/in-progress';
import { partialLog } from '../../../lib/partial-session';
import { useTrackStart } from '../../../lib/activity';
import { applySwaps, useSwaps } from '../../../lib/swaps';
import { buildSession, type ExerciseStep } from '../../../lib/session';
import { mmss } from '../../../lib/format';
import { useUnits } from '../../../lib/units-context';
import { formatWeight } from '../../../lib/units';
import { es, formatLabel } from '../../../i18n';

export default function Entrenar() {
  // `mode`: picked on the rutina screen (a block's «Clase en video» or its guide), so no choice here.
  // `day`: the program day this is trained from, saved with the session so that day counts as done.
  // `skill`: the skill it is trained as a level of.
  // `block`: the block of the rutina to play; the first main block without it.
  // `variant`: the variant the block belongs to («Gym», «Casa»); the rutina's first without it.
  // `resume`: pick up the session kept on the phone (left half-way) where it was.
  const { id, mode, day, skill, block, variant, resume } = useLocalSearchParams<{ id: string; mode?: TrainingMode; day?: string; skill?: string; block?: string; variant?: string; resume?: string }>();
  const q = useQuery({ queryKey: ['workout', id, variant ?? null, day ?? skill ?? null], queryFn: () => api.workout(id, variant, day, skill) });
  // Saved for offline use: without the API it plays from the copy kept with
  // the download, and the demos play from the phone either way.
  const download = useDownload(id);
  const saved = download?.status === 'done' ? download : undefined;
  const loaded = q.data ?? saved?.workout;
  // The exercises the member swapped for an alternative on the rutina screen.
  const swaps = useSwaps(id);
  const workout = useMemo(() => (loaded ? applySwaps(withLocalDemos(loaded, saved), swaps) : null), [loaded, saved, swaps]);

  if (q.isLoading && !saved) return <Loading />;
  const main = workout ? (workout.blocks.find((b) => b.id === block) ?? mainBlocks(workout)[0] ?? workout.blocks[0]) : undefined;
  if (!workout || !main) {
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        <Text className="text-center font-sans text-[15px] text-ink-3">{es.common.error}</Text>
      </View>
    );
  }
  // The session kept on the phone, when it is this block's.
  const kept = resume === '1' ? getInProgress() : null;
  const picked = kept && kept.workoutId === workout.id && kept.blockId === main.id ? kept : null;
  // Its block is gone from the rutina: starting another one in its place would be a surprise.
  if (resume === '1' && !picked) return <GoneSession />;
  return (
    <Session
      key={main.id}
      workout={workout}
      block={main}
      download={saved}
      initialMode={mode === 'class' || mode === 'guided' ? mode : null}
      programDayId={day ?? null}
      resume={picked}
    />
  );
}

function GoneSession() {
  const router = useRouter();
  return (
    <View className="flex-1 items-center justify-center gap-4 bg-bg px-8">
      <Text className="text-center font-heading text-[20px] text-ink">Ya no se puede continuar</Text>
      <Text className="text-center font-sans text-[14px] leading-6 text-ink-3">La rutina cambió y ese bloque ya no está. Puedes terminar la sesión desde Inicio con lo que marcaste.</Text>
      <Button label="Ir a Inicio" className="px-8" onPress={() => router.replace('/(app)/(tabs)/inicio')} />
    </View>
  );
}

/** What a player keeps on the phone about the session it plays (see lib/in-progress.ts). */
export interface Keep {
  /** The session's identity and start. */
  base: Pick<InProgress, 'workoutId' | 'variantId' | 'blockId' | 'programDayId' | 'skillId' | 'title' | 'thumbnailUrl' | 'startedAt'>;
  /** A block of several parts: the ones already done and which one this is. */
  partIndex: number;
  partResults: PartResult[];
  /** The player's place when the session is picked up where it was left. */
  resume: InProgress['player'];
}

/** The session on the photo card: the rutina (and its block), and the program or skill it belongs to. */
const photoContext = (w: WorkoutDetail, b: WorkoutBlock, durationSeconds: number): PhotoContext => ({
  title: sessionTitle(w, b.name),
  subtitle: headingOf(w).above,
  durationSeconds,
});

/** Out of the session: back where it was opened from, or to the rutina when there is no way back (a deep link). */
const leave = (router: ReturnType<typeof useRouter>, workoutId: string) =>
  router.canGoBack() ? router.back() : router.replace(`/(app)/rutinas/${workoutId}`);

/** What one tracked part reports when it ends, merged into a single log at the end. */
export interface PartResult {
  format: PlayView['format'];
  durationSeconds: number;
  roundsCompleted: number | null;
  totalVolume: number | null;
  results: SetResultInput[];
}

/** A session's payload for an untracked block (a warm-up, a stretch, a class): what was done and when. */
const plainLog = (view: PlayView, programDayId: string | null, mode: TrainingMode, startedAt: number): CreateWorkoutLogInput => ({
  workoutId: view.id,
  programDayId,
  workoutName: view.name,
  ...blockFields(view),
  format: null,
  mode,
  startedAt: new Date(startedAt).toISOString(),
  completedAt: new Date().toISOString(),
  durationSeconds: Math.round((Date.now() - startedAt) / 1000),
  results: [],
});

/**
 * An optional block (the warm-up, the stretch) around the main one: its video
 * (if it has one), else its guided parts; done or skipped, it moves on. Done,
 * it logs a session of its own.
 */
function SideBlock({
  view,
  download,
  title,
  note,
  doLabel,
  skipLabel,
  programDayId,
  intro = true,
  onDone,
  onExit,
}: {
  view: PlayView;
  download: Download | undefined;
  title: string;
  note: string;
  doLabel: string;
  skipLabel: string;
  programDayId: string | null;
  /** Off when started on its own: straight to the class or the exercises, no «Hacer / Saltar» screen. */
  intro?: boolean;
  onDone: () => void;
  onExit: () => void;
}) {
  const parts = useMemo(() => partsOf(view).filter(hasExercises), [view]);
  const videoUri = view.block ? (localVideoUri(download, blockVideoKey(view.block.id)) ?? blockVideoUrl(view.block)) : null;
  const [step, setStep] = useState<'intro' | 'video' | 'parts'>(!intro || (videoUri && !parts.length) ? (videoUri ? 'video' : 'parts') : 'intro');
  const [idx, setIdx] = useState(0);
  const startRef = useRef(0);
  useEffect(() => {
    startRef.current = Date.now();
  }, []);
  const log = useMutation({ mutationFn: (payload: CreateWorkoutLogInput) => saveLog(payload) });
  const finish = (mode: TrainingMode) => {
    log.mutate(plainLog(view, programDayId, mode, startRef.current));
    onDone();
  };
  if (step === 'intro') {
    return (
      <SectionIntro
        workout={view}
        title={title}
        note={note}
        doLabel={doLabel}
        skipLabel={skipLabel}
        onDo={() => setStep(videoUri ? 'video' : 'parts')}
        onSkip={onDone}
        onExit={onExit}
      />
    );
  }
  if (step === 'video' && videoUri) {
    return (
      <VideoPhase
        name={sessionTitle(view)}
        uri={videoUri}
        offline={!!view.block && !!localVideoUri(download, blockVideoKey(view.block.id))}
        durationSeconds={view.video?.durationSeconds ?? null}
        aspect={view.video?.aspect ?? null}
        captions={view.video?.captions ?? false}
        resumeKey={`${view.id}#${view.block?.id ?? 'side'}`}
        doneLabel="Continuar"
        onDone={() => finish('class')}
        onExit={onDone}
      />
    );
  }
  const part = parts[idx];
  if (!part) {
    onDone();
    return null;
  }
  return (
    <SegmentPlayer
      key={`s${idx}`}
      workout={part}
      section={title}
      onComplete={() => (idx + 1 < parts.length ? setIdx(idx + 1) : finish('guided'))}
      onExit={onDone}
    />
  );
}

/**
 * Sequences the optional warm-up and stretch blocks around the block played
 * (each one its own session), and plays the block itself: its class, or its
 * parts guided, with one summary and one log for the block.
 */
function Session({
  workout,
  block,
  download,
  initialMode,
  programDayId,
  resume,
}: {
  workout: WorkoutDetail;
  block: WorkoutBlock;
  download: Download | undefined;
  initialMode: TrainingMode | null;
  programDayId: string | null;
  /** The session kept on the phone, to pick up where it was: straight to the work, at its part and place. */
  resume: InProgress | null;
}) {
  const router = useRouter();
  const { units } = useUnits();
  const view = useMemo(() => playView(workout, block), [workout, block]);
  const mainParts = useMemo(() => partsOf(view), [view]);
  // The warm-up goes with the first main block of the day, the stretch with the last one left.
  const others = mainBlocks(workout).filter((b) => b.id !== block.id);
  // Only blocks with something to do (a video, or exercises the app guides); played around a MAIN block only.
  const sides = (section: 'warmup' | 'cooldown') =>
    block.section === 'main' ? sectionBlocks(workout, section).map((b) => playView(workout, b)).filter((v) => !!v.video?.url || hasExercises(v)) : [];
  const warmups = useMemo(
    () => (others.every((b) => !blockDone(workout, b, programDayId)) ? sides('warmup') : []),
    [workout, block, programDayId], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const cooldowns = useMemo(
    () => (others.every((b) => blockDone(workout, b, programDayId)) ? sides('cooldown') : []),
    [workout, block, programDayId], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const videoUri = localVideoUri(download, blockVideoKey(block.id)) ?? blockVideoUrl(block);
  const mainGuided = block.isGuided && mainParts.length > 0;
  // A block both written and on video: the user chooses once, follow the class or be guided.
  const canChoose = block.hasVideo && mainGuided;
  const [mode, setMode] = useState<TrainingMode | null>(resume?.player?.kind === 'class' ? 'class' : initialMode);
  // The video class replaces the tracked work (a pending video still counts: it shows «se está preparando»).
  const mainIsVideo = block.hasVideo && (mode === 'class' || !mainGuided);
  const loggedMode: TrainingMode = mainIsVideo ? 'class' : 'guided';

  type Phase = 'choose' | 'warmup' | 'main-video' | 'main' | 'cooldown' | 'summary' | 'finished';
  const [phase, setPhase] = useState<Phase>(() => (resume ? (resume.player?.kind === 'class' ? 'main-video' : 'main') : canChoose && !initialMode ? 'choose' : warmups.length ? 'warmup' : mainIsVideo ? 'main-video' : 'main'));
  const goMain = () => setPhase(mainIsVideo ? 'main-video' : 'main');
  const [warmupIdx, setWarmupIdx] = useState(0);
  const [cooldownIdx, setCooldownIdx] = useState(0);
  const [mainIdx, setMainIdx] = useState(resume?.partIndex ?? 0);
  const [results, setResults] = useState<PartResult[]>(resume?.partResults ?? []);
  // The parts' marks, as corrected on the combined summary; saved as one list.
  const [edited, setEdited] = useState<SetResultInput[][] | null>(null);
  const flat = (lists: SetResultInput[][]) => {
    let pos = 0;
    return lists.flatMap((list) => list.map((x) => ({ ...x, position: pos++ })));
  };
  const combinedResults = () => flat(edited ?? results.map((r) => r.results));
  // When the session started (kept when picked up where it was).
  const [startedAt] = useState(() => resume?.startedAt ?? Date.now());
  const exit = () => leave(router, workout.id);
  /** What the players keep on the phone about this session (its identity and, for several parts, where it is). */
  const keep = (partIndex: number, partResults: PartResult[], resumed: boolean): Keep => ({
    base: { workoutId: workout.id, variantId: view.variantId ?? null, blockId: block.id, programDayId, skillId: workout.partOf?.kind === 'skill' ? workout.partOf.id : null, title: workout.partOf?.name ?? workout.name, thumbnailUrl: workout.thumbnailUrl, startedAt },
    partIndex,
    partResults,
    resume: resumed ? (resume?.player ?? null) : null,
  });
  // The work is done (whatever follows): nothing left to pick up.
  useEffect(() => {
    if (phase === 'summary' || phase === 'finished' || phase === 'cooldown') clearInProgress();
  }, [phase]);

  // A class is a session in progress too, at its place in the video.
  const classPartial = (seconds: number): CreateWorkoutLogInput => ({ ...plainLog(view, programDayId, 'class', startedAt), completedAt: null, durationSeconds: seconds });
  const inClass = phase === 'main-video' && mainIsVideo && !!videoUri;
  useEffect(() => {
    if (!inClass) return;
    const seconds = resume?.player?.kind === 'class' ? resume.player.seconds : 0;
    beginInProgress({ ...keep(0, [], false).base, updatedAt: Date.now(), partIndex: 0, partResults: [], player: { kind: 'class', seconds }, partial: classPartial(seconds) });
    return () => releaseInProgress();
  }, [inClass]); // eslint-disable-line react-hooks/exhaustive-deps
  useTrackStart(workout.id, block.name, programDayId, !!resume);

  // Saved as soon as the combined summary shows.
  const combinedSave = useSessionSave(phase === 'summary', () => ({
    workoutId: workout.id,
    programDayId,
    workoutName: workout.name,
    ...blockFields(view),
    format: mainParts[0]?.format ?? block.format,
    mode: 'guided',
    startedAt: new Date(startedAt).toISOString(),
    completedAt: new Date().toISOString(),
    durationSeconds: results.reduce((s, r) => s + r.durationSeconds, 0),
    roundsCompleted: results.find((r) => r.format === 'amrap')?.roundsCompleted ?? null,
    totalVolume: results.reduce((s, r) => s + (r.totalVolume ?? 0), 0) || null,
    results: combinedResults(),
  }));
  // A class has no marks, but finishing it is still a session: logged as soon as the finish screen shows.
  const classLog = useMutation({ mutationFn: (payload: CreateWorkoutLogInput) => saveLog(payload) });
  const classLogged = useRef(false);
  useEffect(() => {
    if (phase !== 'finished' || classLogged.current) return;
    classLogged.current = true;
    classLog.mutate(plainLog(view, programDayId, loggedMode, startedAt));
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // The warm-up or the stretch started on its own: played straight away (no intro), done without marks, and back.
  if (block.section !== 'main') {
    return <SideBlock view={view} download={download} title={blockTitle(block)} note="" doLabel="" skipLabel="" programDayId={programDayId} intro={false} onDone={exit} onExit={exit} />;
  }

  if (phase === 'choose') {
    return (
      <ModeChoice
        name={sessionTitle(workout, block.name)}
        videoSeconds={block.video?.durationSeconds ?? null}
        onChoose={(m) => {
          setMode(m);
          setPhase(warmups.length ? 'warmup' : block.hasVideo && (m === 'class' || !mainGuided) ? 'main-video' : 'main');
        }}
        onExit={exit}
      />
    );
  }

  if (phase === 'warmup') {
    const w = warmups[warmupIdx];
    if (!w) {
      goMain();
      return null;
    }
    const next = () => (warmupIdx + 1 < warmups.length ? setWarmupIdx(warmupIdx + 1) : goMain());
    return (
      <SideBlock
        key={`w${warmupIdx}`}
        view={w}
        download={download}
        title={w.block ? blockTitle(w.block) : 'Calentamiento'}
        note="Calentar reduce el riesgo de lesión y te prepara para rendir mejor."
        doLabel="Hacer calentamiento"
        skipLabel="Saltar calentamiento"
        programDayId={programDayId}
        onDone={next}
        onExit={exit}
      />
    );
  }

  // The stretch runs after the work but before the results.
  const hasCooldown = cooldowns.length > 0;
  const renderCooldown = hasCooldown
    ? (onDone: () => void) => {
        const c = cooldowns[cooldownIdx];
        if (!c) {
          onDone();
          return null;
        }
        return (
          <SideBlock
            key={`c${cooldownIdx}`}
            view={c}
            download={download}
            title={c.block ? blockTitle(c.block) : 'Estiramiento'}
            note="Estirar ayuda a tu recuperación y baja las pulsaciones poco a poco."
            doLabel="Hacer estiramiento"
            skipLabel="Saltar y ver resultados"
            programDayId={programDayId}
            onDone={() => (cooldownIdx + 1 < cooldowns.length ? setCooldownIdx(cooldownIdx + 1) : onDone())}
            onExit={onDone}
          />
        );
      }
    : undefined;

  // A video class: nothing to track, so the stretch (if any) and a plain finish follow it.
  if (phase === 'main-video' && mainIsVideo) {
    if (!videoUri) {
      return (
        <View className="flex-1 items-center justify-center gap-4 bg-bg px-8">
          <Text className="text-center font-heading text-[20px] text-ink">{sessionTitle(workout)}</Text>
          <Text className="text-center font-sans text-[14px] leading-6 text-ink-3">El video todavía se está preparando. Vuelve en unos minutos.</Text>
          <Button label="Volver" className="px-8" onPress={exit} />
        </View>
      );
    }
    return (
      <VideoPhase
        name={sessionTitle(workout, block.name)}
        uri={videoUri}
        offline={!!localVideoUri(download, blockVideoKey(block.id))}
        durationSeconds={block.video?.durationSeconds ?? null}
        aspect={block.video?.aspect ?? null}
        captions={block.video?.captions ?? false}
        resumeKey={classKey(workout.id, block.id)}
        onPlace={(seconds) => updateInProgress({ player: { kind: 'class', seconds }, partial: classPartial(Math.round(seconds)) })}
        doneLabel={hasCooldown ? 'Continuar' : 'Terminar'}
        onDone={() => setPhase(hasCooldown ? 'cooldown' : 'finished')}
        onExit={exit}
      />
    );
  }
  if (phase === 'finished') {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-bg px-8">
        <Text className="text-center font-heading text-[24px] text-ink">¡{block.name ? 'Bloque' : 'Rutina'} completad{block.name ? 'o' : 'a'}!</Text>
        <Text className="text-center font-sans text-[14px] leading-6 text-ink-3">{sessionTitle(workout, block.name)}</Text>
        <Pressable onPress={exit} className="h-12 items-center justify-center rounded-xl bg-accent px-8">
          <Text className="font-bold text-[15px] text-white">Volver</Text>
        </Pressable>
      </View>
    );
  }

  const title = blockTitle(block);
  const photo = (seconds: number) => photoContext(workout, block, seconds);

  // One part: the players own their summary and save, as before.
  if (!mainIsVideo && mainParts.length <= 1) {
    const main = mainParts[0] ?? { ...view, blocks: [] };
    const k = keep(0, [], !!resume);
    if (main.format === 'amrap') return <AmrapPlayer workout={main} programDayId={programDayId} keep={k} onFinish={exit} renderCooldown={renderCooldown} />;
    return <Player workout={main} title={title} photo={photo} programDayId={programDayId} keep={k} onFinish={exit} renderCooldown={renderCooldown} />;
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
    // Picked up where it was: only the part that was playing opens at its place.
    const k = keep(mainIdx, results, !!resume && resume.partIndex === mainIdx);
    if (part.format === 'amrap') return <AmrapPlayer key={key} workout={part} programDayId={programDayId} keep={k} partIndex={mainIdx + 1} partCount={mainParts.length} onPartDone={onPartDone} onFinish={exit} />;
    return <Player key={key} workout={part} title={title} photo={photo} programDayId={programDayId} keep={k} partIndex={mainIdx + 1} partCount={mainParts.length} onPartDone={onPartDone} onFinish={exit} />;
  }
  if (phase === 'cooldown' && renderCooldown) {
    return <>{renderCooldown(() => setPhase(mainIsVideo ? 'finished' : 'summary'))}</>;
  }

  // Combined summary.
  const elapsed = results.reduce((s, r) => s + r.durationSeconds, 0);
  const volume = results.reduce((s, r) => s + (r.totalVolume ?? 0), 0);
  const rounds = results.find((r) => r.format === 'amrap')?.roundsCompleted ?? null;
  const stats: { k: string; v: string }[] = [{ k: 'Partes', v: String(results.length) }];
  if (rounds != null) stats.push({ k: 'Rondas', v: String(rounds) });
  stats.push({ k: 'Tiempo', v: mmss(elapsed) });
  if (volume > 0) stats.push({ k: 'Volumen', v: block.format === 'strength' ? formatWeight(volume, units.weight) : `${volume}` });
  return (
    <SummaryScreen
      title={results.map((r) => formatLabel(r.format) || 'Parte').join(' + ')}
      name={sessionTitle(workout, block.name)}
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
      photo={photo(elapsed)}
      save={combinedSave.state}
      onRetry={combinedSave.retry}
      onDone={exit}
    />
  );
}

function Player({
  workout,
  title,
  photo,
  programDayId = null,
  keep,
  onFinish,
  renderCooldown,
  onPartDone,
  partIndex,
  partCount,
}: {
  workout: PlayView;
  /** The block's name for the player's heading. */
  title: string;
  photo: (seconds: number) => PhotoContext;
  /** The program day this is trained from, saved with the session. */
  programDayId?: string | null;
  /** What is kept on the phone about the session, and where to pick it up. */
  keep: Keep;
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
  const resumed = keep.resume?.kind === 'steps' ? keep.resume : null;

  const [phase, setPhase] = useState<'active' | 'cooldown' | 'summary'>('active');
  // What the drawer asked for, by step (a strength rutina, a skill level, or with «Registrar reps y peso» on).
  const [marks, setMarks] = useState<Record<string, StepResult>>(resumed?.marks ?? {});
  const marksRef = useRef(marks);
  useEffect(() => {
    marksRef.current = marks;
  }, [marks]);
  // AMRAP: rounds completed when the time ran out; an EMOM or a Tabata, the intervals it got to.
  const [rounds, setRounds] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  // The results as corrected on the summary.
  const [edited, setEdited] = useState<SetResultInput[] | null>(null);
  const startRef = useRef(keep.base.startedAt);
  useEffect(() => {
    if (!startRef.current) startRef.current = Date.now();
  }, []);

  // The session's results: every pass of every exercise, as marked, else as prescribed (the summary lets
  // them be corrected, so a session played without the drawer still has its marks).
  // An EMOM or a Tabata ended early has only the intervals it got to.
  const resultsList = (roundsDone: number, marked = marks): SetResultInput[] => {
    if (edited) return edited;
    const steps = session.steps.filter((s): s is ExerciseStep => s.type === 'exercise' && (!session.intervals || (s.round ?? 1) <= roundsDone));
    return entriesOfSteps(steps, units).map((e, i) => {
      const m = marked[e.key];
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
  const partResult = (secs: number, roundsDone: number, marked = marks): PartResult => {
    const list = resultsList(roundsDone, marked);
    const isStrength = session.format === 'strength';
    const tonnage = list.reduce((sum, m) => sum + (m.reps || 0) * (m.loadKg || 0), 0);
    const repVolume = list.reduce((sum, m) => sum + (m.reps || 0), 0);
    const volume = isStrength ? tonnage : repVolume;
    return {
      format: session.format,
      durationSeconds: secs,
      roundsCompleted: session.mode === 'amrap' || session.intervals ? roundsDone : null,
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
      ...blockFields(workout),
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
      // The last mark was entered just now.
      onPartDone(partResult(secs, roundsDone, marksRef.current));
      return;
    }
    // Done: nothing left to pick up (the save that follows goes through the queue, offline too).
    clearInProgress();
    setPhase(renderCooldown ? 'cooldown' : 'summary');
  };

  // What the drawer got for a step (the weight as entered, else the prescribed one, in decimal kg).
  const logExercise = (s: ExerciseStep, r: StepResult) => {
    marksRef.current = { ...marksRef.current, [s.key]: { ...r, loadKg: r.loadKg ?? s.loadKg ?? undefined } };
    setMarks(marksRef.current);
  };

  // --- Kept on the phone as it goes, in case they leave or the app closes.
  /** The marks entered so far only (what was not reached is not made up), as a session without an end; an EMOM's intervals gone by count as written. */
  const partial = (secs: number, roundsDone: number): CreateWorkoutLogInput => {
    const steps = session.steps.filter((s): s is ExerciseStep => s.type === 'exercise');
    const m = marksRef.current;
    const list = entriesOfSteps(steps, units)
      .filter((e) => !!m[e.key] || (!!session.intervalSeconds && (e.round ?? 1) <= roundsDone))
      .map((e, i) => {
        const r = m[e.key];
        if (!r) return toResult(e, e.initial, i, units);
        const entry = r.loadKg != null ? { ...e, spec: { ...e.spec, withWeight: true } } : e;
        return toResult(entry, valuesOf({ reps: r.reps ?? e.initial.reps, loadKg: r.loadKg, distanceMeters: r.distanceMeters ?? e.initial.meters, seconds: r.seconds ?? e.initial.seconds }, units), i, units);
      });
    return partialLog({ view: workout, programDayId, startedAt: startRef.current, elapsed: secs, format: session.format, rounds: session.mode === 'amrap' || session.intervals ? roundsDone : null, results: list, previous: keep.partResults });
  };
  /** The rounds (or intervals) already behind at a place of the player. */
  const roundsAt = (st: { index: number; round: number }) =>
    session.intervals ? (session.steps[st.index]?.round ?? 1) - 1 : session.mode === 'amrap' ? Math.max(0, st.round - 1) : st.round;
  useEffect(() => {
    beginInProgress({ ...keep.base, startedAt: startRef.current, updatedAt: Date.now(), partIndex: keep.partIndex, partResults: keep.partResults, player: resumed, partial: partial(resumed?.elapsed ?? 0, resumed ? roundsAt(resumed) : 0) });
    return () => releaseInProgress();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onProgress = (st: Parameters<NonNullable<React.ComponentProps<typeof StepPlayer>['onProgress']>>[0]) => {
    const player: StepsSnapshot = { kind: 'steps', ...st, marks: marksRef.current };
    updateInProgress({ player, partial: partial(st.elapsed, roundsAt(st)) });
  };

  if (session.steps.length === 0) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-bg px-8">
        <Text className="text-center font-heading text-[20px] text-ink">{sessionTitle(workout)}</Text>
        <Text className="text-center font-sans text-[14px] leading-6 text-ink-3">Este bloque es un video, no tiene reproductor por pasos.</Text>
        <Pressable onPress={() => leave(router, workout.id)} className="h-12 items-center justify-center rounded-xl bg-surface-2 px-6">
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
    if (session.intervals) stats.push({ k: 'Intervalos', v: `${r.roundsCompleted} / ${session.intervals}` });
    else if (r.roundsCompleted != null) stats.push({ k: 'Rondas', v: String(r.roundsCompleted) });
    stats.push({ k: 'Tiempo', v: mmss(elapsed) });
    if (!session.intervals) stats.push({ k: 'Ejercicios', v: String(r.results.length) });
    if (r.totalVolume && !session.intervals) stats.push({ k: 'Volumen', v: session.format === 'strength' ? formatWeight(r.totalVolume, units.weight) : `${r.totalVolume}` });

    return (
      <SummaryScreen
        title={`${formatLabel(session.format) || 'Bloque'} completad${formatLabel(session.format) ? 'o' : 'o'}`}
        name={sessionTitle(workout, workout.block?.name)}
        stats={stats}
        parts={[{ title: partTitle(workout), amrap: null, results: r.results, ...partHeading(workout, units) }]}
        onParts={([next]) => {
          setEdited(next!);
          update(next!);
        }}
        photo={photo(elapsed)}
        save={saveState}
        onRetry={retry}
        onDone={done}
      />
    );
  }

  return (
    <StepPlayer
      session={session}
      // An EMOM or a Tabata says its interval, not the block's heading too.
      section={[session.intervals ? null : title, partCount && partCount > 1 ? `Parte ${partIndex}/${partCount}` : null].filter(Boolean).join(' · ')}
      track
      mustLog={workout.partOf?.kind === 'skill'}
      initial={resumed}
      onProgress={onProgress}
      onStepDone={logExercise}
      onFinish={finish}
      onExit={() => leave(router, workout.id)}
    />
  );
}
