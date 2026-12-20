import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trailer } from '../../../components/trailer';
import { useStickyHeader } from '../../../components/sticky-header';
import { Button, Loading, Thumb } from '../../../components/ui';
import { Markdown } from '../../../components/markdown';
import { LikeButton } from '../../../components/like-button';
import { CollectionDownloadButton } from '../../../components/collection-download-button';
import { api } from '../../../lib/api';
import { useTrackActivity } from '../../../lib/activity';
import { dayLabel, dayWorkouts, isoDay, nextDay, today, useMyPrograms, variantsLabel, weekStartPosition, weeksOf } from '../../../lib/program';
import { WheelPicker } from '../../../components/wheel-picker';
import { BottomSheet, type BottomSheetHandle } from '../../../components/bottom-sheet';
import { es } from '../../../i18n';
import { CheckIcon, ChevronRightIcon, DownloadCircleIcon } from '../../../components/icons';
import { ConfirmDialog } from '../../../components/confirm';
import {
  hasDownloadsFor,
  rememberCollection,
  useCachedCollection,
  useDownloads,
} from '../../../lib/downloads';
import { useAccess } from '../../../lib/access';
import { useSubscribe } from '../../../lib/subscribe';
import { useColors } from '../../../theme';
import type { MovePreview, ProgramDay, ProgramDetail, Range, WorkoutSummary } from '../../../lib/types';

const rangeLabel = (r: Range | null) =>
  r ? (r.min === r.max ? `${r.min}` : `${r.min}–${r.max}`) : '—';

