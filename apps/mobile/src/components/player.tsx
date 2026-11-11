import { Pressable, ScrollView, Text, View } from 'react-native';

// The end of a guided session (the steps themselves play in step-player.tsx).

export interface MarkRow {
  name: string;
  value: string;
  prev?: string | null;
  improved?: boolean;
}

/** Post-workout summary. */
export function SummaryScreen({
  name,
  stats,
  marks,
  onSave,
  saving = false,
  error = null,
}: {
  name: string;
  stats: { k: string; v: string }[];
  marks: MarkRow[];
  onSave: () => void;
  saving?: boolean;
  error?: string | null;
}) {
  return (
    <View className="flex-1 bg-bg px-6 pt-16">
      <Text className="font-mono-semibold text-[11px] uppercase tracking-[0.18em] text-accent">
        Rutina completada
      </Text>
      <Text className="mt-2 font-extrabold text-[30px] leading-tight tracking-tight text-ink">
        {name}
      </Text>

      <View className="mt-5 flex-row flex-wrap gap-2.5">
        {stats.map((s) => (
          <View key={s.k} className="min-w-[47%] flex-1 gap-1 rounded-xl bg-surface p-3.5">
            <Text className="font-mono-medium text-[9px] uppercase tracking-widest text-ink-3">
              {s.k}
            </Text>
            <Text className="font-extrabold text-[26px] leading-none text-ink">{s.v}</Text>
          </View>
        ))}
      </View>

      <Text className="mt-6 font-mono-medium text-[10px] uppercase tracking-widest text-ink-3">
        Tus marcas
      </Text>
      <ScrollView className="mt-2 flex-1" showsVerticalScrollIndicator={false}>
        {marks.length === 0 ? (
          <Text className="py-6 text-center font-sans text-[14px] text-ink-3">
            No registraste marcas.
          </Text>
        ) : (
          marks.map((m, i) => (
            <View key={i} className="flex-row items-center gap-3 border-b border-line-2 py-2.5">
              <View className="min-w-0 flex-1">
                <Text numberOfLines={1} className="font-semibold text-[14px] text-ink">
                  {m.name}
                </Text>
                {m.prev ? (
                  <Text className="font-mono text-[10px] text-ink-4">antes: {m.prev}</Text>
                ) : null}
              </View>
              <Text
                className={`font-mono-semibold text-[14px] ${m.improved ? 'text-success' : 'text-ink-2'}`}
              >
                {m.value}
              </Text>
            </View>
          ))
        )}
      </ScrollView>

      {error ? (
        <Text className="mt-3 text-center font-medium text-[13px] text-accent">{error}</Text>
      ) : null}
      <Pressable
        onPress={onSave}
        disabled={saving}
        className={`mb-9 mt-3 h-[54px] items-center justify-center rounded-xl bg-accent ${saving ? 'opacity-60' : 'active:opacity-80'}`}
      >
        <Text className="font-bold text-[17px] text-white">
          {saving ? 'Guardando…' : 'Guardar y salir'}
        </Text>
      </Pressable>
    </View>
  );
}
