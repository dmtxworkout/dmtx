import { FlatList, RefreshControl, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { Card } from '../../components/content';
import { Loading } from '../../components/ui';
import { ScreenHeader } from '../../components/settings';
import { useColors } from '../../theme';

/** «Me gusta»: every rutina, program and skill the member gave a heart, latest first. */
export default function MeGusta() {
  const colors = useColors();
  const q = useQuery({ queryKey: ['likes'], queryFn: api.likes });
  const items = q.data?.items ?? [];

  if (q.isLoading) return <Loading />;
  return (
    <View className="flex-1 bg-bg">
      <ScreenHeader title="Me gusta" />
      <FlatList
        data={items}
        keyExtractor={(c) => `${c.kind}-${c.id}`}
        numColumns={2}
        columnWrapperClassName="justify-between"
        contentContainerClassName="gap-5 px-5 pb-10 pt-2"
        refreshControl={
          <RefreshControl
            refreshing={q.isRefetching}
            onRefresh={() => void q.refetch()}
            tintColor={colors.ink}
            colors={[colors.accent]}
          />
        }
        ListEmptyComponent={
          <Text className="pt-10 text-center font-sans text-[14px] leading-6 text-ink-3">
            Toca el corazón en una rutina, un programa o un skill para tenerlo aquí.
          </Text>
        }
        renderItem={({ item }) => <Card item={item} layout="row" />}
      />
    </View>
  );
}
