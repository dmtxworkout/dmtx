import { Pressable, RefreshControl, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Button, Center, Loading, Logo, Fade, Thumb } from '../../../components/ui';
import { Row, hrefForCard } from '../../../components/content';
import { TodaySection } from '../../../components/calendar';
import { useMyProgram } from '../../../lib/program';
import { api } from '../../../lib/api';
import { difficultyLabel, es } from '../../../i18n';
import { SearchIcon } from '../../../components/icons';
import { LikeButton } from '../../../components/like-button';
import { initials } from '../../../lib/profile';
import { useColors } from '../../../theme';


export default function Inicio() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const home = useQuery({ queryKey: ['home'], queryFn: api.home });
  const myProgram = useMyProgram();

  if (home.isLoading) return <Loading />;
  if (home.isError || !home.data) {
    return (
      <Center>
        <Text className="text-center font-sans text-[15px] text-ink-3">{es.common.error}</Text>
        <Button label={es.common.retry} variant="surface" onPress={() => home.refetch()} />
      </Center>
    );
  }

  const { hero, rows } = home.data;
  const heroMeta = hero
    ? [hero.meta, difficultyLabel(hero.difficulty, true)].filter(Boolean).join(' · ')
    : '';
  // With a vertical cover the hero is a card like Netflix's: the poster cut to
  // 4:5 (so the rows still start on the first screen), the text over it.
  // Without one, the horizontal cover at its 16:9 under the top bar, the text below.
  const poster = hero?.posterUrl ?? null;
  const pictureHeight = Math.round((width * 9) / 16);
  const cardHeight = Math.round(((width - 40) * 5) / 4);

  const heroBody = hero ? (
    <>
      <View className="self-start rounded bg-accent px-2 py-1">
        <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-white">
          {hero.label}
        </Text>
      </View>
      <Text className="font-extrabold text-[30px] leading-[1.05] text-ink">{hero.name}</Text>
      {heroMeta ? <Text className="font-mono text-[12px] text-ink-2">{heroMeta}</Text> : null}
      <View className="flex-row gap-2.5 pt-1">
        <Button
          label={hero.kind === 'program' ? 'Ver programa' : hero.kind === 'skill' ? 'Ver skill' : 'Ver rutina'}
          variant="light"
          className="flex-1"
          onPress={() => router.push(hrefForCard(hero))}
        />
        <LikeButton kind={hero.kind} id={hero.id} liked={hero.liked} size={54} idle="bg-surface-3" />
      </View>
    </>
  ) : null;

  return (
    <View className="flex-1 bg-bg">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerClassName="pb-6"
        refreshControl={
          <RefreshControl
            refreshing={home.isRefetching}
            onRefresh={() => {
              home.refetch();
              me.refetch();
              myProgram.refetch();
            }}
            tintColor={colors.ink3}
          />
        }
      >
        {/* Hero */}
        <View
          className="relative"
          style={
            hero && !poster ? { paddingTop: pictureHeight - 24 } : hero ? { paddingTop: insets.top + 60 } : { height: insets.top + 60 }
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
            <Logo height={26} />
            <View className="ml-auto flex-row items-center gap-2">
              <Pressable
                onPress={() => router.push('/(app)/(tabs)/explorar')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Buscar"
                className="h-10 w-10 items-center justify-center"
              >
                <SearchIcon size={24} color={colors.ink} />
              </Pressable>
              <Pressable
                onPress={() => router.push('/(app)/(tabs)/perfil')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Perfil"
                className="h-10 w-10 items-center justify-center rounded-full bg-accent active:opacity-80"
              >
                <Text className="font-bold text-[13px] text-white">
                  {me.data ? initials(me.data.user.name) : ''}
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Hero content */}
          {hero && poster ? (
            <View className="mx-5 overflow-hidden rounded-2xl bg-surface" style={{ height: cardHeight }}>
              <Thumb uri={poster} className="h-full w-full" radius={0} />
              <Fade className="absolute inset-x-0 bottom-0 h-3/5" />
              <View className="absolute inset-x-0 bottom-0 gap-3 px-5 pb-5">{heroBody}</View>
            </View>
          ) : hero ? (
            <View className="gap-3 px-5 pb-5">{heroBody}</View>
          ) : null}
        </View>

        {/* Today, for a member following a program */}
        {myProgram.data ? (
          <View className="pt-4">
            <TodaySection program={myProgram.data} />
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
    </View>
  );
}
