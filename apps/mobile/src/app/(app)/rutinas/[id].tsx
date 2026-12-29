import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { hrefToResume, useKeptSession } from '../../../lib/in-progress';
import { Bold, ConfirmDialog } from '../../../components/confirm';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Loading, Fade, Rail, Thumb } from '../../../components/ui';
import { Markdown } from '../../../components/markdown';
import { BodyMap } from '../../../components/body-map';
import { useTrackActivity } from '../../../lib/activity';
import { DownloadButton } from '../../../components/download-button';
import { LikeButton } from '../../../components/like-button';
import { GoalMark, goalMark, goalTarget, type LevelGoal } from '../../../components/level-goal';
import { useStickyHeader } from '../../../components/sticky-header';
import { api } from '../../../lib/api';
import { canDownload, useDownload } from '../../../lib/downloads';
import { useAccess } from '../../../lib/access';
import { difficultyLabel, es, formatLabel } from '../../../i18n';
import { durationLabel, loadLabel, mmss, tempoDash } from '../../../lib/format';
import { useUnits } from '../../../lib/units-context';
import { formatDistance, formatWeight, weightToKg, type Units } from '../../../lib/units';
import type { BlockGroup, PlayerExercise, WorkoutBlock, WorkoutDetail, WorkoutItem } from '../../../lib/types';
import { swapExercise, useSwaps } from '../../../lib/swaps';
import { blockTitle, flattenGroups, headingOf, lastLogOf, nextBlock } from '../../../lib/blocks';
import { AlternativesSheet, ExerciseSheet } from '../../../components/exercise-sheet';
import { Sheet, SheetOption } from '../../../components/sheet';
import { CheckCircleIcon, ListIcon, PlayIcon, SwapIcon } from '../../../components/icons';
import { useSubscribe } from '../../../lib/subscribe';
import { isoDay, today, weekStartPosition } from '../../../lib/program';
import { isSoloProgram, rememberSoloProgram } from '../../../lib/solo-programs';
import { useColors } from '../../../theme';

/**
 * What an exercise asks for, as the player words it: «5 reps @60 kg», «0:45»,
 * «800 m»; «3 × 5 reps» only inside real rounds (otherwise its sets are the
 * rounds, said in the heading above it).
 */
function itemTarget(item: WorkoutItem, inRounds: boolean, units: Units): string {
  const mt = item.measure ?? (item.workSeconds != null ? 'time' : item.distanceMeters != null ? 'distance' : 'reps');
  const base =
    mt === 'time' && item.workSeconds != null
      ? mmss(item.workSeconds)
      : mt === 'distance' && item.distanceMeters != null
        ? formatDistance(item.distanceMeters, units.distance)
        : item.reps != null
          ? `${item.reps} reps${item.perSide ? '/lado' : ''}`
          : '';
  const sets = item.sets && item.sets > 1 ? item.sets : null;
  const withSets = sets && inRounds ? `${sets} × ${base}` : base;
  const l = item.loadPrescription;
  const load = l?.type === 'absolute' ? `@${formatWeight(weightToKg(l.value, l.unit), units.weight)}` : loadLabel(l, units.weight);
  return [withSets, load].filter(Boolean).join(' ');
}

function itemSub(item: WorkoutItem): string {
  const tempo = item.tempoOverride ?? item.exercise?.defaultTempo ?? null;
  const parts: string[] = [];
  if (tempo) parts.push(`Tempo ${tempoDash(tempo)}`);
  if (item.perSide) parts.push('bilateral');
  return parts.join(' · ');
}

// Group a block's groups into display units, matching the admin's preview:
// consecutive loose exercises collapse into one tight run; a "real" group
// (multiple exercises or >1 round) stands apart with a rounds header.
type PvUnit = { rounds: number | null; loose: boolean; items: WorkoutItem[] };
function unitsFor(groups: BlockGroup[]): PvUnit[] {
  const units: PvUnit[] = [];
  for (const g of groups) {
    if (g.items.length === 0) continue;
    const isGroup = g.items.length > 1 || (g.rounds != null && g.rounds > 1);
    if (isGroup) {
      units.push({ rounds: g.rounds, loose: false, items: [...g.items] });
    } else {
      const last = units[units.length - 1];
      if (last && last.loose) last.items.push(...g.items);
      else units.push({ rounds: null, loose: true, items: [...g.items] });
    }
  }
  return units;
}

