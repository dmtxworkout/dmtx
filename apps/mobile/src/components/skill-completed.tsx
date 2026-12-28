import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, LogoMark } from './ui';
import type { SkillCompleted } from '../lib/types';

/**
 * After the summary, when the session just saved met the last level's goals:
 * the skill is done. «Ver el skill» (every level with its check) and «Listo»
 * (back where the session was started from).
 */
export function SkillCompletedScreen({ completed, onDone }: { completed: SkillCompleted; onDone: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1 bg-bg px-6" style={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 16 }}>
      <View className="flex-1 items-center justify-center gap-5">
        <LogoMark height={96} />
        <Text className="font-mono-semibold text-[11px] uppercase tracking-[0.18em] text-accent">Skill completado</Text>
        <View className="items-center gap-1">
          <Text className="text-center font-heading text-[36px] leading-tight tracking-tight text-ink">¡Lo lograste!</Text>
          <Text className="text-center font-subheading text-[20px] text-ink">{completed.skillName}</Text>
        </View>
        <Text className="text-center font-sans text-[14px] leading-6 text-ink-2">
          {completed.levels > 1 ? `Superaste los ${completed.levels} niveles. Este skill ya es tuyo.` : 'Cumpliste su objetivo. Este skill ya es tuyo.'}
        </Text>
      </View>
      <View className="gap-2.5">
        <Button label="Ver el skill" variant="primary" onPress={() => router.replace(`/(app)/skills/${completed.skillId}`)} />
        <Button label="Listo" variant="surface" onPress={onDone} />
      </View>
    </View>
  );
}
