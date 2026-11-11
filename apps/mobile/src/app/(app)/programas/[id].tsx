import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { VideoPhase } from '../../../components/video-phase';
import { Button, Loading, Fade, Thumb } from '../../../components/ui';
import { Markdown } from '../../../components/markdown';
import { LikeButton } from '../../../components/like-button';
import { api } from '../../../lib/api';
import { useTrackActivity } from '../../../lib/activity';
import { addDays, isoDay, relativeDay, today } from '../../../lib/program';
import { difficultyLabel, es } from '../../../i18n';
import { BackIcon, ChevronRightIcon, PlayIcon } from '../../../components/icons';
import { useColors } from '../../../theme';
import type { ProgramDetail, Range } from '../../../lib/types';

const rangeLabel = (r: Range | null) => (r ? (r.min === r.max ? `${r.min}` : `${r.min}–${r.max}`) : '—');

export default function ProgramaDetalle() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['program', id], queryFn: () => api.program(id) });
  useTrackActivity('view_program', id);
  const [starting, setStarting] = useState(false);
  const leave = useMutation({
    mutationFn: () => api.leaveProgram(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-program'] });
      qc.invalidateQueries({ queryKey: ['program', id] });
    },
  });

  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) {
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        <Text className="text-center font-sans text-[15px] text-ink-3">{es.common.error}</Text>
      </View>
    );
  }

  const p = q.data;
  const meta = difficultyLabel(p.difficulty, true);

  return (
    <View className="flex-1 bg-bg">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}>
        <Trailer program={p} />
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          className="absolute left-5 h-10 w-10 items-center justify-center rounded-full bg-black/60"
          style={{ top: insets.top + 6 }}
        >
          <BackIcon size={22} color={colors.white} />
        </Pressable>

        <View className="gap-5 px-5 pt-4">
          <View className="gap-1.5">
            <Text className="font-extrabold text-[28px] leading-tight tracking-tight text-ink">{p.name}</Text>
            {meta ? <Text className="font-mono text-[12px] text-ink-3">{meta}</Text> : null}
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
                    <Text className="border-b border-line-2 pb-2 pt-5 font-bold text-[17px] text-ink">Semana {d.week}</Text>
                  ) : null}
                  {d.isRestDay || !w ? (
                    <View className="flex-row items-center gap-3 py-2.5">
                      <View className="h-14 w-14 items-center justify-center rounded-full bg-surface">
                        <Text className="font-mono text-[10px] text-ink-4">—</Text>
                      </View>
                      <View>
                        <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-ink-4">Día {d.position + 1}</Text>
                        <Text className="font-sans text-[14px] text-ink-3">Descanso</Text>
                      </View>
                    </View>
                  ) : (
                    <Pressable onPress={() => router.push(`/(app)/rutinas/${w.id}`)} className="flex-row items-center gap-3 py-2.5">
                      <Thumb uri={w.thumbnailUrl} className="h-14 w-14" radius={28} />
                      <View className="min-w-0 flex-1 gap-0.5">
                        <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-accent">Día {d.position + 1}</Text>
                        <Text numberOfLines={2} className="font-semibold text-[15px] text-ink">
                          {w.name}
                        </Text>
                        {w.meta ? <Text className="font-mono text-[11px] text-ink-3">{w.meta}</Text> : null}
                      </View>
                      <ChevronRightIcon size={18} color={colors.ink4} />
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
        </View>
      </ScrollView>

      {/* Start it, or see it in the calendar once followed */}
      <View className="absolute inset-x-0 bottom-0 gap-2 border-t border-line-2 bg-bg px-5 pt-3" style={{ paddingBottom: insets.bottom + 10 }}>
        {p.enrollment ? (
          <>
            <View className="flex-row gap-2.5">
              <LikeButton kind="program" id={p.id} liked={p.liked} />
              <Button label="Ver en mi calendario" variant="light" className="flex-1" onPress={() => router.push('/(app)/(tabs)/calendario')} />
            </View>
            <Pressable onPress={() => leave.mutate()} disabled={leave.isPending} className="items-center py-1">
              <Text className="font-semibold text-[13px] text-ink-3">{leave.isPending ? 'Dejando…' : 'Dejar este programa'}</Text>
            </Pressable>
          </>
        ) : (
          <View className="flex-row gap-2.5">
            <LikeButton kind="program" id={p.id} liked={p.liked} />
            {p.locked ? (
              <Button label="Suscríbete para empezar" variant="primary" className="flex-1" onPress={() => router.push('/(app)/suscripcion')} />
            ) : (
              <Button label="Empezar programa" variant="primary" className="flex-1" onPress={() => setStarting(true)} disabled={p.days.length === 0} />
            )}
          </View>
        )}
      </View>

      {starting ? <StartSheet program={p} onClose={() => setStarting(false)} /> : null}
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
 * The top of the screen, edge to edge under the status bar: the vertical cover
 * cut square (like a poster on a program page) or, without one, the horizontal
 * cover at its 16:9. With a trailer, a play button over it opens the trailer
 * full screen in our player (upright or sideways, whatever its shape).
 * Without a cover the trailer's own poster frame stands in.
 */
function Trailer({ program: p }: { program: ProgramDetail }) {
  const colors = useColors();
  const { width } = useWindowDimensions();
  const [playing, setPlaying] = useState(false);
  const picture = p.posterUrl ?? p.thumbnailUrl ?? p.trailerPosterUrl;
  const height = p.posterUrl ? width : Math.round((width * 9) / 16);
  return (
    <View className="relative w-full bg-black" style={{ height }}>
      <Thumb uri={picture} className="absolute inset-0 h-full w-full" radius={0} />
      <Fade className="absolute inset-x-0 bottom-0 h-20" />
      {p.trailerUrl ? (
        <Pressable
          onPress={() => setPlaying(true)}
          accessibilityRole="button"
          accessibilityLabel="Ver el tráiler"
          className="absolute inset-0 items-center justify-center"
        >
          <View className="h-16 w-16 items-center justify-center rounded-full bg-white/90">
            <PlayIcon size={26} color={colors.bg} />
          </View>
        </Pressable>
      ) : null}
      {playing && p.trailerUrl ? (
        <Modal visible animationType="fade" presentationStyle="fullScreen" supportedOrientations={['portrait', 'landscape']} onRequestClose={() => setPlaying(false)}>
          <VideoPhase
            preview
            name={p.name}
            uri={p.trailerUrl}
            offline={false}
            durationSeconds={null}
            aspect={p.trailerAspect}
            captions={p.trailerCaptions}
            onExit={() => setPlaying(false)}
          />
        </Modal>
      ) : null}
    </View>
  );
}

const START_DAYS = 14;

/**
 * «Empezar programa»: the day it starts on (today or one of the next two
 * weeks) and, when the program allows it, the day of the program to start
 * from. Its rutinas then fill the member's calendar from that date.
 */
function StartSheet({ program: p, onClose }: { program: ProgramDetail; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const [date, setDate] = useState(() => today());
  const [position, setPosition] = useState(0);
  const [pickDay, setPickDay] = useState(false);
  const week = Math.floor(position / 7);
  const start = useMutation({
    mutationFn: () => api.startProgram(p.id, { startDate: isoDay(date), startPosition: position }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ['my-program'] }), qc.invalidateQueries({ queryKey: ['program', p.id] })]);
      onClose();
      router.push({ pathname: '/(app)/(tabs)/calendario', params: { date: isoDay(date) } });
    },
  });
  const days = Array.from({ length: START_DAYS }, (_, i) => addDays(today(), i));
  const weekDays = p.days.filter((d) => Math.floor(d.position / 7) === week);

  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <Pressable className="flex-1 bg-black/60" onPress={onClose} />
      <View className="gap-5 rounded-t-3xl bg-surface px-5 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
        <View className="h-1 w-10 self-center rounded-full bg-line" />
        <View className="gap-1.5">
          <Text className="font-extrabold text-[22px] text-ink">¿Cuándo empiezas?</Text>
          <Text className="font-sans text-[13px] leading-5 text-ink-3">
            Las rutinas del programa se agregan a tu calendario desde el día que elijas.
          </Text>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
          {days.map((d) => {
            const on = isoDay(d) === isoDay(date);
            return (
              <Chip key={isoDay(d)} on={on} onPress={() => setDate(d)}>
                {relativeDay(d)}
              </Chip>
            );
          })}
        </ScrollView>

        {p.startAnyDay ? (
          <View className="gap-3">
            <Pressable onPress={() => setPickDay(!pickDay)} className="flex-row items-center">
              <Text className="flex-1 font-sans text-[14px] text-ink-2">
                Empiezas en el <Text className="font-bold text-ink">Día {position + 1}</Text> del programa
              </Text>
              <Text className="font-semibold text-[13px] text-accent">{pickDay ? 'Listo' : 'Cambiar'}</Text>
            </Pressable>
            {pickDay ? (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
                  {Array.from({ length: p.weeks }, (_, i) => (
                    <Chip key={i} on={week === i} onPress={() => setPosition(i * 7)}>
                      Semana {i + 1}
                    </Chip>
                  ))}
                </ScrollView>
                <View className="flex-row flex-wrap gap-2">
                  {weekDays.map((d) => (
                    <Chip key={d.id} on={position === d.position} onPress={() => setPosition(d.position)} muted={d.isRestDay || !d.workout}>
                      Día {d.position + 1}
                    </Chip>
                  ))}
                </View>
              </>
            ) : null}
          </View>
        ) : null}

        {p.otherProgram ? (
          <Text className="font-sans text-[13px] leading-5 text-ink-3">
            Ahora sigues <Text className="font-bold text-ink">{p.otherProgram}</Text>. Al empezar este, ese sale de tu calendario.
          </Text>
        ) : null}
        {start.isError ? <Text className="font-sans text-[13px] text-accent">{es.common.error}</Text> : null}

        <Button label="Agregar a mi calendario" variant="primary" loading={start.isPending} onPress={() => start.mutate()} />
      </View>
    </Modal>
  );
}

function Chip({ on, muted = false, onPress, children }: { on: boolean; muted?: boolean; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable onPress={onPress} className={`rounded-full border px-3.5 py-2 ${on ? 'border-ink bg-ink' : 'border-line bg-surface-2'}`}>
      <Text className={`font-semibold text-[13px] ${on ? 'text-bg' : muted ? 'text-ink-4' : 'text-ink'}`}>{children}</Text>
    </Pressable>
  );
}
