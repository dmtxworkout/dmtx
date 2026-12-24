import { Text, View } from 'react-native';
import type { SkillGoal } from '@dmtx/schemas';
import { mmss } from '../lib/format';
import { useUnits } from '../lib/units-context';
import { useColors } from '../theme';
import { CheckCircleIcon, TargetIcon } from './icons';
import { formatDistance, formatWeight, type Units } from '../lib/units';

/** A level's goal with how far this member got towards it (their best session of the level). */
export type LevelGoal = SkillGoal & { best: number | null; met: boolean };

/** A mark in the goal's own metric: «12 reps», «0:45», «800 m», «60 kg». */
export function goalMark(g: SkillGoal, v: number, units: Units): string {
  if (g.metric === 'time_seconds') return mmss(v);
  if (g.metric === 'distance_meters') return formatDistance(v, units.distance);
  if (g.metric === 'load_kg') return formatWeight(v, units.weight);
  return `${v} reps`;
}

/** The goal to reach: «12 reps», «5 reps @60 kg», «0:45», «800 m». */
export const goalTarget = (g: SkillGoal, units: Units) =>
  g.metric === 'load_kg' && g.reps ? `${g.reps} reps @${goalMark(g, g.value, units)}` : goalMark(g, g.value, units);

/** «a», «a y b», «a, b y c». */
export const listOf = (parts: string[]) =>
  parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`;

/** An exercise's goals beside or under it: the target (a check once reached) and the mark. `whole` spells it out, with the member's best so far. */
export function GoalMark({ goals, whole = false }: { goals: LevelGoal[]; whole?: boolean }) {
  const { units } = useUnits();
  const colors = useColors();
  if (!goals.length) return null;
  const met = goals.every((g) => g.met);
  const marks = listOf(goals.map((g) => goalTarget(g, units)));
  const best = goals.find((g) => !g.met && g.best != null);
  return (
    <View className="h-5 flex-row items-center gap-1.5" accessible accessibilityLabel={`Objetivo: ${marks}${met ? ', cumplido' : ''}`}>
      {met ? <CheckCircleIcon size={18} color={colors.success} filled /> : <TargetIcon size={18} color={colors.accent} />}
      {whole ? <Text className="font-mono text-[13px] text-ink-2">Objetivo</Text> : null}
      <Text className={`font-mono-semibold text-[13px] ${met && !whole ? 'text-ink-3' : 'text-ink'}`}>{marks}</Text>
      {whole && best ? <Text className="font-mono text-[13px] text-ink-3">· tu mejor {goalMark(best, best.best!, units)}</Text> : null}
    </View>
  );
}
