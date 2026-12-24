import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Thumb } from './ui';
import { Markdown } from './markdown';
import { GoalMark, goalTarget, listOf, type LevelGoal } from './level-goal';
import { VideoPhase } from './video-phase';
import { BackIcon, CheckIcon, CloseIcon, PlayIcon, TargetIcon } from './icons';
import { useColors } from '../theme';
import { useUnits } from '../lib/units-context';
import type { PlayerExercise } from '../lib/types';

/**
 * The exercise's demo at the top of the sheet: its first frame, still, filling
 * the box (a vertical demo gets a square box, a horizontal one its 16:9), and
 * the play button opens it full screen in our player — upright or sideways,
 * whatever its shape, like a trailer. Its picture stands in when it has no video.
 */
function Demo({ exercise }: { exercise: PlayerExercise }) {
  const [playing, setPlaying] = useState(false);
  // Loaded but not played: the view shows the first frame.
  const player = useVideoPlayer(
    exercise.demoVideoUrl ? { uri: exercise.demoVideoUrl, contentType: 'hls' } : null,
    (p) => {
      p.muted = true;
    },
  );
  const vertical = exercise.demoVideoAspect != null && exercise.demoVideoAspect < 1;
  return (
    <View className={`w-full bg-black ${vertical ? 'aspect-square' : 'aspect-video'}`}>
      {exercise.demoVideoUrl ? (
        <>
          <VideoView player={player} style={{ flex: 1 }} contentFit="cover" nativeControls={false} />
          <Pressable
            onPress={() => setPlaying(true)}
            accessibilityRole="button"
            accessibilityLabel="Ver la demostración"
            className="absolute inset-0 items-center justify-center"
          >
            <View className="h-16 w-16 items-center justify-center rounded-full bg-white/90">
              {/* Dark on the white disc in both modes. */}
              <PlayIcon size={26} color="#0d0d0f" />
            </View>
          </Pressable>
        </>
      ) : (
        <Thumb uri={exercise.thumbnailUrl} className="h-full w-full" radius={0} />
      )}
      {playing && exercise.demoVideoUrl ? (
        <Modal
          visible
          animationType="fade"
          presentationStyle="fullScreen"
          supportedOrientations={['portrait', 'landscape']}
          onRequestClose={() => setPlaying(false)}
        >
          <VideoPhase
            preview
            name={exercise.name}
            uri={exercise.demoVideoUrl}
            offline={exercise.demoVideoUrl.startsWith('file:')}
            durationSeconds={null}
            aspect={exercise.demoVideoAspect ?? null}
            captions={false}
            onExit={() => setPlaying(false)}
          />
        </Modal>
      ) : null}
    </View>
  );
}

/**
 * An exercise up close, from the rutina screen: the demo, what the rutina asks
 * of it (`lines`: rounds, reps, tempo, load…) and how to do it.
 */
export function ExerciseSheet({
  exercise,
  lines,
  notes,
  goals = [],
  onClose,
}: {
  exercise: PlayerExercise;
  lines: string[];
  notes?: string | null;
  /** Its goals in this block, if any. */
  goals?: LevelGoal[];
  onClose: () => void;
}) {
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <ExerciseView exercise={exercise} lines={lines} notes={notes} goals={goals} onClose={onClose} />
    </Modal>
  );
}

