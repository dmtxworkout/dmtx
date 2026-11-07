import { Pressable, RefreshControl, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Button, Center, Loading, Logo, Fade, Thumb } from '../../../components/ui';
import { Row, hrefForCard } from '../../../components/content';
import { api } from '../../../lib/api';
import { difficultyLabel, es } from '../../../i18n';
import { SearchIcon , PlayIcon, PlusIcon } from '../../../components/icons';
import { colors } from '../../../theme';

function initials(name: string): string {
  return name
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export default function Inicio() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const home = useQuery({ queryKey: ['home'], queryFn: api.home });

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
  // With its vertical cover the hero stands tall over most of the screen, the
  // text over the picture; with only the horizontal one, the picture keeps its
  // 16:9 under the top bar and the text goes below it. Neither is cropped badly.
  const tall = !!hero?.posterUrl;
  const pictureHeight = tall ? Math.min(Math.round((width * 16) / 9), Math.round(height * 0.72)) : Math.round((width * 9) / 16);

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
            }}
            tintColor={colors.ink3}
          />
        }
      >
        {/* Hero */}
        <View className="relative" style={tall || !hero ? { height: hero ? pictureHeight : insets.top + 60 } : { paddingTop: pictureHeight - 24 }}>
          {hero ? (
            <View className="absolute inset-x-0 top-0" style={{ height: pictureHeight }}>
              <Thumb uri={tall ? hero.posterUrl : hero.thumbnailUrl} className="h-full w-full" radius={0} />
              <View className={`absolute inset-0 ${tall ? 'bg-black/35' : 'bg-black/20'}`} />
              <Fade className={`absolute inset-x-0 bottom-0 ${tall ? 'h-72' : 'h-16'}`} />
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
              <View className="h-10 w-10 items-center justify-center rounded-full bg-accent">
                <Text className="font-bold text-[13px] text-white">
                  {me.data ? initials(me.data.user.name) : ''}
                </Text>
              </View>
            </View>
          </View>

          {/* Hero content */}
          {hero ? (
            <View className={`${tall ? 'absolute inset-x-0 bottom-0' : ''} gap-3 px-5 pb-5`}>
              <View className="self-start rounded bg-accent px-2 py-1">
                <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-white">
                  {hero.label}
                </Text>
              </View>
              <Text className="font-extrabold text-[30px] leading-[1.05] text-ink">{hero.name}</Text>
              {heroMeta ? <Text className="font-mono text-[12px] text-ink-2">{heroMeta}</Text> : null}
              <View className="flex-row gap-2.5 pt-1">
                <Button
                  label="Empezar"
                  icon={<PlayIcon size={18} color={colors.bg} />}
                  variant="light"
                  className="flex-1"
                  onPress={() => router.push(hrefForCard(hero))}
                />
                <Pressable className="h-[54px] w-[54px] items-center justify-center rounded-xl bg-surface-3">
                  <PlusIcon color={colors.ink} />
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>

        {/* Rows */}
        <View className="gap-5 pt-4">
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
