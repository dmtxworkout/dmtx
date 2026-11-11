import { Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Loading, Fade, Thumb } from '../../../components/ui';
import { Markdown } from '../../../components/markdown';
import { api } from '../../../lib/api';
import { useTrackActivity } from '../../../lib/activity';
import { difficultyLabel, es } from '../../../i18n';
import type { SkillGoal } from '@dmtx/schemas';
import { pluralName } from '../../../lib/format';
import { LikeButton } from '../../../components/like-button';
import { BackIcon } from '../../../components/icons';
import { useColors } from '../../../theme';

const seconds = (s: number) => (s % 60 === 0 ? `${s / 60} min` : s > 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`);
const meters = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(m % 1000 === 0 ? 0 : 1)} km` : `${m} m`);

/** "3 Dominadas", "Plancha 60 s", "Sentadilla 5 reps @100 kg". */
function goalLabel(g: SkillGoal): string {
  if (g.metric === 'reps') return `${g.value} ${pluralName(g.exerciseName, g.value)}`;
  if (g.metric === 'time_seconds') return `${g.exerciseName} ${seconds(g.value)}`;
  if (g.metric === 'distance_meters') return `${meters(g.value)} ${g.exerciseName}`;
  return `${g.exerciseName} ${g.reps ? `${g.reps} reps ` : ''}@${g.value} kg`;
}
/** The user's best towards a goal: "7 de 10", "45 s de 60 s", "80 kg de 100 kg". */
function bestLabel(g: SkillGoal & { best: number | null }): string {
  if (g.best == null) return 'sin intentos';
  if (g.metric === 'time_seconds') return `${seconds(g.best)} de ${seconds(g.value)}`;
  if (g.metric === 'distance_meters') return `${meters(g.best)} de ${meters(g.value)}`;
  if (g.metric === 'load_kg') return `${g.best} kg de ${g.value} kg`;
  return `${g.best} de ${g.value}`;
}

export default function HabilidadDetalle() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const q = useQuery({ queryKey: ['skill', id], queryFn: () => api.skill(id) });
  useTrackActivity('view_skill', id);

  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) {
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        <Text className="text-center font-sans text-[15px] text-ink-3">{es.common.error}</Text>
      </View>
    );
  }

  const s = q.data;
  return (
    <View className="flex-1 bg-bg">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="pb-10">
        {/* The cover at its own shape (16:9), never cropped. */}
        <View className="relative aspect-video w-full">
          <Thumb uri={s.thumbnailUrl} className="absolute inset-0 h-full w-full" radius={0} />
          <View className="absolute inset-0 bg-black/45" />
          <Fade className="absolute inset-x-0 bottom-0 h-28" />
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            className="absolute left-5 h-10 w-10 items-center justify-center rounded-full bg-black/60"
            style={{ top: insets.top + 6 }}
          >
            <BackIcon size={22} color={colors.white} />
          </Pressable>
          <View className="absolute right-5" style={{ top: insets.top + 6 }}>
            <LikeButton kind="skill" id={s.id} liked={s.liked} variant="round" />
          </View>
          <View className="absolute inset-x-0 bottom-0 gap-2 px-5 pb-4">
            <Text className="font-extrabold text-[28px] leading-tight tracking-tight text-ink">
              {s.name}
            </Text>
            <Text className="font-mono text-[12px] text-ink-2">
              {[difficultyLabel(s.difficulty, true), `${s.levels.length} niveles`]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
        </View>

        <View className="gap-3 px-5 pt-4">
          {s.description ? (
            <Markdown text={s.description} />
          ) : null}
          <Text className="pt-2 font-mono-medium text-[11px] uppercase tracking-wider text-ink-3">
            Niveles
          </Text>
          {s.levels.map((l, i) => (
            <Pressable
              key={l.id}
              disabled={!l.workout || l.locked}
              onPress={() => l.workout && !l.locked && router.push(`/(app)/rutinas/${l.workout.id}`)}
              className={`gap-2 rounded-xl border border-line bg-surface p-3 ${l.locked ? 'opacity-50' : ''}`}
            >
              <View className="flex-row items-center gap-3">
                <View className={`h-8 w-8 items-center justify-center rounded-full ${l.completed ? 'bg-ink' : l.locked ? 'bg-surface-2' : 'bg-accent'}`}>
                  <Text className={`font-bold text-[13px] ${l.locked ? 'text-ink-3' : 'text-white'}`}>{l.completed ? '✓' : l.locked ? '🔒' : i + 1}</Text>
                </View>
                <View className="min-w-0 flex-1">
                  <Text numberOfLines={1} className="font-semibold text-[15px] text-ink">
                    {l.name}
                  </Text>
                  <Text numberOfLines={1} className="font-mono text-[10px] text-ink-3">
                    {l.locked ? 'Se desbloquea al cumplir el objetivo del nivel anterior' : l.completed ? 'Superado' : 'Nivel actual'}
                  </Text>
                </View>
              </View>
              {l.unlockGoals.length && !l.locked ? (
                <View className="gap-1 border-t border-line pt-2">
                  <Text className="font-mono-medium text-[10px] uppercase tracking-wider text-ink-3">
                    {i === s.levels.length - 1 ? 'Objetivo' : 'Para pasar al siguiente nivel'}
                  </Text>
                  {l.completed ? null : (
                    <Text className="font-sans text-[12px] text-ink-3">
                      {l.unlockGoals.length > 1 ? 'Cúmplelos todos en una misma sesión de este nivel.' : 'Cúmplelo en una sesión de este nivel.'}
                    </Text>
                  )}
                  {l.unlockGoals.map((g, j) => (
                    <View key={j} className="flex-row items-center justify-between gap-3">
                      <Text className={`font-sans text-[13px] ${g.met ? 'text-ink-3 line-through' : 'text-ink'}`}>{goalLabel(g)}</Text>
                      <Text className={`font-mono-semibold text-[11px] ${g.met ? 'text-accent' : 'text-ink-3'}`}>{g.met ? '✓' : bestLabel(g)}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
