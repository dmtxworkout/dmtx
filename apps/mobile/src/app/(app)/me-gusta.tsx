import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { Card } from '../../components/content';
import { Loading } from '../../components/ui';
import { BackIcon } from '../../components/icons';
import { useColors } from '../../theme';

/** «Me gusta»: every rutina, program and skill the member gave a heart, latest first. */
export default function MeGusta() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const q = useQuery({ queryKey: ['likes'], queryFn: api.likes });
  const items = q.data?.items ?? [];

  return (
    <View className="flex-1 bg-bg" style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center gap-3 px-5 pb-3 pt-2">
        <Pressable onPress={() => router.back()} hitSlop={10} className="h-10 w-10 items-center justify-center rounded-full bg-surface-2">
          <BackIcon size={22} color={colors.ink} />
        </Pressable>
        <View className="flex-1">
          <Text className="font-extrabold text-[22px] tracking-tight text-ink">Me gusta</Text>
          {items.length ? <Text className="font-mono text-[11px] text-ink-3">{items.length === 1 ? '1 guardado' : `${items.length} guardados`}</Text> : null}
        </View>
      </View>
      {q.isLoading ? (
        <Loading />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(c) => `${c.kind}-${c.id}`}
          numColumns={2}
          columnWrapperClassName="justify-between"
          contentContainerClassName="gap-5 px-5 pb-10 pt-2"
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.ink3} />}
          ListEmptyComponent={
            <Text className="pt-10 text-center font-sans text-[14px] leading-6 text-ink-3">
              Toca el corazón en una rutina, un programa o una habilidad para tenerlo aquí.
            </Text>
          }
          renderItem={({ item }) => <Card item={item} layout="row" />}
        />
      )}
    </View>
  );
}
