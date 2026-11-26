import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, LogoMark } from './ui';
import type { LevelUnlocked } from '../lib/types';

/**
 * After the summary, when the session just saved opened the next level of a
 * skill: which one, with «Ver el nivel» (the skill, where it now shows open)
 * and «Listo» (back where the session was started from).
 */
export function LevelUnlockedScreen({ unlocked, onDone }: { unlocked: LevelUnlocked; onDone: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1 bg-bg px-6" style={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 16 }}>
      <View className="flex-1 items-center justify-center gap-5">
        <LogoMark height={96} />
        <Text className="font-mono-semibold text-[11px] uppercase tracking-[0.18em] text-accent">Nivel desbloqueado</Text>
        <View className="items-center gap-1">
          <Text className="text-center font-extrabold text-[30px] leading-tight tracking-tight text-ink">
            Nivel {unlocked.level.position + 1} · {unlocked.level.name}
          </Text>
          <Text className="text-center font-sans text-[15px] text-ink-3">{unlocked.skillName}</Text>
        </View>
        <Text className="text-center font-sans text-[14px] leading-6 text-ink-2">
          Cumpliste el objetivo del nivel en esta sesión. El siguiente ya está abierto.
        </Text>
      </View>
      <View className="gap-2.5">
        <Button label="Ver el nivel" variant="primary" onPress={() => router.replace(`/(app)/skills/${unlocked.skillId}`)} />
        <Button label="Listo" variant="surface" onPress={onDone} />
      </View>
    </View>
  );
}
