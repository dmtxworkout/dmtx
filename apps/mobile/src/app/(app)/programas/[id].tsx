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
import { addDays, isoDay, today } from '../../../lib/program';
import { MonthCalendar, longDay } from '../../../components/month-calendar';
import { WheelPicker } from '../../../components/wheel-picker';
import { BottomSheet, type BottomSheetHandle } from '../../../components/bottom-sheet';
import { es } from '../../../i18n';
import { ChevronRightIcon, DownloadCircleIcon } from '../../../components/icons';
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
import type { ProgramDetail, Range } from '../../../lib/types';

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
  // The bar pinned to the top: back, download and like from the start; the name once the title scrolls away.
  const actions = data ? (
    <>
      {data.locked ? null : (
        <CollectionDownloadButton
          name={data.name}
          owner={{ key, name: data.name, thumbnailUrl: data.thumbnailUrl }}
          workouts={data.days.map((d) => d.workout)}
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
  const leave = useMutation({
    mutationFn: () => api.leaveProgram(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-program'] });
      qc.invalidateQueries({ queryKey: ['program', id] });
    },
  });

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

          {/* What it asks */}
          <View className="flex-row gap-2.5">
            <Stat value={String(p.weeks)} label={p.weeks === 1 ? 'semana' : 'semanas'} />
            <Stat value={rangeLabel(p.workoutsPerWeek)} label="rutinas por semana" />
            <Stat value={rangeLabel(p.minutesPerWorkout)} label="min por rutina" />
          </View>

          {p.description ? <Markdown text={p.description} /> : null}

          {/* Every week, day by day */}
          <View>
            {p.days.map((d) => {
              const w = d.workout;
              return (
                <View key={d.id}>
                  {d.position % 7 === 0 ? (
                    <Text className="border-b border-line-2 pb-2 pt-5 font-bold text-[17px] text-ink">
                      Semana {d.week}
                    </Text>
                  ) : null}
                  {d.isRestDay || !w ? (
                    <View className="flex-row items-center gap-3 py-2.5">
                      <View className="h-14 w-14 items-center justify-center rounded-full bg-surface">
                        <Text className="font-mono text-[10px] text-ink-4">—</Text>
                      </View>
                      <View>
                        <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-ink-4">
                          Día {d.position + 1}
                        </Text>
                        <Text className="font-sans text-[14px] text-ink-3">Descanso</Text>
                      </View>
                    </View>
                  ) : (
                    <Pressable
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
                          Día {d.position + 1}
                        </Text>
                        <Text numberOfLines={2} className="font-semibold text-[15px] text-ink">
                          {w.name}
                        </Text>
                        {w.meta ? (
                          <Text className="font-mono text-[11px] text-ink-3">{w.meta}</Text>
                        ) : null}
                      </View>
                      {/* On the phone already. */}
                      {onPhone(w.id) ? <DownloadCircleIcon size={16} color={colors.accent} filled /> : null}
                      <ChevronRightIcon size={18} color={colors.ink4} />
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
        </View>
      </Animated.ScrollView>

      {/* Start it, or see it in the calendar once followed */}
      <View
        className="absolute inset-x-0 bottom-0 gap-2 border-t border-line-2 bg-bg px-5 pt-3"
        style={{ paddingBottom: insets.bottom + 10 }}
      >
        {p.enrollment ? (
          <>
            <Button
              label="Ver en mi calendario"
              variant="light"
              onPress={() => router.push('/(app)/(tabs)/calendario')}
            />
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
            disabled={p.days.length === 0}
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
 * «Empezar programa»: the day it starts on (today, or any day in the next
 * three months, from a calendar) and, when the program allows it, the week of
 * the program to start from (its first day). Its rutinas then fill the member's calendar from
 * that date.
 */
function StartSheet({ program: p, onClose }: { program: ProgramDetail; onClose: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [date, setDate] = useState(() => today());
  const [position, setPosition] = useState(0);
  // «Cambiar» opens a second sheet in this one's place — the calendar, or the program's days; «Listo» comes back.
  const [sub, setSub] = useState<'date' | 'week' | null>(null);
  // The sheet's own close (plays its exit), for after the program starts.
  const sheet = useRef<BottomSheetHandle>(null);
  const week = Math.floor(position / 7);
  const start = useMutation({
    mutationFn: () => api.startProgram(p.id, { startDate: isoDay(date), startPosition: position }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['my-program'] }),
        qc.invalidateQueries({ queryKey: ['program', p.id] }),
      ]);
      sheet.current?.close(() => {
        onClose();
        router.push({ pathname: '/(app)/(tabs)/calendario', params: { date: isoDay(date) } });
      });
    },
  });

  const row = (label: string, value: string, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-2xl border border-line bg-surface-2 px-4 py-3"
    >
      <View className="flex-1 gap-0.5">
        <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-ink-3">
          {label}
        </Text>
        <Text className="font-semibold text-[15px] text-ink">{value}</Text>
      </View>
      <Text className="font-semibold text-[13px] text-accent">Cambiar</Text>
    </Pressable>
  );

  return (
    <BottomSheet ref={sheet} onClose={onClose}>
      {(close) => {
        return (
          <View className="gap-5">
            {sub === 'date' ? (
              <>
                <View className="gap-1.5">
                  <Text className="font-extrabold text-[22px] text-ink">¿Qué día empiezas?</Text>
                  <Text className="font-sans text-[13px] leading-5 text-ink-3">
                    Desde hoy hasta dentro de tres meses.
                  </Text>
                </View>
                <MonthCalendar
                  value={date}
                  onChange={setDate}
                  min={today()}
                  max={addDays(today(), 92)}
                />
                <Button label="Listo" variant="primary" onPress={() => setSub(null)} />
              </>
            ) : sub === 'week' ? (
              <>
                <View className="gap-1.5">
                  <Text className="font-extrabold text-[22px] text-ink">¿Desde qué semana?</Text>
                  <Text className="font-sans text-[13px] leading-5 text-ink-3">
                    El programa empieza por el primer día de la semana que elijas.
                  </Text>
                </View>
                <WheelPicker
                  options={Array.from({ length: p.weeks }, (_, i) => ({
                    value: i,
                    label: `Semana ${i + 1}`,
                  }))}
                  value={week}
                  onChange={(w) => setPosition(w * 7)}
                />
                <Button label="Listo" variant="primary" onPress={() => setSub(null)} />
              </>
            ) : (
              <>
                <View className="gap-1.5">
                  <Text className="font-extrabold text-[22px] text-ink">¿Cuándo empiezas?</Text>
                  <Text className="font-sans text-[13px] leading-5 text-ink-3">
                    Las rutinas del programa se agregan a tu calendario desde el día que elijas.
                  </Text>
                </View>
                <View className="gap-2.5">
                  {row('Fecha de inicio', longDay(date), () => setSub('date'))}
                  {p.startAnyDay && p.weeks > 1
                    ? row('Semana de inicio', `Semana ${week + 1}`, () => setSub('week'))
                    : null}
                </View>
                {p.otherProgram ? (
                  <Text className="font-sans text-[13px] leading-5 text-ink-3">
                    Ahora sigues <Text className="font-bold text-ink">{p.otherProgram}</Text>. Al
                    empezar este, ese sale de tu calendario.
                  </Text>
                ) : null}
                {start.isError ? (
                  <Text className="font-sans text-[13px] text-accent">{es.common.error}</Text>
                ) : null}
                <Button
                  label="Agregar a mi calendario"
                  variant="primary"
                  loading={start.isPending}
                  onPress={() => start.mutate()}
                />
              </>
            )}
          </View>
        );
      }}
    </BottomSheet>
  );
}