// Compact timing summary after the format name, e.g. "5:00 × 5" (EMOM).
function formatHeadline(format: string | null, cfg: unknown): string {
  if (!format || !cfg || typeof cfg !== 'object') return '';
  const c = cfg as Record<string, unknown>;
  const n = (k: string) => {
    const v = Number(c[k]);
    return Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
  };
  const dur = (s: number) => (s % 60 === 0 ? `${s / 60} min` : mmss(s));
  const join = (...p: string[]) => p.filter(Boolean).join(' · ');
  switch (format) {
    case 'amrap':
      return n('totalSeconds') ? dur(n('totalSeconds')) : '';
    case 'emom':
      return [n('intervalSeconds') ? mmss(n('intervalSeconds')) : '', n('rounds') ? `× ${n('rounds')}` : ''].filter(Boolean).join(' ');
    case 'tabata':
      return [n('rounds') ? `${n('rounds')} ×` : '', n('workSeconds') || n('restSeconds') ? `${n('workSeconds')}s/${n('restSeconds')}s` : ''].filter(Boolean).join(' ');
    case 'chipper':
      return n('timeCapSeconds') ? `límite ${dur(n('timeCapSeconds'))}` : '';
    case 'for_time':
      return join(n('rounds') ? `${n('rounds')} rondas` : '', n('timeCapSeconds') ? `límite ${dur(n('timeCapSeconds'))}` : '');
    case 'circuit':
      return join(n('rounds') ? `${n('rounds')} rondas` : '', n('restBetweenRoundsSeconds') ? `desc ${n('restBetweenRoundsSeconds')}s` : '');
    default:
      return '';
  }
}

/** A block's content as sections of the list: its parts (a format and its exercises) and loose groups. */
type Sec = { key: string; label: string; units: PvUnit[]; video?: { seconds: number | null; pending: boolean }; play?: () => void };
function sectionsOf(b: WorkoutBlock): Sec[] {
  const out: Sec[] = [];
  let loose: BlockGroup[] = [];
  const flush = () => {
    if (loose.length) out.push({ key: `${b.id}-l${out.length}`, label: '', units: unitsFor(loose) });
    loose = [];
  };
  b.groups.forEach((g) => {
    if (g.kind === 'part') {
      flush();
      const h = formatHeadline(g.format, g.formatConfig);
      out.push({ key: g.id, label: `${formatLabel(g.format)}${h ? ` ${h}` : ''}`, units: unitsFor(flattenGroups(g.groups)) });
    } else loose.push(...flattenGroups([g]));
  });
  flush();
  return out.filter((s) => s.units.length > 0);
}

/**
 * The rutina's variants («Gym», «Casa»), right above its blocks: the same
 * rutina for another place. They share the width evenly while they fit; when
 * they do not, each takes its label's and they slide sideways, with the picked
 * one in view.
 */
