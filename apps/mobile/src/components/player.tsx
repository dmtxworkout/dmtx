import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SetResultInput } from '@dmtx/schemas';
import { PhotoShare, type PhotoContext } from './photo-share';
import { LevelUnlockedScreen } from './level-unlocked';
import { GoalsReachedScreen } from './goals-reached';
import { entriesOfParts, resultsOfParts, useResultsEditor, type ResultsPart } from './results-editor';
import type { MarkValues } from './marks-sheet';
import { saveLabel, type SaveState } from '../lib/session-save';
import { useUnits } from '../lib/units-context';

// The end of a session (the steps themselves play in step-player.tsx and the clock players).

/**
 * Post-workout summary: the numbers of the session, then its results as a list
 * to correct (`useResultsEditor`: one row per pass or per exercise, an AMRAP's
 * total and weights; tap to set a mark, tick rows to set one part on all of
 * them), one section per part when the rutina has several. The session is
 * being saved as it shows (`save`); a correction goes through `onParts`, and
 * the button leaves once everything is saved, or retries.
 */
export function SummaryScreen({
  title = 'Rutina completada',
  name,
  stats,
  parts,
  onParts,
  photo,
  save,
  onRetry,
  onDone,
  next = null,
}: {
  /** «AMRAP completado», «EMOM completado»… */
  title?: string;
  name: string;
  stats: { k: string; v: string }[];
  /** The marks as they stand, by part (the prescription where nothing else was entered). */
  parts: ResultsPart[];
  /** The marks after a correction on the list, by part. */
  onParts: (next: SetResultInput[][]) => void;
  /** «Tomar foto»: the session on a picture, to keep or share. */
  photo?: PhotoContext;
  save: SaveState;
  onRetry: () => void;
  onDone: () => void;
  /** The next block of the rutina, when there is one left to do: the main button; «Listo» stays beside it. */
  next?: { label: string; onPress: () => void } | null;
}) {
  const insets = useSafeAreaInsets();
  const { units } = useUnits();
  const [taking, setTaking] = useState(false);
  // «Listo» (or the next block) after a session that opened a skill level shows it first; one that reached goals of the rutina, those.
  const [celebrating, setCelebrating] = useState<{ kind: 'level' | 'goals'; then: () => void } | null>(null);
  // The list reads the results as stored; a correction becomes the new results at once.
  const entries = entriesOfParts(parts, units);
  const [values, setValues] = useState<Record<string, MarkValues>>({});
  const editor = useResultsEditor({
    entries,
    values,
    stored: true,
    onChange: (next) => {
      setValues({});
      onParts(resultsOfParts(parts, entries, next, units));
    },
  });
  if (celebrating?.kind === 'level' && save.unlocked) return <LevelUnlockedScreen unlocked={save.unlocked} onDone={celebrating.then} />;
  if (celebrating?.kind === 'goals' && save.goalsReached.length) return <GoalsReachedScreen goals={save.goalsReached} onDone={celebrating.then} />;
  // A level opened says its goal was met; otherwise the goals reached for the first time; then on.
  const finish = (then: () => void) => (save.unlocked ? setCelebrating({ kind: 'level', then }) : save.goalsReached.length ? setCelebrating({ kind: 'goals', then }) : then());
  const done = () => finish(onDone);
  return (
    <View className="flex-1 bg-bg">
      <ScrollView contentContainerClassName="px-5 pb-6" style={{ paddingTop: insets.top + 24 }} showsVerticalScrollIndicator={false}>
        <Text className="font-mono-semibold text-[11px] uppercase tracking-[0.18em] text-accent">{title}</Text>
        <Text className="mt-2 font-extrabold text-[30px] leading-tight tracking-tight text-ink">{name}</Text>

        <View className="mt-5 flex-row flex-wrap gap-2.5">
          {stats.map((s) => (
            <View key={s.k} className="min-w-[30%] flex-1 gap-1 rounded-xl bg-surface p-3.5">
              <Text className="font-mono-medium text-[9px] uppercase tracking-widest text-ink-3">{s.k}</Text>
              <Text className="font-extrabold text-[24px] leading-none text-ink">{s.v}</Text>
            </View>
          ))}
        </View>

        {editor.list ? (
          <View className="pt-7">{editor.list}</View>
        ) : (
          <Text className="py-8 text-center font-sans text-[14px] text-ink-3">Esta sesión no lleva marcas.</Text>
        )}
        {save.error ? <Text className="pt-3 text-center font-medium text-[13px] text-accent">{save.error}</Text> : null}
      </ScrollView>

      <View className="gap-2.5 px-5 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
        {editor.bar ?? (
          <>
            {next && !save.error ? (
              // «Tomar foto» and the next block side by side; leaving is a line under them.
              <>
                <View className="flex-row gap-2.5">
                  {photo ? (
                    <Pressable onPress={() => setTaking(true)} className="h-12 flex-1 items-center justify-center rounded-xl bg-surface-2 active:opacity-80">
                      <Text className="font-bold text-[15px] text-ink">Tomar foto</Text>
                    </Pressable>
                  ) : null}
                  <Pressable onPress={() => finish(next.onPress)} disabled={save.saving} className={`h-12 flex-1 items-center justify-center rounded-xl bg-accent ${save.saving ? 'opacity-60' : 'active:opacity-80'}`}>
                    <Text numberOfLines={1} className="font-bold text-[15px] text-white">
                      {next.label}
                    </Text>
                  </Pressable>
                </View>
                <Pressable onPress={done} disabled={save.saving} hitSlop={8} className={`h-10 items-center justify-center ${save.saving ? 'opacity-60' : 'active:opacity-70'}`}>
                  <Text className="font-semibold text-[15px] text-ink-2">{save.saving ? saveLabel(save) : 'Salir'}</Text>
                </Pressable>
              </>
            ) : (
              <>
                {photo ? (
                  <Pressable onPress={() => setTaking(true)} className="h-12 items-center justify-center rounded-xl bg-surface-2 active:opacity-80">
                    <Text className="font-bold text-[15px] text-ink">Tomar foto</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={save.error ? onRetry : done}
                  disabled={save.saving}
                  className={`h-12 items-center justify-center rounded-xl bg-accent ${save.saving ? 'opacity-60' : 'active:opacity-80'}`}
                >
                  <Text className="font-bold text-[15px] text-white">{saveLabel(save)}</Text>
                </Pressable>
              </>
            )}
          </>
        )}
      </View>
      {editor.overlays}
      {taking && photo ? <PhotoShare context={photo} onClose={() => setTaking(false)} /> : null}
    </View>
  );
}
