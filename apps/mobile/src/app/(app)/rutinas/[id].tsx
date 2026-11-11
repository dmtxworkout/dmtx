import { useState } from 'react';
import { flattenBlocks } from '../../../lib/blocks';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Button, Loading, Fade, Thumb } from '../../../components/ui';
import { Markdown } from '../../../components/markdown';
import { BodyMap } from '../../../components/body-map';
import { useTrackActivity } from '../../../lib/activity';
import { DownloadButton } from '../../../components/download-button';
import { LikeButton } from '../../../components/like-button';
import { api } from '../../../lib/api';
import { sectionVideos, useDownload } from '../../../lib/downloads';
import { difficultyLabel, es, formatLabel } from '../../../i18n';
import { durationLabel, loadLabel, mmss, pluralName, targetLabel, tempoDash } from '../../../lib/format';
import { useUnits } from '../../../lib/units-context';
import type { Units } from '../../../lib/units';
import type { PlayerExercise, WorkoutBlock, WorkoutDetail, WorkoutItem } from '../../../lib/types';
import { swapExercise, useSwaps } from '../../../lib/swaps';
import { AlternativesSheet, ExerciseSheet } from '../../../components/exercise-sheet';
import { BackIcon, ChevronRightIcon, PlayIcon, SwapIcon } from '../../../components/icons';
import { useColors } from '../../../theme';