/** The sheet's content; `onBack` shows a back arrow instead of the close button. */
function ExerciseView({
  exercise,
  lines,
  notes,
  goals = [],
  onClose,
  onBack,
}: {
  exercise: PlayerExercise;
  lines: string[];
  notes?: string | null;
  /** Its goals in this block, if any. */
  goals?: LevelGoal[];
  onClose: () => void;
  onBack?: () => void;
}) {
  const colors = useColors();
  return (
    <View className="flex-1 bg-bg">
      <Demo exercise={exercise} />
      <Pressable
        onPress={onBack ?? onClose}
        hitSlop={10}
        className={`absolute top-4 h-9 w-9 items-center justify-center rounded-full bg-black/60 ${onBack ? 'left-4' : 'right-4'}`}
      >
        {onBack ? (
          <BackIcon size={20} color={colors.white} />
        ) : (
          <CloseIcon size={20} color={colors.white} />
        )}
      </Pressable>
      <ScrollView contentContainerClassName="gap-4 px-5 pb-12 pt-5">
        <Text className="font-extrabold text-[26px] leading-tight tracking-tight text-ink">
          {exercise.name}
        </Text>
        {lines.length ? (
          <View className="gap-1">
            {lines.map((l, i) => (
              <Text key={i} className="font-mono text-[13px] text-ink-2">
                {l}
              </Text>
            ))}
          </View>
        ) : null}
        <GoalMark goals={goals} whole />
        {notes ? <Text className="font-sans text-[14px] leading-6 text-ink">{notes}</Text> : null}
        {exercise.description ? <Markdown text={exercise.description} /> : null}
        {exercise.cues.length ? (
          <View className="gap-2">
            <Text className="font-mono-semibold text-[10px] uppercase tracking-widest text-ink-3">
              Indicaciones
            </Text>
            {exercise.cues.map((c, i) => (
              <View key={i} className="flex-row gap-2.5">
                {/* The bullet sits in a box as tall as one line of the text, so it centres on the first line. */}
                <View className="h-6 w-2 items-center justify-center">
                  <View className="h-1.5 w-1.5 rounded-full bg-accent" />
                </View>
                <Text className="flex-1 font-sans text-[14px] leading-6 text-ink-2">{c}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

/**
 * «Alternativas»: the rutina's exercise and what the member may do instead.
 * Picking one swaps it in for this rutina; the circle opens an exercise up close.
 */
export function AlternativesSheet({
  original,
  current,
  target,
  goals = [],
  onPick,
  onClose,
}: {
  original: PlayerExercise;
  current: PlayerExercise;
  /** What the rutina asks («10 reps»), shown under each option. */
  target: string;
  /** The original's goals in this block: an alternative doesn't count for them. */
  goals?: LevelGoal[];
  onPick: (exercise: PlayerExercise) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const { units } = useUnits();
  // An option up close, inside the same sheet (a second sheet over this one misbehaves on iOS).
  const [info, setInfo] = useState<PlayerExercise | null>(null);
  const row = (e: PlayerExercise) => {
    const on = e.id === current.id;
    return (
      <Pressable
        key={e.id}
        onPress={() => onPick(e)}
        className="flex-row items-center gap-3 border-b border-line-2 py-3"
      >
        <View>
          <Thumb uri={e.thumbnailUrl} className="h-14 w-14" radius={28} />
          {on ? (
            <View className="absolute inset-0 items-center justify-center rounded-full bg-black/55">
              <CheckIcon size={22} color={colors.white} />
            </View>
          ) : null}
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text
            numberOfLines={2}
            className={`font-semibold text-[15px] ${on ? 'text-ink' : 'text-ink-2'}`}
          >
            {e.name}
          </Text>
          {target ? <Text className="font-mono text-[11px] text-ink-3">{target}</Text> : null}
        </View>
        <Pressable
          onPress={() => setInfo(e)}
          hitSlop={8}
          accessibilityLabel={`Ver ${e.name}`}
          className="h-9 w-9 items-center justify-center rounded-full bg-surface-2"
        >
          <Text className="font-mono-semibold text-[14px] text-ink-2">i</Text>
        </Pressable>
      </Pressable>
    );
  };
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {info ? (
        <ExerciseView
          exercise={info}
          lines={target ? [target] : []}
          onClose={onClose}
          onBack={() => setInfo(null)}
        />
      ) : (
        <ScrollView className="flex-1 bg-bg" contentContainerClassName="gap-2 px-5 pb-12 pt-6">
          <View className="flex-row items-center pb-2">
            <Text className="flex-1 font-extrabold text-[22px] text-ink">Alternativas</Text>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              className="h-9 w-9 items-center justify-center rounded-full bg-surface-2"
            >
              <CloseIcon size={20} color={colors.ink} />
            </Pressable>
          </View>
          <Text className="font-sans text-[13px] leading-5 text-ink-3">
            Si no tienes el equipo o prefieres otra opción, cámbialo por una de estas. Se mantienen
            las series y repeticiones.
          </Text>
          {goals.some((g) => !g.met) ? (
            <View className="mt-1 flex-row items-center gap-2.5 rounded-2xl bg-surface-2 px-3.5 py-3">
              <TargetIcon size={20} color={colors.accent} />
              <Text className="flex-1 font-sans text-[13px] leading-5 text-ink-2">
                El objetivo ({listOf(goals.map((g) => goalTarget(g, units)))}) es con {original.name}: con una
                alternativa no cuenta.
              </Text>
            </View>
          ) : null}
          <Text className="pt-3 font-mono-semibold text-[10px] uppercase tracking-widest text-accent">
            De la rutina
          </Text>
          {row(original)}
          <Text className="pt-4 font-mono-semibold text-[10px] uppercase tracking-widest text-accent">
            Alternativas
          </Text>
          {(original.alternatives ?? []).map(row)}
        </ScrollView>
      )}
    </Modal>
  );
}
