import { Text, View } from 'react-native';
import type { SkillGoal } from '@dmtx/schemas';
import { mmss } from '../lib/format';
import { formatDistance, formatWeight, type Units } from '../lib/units';
import { useUnits } from '../lib/units-context';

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

/**
 * On the skill screen, under an open level: what opens the next one (or the
 * skill's last goal), one line per goal with the exercise and the mark to
 * reach. The member's best is not shown here; the level's rutina says the goal
 * next to each exercise's reps («10 reps · objetivo 12 reps»).
 */
export function LevelGoals({ goals, last, blocks = [], className = '' }: { goals: LevelGoal[]; last: boolean; blocks?: BlockNames; className?: string }) {
  const { units } = useUnits();
  if (!goals.length) return null;
  const several = new Set(goals.map((g) => g.workoutBlockId ?? '')).size > 1;
  return (
    <View className={`gap-0.5 ${className}`}>
      <Text className="font-mono-semibold text-[10px] uppercase tracking-widest text-ink-3">
        {last ? 'Objetivo del nivel' : 'Para pasar al siguiente nivel'}
      </Text>
      {goals.map((g, i) => (
        <Text key={i} numberOfLines={1} className="font-sans text-[14px] leading-6 text-ink">
          {several && goalPlace(g, blocks) ? <Text className="text-ink-3">{goalPlace(g, blocks)} · </Text> : null}
          {g.exerciseName} <Text className="font-semibold">{goalTarget(g, units)}</Text>
        </Text>
      ))}
    </View>
  );
}

/** The blocks a goal may belong to, as the screen knows them: their names, in order. */
export type BlockNames = { id: string; name: string }[];

/** Where a goal belongs, as the member reads it: its block's name («Fuerza»; null with no block, or an unknown one). */
export const goalPlace = (g: SkillGoal, blocks: BlockNames = []): string | null => {
  if (!g.workoutBlockId) return null;
  return blocks.find((b) => b.id === g.workoutBlockId)?.name ?? null;
};

/**
 * Under a block on the rutina's screen: its goals («Objetivo», or «Para pasar de nivel» on a skill level),
 * each with the member's best so far or a check once reached. Nothing when the block has none.
 */
export function BlockGoals({ goals, title = 'Objetivo' }: { goals: LevelGoal[]; title?: string }) {
  const { units } = useUnits();
  if (!goals.length) return null;
  const reached = goals.filter((g) => g.met).length;
  return (
    <View className="gap-1.5 rounded-xl bg-surface px-3.5 py-3">
      <View className="flex-row items-baseline justify-between">
        <Text className="font-mono-semibold text-[10px] uppercase tracking-widest text-accent">{title}</Text>
        {goals.length > 1 ? (
          <Text className="font-mono-medium text-[11px] text-ink-3">
            {reached} de {goals.length}
          </Text>
        ) : null}
      </View>
      {goals.map((g, i) => (
        <View key={i} className="flex-row items-center gap-2.5">
          <View className={`h-5 w-5 items-center justify-center rounded-full ${g.met ? 'bg-accent' : 'border-2 border-line-2'}`}>
            {g.met ? <Text className="font-bold text-[11px] leading-none text-white">✓</Text> : null}
          </View>
          <Text numberOfLines={1} className={`min-w-0 flex-1 font-sans text-[15px] ${g.met ? 'text-ink-3' : 'text-ink'}`}>
            {g.exerciseName} <Text className="font-semibold">{goalTarget(g, units)}</Text>
          </Text>
          {!g.met && g.best != null ? <Text className="font-mono text-[11px] text-ink-3">Mejor: {goalMark(g, g.best, units)}</Text> : null}
        </View>
      ))}
    </View>
  );
}

