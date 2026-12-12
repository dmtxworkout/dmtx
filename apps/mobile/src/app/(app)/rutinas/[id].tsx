import { useState, type ReactNode } from 'react';
import { flattenBlocks } from '../../../lib/blocks';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Button, Loading, Fade, Rail, Thumb } from '../../../components/ui';
import { Markdown } from '../../../components/markdown';
import { BodyMap } from '../../../components/body-map';
import { useTrackActivity } from '../../../lib/activity';
import { DownloadButton } from '../../../components/download-button';
import { LikeButton } from '../../../components/like-button';
import { GoalsCard, goalTarget, listOf } from '../../../components/level-goal';
import { useStickyHeader } from '../../../components/sticky-header';
import { api } from '../../../lib/api';
import { canDownload, useDownload } from '../../../lib/downloads';
import { useAccess } from '../../../lib/access';
import { difficultyLabel, es, formatLabel } from '../../../i18n';
import { durationLabel, loadLabel, mmss, tempoDash } from '../../../lib/format';
import { useUnits } from '../../../lib/units-context';
import { formatDistance, formatWeight, weightToKg, type Units } from '../../../lib/units';
import type { PlayerExercise, WorkoutBlock, WorkoutDetail, WorkoutItem } from '../../../lib/types';
import { swapExercise, useSwaps } from '../../../lib/swaps';
import { defaultVersion, nextSegment, segmentVideo, segmentsOf, versionsOf, type Segment } from '../../../lib/segments';
import { AlternativesSheet, ExerciseSheet } from '../../../components/exercise-sheet';
import {
  CheckCircleIcon,
  CheckIcon,
  ChevronRightIcon,
  PlayIcon,
  SwapIcon,
} from '../../../components/icons';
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

