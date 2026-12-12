import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SkillGoal } from '@dmtx/schemas';
import { Button, LogoMark } from './ui';
import { goalPlace, goalTarget } from './level-goal';
import { useUnits } from '../lib/units-context';

/**
 * After the summary, when the session just saved reached goals of the rutina for the first time: which ones
 * (each with its block on a rutina of several), and «Seguir».
 */
export function GoalsReachedScreen({ goals, onDone }: { goals: SkillGoal[]; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const { units } = useUnits();
  return (
    <View className="flex-1 bg-bg px-6" style={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 16 }}>
      <View className="flex-1 items-center justify-center gap-5">
        <LogoMark height={96} />
        <Text className="font-mono-semibold text-[11px] uppercase tracking-[0.18em] text-accent">{goals.length === 1 ? 'Meta lograda' : 'Metas logradas'}</Text>
        <View className="items-center gap-2">
          {goals.map((g, i) => (
            <Text key={i} className="text-center font-extrabold text-[24px] leading-tight tracking-tight text-ink">
              {g.exerciseName} · {goalTarget(g, units)}
            </Text>
          ))}
          {goals.some((g) => goalPlace(g)) ? (
            <Text className="text-center font-sans text-[15px] text-ink-3">{[...new Set(goals.map(goalPlace).filter(Boolean))].join(' · ')}</Text>
          ) : null}
        </View>
        <Text className="text-center font-sans text-[14px] leading-6 text-ink-2">Lo lograste por primera vez en esta sesión.</Text>
      </View>
      <Button label="Seguir" variant="primary" onPress={onDone} />
    </View>
  );
}