export default function ProgramaDetalle() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { subscribe, opening, dialog } = useSubscribe();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['program', id], queryFn: () => api.program(id) });
  useTrackActivity('view_program', id);
  // Downloaded from here, the program is kept whole, so the screen opens without network too:
  // then the days whose rutina is not on the phone are greyed out.
  const key = `program:${id}`;
  const cached = useCachedCollection<ProgramDetail>(key);
  const downloads = useDownloads();
  const active = useAccess();
  const owned = hasDownloadsFor(key);
  useEffect(() => {
    if (q.data && owned) rememberCollection(key, q.data);
  }, [q.data, key, owned]);
  // The last fetch failed: what shows is what we had (the query's own stale data, else the copy kept with the downloads).
  const fresh = q.data ?? (q.isError ? cached : undefined);
  // The copy kept with the downloads was saved with access; the access `/me` reports decides too.
  const data = fresh ? { ...fresh, locked: fresh.locked || !active } : undefined;
  const offline = q.isError && !!data;
  const onPhone = (workoutId: string) => downloads.some((d) => d.id === workoutId && d.status === 'done');
  const [offlineNotice, setOfflineNotice] = useState(false);
  const days = data?.days ?? [];
  // The bar pinned to the top: back, download and like from the start; the name once the title scrolls away.
  const actions = data ? (
    <>
      {data.locked ? null : (
        <CollectionDownloadButton
          name={data.name}
          owner={{ key, name: data.name, thumbnailUrl: data.thumbnailUrl }}
          workouts={days.flatMap((d) => dayWorkouts(d))}
          variant="round"
        />
      )}
      <LikeButton kind="program" id={data.id} liked={data.liked} variant="round" />
    </>
  ) : null;
  const {
    header: stickyHeader,
    onScroll,
    titleRef,
    onTitleLayout,
  } = useStickyHeader(data?.name ?? '', actions);
  const [starting, setStarting] = useState(false);
  // Followed: which days are done and which one is next come from «my programs» (several at once).
  const mine = useMyPrograms();
  const followed = data?.enrollment ? (mine.data?.find((p) => p.id === id) ?? null) : null;
  const next = followed ? nextDay(followed) : null;
  const doneIds = new Set(followed?.days.filter((d) => d.done).map((d) => d.id) ?? []);
  const progressOfDay = new Map(followed?.days.map((d) => [d.id, d]) ?? []);
  const refreshMine = () => {
    qc.invalidateQueries({ queryKey: ['my-programs'] });
    qc.invalidateQueries({ queryKey: ['program', id] });
  };
  const leave = useMutation({ mutationFn: () => api.leaveProgram(id), onSuccess: refreshMine });
  // A newer version of the program: what moving to it would do, and «Cambiarme».
  const outdated = !!data?.enrollment?.outdated;
  const preview = useQuery<MovePreview>({ queryKey: ['program-move', id], queryFn: () => api.programMovePreview(id), enabled: outdated });
  const move = useMutation({ mutationFn: () => api.moveProgram(id), onSuccess: refreshMine });

  if (!data) {
    if (q.isLoading) return <Loading />;
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        <Text className="text-center font-sans text-[15px] text-ink-3">{es.common.error}</Text>
      </View>
    );
  }

  const p = data;

  return (
    <View className="flex-1 bg-bg">
      {stickyHeader}
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}
      >
        <Trailer item={p} />

        <View className="gap-5 px-5 pt-4">
          <View className="gap-1.5">
            <Text
              ref={titleRef}
              onLayout={onTitleLayout}
              className="font-extrabold text-[28px] leading-tight tracking-tight text-ink"
            >
              {p.name}
            </Text>
          </View>

          {/* Where it can be done («Gym · Casa»): what its days' rutinas carry. A day with several rutinas offers one per place. */}
          {p.variants.length > 0 ? (
            <Text className="font-mono-semibold text-[11px] uppercase tracking-wider text-ink-3">{p.variants.map((v) => v.name).join(' · ')}</Text>
          ) : null}

          {/* What it asks */}
          <View className="flex-row gap-2.5">
            <Stat value={String(p.weeks)} label={p.weeks === 1 ? 'semana' : 'semanas'} />
            <Stat value={rangeLabel(p.workoutsPerWeek)} label="rutinas por semana" />
            <Stat value={rangeLabel(p.minutesPerWorkout)} label="min por rutina" />
          </View>

          {p.description ? <Markdown text={p.description} /> : null}

          {/* Followed on an older version: the member decides whether to move to the new one */}
          {outdated ? (
            <View className="gap-2 rounded-2xl border border-line bg-surface px-4 py-4">
              <Text className="font-bold text-[15px] text-ink">Este programa tiene una versión nueva</Text>
              <Text className="font-sans text-[13px] leading-5 text-ink-3">
                Sigues la versión que empezaste. Si te cambias, lo que ya hiciste se mantiene
                {preview.data?.next ? ` y sigues en ${preview.data.next.label}` : preview.data && preview.data.finish ? ' y el programa termina' : ''}.
              </Text>
              <Button label={move.isPending ? 'Cambiando…' : 'Cambiarme a la versión nueva'} variant="surface" onPress={() => move.mutate()} disabled={move.isPending} />
            </View>
          ) : null}

          {/* Every week (the program's own, 1–7 days), day by day */}
          <View>
            {weeksOf(days).map((wk) => (
              <View key={wk.week}>
                <Text className="border-b border-line-2 pb-2 pt-5 font-bold text-[17px] text-ink">
                  Semana {wk.week}
                </Text>
                {wk.days.map((d, i) => {
                  const alts = d.isRestDay ? [] : dayWorkouts(d);
                  const isNext = next?.id === d.id;
                  const done = doneIds.has(d.id);
                  // A day with alternatives (one per place): a row each, the same day; training any of them marks the day.
                  const row = (w: WorkoutSummary, alt: number) => (
                    <Pressable
                      key={w.id}
                      // The day travels with the rutina: training from it marks this day done (the same rutina may be on several).
                      // Without network, a rutina that is not on the phone only explains itself.
                      onPress={() =>
                        offline && !onPhone(w.id)
                          ? setOfflineNotice(true)
                          : router.push({
                              pathname: '/(app)/rutinas/[id]',
                              params: { id: w.id, day: d.id },
                            })
                      }
                      className={`flex-row items-center gap-3 py-2.5 ${offline && !onPhone(w.id) ? 'opacity-40' : ''}`}
                    >
                      <Thumb uri={w.thumbnailUrl} className="h-14 w-14" radius={28} />
                      <View className="min-w-0 flex-1 gap-0.5">
                        <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-accent">
                          Día {i + 1}
                          {alts.length > 1 ? ` · ${variantsLabel(w) === w.name ? `Opción ${alt + 1}` : variantsLabel(w)}` : ''}
                          {isNext ? ' · Te toca' : ''}
                        </Text>
                        <Text numberOfLines={2} className="font-semibold text-[15px] text-ink">
                          {w.name}
                        </Text>
                        {w.meta || progressOfDay.get(d.id)?.blocksDone ? (
                          <Text className="font-mono text-[11px] text-ink-3">
                            {[
                              w.meta,
                              !done && progressOfDay.get(d.id)?.blocksDone && progressOfDay.get(d.id)?.workout?.id === w.id ? `${progressOfDay.get(d.id)!.blocksDone} de ${progressOfDay.get(d.id)!.blocks} bloques` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </Text>
                        ) : null}
                      </View>
                      {done ? <CheckIcon size={16} color={colors.success} /> : null}
                      {/* On the phone already. */}
                      {onPhone(w.id) ? <DownloadCircleIcon size={16} color={colors.accent} filled /> : null}
                      <ChevronRightIcon size={18} color={colors.ink4} />
                    </Pressable>
                  );
                  return (
                    <View key={d.id}>
                      {d.isRestDay || !alts.length ? (
                        <View className="flex-row items-center gap-3 py-2.5">
                          <View className="h-14 w-14 items-center justify-center rounded-full bg-surface">
                            <Text className="font-mono text-[10px] text-ink-4">—</Text>
                          </View>
                          <View>
                            <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-ink-4">
                              Día {i + 1}
                            </Text>
                            <Text className="font-sans text-[14px] text-ink-3">Descanso</Text>
                          </View>
                        </View>
                      ) : (
                        alts.map((w, alt) => row(w, alt))
                      )}
                    </View>
                  );
                })}
              </View>
            ))}
          </View>
        </View>
      </Animated.ScrollView>

      {/* Start it, or go on with the next day once followed */}
      <View
        className="absolute inset-x-0 bottom-0 gap-2 border-t border-line-2 bg-bg px-5 pt-3"
        style={{ paddingBottom: insets.bottom + 10 }}
      >
        {p.enrollment ? (
          <>
            {next?.workout && followed ? (
              <Button
                label={`Continuar: ${dayLabel(followed.days, next)}`}
                variant="light"
                onPress={() =>
                  router.push({ pathname: '/(app)/rutinas/[id]', params: { id: next.workout!.id, day: next.id } })
                }
              />
            ) : (
              <Button
                label="Ver en mi calendario"
                variant="light"
                onPress={() => router.push('/(app)/(tabs)/calendario')}
              />
            )}
            <Pressable
              onPress={() => leave.mutate()}
              disabled={leave.isPending}
              className="items-center py-1"
            >
              <Text className="font-semibold text-[13px] text-ink-3">
                {leave.isPending ? 'Dejando…' : 'Dejar este programa'}
              </Text>
            </Pressable>
          </>
        ) : p.locked ? (
          <Button
            label={opening ? 'Cargando…' : 'Suscríbete para empezar'}
            variant="primary"
            onPress={() => void subscribe()}
            disabled={opening}
          />
        ) : (
          <Button
            label="Empezar programa"
            variant="primary"
            onPress={() => setStarting(true)}
            disabled={days.length === 0}
          />
        )}
      </View>

      {starting ? <StartSheet program={p} onClose={() => setStarting(false)} /> : null}
      <ConfirmDialog
        visible={offlineNotice}
        title="Sin conexión"
        message="Esta rutina no está descargada. Podrás abrirla cuando vuelvas a tener conexión."
        actions={[{ label: 'Entendido', style: 'cancel' }]}
        onClose={() => setOfflineNotice(false)}
      />
      {dialog}
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View className="flex-1 items-center gap-0.5 rounded-2xl border border-line bg-surface px-2 py-3">
      <Text className="font-extrabold text-[20px] text-ink">{value}</Text>
      <Text className="text-center font-sans text-[11px] leading-4 text-ink-3">{label}</Text>
    </View>
  );
}

