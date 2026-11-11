import { Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Button, Loading, Thumb } from '../../../components/ui';
import { Trailer } from '../../../components/trailer';
import { Markdown } from '../../../components/markdown';
import { api } from '../../../lib/api';
import { useTrackActivity } from '../../../lib/activity';
import { difficultyLabel, es } from '../../../i18n';
import type { SkillGoal } from '@dmtx/schemas';
import { pluralName } from '../../../lib/format';
import { LikeButton } from '../../../components/like-button';
import { CollectionDownloadButton } from '../../../components/collection-download-button';
import { BackIcon, ChevronRightIcon } from '../../../components/icons';
import { useColors } from '../../../theme';

const seconds = (s: number) =>
  s % 60 === 0
    ? `${s / 60} min`
    : s > 60
      ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
      : `${s} s`;
const meters = (m: number) =>
  m >= 1000 ? `${(m / 1000).toFixed(m % 1000 === 0 ? 0 : 1)} km` : `${m} m`;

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

export default function SkillDetalle() {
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
  const meta = difficultyLabel(s.difficulty, true);
  // The level being trained: the last one open.
  const currentIndex = Math.max(0, Math.min(s.unlockedLevels, s.levels.length) - 1);
  const current = s.levels[currentIndex];
  const passed = s.levels.filter((l) => l.completed).length;

  return (
    <View className="flex-1 bg-bg">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}
      >
        <Trailer item={s} />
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
            <Text className="font-extrabold text-[28px] leading-tight tracking-tight text-ink">
              {s.name}
            </Text>
            {meta ? <Text className="font-mono text-[12px] text-ink-3">{meta}</Text> : null}
          </View>

          {/* Where the member is */}
          <View className="flex-row gap-2.5">
            <Stat
              value={String(s.levels.length)}
              label={s.levels.length === 1 ? 'nivel' : 'niveles'}
            />
            <Stat value={s.levels.length ? String(currentIndex + 1) : '—'} label="nivel actual" />
            <Stat value={String(passed)} label={passed === 1 ? 'superado' : 'superados'} />
          </View>

          {s.description ? <Markdown text={s.description} /> : null}

          {/* Level by level, like a program's days */}
          <View>
            <Text className="border-b border-line-2 pb-2 font-bold text-[17px] text-ink">
              Niveles
            </Text>
            {s.levels.map((l, i) => {
              const open = !!l.workout && !l.locked;
              return (
                <View
                  key={l.id}
                  className={`border-b border-line-2 py-3 ${l.locked ? 'opacity-50' : ''}`}
                >
                  <Pressable
                    disabled={!open}
                    onPress={() => l.workout && router.push(`/(app)/rutinas/${l.workout.id}`)}
                    className="flex-row items-center gap-3"
                  >
                    <View>
                      <Thumb
                        uri={l.thumbnailUrl ?? l.workout?.thumbnailUrl ?? null}
                        className="h-14 w-14"
                        radius={28}
                      />
                      {l.completed || l.locked ? (
                        <View
                          className={`absolute inset-0 items-center justify-center rounded-full ${l.completed ? 'bg-black/55' : 'bg-black/40'}`}
                        >
                          <Text className="text-[16px] text-white">{l.completed ? '✓' : '🔒'}</Text>
                        </View>
                      ) : null}
                    </View>
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text
                        className={`font-mono-semibold text-[10px] uppercase tracking-wider ${l.locked ? 'text-ink-4' : 'text-accent'}`}
                      >
                        Nivel {i + 1}
                        {i === currentIndex && !l.locked
                          ? ' · actual'
                          : l.completed
                            ? ' · superado'
                            : ''}
                      </Text>
                      <Text numberOfLines={2} className="font-semibold text-[15px] text-ink">
                        {l.name}
                      </Text>
                      {l.locked ? (
                        <Text numberOfLines={1} className="font-mono text-[11px] text-ink-3">
                          Se desbloquea al superar el nivel anterior
                        </Text>
                      ) : l.workout?.meta ? (
                        <Text className="font-mono text-[11px] text-ink-3">{l.workout.meta}</Text>
                      ) : null}
                    </View>
                    {open ? <ChevronRightIcon size={18} color={colors.ink4} /> : null}
                  </Pressable>

                  {/* What opens the next level */}
                  {l.unlockGoals.length && !l.locked ? (
                    <View className="ml-[68px] mt-2.5 gap-1 rounded-xl bg-surface p-3">
                      <Text className="font-mono-medium text-[10px] uppercase tracking-wider text-ink-3">
                        {i === s.levels.length - 1 ? 'Objetivo' : 'Para pasar al siguiente nivel'}
                      </Text>
                      {l.completed ? null : (
                        <Text className="font-sans text-[12px] text-ink-3">
                          {l.unlockGoals.length > 1
                            ? 'Cúmplelos todos en una misma sesión de este nivel.'
                            : 'Cúmplelo en una sesión de este nivel.'}
                        </Text>
                      )}
                      {l.unlockGoals.map((g, j) => (
                        <View key={j} className="flex-row items-center justify-between gap-3">
                          <Text
                            className={`font-sans text-[13px] ${g.met ? 'text-ink-3 line-through' : 'text-ink'}`}
                          >
                            {goalLabel(g)}
                          </Text>
                          <Text
                            className={`font-mono-semibold text-[11px] ${g.met ? 'text-accent' : 'text-ink-3'}`}
                          >
                            {g.met ? '✓' : bestLabel(g)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>
      </ScrollView>

      {/* Train the level the member is on */}
      <View
        className="absolute inset-x-0 bottom-0 flex-row gap-2.5 border-t border-line-2 bg-bg px-5 pt-3"
        style={{ paddingBottom: insets.bottom + 10 }}
      >
        <LikeButton kind="skill" id={s.id} liked={s.liked} />
        {s.locked ? null : (
          <CollectionDownloadButton name={s.name} workouts={s.levels.map((l) => l.workout)} />
        )}
        {s.locked ? (
          <Button
            label="Suscríbete para empezar"
            variant="primary"
            className="flex-1"
            onPress={() => router.push('/(app)/suscripcion')}
          />
        ) : (
          <Button
            label={current ? `Entrenar nivel ${currentIndex + 1}` : 'Entrenar'}
            variant="primary"
            className="flex-1"
            disabled={!current?.workout}
            onPress={() => current?.workout && router.push(`/(app)/rutinas/${current.workout.id}`)}
          />
        )}
      </View>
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
