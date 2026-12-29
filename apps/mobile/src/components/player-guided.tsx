import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StepPlayer } from './step-player';
import { CircuitView } from './circuit-view';
import { sessionTitle } from '../lib/blocks';
import { buildSession } from '../lib/session';
import { mmss } from '../lib/format';
import type { PlayView } from '../lib/types';
import { CloseIcon } from './icons';
import { useColors } from '../theme';
import { Button } from './ui';

/**
 * Plays a warm-up/stretch part on its OWN format, untracked. AMRAP needs a cap
 * timer + repeating circuit (GuidedAmrap); every other format's structure is
 * already baked into `buildSession`'s steps, so GuidedPlayer just walks them.
 */
export function SegmentPlayer({
  workout,
  section,
  onComplete,
  onExit,
}: {
  workout: PlayView;
  /** «Calentamiento» or «Estiramiento». */
  section: string;
  onComplete: () => void;
  onExit: () => void;
}) {
  if (workout.format === 'amrap') {
    return <GuidedAmrap workout={workout} onComplete={onComplete} onExit={onExit} />;
  }
  return <GuidedPlayer workout={workout} section={section} onComplete={onComplete} onExit={onExit} />;
}

/**
 * Untracked AMRAP for a warmup/cooldown: a cap countdown with the circuit shown
 * for reference. No round scoring or saving — when time runs out (or the athlete
 * taps through) it just moves on.
 */
export function GuidedAmrap({
  workout,
  onComplete,
  onExit,
}: {
  workout: PlayView;
  onComplete: () => void;
  onExit: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const cap =
    (workout.formatConfig as { totalSeconds?: number } | null)?.totalSeconds ??
    workout.estimatedDurationSeconds ??
    600;
  const [remaining, setRemaining] = useState(cap);
  const done = remaining <= 0;

  useEffect(() => {
    const t = setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          clearInterval(t);
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <View className="flex-1 bg-bg" style={{ paddingTop: insets.top + 8 }}>
      <View className="flex-row items-center px-5">
        <Pressable onPress={onExit} hitSlop={12} className="h-10 w-10 items-center justify-center">
          <CloseIcon color={colors.ink3} />
        </Pressable>
        <Text numberOfLines={1} className="flex-1 text-center font-semibold text-[14px] text-ink">
          {sessionTitle(workout)} · AMRAP
        </Text>
        <View className="h-10 w-10" />
      </View>

      <View className="items-center pb-2 pt-2">
        <Text className={`font-mono text-[68px] leading-none ${done ? 'text-ink' : 'text-accent'}`}>
          {mmss(remaining)}
        </Text>
      </View>

      <Text className="px-5 pb-1 font-mono-medium text-[10px] uppercase tracking-widest text-ink-3">
        El circuito
      </Text>
      <ScrollView contentContainerClassName="gap-3 px-5 pb-4">
        <CircuitView workout={workout} />
      </ScrollView>

      <View className="px-5 pt-2" style={{ paddingBottom: insets.bottom + 12 }}>
        <Button label={done ? 'Continuar' : 'Terminar'} variant={done ? 'primary' : 'surface'} onPress={onComplete} />
      </View>
    </View>
  );
}

/**
 * Guided walk-through of a section's exercises (warmup / cooldown), in the same
 * player as the main work, but it records nothing and calls onComplete when
 * finished.
 */
export function GuidedPlayer({
  workout,
  section,
  onComplete,
  onExit,
}: {
  workout: PlayView;
  section: string;
  onComplete: () => void;
  onExit: () => void;
}) {
  const session = useMemo(() => buildSession(workout), [workout]);
  if (!session.steps.length) return null;
  return <StepPlayer session={session} section={section} track={false} onFinish={onComplete} onExit={onExit} />;
}
