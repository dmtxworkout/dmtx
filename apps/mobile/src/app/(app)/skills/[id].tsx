import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Loading, Thumb } from '../../../components/ui';
import { Trailer } from '../../../components/trailer';
import { useStickyHeader } from '../../../components/sticky-header';
import { Markdown } from '../../../components/markdown';
import { api } from '../../../lib/api';
import { useTrackActivity } from '../../../lib/activity';
import { es } from '../../../i18n';
import { LikeButton } from '../../../components/like-button';
import { LevelGoals } from '../../../components/level-goal';
import { CollectionDownloadButton } from '../../../components/collection-download-button';
import { ChevronRightIcon, DownloadCircleIcon } from '../../../components/icons';
import { ConfirmDialog } from '../../../components/confirm';
import {
  hasDownloadsFor,
  rememberCollection,
  useCachedCollection,
  useDownloads,
} from '../../../lib/downloads';
import type { SkillDetail } from '../../../lib/types';
import { useAccess } from '../../../lib/access';
import { useSubscribe } from '../../../lib/subscribe';
import { useColors } from '../../../theme';

export default function SkillDetalle() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { subscribe, opening, dialog } = useSubscribe();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['skill', id], queryFn: () => api.skill(id) });
  useTrackActivity('view_skill', id);
  // On an older version of the skill: «Cambiarme» moves the member's progress (the levels unlocked are kept).
  const move = useMutation({ mutationFn: () => api.moveSkill(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['skill', id] }) });
  // Downloaded from here, the skill is kept whole, so the screen opens without network too:
  // then the levels whose rutina is not on the phone are greyed out.
  const key = `skill:${id}`;
  const cached = useCachedCollection<SkillDetail>(key);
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
          workouts={data.levels.map((l) => l.workout)}
          variant="round"
        />
      )}
      <LikeButton kind="skill" id={data.id} liked={data.liked} variant="round" />
    </>
  ) : null;
  const { header: stickyHeader, onScroll, titleRef, onTitleLayout } = useStickyHeader(data?.name ?? '', actions);

  if (!data) {
    if (q.isLoading) return <Loading />;
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        <Text className="text-center font-sans text-[15px] text-ink-3">{es.common.error}</Text>
      </View>
    );
  }

  const s = data;
  // The level being trained: the last one open.
  const unlockedCount = s.levels.filter((l) => !l.locked).length;
  const currentIndex = Math.max(0, Math.min(unlockedCount, s.levels.length) - 1);
  const current = s.levels[currentIndex];
  const passed = s.levels.filter((l) => l.completed).length;
  // Under way once a level is passed or a goal has an attempt: «Continuar» instead of «Comenzar».
  const started = s.levels.some((l) => l.completed || l.unlockGoals.some((g) => g.best != null));

  return (
    <View className="flex-1 bg-bg">
      {stickyHeader}
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}
      >
        <Trailer item={s} />

        <View className="gap-5 px-5 pt-4">
          <View className="gap-1.5">
            <Text
              ref={titleRef}
              onLayout={onTitleLayout}
              className="font-extrabold text-[28px] leading-tight tracking-tight text-ink"
            >
              {s.name}
            </Text>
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

          {/* Followed on an older version: the member decides whether to move to the new one */}
          {s.outdated ? (
            <View className="gap-2 rounded-2xl border border-line bg-surface px-4 py-4">
              <Text className="font-bold text-[15px] text-ink">Este skill tiene una versión nueva</Text>
              <Text className="font-sans text-[13px] leading-5 text-ink-3">Los niveles que ya abriste se mantienen; los objetivos nuevos valen para los que te faltan.</Text>
              <Button label={move.isPending ? 'Cambiando…' : 'Cambiarme a la versión nueva'} variant="surface" onPress={() => move.mutate()} disabled={move.isPending} />
            </View>
          ) : null}

          {/* Level by level, like a program's days */}
          <View>
            <Text className="border-b border-line-2 pb-2 font-bold text-[17px] text-ink">
              Niveles
            </Text>
            {s.levels.map((l, i) => {
              const open = !!l.workout && !l.locked;
              // Without network, a rutina that is not on the phone only explains itself.
              const away = offline && !!l.workout && !onPhone(l.workout.id);
              return (
                <View
                  key={l.id}
                  className={`border-b border-line-2 py-3 ${l.locked ? 'opacity-50' : away ? 'opacity-40' : ''}`}
                >
                  <Pressable
                    disabled={!open}
                    onPress={() =>
                      away ? setOfflineNotice(true) : l.workout && router.push(`/(app)/rutinas/${l.workout.id}`)
                    }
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
                    {/* On the phone already. */}
                    {l.workout && onPhone(l.workout.id) ? (
                      <DownloadCircleIcon size={16} color={colors.accent} filled />
                    ) : null}
                    {open ? <ChevronRightIcon size={18} color={colors.ink4} /> : null}
                  </Pressable>
                  {/* What opens the next level, a row of its own under the level */}
                  {!l.locked ? <LevelGoals goals={l.unlockGoals} last={i === s.levels.length - 1} className="mt-3" /> : null}

                </View>
              );
            })}
          </View>
        </View>
      </Animated.ScrollView>

      {/* Train the level the member is on */}
      <View
        className="absolute inset-x-0 bottom-0 flex-row gap-2.5 border-t border-line-2 bg-bg px-5 pt-3"
        style={{ paddingBottom: insets.bottom + 10 }}
      >
        {s.locked ? (
          <Button
            label={opening ? 'Cargando…' : 'Suscríbete para empezar'}
            variant="primary"
            className="flex-1"
            onPress={() => void subscribe()}
            disabled={opening}
          />
        ) : (
          <Button
            label={started ? 'Continuar' : 'Comenzar'}
            variant="primary"
            className="flex-1"
            disabled={!current?.workout}
            onPress={() => current?.workout && router.push(`/(app)/rutinas/${current.workout.id}`)}
          />
        )}
      </View>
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