/**
 * «Empezar programa»: no dates — the member does the days in order, whenever
 * they want. When the program allows it, they pick the week to start from (its
 * first day). `startDate` is today: the API only counts sessions from then on.
 */
function StartSheet({ program: p, onClose }: { program: ProgramDetail; onClose: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const days: ProgramDay[] = p.days;
  const weeks = weeksOf(days).map((w) => w.week);
  const [week, setWeek] = useState(weeks[0] ?? 1);
  // «Cambiar» opens the week wheel in this one's place; «Listo» comes back.
  const [picking, setPicking] = useState(false);
  // The sheet's own close (plays its exit), for after the program starts.
  const sheet = useRef<BottomSheetHandle>(null);
  const pickWeek = p.startAnyDay && weeks.length > 1;
  const start = useMutation({
    mutationFn: () =>
      api.startProgram(p.id, {
        startDate: isoDay(today()),
        startPosition: pickWeek ? weekStartPosition(days, week) : 0,
      }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['my-programs'] }),
        qc.invalidateQueries({ queryKey: ['program', p.id] }),
      ]);
      sheet.current?.close(() => {
        onClose();
        router.push('/(app)/(tabs)/inicio');
      });
    },
  });

  return (
    <BottomSheet ref={sheet} onClose={onClose}>
      {() => (
        <View className="gap-5">
          {picking ? (
            <>
              <View className="gap-1.5">
                <Text className="font-extrabold text-[22px] text-ink">¿Desde qué semana?</Text>
                <Text className="font-sans text-[13px] leading-5 text-ink-3">
                  El programa empieza por el primer día de la semana que elijas.
                </Text>
              </View>
              <WheelPicker
                options={weeks.map((w) => ({ value: w, label: `Semana ${w}` }))}
                value={week}
                onChange={setWeek}
              />
              <Button label="Listo" variant="primary" onPress={() => setPicking(false)} />
            </>
          ) : (
            <>
              <View className="gap-1.5">
                <Text className="font-extrabold text-[22px] text-ink">Empezar programa</Text>
                <Text className="font-sans text-[13px] leading-5 text-ink-3">
                  Haz los días en orden, cuando quieras. Siempre verás cuál te toca.
                </Text>
              </View>
              {pickWeek ? (
                <Pressable
                  onPress={() => setPicking(true)}
                  className="flex-row items-center gap-3 rounded-2xl border border-line bg-surface-2 px-4 py-3"
                >
                  <View className="flex-1 gap-0.5">
                    <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-ink-3">
                      Semana de inicio
                    </Text>
                    <Text className="font-semibold text-[15px] text-ink">Semana {week}</Text>
                  </View>
                  <Text className="font-semibold text-[13px] text-accent">Cambiar</Text>
                </Pressable>
              ) : null}
              {start.isError ? (
                <Text className="font-sans text-[13px] text-accent">{es.common.error}</Text>
              ) : null}
              <Button
                label="Empezar"
                variant="primary"
                loading={start.isPending}
                onPress={() => start.mutate()}
              />
            </>
          )}
        </View>
      )}
    </BottomSheet>
  );
}
