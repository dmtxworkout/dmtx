import { useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { clearInProgress, useKeptSession } from '../../../lib/in-progress';
import { ConfirmDialog } from '../../../components/confirm';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Button, Loading, Fade, Rail, Segmented, Thumb } from '../../../components/ui';
import { Markdown } from '../../../components/markdown';
import { BodyMap } from '../../../components/body-map';
import { useTrackActivity } from '../../../lib/activity';
import { DownloadButton } from '../../../components/download-button';
import { LikeButton } from '../../../components/like-button';
import { goalMark, goalTarget, listOf } from '../../../components/level-goal';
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
import { blockTitle, flattenGroups, lastLogOf, nextBlock } from '../../../lib/blocks';
import { AlternativesSheet, ExerciseSheet } from '../../../components/exercise-sheet';
import { Sheet } from '../../../components/sheet';
import { CheckCircleIcon, CheckIcon, ChevronRightIcon, ListIcon, PlayIcon, SwapIcon } from '../../../components/icons';
import { useSubscribe } from '../../../lib/subscribe';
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

export default function RutinaDetalle() {
  const colors = useColors();
  // `day`: opened from a program's day; it goes on to the session, which marks that day done.
  // `variant`: the variant to show («Gym», «Casa»); the first without it. Picked on the screen, it goes on to the session too.
  const { id, day, variant } = useLocalSearchParams<{ id: string; day?: string; variant?: string }>();
  // A session of this rutina left half-way: «Continuar» asks whether to pick it up or start the block over.
  const kept = useKeptSession();
  const [askResume, setAskResume] = useState(false);
  const router = useRouter();
  const { subscribe, opening, dialog } = useSubscribe();
  const insets = useSafeAreaInsets();
  const { units } = useUnits();
  const active = useAccess();
  const q = useQuery({ queryKey: ['workout', id, variant ?? null, day ?? null], queryFn: () => api.workout(id, variant, day) });
  useTrackActivity('view_workout', id);
  // Saved for offline use: the page opens from the copy kept with the download when the API cannot be reached.
  const download = useDownload(id);
  const offlineCopy = download?.status === 'done' ? download.workout : undefined;
  const loaded = q.data ?? offlineCopy;
  const swaps = useSwaps(id);
  // The bar's buttons — download, like, done — pinned to the top from the start.
  const actions: ReactNode = loaded ? (
    <>
      {canDownload(loaded) ? <DownloadButton workout={loaded} variant="round" /> : null}
      <LikeButton kind="workout" id={loaded.id} liked={!!loaded.liked} variant="round" />
    </>
  ) : null;
  const { header: stickyHeader, onScroll, titleRef, onTitleLayout } = useStickyHeader(loaded?.name ?? '', actions);
  const [sheet, setSheet] = useState<
    | { kind: 'exercise'; exercise: PlayerExercise; lines: string[]; notes: string | null }
    | { kind: 'alternatives'; item: WorkoutItem; target: string }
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
  // Without a subscription the API marks the rutina locked; the copy kept with a
  // download was saved with access, so the access `/me` reports decides too.
  const locked = w.locked || !active;
  const bodyParts = [...(w.bodyParts?.primary ?? []), ...(w.bodyParts?.secondary ?? [])];
  const stats = [
    { k: 'Formato', v: w.isGuided ? formatLabel(w.format) || 'Guiada' : 'Video' },
    { k: 'Duración', v: w.estimatedDurationSeconds ? mmss(w.estimatedDurationSeconds) : '—' },
    { k: 'Nivel', v: difficultyLabel(w.difficulty, true) || '—' },
  ];

  // The blocks of the rutina: each is done, and logged, on its own; `next` is the first main one not done yet.
  const next = nextBlock(w, day ?? null);
  // Several blocks: each carries its own button, and the bottom bar goes (it stays for one block, or without access).
  const several = w.blocks.length > 1;
  /** Start a block; `mode` when the row says which way (a block with a class and exercises asks). */
  const keptHere = kept && kept.workoutId === w.id ? kept : null;
  /** Back into the kept session: the player opens at the step, round, clock and marks it was left at. */
  const resumeKept = (k: NonNullable<typeof kept>) =>
    router.push({
      pathname: '/(app)/entrenar/[id]',
      params: { id: w.id, block: k.blockId, resume: '1', ...(k.variantId ? { variant: k.variantId } : {}), ...(k.programDayId ? { day: k.programDayId } : {}) },
    });
  function play(b: WorkoutBlock | null, mode?: 'class' | 'guided') {
    const blockMode = b ? (b.video ? (b.groups.length ? mode : 'class') : 'guided') : undefined;
    router.push({
      pathname: '/(app)/entrenar/[id]',
      params: { id: w.id, ...(w.variantId ? { variant: w.variantId } : {}), ...(blockMode ? { mode: blockMode } : {}), ...(day ? { day } : {}), ...(b ? { block: b.id } : {}) },
    });
  }
  // Its goals (a skill level's, or its blocks' own): next to the reps of the exercise that counts («objetivo 12 reps»).
  const goals = w.partOf?.kind === 'skill' ? (w.partOf.goals ?? []) : w.blocks.flatMap((b) => b.goals);
  const goalsOf = (b: WorkoutBlock, it: WorkoutItem) => goals.filter((g) => g.exerciseId === it.exerciseId && (!g.workoutBlockId || g.workoutBlockId === b.id));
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
      <View key={`${b.id}-${i}`} className="gap-2.5 rounded-[20px] bg-surface p-4">
        {/* The block as a card: its name and duration on top, its exercises, and a foot with its state and its actions. */}
        <View className="min-w-0">
          <Text numberOfLines={1} className="font-bold text-[18px] text-ink">
            {title}
          </Text>
          {b.durationSeconds ? <Text className="font-mono text-[11px] text-ink-3">{durationLabel(b.durationSeconds)}</Text> : null}
        </View>
        {/* The block's class video, above its exercises: with both, the member picks one when starting. */}
        {b.video ? (
          <Pressable
            disabled={locked}
            onPress={() => play(b, 'class')}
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
            {sec.label ? <Text className="font-bold text-[16px] text-accent">{sec.label}</Text> : null}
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
                    const itGoals = goalsOf(b, it);
                    const goalMet = itGoals.length > 0 && itGoals.every((g) => g.met);
                    const goalBest = itGoals.find((g) => !g.met && g.best != null);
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
                        <Pressable disabled={!ex} onPress={() => ex && setSheet({ kind: 'exercise', exercise: ex, lines, notes: it.notes })} className="flex-row items-center gap-3">
                          <Rail top={multi || (ii > 0 && !ownRounds) || !!ownRounds} bottom={joinBelow || !!restAfter}>
                            <View className="my-2 rounded-full border-[3px] border-bg">
                              <Thumb uri={ex?.thumbnailUrl} className="h-12 w-12" radius={24} />
                            </View>
                          </Rail>
                          <View className="min-w-0 flex-1 gap-0.5">
                            <Text numberOfLines={2} className="font-semibold text-[16px] text-ink">
                              {ex?.name ?? 'Ejercicio'}
                            </Text>
                            {meta ? (
                              <Text numberOfLines={1} className="font-mono text-[12px] text-ink-3">
                                {meta}
                              </Text>
                            ) : null}
                            {/* A goal on this exercise, on its own line: the mark to reach, and a check once reached or the best so far */}
                            {itGoals.length ? (
                              <View className="flex-row items-baseline gap-1.5">
                                <Text className="font-mono-semibold text-[10px] uppercase tracking-widest text-accent">{w.partOf?.kind === 'skill' && !w.partOf.lastLevel ? 'Para pasar de nivel' : 'Objetivo'}</Text>
                                <Text className={`font-mono-semibold text-[13px] ${goalMet ? 'text-ink-3' : 'text-ink'}`}>{listOf(itGoals.map((g) => goalTarget(g, units)))}</Text>
                                {goalMet ? <Text className="font-mono-semibold text-[12px] text-accent">✓</Text> : goalBest ? <Text className="font-mono text-[11px] text-ink-3">· mejor {goalMark(goalBest, goalBest.best!, units)}</Text> : null}
                              </View>
                            ) : null}
                          </View>
                          {original?.alternatives?.length ? (
                            <Pressable
                              onPress={() => setSheet({ kind: 'alternatives', item: it, target })}
                              hitSlop={8}
                              accessibilityLabel="Ver alternativas"
                              className={`h-9 w-9 items-center justify-center rounded-full ${swaps[it.id] ? 'bg-accent' : 'bg-surface-2'}`}
                            >
                              <SwapIcon size={18} color={swaps[it.id] ? colors.white : colors.ink2} />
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
        {/* The foot: done or not on the left; «···» (the class, its history, logging a session) and «Empezar» on the right */}
        {!locked ? (
          <View className="flex-row items-center gap-2.5 pt-1">
            <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
              {everDone ? (
                <>
                  <CheckIcon size={14} color={colors.success} />
                  <Text className="font-semibold text-[13px] text-success">Hecho</Text>
                </>
              ) : null}
            </View>
            <Pressable
              onPress={() => setSheet({ kind: 'block', block: b })}
              accessibilityRole="button"
              accessibilityLabel={`${title}: más opciones`}
              hitSlop={6}
              className="h-10 w-10 flex-row items-center justify-center gap-[3px] rounded-full bg-bg active:opacity-70"
            >
              {[0, 1, 2].map((k) => (
                <View key={k} className="h-[4px] w-[4px] rounded-full bg-ink" />
              ))}
            </Pressable>
            {several ? (
              <Pressable
                onPress={() => (keptHere?.blockId === b.id ? setAskResume(true) : play(b))}
                accessibilityRole="button"
                className="h-10 items-center justify-center rounded-full bg-accent px-5 active:opacity-85"
              >
                <Text className="font-bold text-[15px] text-white">{keptHere?.blockId === b.id ? 'Reanudar' : es.common.start}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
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
            <Text ref={titleRef} onLayout={onTitleLayout} className="font-extrabold text-[26px] leading-tight tracking-tight text-ink">
              {w.name}
            </Text>
            {/* Its variants («Gym» / «Casa»): the same rutina for another place, a tap away (the day travels along). */}
            {w.variants && w.variants.length > 1 && w.variantId ? (
              <Segmented
                value={w.variantId}
                options={w.variants.map((v, i) => ({ value: v.id, label: v.tags.map((t) => t.name).join(' · ') || `Opción ${i + 1}` }))}
                onChange={(v) => v !== w.variantId && router.setParams({ variant: v })}
              />
            ) : null}
            {/* A day of a program: back to it (a skill level's name already says its skill) */}
            {w.partOf?.kind === 'program' ? (
              <Pressable
                onPress={() => router.push(w.partOf!.kind === 'program' ? `/(app)/programas/${w.partOf!.id}` : `/(app)/skills/${w.partOf!.id}`)}
                className="flex-row items-center gap-1 self-start active:opacity-60"
              >
                <Text className="font-sans text-[14px] text-ink-3">
                  {w.partOf.label ? `${w.partOf.label} de ` : w.partOf.kind === 'program' ? 'Del programa ' : 'Del skill '}
                  <Text className="font-semibold text-accent">{w.partOf.name}</Text>
                </Text>
                <ChevronRightIcon size={15} color={colors.accent} />
              </Pressable>
            ) : null}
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

          {/* The blocks, in order: the warm-up, each main block, the stretch */}
          <View className="gap-3 pt-1">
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
              onPress={() => (keptHere ? setAskResume(true) : play(next))}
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
              onPress: () => {
                clearInProgress();
                play(w.blocks.find((b) => b.id === keptHere.blockId) ?? next);
              },
            },
            { label: 'Reanudar', style: 'primary', onPress: () => resumeKept(keptHere) },
          ]}
        />
      ) : null}
      {sheet?.kind === 'exercise' ? <ExerciseSheet exercise={sheet.exercise} lines={sheet.lines} notes={sheet.notes} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'block' ? (
        <Sheet title={blockTitle(sheet.block)} onClose={() => setSheet(null)}>
          <View className="pb-2">
            {[
              ...(sheet.block.video && sheet.block.groups.length ? [{ key: 'class', label: 'Ver la clase en video', icon: <PlayIcon size={18} color={colors.ink} />, go: () => play(sheet.block, 'class') }] : []),
              {
                key: 'history',
                label: 'Ver historial',
                icon: <ListIcon size={20} color={colors.ink} />,
                go: () => router.push({ pathname: '/(app)/sesiones/[workoutId]', params: { workoutId: w.id, block: sheet.block.id, ...(w.variantId ? { variant: w.variantId } : {}), ...(day ? { day } : {}) } }),
              },
              // The warm-up and the stretch carry no marks: nothing to log by hand.
              ...(sheet.block.section === 'main'
                ? [
                    {
                      key: 'log',
                      label: 'Registrar sesión',
                      icon: <CheckCircleIcon size={20} color={colors.ink} />,
                      go: () => router.push({ pathname: '/(app)/sesiones/[workoutId]', params: { workoutId: w.id, block: sheet.block.id, new: '1', ...(w.variantId ? { variant: w.variantId } : {}), ...(day ? { day } : {}) } }),
                    },
                  ]
                : []),
              // Starting (or picking a half-way session back up) is always there, last.
              {
                key: 'play',
                label: keptHere?.blockId === sheet.block.id ? 'Reanudar' : sheet.block.video && sheet.block.groups.length ? 'Empezar guiado' : 'Empezar',
                icon: <PlayIcon size={18} color={colors.ink} />,
                go: () => (keptHere?.blockId === sheet.block.id ? setAskResume(true) : play(sheet.block)),
              },
            ].map((o, i) => (
              <Pressable
                key={o.key}
                onPress={() => {
                  setSheet(null);
                  o.go();
                }}
                accessibilityRole="button"
                className={`flex-row items-center gap-3.5 py-3.5 active:opacity-70 ${i ? 'border-t border-line-2' : ''}`}
              >
                <View className="h-10 w-10 items-center justify-center rounded-full bg-surface-2">{o.icon}</View>
                <Text className="min-w-0 flex-1 font-semibold text-[16px] text-ink">{o.label}</Text>
                <ChevronRightIcon size={16} color={colors.ink4} />
              </Pressable>
            ))}
          </View>
        </Sheet>
      ) : null}
      {sheetItem?.exercise ? (
        <AlternativesSheet
          original={sheetItem.exercise}
          current={swaps[sheetItem.id] ?? sheetItem.exercise}
          target={sheet?.kind === 'alternatives' ? sheet.target : ''}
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
