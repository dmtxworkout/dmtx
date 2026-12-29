import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Button, Center, Loading, Logo, Fade, Thumb } from '../../../components/ui';
import { Row, hrefForCard } from '../../../components/content';
import { SessionInProgress } from '../../../components/session-in-progress';
import { NextSection } from '../../../components/calendar';
import { RefreshSpinner, usePullRefresh } from '../../../components/pull-refresh';
import { useMyPrograms } from '../../../lib/program';
import { ApiError } from '../../../lib/api';
import { useHome } from '../../../lib/home';
import { fetchMe } from '../../../lib/me';
import { useDownloads } from '../../../lib/downloads';
import { es } from '../../../i18n';
import { HeartIcon, SearchIcon } from '../../../components/icons';
import { initials } from '../../../lib/profile';
import { useColors } from '../../../theme';

export default function Inicio() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const home = useHome();
  const myPrograms = useMyPrograms();
  const downloads = useDownloads();
  const pull = usePullRefresh(() =>
    Promise.all([home.refetch(), me.refetch(), myPrograms.refetch()]),
  );

  // The whole screen at once: the rows and the next day of the program together.
  if (home.isLoading || myPrograms.isLoading) return <Loading />;
  if (home.isError || !home.data) {
    // The API did not answer (no network) or answered with an error. Without
    // network, what is on the phone is a tap away.
    const offline = !(home.error instanceof ApiError);
    const hasDownloads = downloads.length > 0;
    return (
      <Center>
        <View className="items-center gap-5 pb-6">
          <Logo height={96} />
          <View className="items-center gap-2">
            <Text className="text-center font-heading text-[26px] leading-tight tracking-tight text-ink">
              {offline ? 'Sin conexión' : es.common.error}
            </Text>
            <Text className="max-w-[280px] text-center font-sans text-[15px] leading-[22px] text-ink-3">
              {offline
                ? hasDownloads
                  ? 'No pudimos cargar el inicio. Lo que descargaste sigue disponible.'
                  : 'No pudimos cargar el inicio. Revisa tu conexión e inténtalo de nuevo.'
                : 'No pudimos cargar el inicio. Inténtalo de nuevo en un momento.'}
            </Text>
          </View>
        </View>
        <View className="w-full gap-2.5">
          {hasDownloads ? (
            <Button label="Ver mis descargas" variant="primary" onPress={() => router.push('/(app)/descargas')} />
          ) : null}
          <Button
            label={es.common.retry}
            variant={hasDownloads ? 'surface' : 'primary'}
            onPress={() => home.refetch()}
          />
        </View>
      </Center>
    );
  }

  const { hero, rows } = home.data;
  // With a vertical cover the hero is a card like Netflix's: the poster cut to
  // 4:5 (so the rows still start on the first screen), the text over it.
  // Without one, the horizontal cover at its 16:9 under the top bar, the text below.
  const poster = hero?.posterUrl ?? null;
  const pictureHeight = Math.round((width * 9) / 16);
  // Square, like a vertical poster on the rutina and program screens.
  const cardHeight = width;

  const heroBody = hero ? (
    <>
      <Text className="font-heading text-[30px] leading-[1.05] text-ink">{hero.name}</Text>
      <View className="pt-1">
        <Button
          label={
            hero.kind === 'program'
              ? 'Ver programa'
              : hero.kind === 'skill'
                ? 'Ver skill'
                : 'Ver rutina'
          }
          variant="primary"
          onPress={() => router.push(hrefForCard(hero))}
        />
      </View>
    </>
  ) : null;

  return (
    <View className="flex-1 bg-bg">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerClassName="pb-6"
        refreshControl={pull.control}
      >
        {/* Hero */}
        <View
          className="relative"
          style={
            hero && !poster
              ? { paddingTop: pictureHeight - 24 }
              : hero
                ? { paddingTop: insets.top + 60 }
                : { height: insets.top + 60 }
          }
        >
          {hero && !poster ? (
            <View className="absolute inset-x-0 top-0" style={{ height: pictureHeight }}>
              <Thumb uri={hero.thumbnailUrl} className="h-full w-full" radius={0} />
              <View className="absolute inset-0 bg-black/20" />
              <Fade className="absolute inset-x-0 bottom-0 h-16" />
            </View>
          ) : null}

          {/* Top bar */}
          <View
            className="absolute inset-x-0 flex-row items-center gap-3 px-5"
            style={{ top: insets.top + 6 }}
          >
            <Logo height={34} />
            <View className="ml-auto flex-row items-center gap-2">
              <Pressable
                onPress={() => router.push('/(app)/me-gusta')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Me gusta"
                className="h-10 w-10 items-center justify-center"
              >
                <HeartIcon size={26} color={colors.ink} />
              </Pressable>
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/(app)/(tabs)/explorar',
                    params: { focus: String(Date.now()) },
                  })
                }
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Buscar"
                className="h-10 w-10 items-center justify-center"
              >
                <SearchIcon size={22} color={colors.ink} />
              </Pressable>
              <Pressable
                onPress={() => router.push('/(app)/(tabs)/perfil')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Perfil"
                className="h-10 w-10 items-center justify-center rounded-full bg-accent active:opacity-80"
              >
                <Text className="font-bold text-[13px] text-on-accent">
                  {me.data ? initials(me.data.user.name) : ''}
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Hero content */}
          {hero && poster ? (
            // Edge to edge, so its name and button line up with the rows below (20 px in).
            <View className="overflow-hidden bg-surface" style={{ height: cardHeight }}>
              <Thumb uri={poster} className="h-full w-full" radius={0} />
              <Fade className="absolute inset-x-0 bottom-0 h-3/5" />
              <View className="absolute inset-x-0 bottom-0 gap-3 px-5 pb-5">{heroBody}</View>
            </View>
          ) : hero ? (
            <View className="gap-3 px-5 pb-5">{heroBody}</View>
          ) : null}
        </View>

        <SessionInProgress />

        {/* The next day of each program the member follows */}
        {myPrograms.data?.length ? (
          <View className="gap-6 pt-4">
            {myPrograms.data.map((p, i) => (
              <NextSection key={p.id} program={p} title={i === 0 ? 'Te toca' : null} />
            ))}
          </View>
        ) : null}

        {/* Rows */}
        <View className="gap-5 pt-6">
          {rows.length === 0 ? (
            <View className="items-center gap-2 px-8 py-16">
              <Text className="text-center font-sans text-[15px] text-ink-3">
                Aún no hay contenido publicado.
              </Text>
            </View>
          ) : (
            rows.map((row) => <Row key={row.title} row={row} />)
          )}
        </View>
      </ScrollView>
      {/* Between the status bar and the top bar, which the pull pushes down. */}
      <RefreshSpinner visible={pull.refreshing} top={insets.top} height={68} />
    </View>
  );
}