function VariantTabs({ value, options, onChange }: { value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  const scroll = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  const content = useRef(0);
  const lefts = useRef<Record<string, number>>({});
  /** Bring the picked one into view, with a bit of the one before it. */
  const reveal = (animated: boolean) => {
    const x = Math.max(0, Math.min((lefts.current[value] ?? 0) - 40, content.current - width));
    scroll.current?.scrollTo({ x, animated });
  };
  useEffect(() => {
    reveal(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <View className="overflow-hidden rounded-xl bg-surface-2 p-1">
      <ScrollView
        ref={scroll}
        horizontal
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onContentSizeChange={(w) => {
          content.current = w;
          reveal(false);
        }}
      >
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              onPress={() => onChange(o.value)}
              onLayout={(e) => {
                lefts.current[o.value] = e.nativeEvent.layout.x;
                if (on) reveal(false);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              className={`items-center justify-center rounded-lg px-4 py-2 ${on ? 'bg-accent' : ''}`}
              style={{ minWidth: width / options.length }}
            >
              <Text className={`font-semibold text-[14px] ${on ? 'text-on-accent' : 'text-ink-3'}`}>{o.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export default function RutinaDetalle() {
  const colors = useColors();
  // `day`: opened from a program's day; it goes on to the session, which marks that day done.
  // `variant`: the variant to show («Gym», «Casa»); the first without it. Picked on the screen, it goes on to the session too.
  // `program`: the program whose screen it was opened from (a rutina that is also in the catalog does not say it itself).
  const { id, day, skill, variant, program: fromProgram } = useLocalSearchParams<{ id: string; day?: string; skill?: string; variant?: string; program?: string }>();
  // The session in progress: on its own block, «Reanudar» asks whether to pick it up or start over; starting another one asks first.
  const kept = useKeptSession();
  const [askResume, setAskResume] = useState(false);
  const [askNew, setAskNew] = useState<{ block: WorkoutBlock; mode?: 'class' | 'guided' } | null>(null);
  const [askNewOpen, setAskNewOpen] = useState(false);
  const router = useRouter();
  const { subscribe, opening, dialog } = useSubscribe();
  const insets = useSafeAreaInsets();
  const { units } = useUnits();
  const active = useAccess();
  const qc = useQueryClient();
  const q = useQuery({
    // Where it was opened from (a program's day, a skill's level) is part of what it says.
    queryKey: ['workout', id, variant ?? null, day ?? skill ?? null],
    queryFn: () => api.workout(id, variant, day, skill),
    // Another variant picked: the one on screen stays until it arrives.
    placeholderData: (prev) => (prev?.id === id ? prev : undefined),
  });
  // The other variants, fetched ahead so that picking one shows it at once.
  const arrived = q.isPlaceholderData ? undefined : q.data;
  useEffect(() => {
    if (!arrived?.variantId || (arrived.variants?.length ?? 0) < 2) return;
    // Opened without saying which: kept under its own variant too, to come back to it.
    if (!variant) qc.setQueryData(['workout', id, arrived.variantId, day ?? skill ?? null], arrived);
    for (const v of arrived.variants ?? []) {
      if (v.id === arrived.variantId) continue;
      void qc.prefetchQuery({ queryKey: ['workout', id, v.id, day ?? skill ?? null], queryFn: () => api.workout(id, v.id, day, skill), staleTime: 5 * 60_000 });
    }
  }, [arrived, variant, id, day, skill, qc]);
  useTrackActivity('view_workout', id);
  // Saved for offline use: the page opens from the copy kept with the download when the API cannot be reached.
  const download = useDownload(id);
  const offlineCopy = download?.status === 'done' ? download.workout : undefined;
  // The variant asked for (from the API, or the copy when it is that one); else, while it loads or when it cannot be
  // reached, one we do have.
  const loaded =
    arrived ??
    (!variant || offlineCopy?.variantId === variant ? offlineCopy : undefined) ??
    q.data ??
    qc.getQueriesData<WorkoutDetail>({ queryKey: ['workout', id] }).find(([, d]) => d)?.[1] ??
    offlineCopy;
  const swaps = useSwaps(id);
  // The program it belongs to: starting it without having joined asks first whether to join.
  const programId = fromProgram ?? (loaded?.partOf?.kind === 'program' ? loaded.partOf.id : null);
  const programQ = useQuery({ queryKey: ['program', programId], queryFn: () => api.program(programId!), enabled: !!programId && active });
  const [askJoin, setAskJoin] = useState<{ block: WorkoutBlock | null; mode?: 'class' | 'guided' } | null>(null);
  const join = useMutation({
    mutationFn: (v: { programId: string; startPosition: number }) => api.startProgram(v.programId, { startDate: isoDay(today()), startPosition: v.startPosition }),
    onSuccess: (_r, v) => {
      void qc.invalidateQueries({ queryKey: ['my-programs'] });
      void qc.invalidateQueries({ queryKey: ['program', v.programId] });
    },
  });
  // The bar's buttons — download, like, done — pinned to the top from the start.
  const actions: ReactNode = loaded ? (
    <>
      {canDownload(loaded) ? <DownloadButton workout={loaded} variant="round" /> : null}
      <LikeButton kind="workout" id={loaded.id} liked={!!loaded.liked} variant="round" />
    </>
  ) : null;
  const { header: stickyHeader, onScroll, titleRef, onTitleLayout } = useStickyHeader(loaded ? headingOf(loaded).title : '', actions);
  const [sheet, setSheet] = useState<
    | { kind: 'exercise'; exercise: PlayerExercise; lines: string[]; notes: string | null; goals: LevelGoal[] }
    | { kind: 'alternatives'; item: WorkoutItem; target: string; goals: LevelGoal[] }
    // A main block, tapped: play it, or log its results.
    | { kind: 'block'; block: WorkoutBlock }
    | null
  >(null);

  if (q.isLoading && !loaded) return <Loading />;
  if (!loaded) {
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        <Text className="text-center font-sans text-[15px] text-ink-3">{es.common.error}</Text>
      </View>
    );
  }

  const w: WorkoutDetail = loaded;
  // The variant picked is not the one on screen: on its way (its tab is marked already, and the blocks wait for it), or it failed.
  const elsewhere = !!variant && w.variantId !== variant;
  const switching = elsewhere && !q.isError && !arrived;
  const switchFailed = elsewhere && q.isError && !q.isFetching;
  // Without a subscription the API marks the rutina locked; the copy kept with a
  // download was saved with access, so the access `/me` reports decides too.
  const locked = w.locked || !active;
  const bodyParts = [...(w.bodyParts?.primary ?? []), ...(w.bodyParts?.secondary ?? [])];
  const stats = [
    { k: 'Formato', v: w.isGuided ? formatLabel(w.format) || 'Guiada' : 'Video' },
    { k: 'Duración', v: w.estimatedDurationSeconds ? mmss(w.estimatedDurationSeconds) : '—' },
    { k: 'Nivel', v: difficultyLabel(w.difficulty, true) || '—' },
  ];

  // Its variants, when there are several to pick between.
  const tabs =
    w.variantId && (w.variants?.length ?? 0) > 1
      ? w.variants!.map((v, i) => ({ value: v.id, label: v.tags.map((t) => t.name).join(' · ') || `Opción ${i + 1}` }))
      : null;

  // The blocks of the rutina: each is done, and logged, on its own; `next` is the first main one not done yet.
  const next = nextBlock(w, day ?? null);
  // Several blocks: each carries its own button, and the bottom bar goes (it stays for one block, or without access).
  const several = w.blocks.length > 1;
  const keptHere = kept && kept.workoutId === w.id ? kept : null;
  // What the question calls each one: the rutina, or, both of this rutina, the block. The same block is done over.
  const sameBlock = !!keptHere && keptHere.blockId === askNew?.block.id;
  const newName = keptHere && askNew ? blockTitle(askNew.block) : headingOf(w).title;
  const keptBlock = keptHere ? w.blocks.find((b) => b.id === keptHere.blockId) : undefined;
  const keptName = keptBlock ? blockTitle(keptBlock) : (kept?.partial.workoutName ?? '');
  // Not joined to its program, and never said «Solo esta rutina»: «Empezar» asks. Without the API (or its answer) it just starts.
  const toJoin = programQ.data && !programQ.isError && !programQ.data.enrollment ? programQ.data : null;
  // The program's day it is trained as (its first one with this rutina when it was not opened from a day), and the
  // week joining starts from: that day's, when the program lets the member pick; else the first.
  const joinDay = toJoin ? (toJoin.days.find((d) => d.id === day) ?? toJoin.days.find((d) => d.workout?.id === w.id)) : undefined;
  const joinWeek = toJoin?.startAnyDay && joinDay ? joinDay.week : null;
  /** «Empezar»: with another session in progress, asks first (a warm-up or a stretch takes nothing's place). */
  function start(b: WorkoutBlock | null, mode?: 'class' | 'guided') {
    if (kept && b?.section === 'main') {
      setAskNew({ block: b, mode });
      setAskNewOpen(true);
    } else begin(b, mode);
  }
  /** Plays the block, asking first when its program was not joined. */
  function begin(b: WorkoutBlock | null, mode?: 'class' | 'guided') {
    if (toJoin && !isSoloProgram(toJoin.id)) {
      join.reset();
      setAskJoin({ block: b, mode });
    } else play(b, mode);
  }
  /** «Comenzar programa»: joins, then plays as the program's day, so that it counts. */
  function joinAndPlay() {
    if (!toJoin || !askJoin) return;
    const { block, mode } = askJoin;
    join.mutate(
      { programId: toJoin.id, startPosition: joinWeek ? weekStartPosition(toJoin.days, joinWeek) : 0 },
      {
        onSuccess: () => {
          setAskJoin(null);
          // Opened without its day: from here on this screen is that day's.
          if (joinDay && joinDay.id !== day) router.setParams({ day: joinDay.id });
          play(block, mode, joinDay?.id);
        },
      },
    );
  }
  /** Start a block; `mode` when the row says which way (a block with a class and exercises asks). */
  function play(b: WorkoutBlock | null, mode?: 'class' | 'guided', as: string | undefined = day) {
    const blockMode = b ? (b.video ? (b.groups.length ? mode : 'class') : 'guided') : undefined;
    router.push({
      pathname: '/(app)/entrenar/[id]',
      params: { id: w.id, ...(w.variantId ? { variant: w.variantId } : {}), ...(blockMode ? { mode: blockMode } : {}), ...(as ? { day: as } : {}), ...(skill ? { skill } : {}), ...(b ? { block: b.id } : {}) },
    });
  }
  // Its goals (a skill level's, or its blocks' own): listed under «Lo que necesitas», and each mark beside its exercise.
  const goals = w.partOf?.kind === 'skill' ? (w.partOf.goals ?? []) : w.blocks.flatMap((b) => b.goals);
  const goalsOf = (b: WorkoutBlock, it: WorkoutItem) => goals.filter((g) => g.exerciseId === it.exerciseId && (!g.workoutBlockId || g.workoutBlockId === b.id));
  /** The ones of the variant on screen. */
  const goalsHere = goals.filter((g) => !g.workoutBlockId || w.blocks.some((b) => b.id === g.workoutBlockId));
  const sheetItem = sheet?.kind === 'alternatives' ? sheet.item : null;

  /**
   * One block of the list (the warm-up and the stretch like any other: played on their own too, done without marks):
   * its heading (the name, and under it «Hecho» or how long it takes), its class, its exercises and its button; a line
   * separates it from the one before.
   */
  const renderBlock = (b: WorkoutBlock, i: number) => {
    const secs = sectionsOf(b);
    const title = blockTitle(b);
    // Done at least once (from this program day, when opened from one): the check turns green.
    const everDone = !!lastLogOf(w, b)?.completedAt;
    return (
      <View key={b.id} className={`gap-2.5 pt-5 ${i ? 'border-t border-line-2' : ''}`}>
        {/* The heading is the block's action bar: its name (a green check before the duration once done), then
            «···» for its choices (the class, its history, logging a session) and «Empezar» (or «Reanudar»). */}
        <View className="flex-row items-center gap-2.5">
          <View className="min-w-0 flex-1">
            <View className="flex-row items-center gap-2">
              <Text numberOfLines={1} className="shrink font-subheading text-[18px] text-ink">
                {title}
              </Text>
              {/* Done at least once: the green check beside the name */}
              {everDone ? <CheckCircleIcon size={20} color={colors.success} filled /> : null}
            </View>
            {b.durationSeconds ? <Text className="font-mono text-[11px] text-ink-3">{durationLabel(b.durationSeconds)}</Text> : null}
          </View>
          {!locked ? (
            <Pressable
              onPress={() => setSheet({ kind: 'block', block: b })}
              accessibilityRole="button"
              accessibilityLabel={`${title}: más opciones`}
              hitSlop={6}
              className="h-9 w-9 flex-row items-center justify-center gap-[3px] rounded-full bg-surface-2 active:opacity-70"
            >
              {[0, 1, 2].map((k) => (
                <View key={k} className="h-[4px] w-[4px] rounded-full bg-ink" />
              ))}
            </Pressable>
          ) : null}
          {several && !locked ? (
            <Pressable
              onPress={() => (keptHere?.blockId === b.id ? setAskResume(true) : start(b))}
              accessibilityRole="button"
              className="h-9 items-center justify-center rounded-full bg-accent px-4 active:opacity-85"
            >
              <Text className="font-bold text-[14px] text-on-accent">{keptHere?.blockId === b.id ? 'Reanudar' : es.common.start}</Text>
            </Pressable>
          ) : null}
        </View>
        {/* The block's class video, above its exercises: with both, the member picks one when starting. */}
        {b.video ? (
          <Pressable
            disabled={locked}
            onPress={() => start(b, 'class')}
            accessibilityRole="button"
            accessibilityLabel="Ver la clase en video"
            className="flex-row items-center gap-3 active:opacity-70"
          >
            <View className="h-14 w-14 items-center justify-center rounded-full bg-surface-2">
              <PlayIcon size={18} color={colors.ink} />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="font-semibold text-[15px] text-ink">Clase en video</Text>
              <Text className="font-mono text-[11px] text-ink-3">{b.video.pending && !b.video.durationSeconds ? 'El video se está preparando' : durationLabel(b.video.durationSeconds)}</Text>
            </View>
          </Pressable>
        ) : null}
        {secs.map((sec) => (
          <View key={sec.key} className="gap-2.5">
            {sec.label ? <Text className="font-subheading text-[16px] text-accent">{sec.label}</Text> : null}
            {sec.units.map((u, ui) => {
              const multi = u.rounds != null && u.rounds > 1;
              const last = u.items.length - 1;
              return (
                <View key={ui} className="pb-2">
                  {multi ? (
                    <View className="flex-row items-center gap-3">
                      <Rail bottom>
                        <View className="h-3.5 w-3.5 rounded-full bg-ink-2" />
                      </Rail>
                      <Text className="py-1 font-bold text-[17px] text-ink">{u.rounds} rondas</Text>
                    </View>
                  ) : null}
                  {u.items.map((it, ii) => {
                    if (it.kind === 'rest') {
                      return (
                        <View key={it.id} className="flex-row items-center gap-3">
                          <Rail top={multi || ii > 0} bottom={ii < last}>
                            <View className="h-3 w-3 rounded-full border-2 border-ink-3 bg-bg" />
                          </Rail>
                          <View className="flex-row items-baseline gap-2 py-1.5">
                            <Text className="font-mono-semibold text-[11px] uppercase tracking-wider text-ink-3">Descanso</Text>
                            <Text className="font-mono-semibold text-[13px] text-ink-3">{it.workSeconds != null ? mmss(it.workSeconds) : ''}</Text>
                          </View>
                        </View>
                      );
                    }
                    const original = it.exercise;
                    const ex = swaps[it.id] ?? original;
                    // Sets outside real rounds stand as the exercise's own rounds («3 rondas» above it).
                    const ownRounds = !multi && it.sets && it.sets > 1 ? it.sets : null;
                    const target = itemTarget(it, multi, units);
                    const sub = itemSub(it);
                    const lines = [multi ? `${u.rounds} rondas` : ownRounds ? `${ownRounds} rondas` : '', target, sub].filter(Boolean);
                    const restAfter = it.restBetweenSeconds && (ownRounds || multi) ? it.restBetweenSeconds : null;
                    // Under the name: what to do, and the goal on this exercise (reached, or the best so far).
                    const meta = [target, sub].filter(Boolean).join(' · ') + (swaps[it.id] ? '  ·  alternativa' : '');
                    // Its goals are the original's: an alternative done instead doesn't count for them.
                    const itGoals = swaps[it.id] ? [] : goalsOf(b, it);
                    // The next exercise starting its own rounds stands apart (a gap, no line through).
                    const nextIt = u.items[ii + 1];
                    const nextOwn = !multi && !!nextIt && nextIt.kind === 'exercise' && !!nextIt.sets && nextIt.sets > 1;
                    const joinBelow = ii < last && !nextOwn;
                    return (
                      <View key={it.id} className={ownRounds && ii > 0 ? 'pt-3' : ''}>
                        {ownRounds ? (
                          <View className="flex-row items-center gap-3">
                            <Rail bottom>
                              <View className="h-3.5 w-3.5 rounded-full bg-ink-2" />
                            </Rail>
                            <Text className="py-1 font-bold text-[17px] text-ink">{ownRounds} rondas</Text>
                          </View>
                        ) : null}
                        <Pressable disabled={!ex} onPress={() => ex && setSheet({ kind: 'exercise', exercise: ex, lines, notes: it.notes, goals: itGoals })} className="flex-row items-center gap-3">
                          <Rail top={multi || (ii > 0 && !ownRounds) || !!ownRounds} bottom={joinBelow || !!restAfter}>
                            <View className="my-2 rounded-full border-[3px] border-bg">
                              <Thumb uri={ex?.thumbnailUrl} className="h-12 w-12" radius={24} />
                            </View>
                          </Rail>
                          <View className="min-w-0 flex-1 gap-0.5">
                            <View className="flex-row items-start gap-2">
                              <Text numberOfLines={2} className="min-w-0 flex-1 font-semibold text-[16px] leading-5 text-ink">
                                {ex?.name ?? 'Ejercicio'}
                              </Text>
                              {/* The exercise has a goal: the mark to reach, on the name's line, with a check once reached */}
                              <GoalMark goals={itGoals} />
                            </View>
                            {meta ? (
                              <Text numberOfLines={1} className="font-mono text-[12px] text-ink-3">
                                {meta}
                              </Text>
                            ) : null}
                          </View>
                          {original?.alternatives?.length ? (
                            <Pressable
                              onPress={() => setSheet({ kind: 'alternatives', item: it, target, goals: goalsOf(b, it) })}
                              hitSlop={8}
                              accessibilityLabel="Ver alternativas"
                              className={`h-9 w-9 items-center justify-center rounded-full ${swaps[it.id] ? 'bg-accent' : 'bg-surface-2'}`}
                            >
                              <SwapIcon size={18} color={swaps[it.id] ? colors.onAccent : colors.ink2} />
                            </Pressable>
                          ) : null}
                        </Pressable>
                        {/* The rest between its rounds (sets), as the player plays it */}
                        {restAfter ? (
                          <View className="flex-row items-center gap-3">
                            <Rail top bottom={joinBelow}>
                              <View className="h-3 w-3 rounded-full border-2 border-ink-3 bg-bg" />
                            </Rail>
                            <View className="flex-row items-baseline gap-2 py-1.5">
                              <Text className="font-mono-semibold text-[11px] uppercase tracking-wider text-ink-3">Descanso</Text>
                              <Text className="font-mono-semibold text-[13px] text-ink-3">{mmss(restAfter)}</Text>
                            </View>
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              );
            })}
          </View>
        ))}
      </View>
    );
  };

  return (
    <View className="flex-1 bg-bg">
      {stickyHeader}
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false} contentContainerClassName={several && !locked ? 'pb-12' : 'pb-32'}>
        {/* The cover: the vertical one cut square when the rutina has it; else the horizontal one, taller than its 16:9 (cut a little at the sides). */}
        <View className={`relative w-full ${w.posterUrl ? 'aspect-square' : 'aspect-[4/3]'}`}>
          <Thumb uri={w.posterUrl ?? w.thumbnailUrl} className="absolute inset-0 h-full w-full" radius={0} />
          <Fade className="absolute inset-x-0 bottom-0 h-24" />
        </View>

        <View className="gap-4 px-5 pt-3">
          <View className="gap-1.5">
            {/* A day of a program or a level of a skill: which, and back to it */}
            {w.partOf ? (
              <Pressable
                onPress={() => router.push(w.partOf!.kind === 'program' ? `/(app)/programas/${w.partOf!.id}` : `/(app)/skills/${w.partOf!.id}`)}
                hitSlop={8}
                accessibilityRole="link"
                className="self-start active:opacity-60"
              >
                <Text className="font-mono-semibold text-[11px] uppercase tracking-wider text-accent">
                  {headingOf(w).above}
                </Text>
              </Pressable>
            ) : null}
            <Text ref={titleRef} onLayout={onTitleLayout} className="font-heading text-[26px] leading-tight tracking-tight text-ink">
              {headingOf(w).title}
            </Text>
          </View>

          {/* Its format, length and level; with what it works, stacked beside the body */}
          {bodyParts.length ? (
            <View className="flex-row items-center border-y border-line-2 py-3">
              <View className="flex-1 gap-3">
                {stats.map((s) => (
                  <View key={s.k} className="gap-0.5">
                    <Text className="font-mono-medium text-[9px] uppercase tracking-widest text-ink-3">{s.k}</Text>
                    <Text className="font-bold text-[17px] tracking-tight text-ink">{s.v}</Text>
                  </View>
                ))}
              </View>
              <BodyMap compact height={150} primary={w.bodyParts!.primary} secondary={w.bodyParts!.secondary} />
            </View>
          ) : (
            <View className="flex-row border-y border-line-2">
              {stats.map((s) => (
                <View key={s.k} className="flex-1 gap-1 py-3">
                  <Text className="font-mono-medium text-[9px] uppercase tracking-widest text-ink-3">{s.k}</Text>
                  <Text className="font-bold text-[17px] tracking-tight text-ink">{s.v}</Text>
                </View>
              ))}
            </View>
          )}

          {w.description ? <Markdown text={w.description} /> : null}

          <View className="gap-1.5">
            <Text className="font-mono-semibold text-[10px] uppercase tracking-widest text-ink-3">Lo que necesitas</Text>
            <Text className="font-sans text-[14px] leading-6 text-ink">{w.equipment.length ? w.equipment.join(' · ') : 'Sin equipo'}</Text>
          </View>

          {/* What to reach: each goal's exercise and mark, with a check once reached or the member's best so far */}
          {goalsHere.length ? (
            <View className="gap-1.5">
              <Text className="font-mono-semibold text-[10px] uppercase tracking-widest text-ink-3">{goalsHere.length === 1 ? 'Objetivo' : 'Objetivos'}</Text>
              <View>
                {goalsHere.map((g, i) => (
                  <Text key={i} className="font-sans text-[14px] leading-6 text-ink">
                    {g.exerciseName} <Text className="font-semibold">{goalTarget(g, units)}</Text>
                    {g.met ? <Text className="text-success"> ✓</Text> : g.best != null ? <Text className="text-ink-3"> · tu mejor {goalMark(g, g.best, units)}</Text> : null}
                  </Text>
                ))}
              </View>
            </View>
          ) : null}

          {/* The blocks, in order: the warm-up, each main block, the stretch */}
          {tabs ? (
            <View className="pt-2">
              <VariantTabs
                value={switching ? variant! : w.variantId!}
                options={tabs}
                // Asked for already and failed: once more.
                onChange={(v) => (v === variant ? switchFailed && void q.refetch() : router.setParams({ variant: v }))}
              />
              {switchFailed ? <Text className="pt-3 font-sans text-[13px] leading-5 text-accent">No se pudo cargar esa variante. Revisa tu conexión y tócala otra vez.</Text> : null}
            </View>
          ) : null}
          <View pointerEvents={switching ? 'none' : 'auto'} className={`gap-5 ${tabs ? '-mt-4' : 'border-t border-line-2'} ${switching ? 'opacity-40' : ''}`}>
            {w.blocks.map((b, i) => renderBlock(b, i))}
            {locked ? <Text className="font-sans text-[13px] leading-6 text-ink-3">Los ejercicios se ven con tu suscripción.</Text> : null}
            {download?.status === 'done' ? <Text className="font-sans text-[13px] leading-6 text-ink-3">Disponible sin conexión</Text> : null}
          </View>
        </View>
      </Animated.ScrollView>

      {/* Bottom bar, only without access or with a single block: with several, each block has its button. */}
      {locked || !several ? (
        <View className="absolute inset-x-0 bottom-0 flex-row gap-2.5 bg-bg px-5 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
          {locked ? (
            <Button label={opening ? 'Cargando…' : 'Suscríbete para empezar'} className="flex-1" onPress={() => void subscribe()} disabled={opening} />
          ) : (
            <Button
              // The one block: «Empezar» (done or not); «Reanudar» when it was left half-way, which asks first (resume, or start over).
              label={keptHere ? 'Reanudar' : es.common.start}
              className="flex-1"
              onPress={() => (keptHere ? setAskResume(true) : start(next))}
              disabled={switching || !w.blocks.length}
            />
          )}
        </View>
      ) : null}

      {dialog}
      {keptHere ? (
        <ConfirmDialog
          visible={askResume}
          title="Dejaste este bloque a medias"
          message={blockTitle(w.blocks.find((b) => b.id === keptHere.blockId) ?? next ?? w.blocks[0]!)}
          onClose={() => setAskResume(false)}
          actions={[
            {
              label: 'Empezar de nuevo',
              // What was done goes to the history as incomplete.
              onPress: () => play(w.blocks.find((b) => b.id === keptHere.blockId) ?? next),
            },
            { label: 'Reanudar', style: 'primary', onPress: () => router.push(hrefToResume(keptHere)) },
          ]}
        />
      ) : null}
      {kept ? (
        <ConfirmDialog
          visible={askNewOpen}
          title="Tienes una sesión sin completar"
          message={
            <>
              Si empiezas {sameBlock ? 'de nuevo' : <Bold>{newName}</Bold>}, <Bold>{keptName}</Bold> queda en tu historial como sesión incompleta.
            </>
          }
          stacked
          onClose={() => setAskNewOpen(false)}
          actions={[
            {
              label: sameBlock ? 'Empezar de nuevo' : `Empezar ${newName}`,
              style: 'primary',
              onPress: () => {
                if (!askNew) return;
                // Joining the program asks in a dialog of its own: once this one is gone.
                if (toJoin && !isSoloProgram(toJoin.id)) setTimeout(() => begin(askNew.block, askNew.mode), 350);
                else begin(askNew.block, askNew.mode);
              },
            },
            { label: `Continuar ${keptName}`, style: 'link', onPress: () => router.push(hrefToResume(kept)) },
          ]}
        />
      ) : null}
      {toJoin ? (
        <ConfirmDialog
          visible={!!askJoin}
          title={`¿Quieres comenzar ${toJoin.name}?`}
          message={
            join.isError
              ? 'No pudimos comenzar el programa. Revisa tu conexión e inténtalo otra vez, o haz solo esta rutina.'
              : `Así guardamos tu avance y te decimos qué día te toca.${joinWeek && joinWeek > 1 ? ` Comenzarías desde la semana ${joinWeek}.` : ''}`
          }
          busy={join.isPending}
          onClose={() => setAskJoin(null)}
          actions={[
            {
              label: 'Solo esta rutina',
              onPress: () => {
                rememberSoloProgram(toJoin.id);
                if (askJoin) play(askJoin.block, askJoin.mode);
              },
            },
            { label: join.isPending ? 'Comenzando…' : 'Comenzar programa', style: 'primary', stay: true, onPress: joinAndPlay },
          ]}
        />
      ) : null}
      {sheet?.kind === 'exercise' ? <ExerciseSheet exercise={sheet.exercise} lines={sheet.lines} notes={sheet.notes} goals={sheet.goals} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'block' ? (
        <Sheet title={blockTitle(sheet.block)} onClose={() => setSheet(null)}>
          <View className="pb-2">
            {[
              ...(sheet.block.video && sheet.block.groups.length ? [{ key: 'class', label: 'Ver la clase en video', icon: <PlayIcon size={18} color={colors.ink} />, go: () => start(sheet.block, 'class') }] : []),
              {
                key: 'history',
                label: 'Ver historial',
                icon: <ListIcon size={20} color={colors.ink} />,
                go: () => router.push({ pathname: '/(app)/sesiones/[workoutId]', params: { workoutId: w.id, block: sheet.block.id, ...(w.variantId ? { variant: w.variantId } : {}), ...(day ? { day } : {}), ...(skill ? { skill } : {}) } }),
              },
              // The warm-up and the stretch carry no marks: nothing to log by hand.
              ...(sheet.block.section === 'main'
                ? [
                    {
                      key: 'log',
                      label: 'Registrar sesión',
                      icon: <CheckCircleIcon size={20} color={colors.ink} />,
                      go: () => router.push({ pathname: '/(app)/sesiones/[workoutId]', params: { workoutId: w.id, block: sheet.block.id, new: '1', ...(w.variantId ? { variant: w.variantId } : {}), ...(day ? { day } : {}), ...(skill ? { skill } : {}) } }),
                    },
                  ]
                : []),
              // Starting (or picking a half-way session back up) is always there, last.
              {
                key: 'play',
                label: keptHere?.blockId === sheet.block.id ? 'Reanudar' : sheet.block.video && sheet.block.groups.length ? 'Empezar guiado' : 'Empezar',
                icon: <PlayIcon size={18} color={colors.ink} />,
                go: () => (keptHere?.blockId === sheet.block.id ? setAskResume(true) : start(sheet.block)),
              },
            ].map((o, i) => (
              <SheetOption
                key={o.key}
                icon={o.icon}
                label={o.label}
                first={!i}
                onPress={() => {
                  setSheet(null);
                  o.go();
                }}
              />
            ))}
          </View>
        </Sheet>
      ) : null}
      {sheetItem?.exercise ? (
        <AlternativesSheet
          original={sheetItem.exercise}
          current={swaps[sheetItem.id] ?? sheetItem.exercise}
          target={sheet?.kind === 'alternatives' ? sheet.target : ''}
          goals={sheet?.kind === 'alternatives' ? sheet.goals : []}
          onPick={(e) => {
            swapExercise(w.id, sheetItem.id, e.id === sheetItem.exercise!.id ? null : e);
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </View>
  );
}