// Group a section's blocks into display units, matching the admin Vista previa:
// consecutive loose exercises collapse into one tight run; a "real" block
// (multiple exercises or >1 round) stands apart with a rounds header.
type PvUnit = { rounds: number | null; loose: boolean; items: WorkoutItem[] };
function unitsFor(blocks: WorkoutBlock[]): PvUnit[] {
  const units: PvUnit[] = [];
  for (const b of blocks) {
    if (b.items.length === 0) continue;
    const isBlock = b.items.length > 1 || (b.rounds != null && b.rounds > 1);
    if (isBlock) {
      units.push({ rounds: b.rounds, loose: false, items: [...b.items] });
    } else {
      const last = units[units.length - 1];
      if (last && last.loose) last.items.push(...b.items);
      else units.push({ rounds: null, loose: true, items: [...b.items] });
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
      return [
        n('intervalSeconds') ? mmss(n('intervalSeconds')) : '',
        n('rounds') ? `× ${n('rounds')}` : '',
      ]
        .filter(Boolean)
        .join(' ');
    case 'tabata':
      return [
        n('rounds') ? `${n('rounds')} ×` : '',
        n('workSeconds') || n('restSeconds') ? `${n('workSeconds')}s/${n('restSeconds')}s` : '',
      ]
        .filter(Boolean)
        .join(' ');
    case 'chipper':
      return n('timeCapSeconds') ? `límite ${dur(n('timeCapSeconds'))}` : '';
    case 'for_time':
      return join(
        n('rounds') ? `${n('rounds')} rondas` : '',
        n('timeCapSeconds') ? `límite ${dur(n('timeCapSeconds'))}` : '',
      );
    case 'circuit':
      return join(
        n('rounds') ? `${n('rounds')} rondas` : '',
        n('restBetweenRoundsSeconds') ? `desc ${n('restBetweenRoundsSeconds')}s` : '',
      );
    default:
      return '';
  }
}

/** One way to do the rutina: a version (base or variant) as a video class or guided. */
type Tab = { key: string; id: string; mode: 'class' | 'guided'; label: string };

/**
 * The tabs over a rutina: «Clase en video» for each version with a class, and
 * one per version the app guides (Gym / Casa / …). With one version they read
 * «Clase en video» / «Guiada»; with several, each takes its version's name.
 */
function tabsOf(base: WorkoutDetail): Tab[] {
  // A rutina in segments («bloques») plays block by block: a class belongs to a block, and each block
  // with one offers it in its row, so the rutina itself has no tabs.
  const segs = segmentsOf(base);
  if (segs.length > 1 || segs.some((s) => s.variants.length > 0)) return [{ key: `${base.id}:guided`, id: base.id, mode: 'guided', label: 'Guiada' }];
  const versions = [
    {
      id: base.id,
      label: base.variantLabel ?? '',
      hasVideo: base.hasVideo,
      isGuided: base.isGuided,
    },
    ...base.variants,
  ];
  const withVideo = versions.filter((v) => v.hasVideo);
  const guided = versions.filter((v) => v.isGuided);
  return [
    ...withVideo.map((v): Tab => ({
      key: `${v.id}:class`,
      id: v.id,
      mode: 'class',
      label: withVideo.length > 1 ? `Clase · ${v.label || 'Principal'}` : 'Clase en video',
    })),
    ...guided.map((v): Tab => ({
      key: `${v.id}:guided`,
      id: v.id,
      mode: 'guided',
      label: guided.length > 1 ? v.label || 'Principal' : 'Guiada',
    })),
  ];
}

export default function RutinaDetalle() {
  const colors = useColors();
  // `day`: opened from a program's day; it goes on to the session, which marks that day done.
  const { id, day } = useLocalSearchParams<{ id: string; day?: string }>();
  const router = useRouter();
  const { subscribe, opening, dialog } = useSubscribe();
  const insets = useSafeAreaInsets();
  const { units } = useUnits();
  const active = useAccess();
  const q = useQuery({ queryKey: ['workout', id], queryFn: () => api.workout(id) });
  useTrackActivity('view_workout', id);
  // Saved for offline use: the page opens from the copy kept with the download when the API cannot be reached.
  const download = useDownload(id);
  const offlineCopy = download?.status === 'done' ? download.workout : undefined;
  const [tabKey, setTabKey] = useState<string | null>(null);
  const loaded = q.data ?? offlineCopy;
  const tabs = loaded ? tabsOf(loaded) : [];
  const tab = tabs.find((t) => t.key === tabKey) ?? tabs[0] ?? null;
  // A variant's content is its own rutina: loaded when its tab is picked.
  const versionId = tab && tab.id !== id ? tab.id : null;
  const vq = useQuery({
    queryKey: ['workout', versionId],
    queryFn: () => api.workout(versionId!),
    enabled: !!versionId,
  });
  const playId = versionId ?? id;
  const swaps = useSwaps(playId);
  // Done before (a session on record, or one just marked on the sessions screen): the check reads in the accent.
  const done = !!loaded?.lastLog;
  // The bar's buttons — download, like, done — pinned to the top from the start.
  const actions: ReactNode = loaded ? (
    <>
      {canDownload(loaded) ? <DownloadButton workout={loaded} variant="round" /> : null}
      <LikeButton kind="workout" id={loaded.id} liked={!!loaded.liked} variant="round" />
      <Pressable
        // «Marcar como completada»: the sessions screen logs the rutina without playing it (and lists the sessions on record).
        onPress={() => {
          // With segments, it opens on the next one to log.
          const seg = nextSegment(segmentsOf(loaded, day ?? null));
          const segs = segmentsOf(loaded).length > 1 && seg ? { segment: String(seg.index) } : {};
          router.push({ pathname: '/(app)/sesiones/[workoutId]', params: { workoutId: loaded.id, ...(day ? { day } : {}), ...segs } });
        }}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel="Marcar como completada"
        className="h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm"
      >
        <CheckCircleIcon size={24} color={done ? colors.accent : colors.ink} filled={done} />
      </Pressable>
    </>
  ) : null;
  const {
    header: stickyHeader,
    onScroll,
    titleRef,
    onTitleLayout,
  } = useStickyHeader(loaded?.name ?? '', actions);
  const [sheet, setSheet] = useState<
    | { kind: 'exercise'; exercise: PlayerExercise; lines: string[]; notes: string | null }
    | { kind: 'alternatives'; item: WorkoutItem; target: string }
    | null
  >(null);
  // The version picked for each segment («Escalada»; null: the segment's own text), by segment index.
  const [chosen, setChosen] = useState<Record<number, string | null>>({});

  if (q.isLoading && !loaded) return <Loading />;
  if (!loaded) {
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        <Text className="text-center font-sans text-[15px] text-ink-3">{es.common.error}</Text>
      </View>
    );
  }

  const base = loaded;
  const w = versionId && vq.data ? vq.data : base;
  // Without a subscription the API marks the rutina locked; the copy kept with a
  // download was saved with access, so the access `/me` reports decides too.
  const locked = w.locked || !active;
  const classMode = tab?.mode === 'class';
  const bodyParts = [...(w.bodyParts?.primary ?? []), ...(w.bodyParts?.secondary ?? [])];
  const stats = [
    {
      k: 'Formato',
      v: classMode ? 'Video' : w.isGuided ? formatLabel(w.format) || 'Guiada' : 'Video',
    },
    {
      k: 'Duración',
      v:
        classMode && w.videoDurationSeconds
          ? durationLabel(w.videoDurationSeconds)
          : w.estimatedDurationSeconds
            ? mmss(w.estimatedDurationSeconds)
            : '—',
    },
    { k: 'Nivel', v: difficultyLabel(w.difficulty, true) || '—' },
  ];

  // Warmup → main → cooldown, each grouped like the admin Vista previa.
  // Each section lists its parts (a format + its blocks) and its loose blocks.
  // `only`: the blocks to take instead of the whole section (one segment's); `base` '' leaves loose runs without a label.
  const partsOf = (section: 'warmup' | 'main' | 'cooldown', base: string, only?: WorkoutBlock[]) => {
    const blocks = only ?? w.blocks.filter((b) => (b.section ?? 'main') === section);
    const out: { key: string; label: string; units: PvUnit[] }[] = [];
    let loose: WorkoutBlock[] = [];
    const flush = () => {
      if (loose.length)
        out.push({ key: `${section}-l${out.length}`, label: base, units: unitsFor(loose) });
      loose = [];
    };
    blocks.forEach((b) => {
      if (b.kind === 'part') {
        flush();
        const h = formatHeadline(b.format, b.formatConfig);
        out.push({
          key: b.id,
          label: `${base === 'Rutina' || base === '' ? '' : `${base} · `}${formatLabel(b.format)}${h ? ` ${h}` : ''}`,
          units: unitsFor(flattenBlocks(b.blocks)),
        });
      } else loose.push(...flattenBlocks([b]));
    });
    flush();
    return out;
  };
  // The segments («bloques») of the main section: each is done, and logged, on its own, in the version picked
  // (`chosen`; picking one applies it to every segment that has a version of that name). One segment with
  // versions still shows as a list of one, with its picker.
  const segments = classMode ? [] : segmentsOf(w, day ?? null);
  const segmented = segments.length > 1 || segments.some((s) => s.variants.length > 0);
  const next = nextSegment(segments);
  const versionOf = (seg: Segment): string | null => (seg.index in chosen ? (chosen[seg.index] ?? null) : defaultVersion(seg));
  const pickVersion = (seg: Segment, variant: string | null) =>
    setChosen((c) => {
      const out = { ...c, [seg.index]: variant };
      for (const s of segments) if (s !== seg && (variant === null ? s.base : s.variants.includes(variant))) out[s.index] = variant;
      return out;
    });
  // Each section as the player will run it in this tab: the class plays a
  // section's video where it has one, guided plays its exercises where it has
  // them; a section with only one of the two plays that one either way.
  // `play`: a block's class, started from its row.
  type Sec = { key: string; label: string; units: PvUnit[]; video?: { seconds: number | null }; play?: () => void };
  const segmentGroups = segmented
    ? segments.map((seg) => {
        const parts = partsOf(
          'main',
          '',
          w.blocks.filter(
            (b) => (b.section ?? 'main') === 'main' && (b.segmentIndex ?? 0) === seg.index && (b.segmentVariant ?? null) === versionOf(seg),
          ),
        ).filter((p) => p.units.length > 0);
        // The class video of the version picked, above its exercises: with both, the member picks one when starting.
        const v = segmentVideo(seg, versionOf(seg));
        const video: Sec[] = v ? [{ key: `video-seg-${seg.index}`, label: '', units: [], video: { seconds: v.durationSeconds }, play: () => play(seg, 'class') }] : [];
        return { segment: seg, secs: [...video, ...parts] };
      })
    : [];
  /** Start the rutina, or one block of it; `mode` when the row says which way (a block with a class and exercises asks). */
  function play(segment?: Segment, mode?: 'class' | 'guided') {
    const blockMode = segment
      ? segmentVideo(segment, versionOf(segment))
        ? segmentGroups.find((g) => g.segment === segment)?.secs.some((s) => s.units.length)
          ? mode
          : 'class'
        : 'guided'
      : tab?.mode;
    router.push({
      pathname: '/(app)/entrenar/[id]',
      params: {
        id: playId,
        ...(blockMode ? { mode: blockMode } : {}),
        ...(day ? { day } : {}),
        ...(segment ? { segment: String(segment.index), variant: versionOf(segment) ?? '' } : {}),
      },
    });
  }
  const sectionOf = (
    section: 'warmup' | 'main' | 'cooldown',
    label: string,
    hasVideo: boolean,
    seconds: number | null,
  ): Sec[] => {
    const parts = partsOf(section, label).filter((p) => p.units.length > 0);
    const video: Sec[] = hasVideo
      ? [{ key: `video-${section}`, label, units: [], video: { seconds } }]
      : [];
    return (classMode ? video.length : !parts.length) ? video : parts;
  };
  // Its goals (a skill level's, or the rutina's own): next to the reps of the exercise that counts («objetivo 12 reps»).
  const goals = base.partOf?.kind === 'skill' ? (base.partOf.goals ?? []) : (base.goals ?? []);
  const goalOf = (it: WorkoutItem) => {
    const mine = goals.filter((g) => g.exerciseId === it.exerciseId);
    return mine.length ? listOf(mine.map((g) => goalTarget(g, units))) : '';
  };
  // With segments, the main section is drawn per segment (`segmentGroups`) between the warm-up and the stretch.
  const warmupSecs = sectionOf('warmup', 'Calentamiento', !!w.warmupVideoUrl, w.warmupVideoDurationSeconds);
  const mainSecs = segmented ? [] : sectionOf('main', 'Rutina', w.hasVideo, w.videoDurationSeconds);
  const cooldownSecs = sectionOf('cooldown', 'Estiramiento', !!w.cooldownVideoUrl, w.cooldownVideoDurationSeconds);
  type Row = { kind: 'sec'; sec: Sec } | { kind: 'segment'; segment: Segment } | { kind: 'frame'; name: string; note: string };
  const asRows = (secs: Sec[]): Row[] => secs.map((sec) => ({ kind: 'sec', sec }));
  // With segments, the warm-up and the stretch read as rows of the same list («Opcional»), their own label dropped.
  const framed = (secs: Sec[], name: string, note: string): Row[] =>
    secs.length ? [{ kind: 'frame', name, note }, ...asRows(secs.map((s) => (s.video ? s : { ...s, label: '' })))] : [];
  const rows: Row[] = [
    ...(segmented ? framed(warmupSecs, 'Calentamiento', 'Opcional · con el primer bloque del día') : asRows(warmupSecs)),
    ...(segmented ? segmentGroups.flatMap((g): Row[] => [{ kind: 'segment', segment: g.segment }, ...asRows(g.secs)]) : asRows(mainSecs)),
    ...(segmented ? framed(cooldownSecs, 'Estiramiento', 'Opcional · con el último bloque') : asRows(cooldownSecs)),
  ];

  const sheetItem = sheet?.kind === 'alternatives' ? sheet.item : null;

  return (
    <View className="flex-1 bg-bg">
      {stickyHeader}
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerClassName="pb-32"
      >
        {/* The cover: the vertical one cut square when the rutina has it; else the horizontal one, taller than its 16:9 (cut a little at the sides). */}
        <View className={`relative w-full ${w.posterUrl ? 'aspect-square' : 'aspect-[4/3]'}`}>
          <Thumb
            uri={w.posterUrl ?? w.thumbnailUrl}
            className="absolute inset-0 h-full w-full"
            radius={0}
          />
          <Fade className="absolute inset-x-0 bottom-0 h-24" />
        </View>

        {/* How to do it: the class, or a guided version */}
        {tabs.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="gap-2 px-5 pb-1 pt-1"
          >
            {tabs.map((t) => {
              const on = t.key === tab?.key;
              return (
                <Pressable
                  key={t.key}
                  onPress={() => setTabKey(t.key)}
                  className={`rounded-full px-4 py-2 ${on ? 'bg-accent' : 'bg-surface-2'}`}
                >
                  <Text
                    className={`font-mono-semibold text-[12px] uppercase tracking-wider ${on ? 'text-white' : 'text-ink-2'}`}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <View className="gap-4 px-5 pt-3">
          <View className="gap-1.5">
            <Text
              ref={titleRef}
              onLayout={onTitleLayout}
              className="font-extrabold text-[26px] leading-tight tracking-tight text-ink"
            >
              {base.name}
            </Text>
            {/* A day of a program: back to it (a skill level's name already says its skill) */}
            {base.partOf?.kind === 'program' ? (
              <Pressable
                onPress={() =>
                  router.push(
                    base.partOf!.kind === 'program'
                      ? `/(app)/programas/${base.partOf!.id}`
                      : `/(app)/skills/${base.partOf!.id}`,
                  )
                }
                className="flex-row items-center gap-1 self-start active:opacity-60"
              >
                <Text className="font-sans text-[14px] text-ink-3">
                  {base.partOf.label
                    ? `${base.partOf.label} de `
                    : base.partOf.kind === 'program'
                      ? 'Del programa '
                      : 'Del skill '}
                  <Text className="font-semibold text-accent">{base.partOf.name}</Text>
                </Text>
                <ChevronRightIcon size={15} color={colors.accent} />
              </Pressable>
            ) : null}
          </View>

          {/* What to work towards: each block's goals, with the member's best so far */}
          <GoalsCard goals={goals} title={base.partOf?.kind === 'skill' && !base.partOf.lastLevel ? 'Para pasar al siguiente nivel' : 'Tu objetivo'} />

          {/* Its format, length and level; with what it works, stacked beside the body */}
          {bodyParts.length ? (
            <View className="flex-row items-center border-y border-line-2 py-3">
              <View className="flex-1 gap-3">
                {stats.map((s) => (
                  <View key={s.k} className="gap-0.5">
                    <Text className="font-mono-medium text-[9px] uppercase tracking-widest text-ink-3">
                      {s.k}
                    </Text>
                    <Text className="font-bold text-[17px] tracking-tight text-ink">{s.v}</Text>
                  </View>
                ))}
              </View>
              <BodyMap
                compact
                height={150}
                primary={w.bodyParts!.primary}
                secondary={w.bodyParts!.secondary}
              />
            </View>
          ) : (
            <View className="flex-row border-y border-line-2">
              {stats.map((s) => (
                <View key={s.k} className="flex-1 gap-1 py-3">
                  <Text className="font-mono-medium text-[9px] uppercase tracking-widest text-ink-3">
                    {s.k}
                  </Text>
                  <Text className="font-bold text-[17px] tracking-tight text-ink">{s.v}</Text>
                </View>
              ))}
            </View>
          )}

          {base.description ? <Markdown text={base.description} /> : null}

          <View className="gap-1.5">
            <Text className="font-mono-semibold text-[10px] uppercase tracking-widest text-ink-3">
              Lo que necesitas
            </Text>
            <Text className="font-sans text-[14px] leading-6 text-ink">
              {w.equipment.length ? w.equipment.join(' · ') : 'Sin equipo'}
            </Text>
          </View>

          {/* Blocks — grouped by section (calentamiento · rutina · enfriamiento) */}
          <View className="gap-5 pt-1">
            {rows.map((row) => {
              if (row.kind === 'segment') {
                // A segment's heading: its number or check, its name, and its own play button.
                const seg = row.segment;
                const versions = versionsOf(seg);
                const current = versionOf(seg);
                return (
                  <View key={`seg-${seg.index}`} className="gap-2.5 pt-2">
                    <View className="flex-row items-center gap-3">
                      <View className={`h-8 w-8 items-center justify-center rounded-full ${seg.done ? 'bg-accent' : 'bg-surface-2'}`}>
                        {seg.done ? <CheckIcon size={16} color={colors.white} /> : <Text className="font-bold text-[14px] text-ink">{seg.index + 1}</Text>}
                      </View>
                      <View className="min-w-0 flex-1">
                        <Text numberOfLines={1} className="font-bold text-[18px] text-ink">
                          {seg.name}
                        </Text>
                        <Text className="font-mono text-[11px] text-ink-3">
                          {seg.done ? 'Hecho' : segments.length > 1 ? `Bloque ${seg.index + 1} de ${segments.length}` : 'Rutina'}
                        </Text>
                      </View>
                      {!locked ? (
                        <Pressable
                          onPress={() => play(seg)}
                          accessibilityRole="button"
                          accessibilityLabel={`Empezar ${seg.name}`}
                          className="h-10 w-10 items-center justify-center rounded-full bg-ink active:opacity-80"
                        >
                          <PlayIcon size={16} color={colors.bg} />
                        </Pressable>
                      ) : null}
                    </View>
                    {/* The versions of the segment («Principal · Escalada · RX»): the one picked is the one played. */}
                    {versions.length ? (
                      <View className="flex-row flex-wrap gap-2 pl-11">
                        {versions.map((v) => {
                          const on = v.variant === current;
                          return (
                            <Pressable
                              key={v.variant ?? ''}
                              onPress={() => pickVersion(seg, v.variant)}
                              accessibilityRole="button"
                              accessibilityState={{ selected: on }}
                              className={`h-8 justify-center rounded-full border px-3 ${on ? 'border-ink bg-ink' : 'border-line-2 bg-bg'}`}
                            >
                              <Text className={`font-semibold text-[13px] ${on ? 'text-bg' : 'text-ink'}`}>{v.name}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                );
              }
              if (row.kind === 'frame') {
                return (
                  <View key={`frame-${row.name}`} className="flex-row items-center gap-3 pt-2">
                    <View className="h-8 w-8 items-center justify-center rounded-full bg-surface-2">
                      <View className="h-2 w-2 rounded-full bg-ink-3" />
                    </View>
                    <View className="min-w-0 flex-1">
                      <Text className="font-bold text-[18px] text-ink">{row.name}</Text>
                      <Text className="font-mono text-[11px] text-ink-3">{row.note}</Text>
                    </View>
                  </View>
                );
              }
              const sec = row.sec;
              return (
              <View key={sec.key} className="gap-2.5">
                {sec.label ? <Text className="font-bold text-[16px] text-accent">{sec.label}</Text> : null}
                {sec.video ? (
                  <Pressable
                    disabled={!sec.play || locked}
                    onPress={sec.play}
                    accessibilityRole={sec.play ? 'button' : undefined}
                    accessibilityLabel={sec.play ? 'Ver la clase en video' : undefined}
                    className="flex-row items-center gap-3 active:opacity-70"
                  >
                    <View className="h-14 w-14 items-center justify-center rounded-full bg-surface-2">
                      <PlayIcon size={18} color={colors.ink} />
                    </View>
                    <View className="min-w-0 flex-1">
                      <Text className="font-semibold text-[15px] text-ink">Clase en video</Text>
                      <Text className="font-mono text-[11px] text-ink-3">
                        {w.videoPending && !sec.video.seconds
                          ? 'El video se está preparando'
                          : durationLabel(sec.video.seconds)}
                      </Text>
                    </View>
                  </Pressable>
                ) : null}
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
                                <Text className="font-mono-semibold text-[13px] text-ink-3">
                                  {it.workSeconds != null ? mmss(it.workSeconds) : ''}
                                </Text>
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
                        const lines = [
                          multi ? `${u.rounds} rondas` : ownRounds ? `${ownRounds} rondas` : '',
                          target,
                          sub,
                        ].filter(Boolean);
                        const restAfter = it.restBetweenSeconds && (ownRounds || multi) ? it.restBetweenSeconds : null;
                        // The next exercise starting its own rounds stands apart (a gap, no line through).
                        const next = u.items[ii + 1];
                        const nextOwn = !multi && !!next && next.kind === 'exercise' && !!next.sets && next.sets > 1;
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
                          <Pressable
                            disabled={!ex}
                            onPress={() =>
                              ex &&
                              setSheet({ kind: 'exercise', exercise: ex, lines, notes: it.notes })
                            }
                            className="flex-row items-center gap-3"
                          >
                            <Rail top={multi || (ii > 0 && !ownRounds) || !!ownRounds} bottom={joinBelow || !!restAfter}>
                              <View className="my-2 rounded-full border-[3px] border-bg">
                                <Thumb uri={ex?.thumbnailUrl} className="h-12 w-12" radius={24} />
                              </View>
                            </Rail>
                            <View className="min-w-0 flex-1 gap-0.5">
                              <Text numberOfLines={2} className="font-semibold text-[16px] text-ink">
                                {ex?.name ?? 'Ejercicio'}
                              </Text>
                              <Text numberOfLines={1} className="font-mono text-[12px] text-ink-3">
                                {[target, sub].filter(Boolean).join(' · ')}
                                {swaps[it.id] ? '  ·  alternativa' : ''}
                              </Text>
                              {/* A skill level's goal on this exercise, on its own line (like the player's score) */}
                              {goalOf(it) ? (
                                <View className="flex-row items-baseline gap-1.5">
                                  <Text className="font-mono-semibold text-[10px] uppercase tracking-widest text-accent">Objetivo</Text>
                                  <Text className="font-mono-semibold text-[13px] text-ink">{goalOf(it)}</Text>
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
                                <SwapIcon
                                  size={18}
                                  color={swaps[it.id] ? colors.white : colors.ink2}
                                />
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
              );
            })}
            {locked && !classMode ? (
              <Text className="font-sans text-[13px] leading-6 text-ink-3">
                Los ejercicios se ven con tu suscripción.
              </Text>
            ) : null}
            {download?.status === 'done' ? (
              <Text className="font-sans text-[13px] leading-6 text-ink-3">
                Disponible sin conexión
              </Text>
            ) : null}
          </View>
        </View>
      </Animated.ScrollView>

      {/* Bottom bar: start, full width (like, done and download sit on the cover). */}
      <View
        className="absolute inset-x-0 bottom-0 flex-row gap-2.5 bg-bg px-5 pt-3"
        style={{ paddingBottom: insets.bottom + 12 }}
      >
        {locked ? (
          <Button
            label={opening ? 'Cargando…' : 'Suscríbete para empezar'}
            className="flex-1"
            onPress={() => void subscribe()}
            disabled={opening}
          />
        ) : (
          <Button
            // With segments, the next one to do («Empezar · Fuerza», «Seguir · Metcon»), or the first again when all are done.
            label={
              versionId && !vq.data
                ? 'Cargando…'
                : segmented && next
                  ? `${segments.every((s) => s.done) ? 'Repetir' : segments.some((s) => s.done) ? 'Seguir' : 'Empezar'} · ${next.name}`
                  : es.common.start
            }
            className="flex-1"
            onPress={() => play(segmented && next ? next : undefined)}
          />
        )}
      </View>

      {dialog}
      {sheet?.kind === 'exercise' ? (
        <ExerciseSheet
          exercise={sheet.exercise}
          lines={sheet.lines}
          notes={sheet.notes}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheetItem?.exercise ? (
        <AlternativesSheet
          original={sheetItem.exercise}
          current={swaps[sheetItem.id] ?? sheetItem.exercise}
          target={sheet?.kind === 'alternatives' ? sheet.target : ''}
          onPick={(e) => {
            swapExercise(playId, sheetItem.id, e.id === sheetItem.exercise!.id ? null : e);
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </View>
  );
}