function itemSub(item: WorkoutItem, units: Units): string {
  const tempo = item.tempoOverride ?? item.exercise?.defaultTempo ?? null;
  const parts: string[] = [];
  if (tempo) parts.push(`Tempo ${tempoDash(tempo)}`);
  const load = loadLabel(item.loadPrescription, units.weight);
  if (load) parts.push(load);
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
      return [n('intervalSeconds') ? mmss(n('intervalSeconds')) : '', n('rounds') ? `× ${n('rounds')}` : '']
        .filter(Boolean)
        .join(' ');
    case 'tabata':
      return [n('rounds') ? `${n('rounds')} ×` : '', n('workSeconds') || n('restSeconds') ? `${n('workSeconds')}s/${n('restSeconds')}s` : '']
        .filter(Boolean)
        .join(' ');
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

/** One way to do the rutina: a version (base or variant) as a video class or guided. */
type Tab = { key: string; id: string; mode: 'class' | 'guided'; label: string };

/**
 * The tabs over a rutina: «Clase en video» for each version with a class, and
 * one per version the app guides (Gym / Casa / …). With one version they read
 * «Clase en video» / «Guiada»; with several, each takes its version's name.
 */
function tabsOf(base: WorkoutDetail): Tab[] {
  const versions = [{ id: base.id, label: base.variantLabel ?? '', hasVideo: base.hasVideo, isGuided: base.isGuided }, ...base.variants];
  const withVideo = versions.filter((v) => v.hasVideo);
  const guided = versions.filter((v) => v.isGuided);
  return [
    ...withVideo.map((v): Tab => ({
      key: `${v.id}:class`,
      id: v.id,
      mode: 'class',
      label: withVideo.length > 1 ? `Clase · ${v.label || 'Principal'}` : 'Clase en video',
    })),
    ...guided.map((v): Tab => ({ key: `${v.id}:guided`, id: v.id, mode: 'guided', label: guided.length > 1 ? v.label || 'Principal' : 'Guiada' })),
  ];
}

export default function RutinaDetalle() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { units } = useUnits();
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
  const [sheet, setSheet] = useState<
    | { kind: 'exercise'; exercise: PlayerExercise; lines: string[]; notes: string | null }
    | { kind: 'alternatives'; item: WorkoutItem; target: string }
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

  const base = loaded;
  const w = versionId && vq.data ? vq.data : base;
  const classMode = tab?.mode === 'class';
  const bodyParts = [...(w.bodyParts?.primary ?? []), ...(w.bodyParts?.secondary ?? [])];
  const stats = [
    { k: 'Formato', v: classMode ? 'Video' : w.isGuided ? formatLabel(w.format) || 'Guiada' : 'Video' },
    { k: 'Duración', v: classMode && w.videoDurationSeconds ? durationLabel(w.videoDurationSeconds) : w.estimatedDurationSeconds ? mmss(w.estimatedDurationSeconds) : '—' },
    { k: 'Nivel', v: difficultyLabel(w.difficulty, true) || '—' },
  ];

  // Warmup → main → cooldown, each grouped like the admin Vista previa.
  // Each section lists its parts (a format + its blocks) and its loose blocks.
  const partsOf = (section: 'warmup' | 'main' | 'cooldown', base: string) => {
    const blocks = w.blocks.filter((b) => (b.section ?? 'main') === section);
    const out: { key: string; label: string; units: PvUnit[] }[] = [];
    let loose: WorkoutBlock[] = [];
    const flush = () => {
      if (loose.length) out.push({ key: `${section}-l${out.length}`, label: base, units: unitsFor(loose) });
      loose = [];
    };
    blocks.forEach((b) => {
      if (b.kind === 'part') {
        flush();
        const h = formatHeadline(b.format, b.formatConfig);
        out.push({
          key: b.id,
          label: `${base === 'Rutina' ? '' : `${base} · `}${formatLabel(b.format)}${h ? ` ${h}` : ''}`,
          units: unitsFor(flattenBlocks(b.blocks)),
        });
      } else loose.push(...flattenBlocks([b]));
    });
    flush();
    return out;
  };
  // Each section as the player will run it in this tab: the class plays a
  // section's video where it has one, guided plays its exercises where it has
  // them; a section with only one of the two plays that one either way.
  type Sec = { key: string; label: string; units: PvUnit[]; video?: { seconds: number | null } };
  const sectionOf = (section: 'warmup' | 'main' | 'cooldown', label: string, hasVideo: boolean, seconds: number | null): Sec[] => {
    const parts = partsOf(section, label).filter((p) => p.units.length > 0);
    const video: Sec[] = hasVideo ? [{ key: `video-${section}`, label, units: [], video: { seconds } }] : [];
    return (classMode ? video.length : !parts.length) ? video : parts;
  };
  const sections: Sec[] = [
    ...sectionOf('warmup', 'Calentamiento', !!w.warmupVideoUrl, w.warmupVideoDurationSeconds),
    ...sectionOf('main', 'Rutina', w.hasVideo, w.videoDurationSeconds),
    ...sectionOf('cooldown', 'Estiramiento', !!w.cooldownVideoUrl, w.cooldownVideoDurationSeconds),
  ];

  const sheetItem = sheet?.kind === 'alternatives' ? sheet.item : null;

  return (
    <View className="flex-1 bg-bg">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="pb-32">
        {/* The cover at its own shape (16:9), never cropped. */}
        <View className="relative aspect-video w-full">
          <Thumb uri={w.thumbnailUrl} className="absolute inset-0 h-full w-full" radius={0} />
          <Fade className="absolute inset-x-0 bottom-0 h-24" />
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            className="absolute left-5 h-10 w-10 items-center justify-center rounded-full bg-black/60"
            style={{ top: insets.top + 6 }}
          >
            <BackIcon size={22} color={colors.white} />
          </Pressable>
        </View>

        {/* How to do it: the class, or a guided version */}
        {tabs.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 px-5 pb-1 pt-1">
            {tabs.map((t) => {
              const on = t.key === tab?.key;
              return (
                <Pressable
                  key={t.key}
                  onPress={() => setTabKey(t.key)}
                  className={`rounded-full px-4 py-2 ${on ? 'bg-accent' : 'bg-surface-2'}`}
                >
                  <Text className={`font-mono-semibold text-[12px] uppercase tracking-wider ${on ? 'text-white' : 'text-ink-2'}`}>{t.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <View className="gap-4 px-5 pt-3">
          <View className="gap-1.5">
            <Text className="font-extrabold text-[26px] leading-tight tracking-tight text-ink">{base.name}</Text>
            {/* A day of a program or a level of a skill: back to it */}
            {base.partOf ? (
              <Pressable
                onPress={() => router.push(base.partOf!.kind === 'program' ? `/(app)/programas/${base.partOf!.id}` : `/(app)/habilidades/${base.partOf!.id}`)}
                className="flex-row items-center gap-1 self-start active:opacity-60"
              >
                <Text className="font-sans text-[14px] text-ink-3">
                  {base.partOf.label ? `${base.partOf.label} de ` : base.partOf.kind === 'program' ? 'Del programa ' : 'De la habilidad '}
                  <Text className="font-semibold text-accent">{base.partOf.name}</Text>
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

          {base.description ? <Markdown text={base.description} /> : null}

          <View className="gap-1.5">
            <Text className="font-mono-semibold text-[10px] uppercase tracking-widest text-ink-3">Lo que necesitas</Text>
            <Text className="font-sans text-[14px] leading-6 text-ink">{w.equipment.length ? w.equipment.join(' · ') : 'Sin equipo'}</Text>
          </View>

          {/* Blocks — grouped by section (calentamiento · rutina · enfriamiento) */}
          <View className="gap-5 pt-1">
            {sections.map((sec) => (
              <View key={sec.key} className="gap-2.5">
                <Text className="font-mono-semibold text-[10px] uppercase tracking-widest text-ink-3">{sec.label}</Text>
                {sec.video ? (
                  <View className="flex-row items-center gap-3">
                    <View className="h-14 w-14 items-center justify-center rounded-full bg-surface-2">
                      <PlayIcon size={18} color={colors.ink} />
                    </View>
                    <View className="min-w-0 flex-1">
                      <Text className="font-semibold text-[15px] text-ink">Clase en video</Text>
                      <Text className="font-mono text-[11px] text-ink-3">
                        {w.videoPending && !sec.video.seconds ? 'El video se está preparando' : durationLabel(sec.video.seconds)}
                      </Text>
                    </View>
                  </View>
                ) : null}
                {sec.units.map((u, ui) => (
                  <View key={ui} className="gap-1">
                    {u.rounds != null && u.rounds > 1 ? (
                      <Text className="font-mono-medium text-[10px] uppercase tracking-wider text-accent">{u.rounds} rondas</Text>
                    ) : null}
                    {u.items.map((it) => {
                      if (it.kind === 'rest') {
                        return (
                          <View key={it.id} className="flex-row items-center gap-3 py-1">
                            <View className="w-14 items-center">
                              <View className="h-2 w-2 rounded-full border border-ink-4" />
                            </View>
                            <Text className="flex-1 font-mono-semibold text-[11px] uppercase tracking-wider text-ink-3">Descanso</Text>
                            <Text className="font-mono-semibold text-[13px] text-ink-3">
                              {it.workSeconds != null ? (it.workSeconds >= 60 ? mmss(it.workSeconds) : `${it.workSeconds} s`) : ''}
                            </Text>
                          </View>
                        );
                      }
                      const original = it.exercise;
                      const ex = swaps[it.id] ?? original;
                      const target = targetLabel(it, units.distance);
                      const sub = itemSub(it, units);
                      const lines = [u.rounds != null && u.rounds > 1 ? `${u.rounds} rondas` : '', target, sub].filter(Boolean);
                      return (
                        <Pressable
                          key={it.id}
                          disabled={!ex}
                          onPress={() => ex && setSheet({ kind: 'exercise', exercise: ex, lines, notes: it.notes })}
                          className="flex-row items-center gap-3 py-1.5"
                        >
                          <Thumb uri={ex?.thumbnailUrl} className="h-14 w-14" radius={28} />
                          <View className="min-w-0 flex-1 gap-0.5">
                            <Text numberOfLines={2} className="font-semibold text-[15px] text-ink">
                              {pluralName(ex?.name ?? 'Ejercicio', it.measure === 'reps' ? it.reps : null)}
                            </Text>
                            <Text numberOfLines={1} className="font-mono text-[11px] text-ink-3">
                              {[target, sub].filter(Boolean).join(' · ')}
                              {swaps[it.id] ? '  ·  alternativa' : ''}
                            </Text>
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
                      );
                    })}
                  </View>
                ))}
              </View>
            ))}
            {w.locked && !classMode ? (
              <Text className="font-sans text-[13px] leading-6 text-ink-3">Los ejercicios se ven con tu suscripción.</Text>
            ) : null}
            {download?.status === 'done' ? <Text className="font-sans text-[13px] leading-6 text-ink-3">Disponible sin conexión</Text> : null}
          </View>

        </View>
      </ScrollView>

      {/* Bottom bar */}
      <View className="absolute inset-x-0 bottom-0 flex-row gap-2.5 bg-bg px-5 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
        <LikeButton kind="workout" id={base.id} liked={!!base.liked} />
        {sectionVideos(w).length ? <DownloadButton workout={w} /> : null}
        {w.locked ? (
          <Button label="Suscríbete para empezar" className="flex-1" onPress={() => router.push('/(app)/suscripcion')} />
        ) : (
          <Button
            label={versionId && !vq.data ? 'Cargando…' : classMode ? 'Empezar la clase' : 'Empezar rutina'}
            className="flex-1"
            onPress={() => router.push({ pathname: '/(app)/entrenar/[id]', params: { id: playId, ...(tab ? { mode: tab.mode } : {}) } })}
          />
        )}
      </View>

      {sheet?.kind === 'exercise' ? (
        <ExerciseSheet exercise={sheet.exercise} lines={sheet.lines} notes={sheet.notes} onClose={() => setSheet(null)} />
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
