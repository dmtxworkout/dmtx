import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateWorkoutLogInput } from '@dmtx/schemas';
import { Sheet } from '../../../components/sheet';
import { ConfirmDialog } from '../../../components/confirm';
import { Card, CardRow } from '../../../components/card';
import { longDay } from '../../../components/month-calendar';
import { WheelPicker } from '../../../components/wheel-picker';
import type { MarkValues } from '../../../components/marks-sheet';
import { entriesOfParts, partsCompleted, partsOfSession, partsOfWorkout, resultsOfParts, sessionLines, useResultsEditor, type ResultsPart } from '../../../components/results-editor';
import { amrapTotal, splitTotal } from '../../../components/amrap-score';
import { blockDone, blockFields, blockOf, blockTitle, headingOf, mainBlocks, nextBlock, playView } from '../../../lib/blocks';
import { EditHeader, ScreenHeader } from '../../../components/settings';
import { Button, Loading } from '../../../components/ui';
import { BackIcon, ChevronRightIcon, TrashIcon } from '../../../components/icons';
import { api } from '../../../lib/api';
import { saveLog } from '../../../lib/pending-logs';
import { useDownload } from '../../../lib/downloads';
import { addDays, relativeDay, today } from '../../../lib/program';
import { mmss } from '../../../lib/format';
import type { Units } from '../../../lib/units';
import { useUnits } from '../../../lib/units-context';
import { es } from '../../../i18n';
import { useColors } from '../../../theme';
import type { PlayView, SessionLog, WorkoutDetail } from '../../../lib/types';

const MINUTES = Array.from({ length: 36 }, (_, i) => (i + 1) * 5);
const round5 = (m: number) => Math.round(m / 5) * 5;
/** Minutes since midnight as «5:33 p. m.». */
const hhmm = (m: number) => {
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`;
};
const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: i, label: new Date(2000, i, 1).toLocaleDateString('es', { month: 'long' }) }));
const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
const clampDate = (d: Date, min: Date, max: Date) => (d < min ? min : d > max ? max : d);
const HOURS12 = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: String(i + 1) }));
const MINUTES60 = Array.from({ length: 60 }, (_, i) => ({ value: i, label: String(i).padStart(2, '0') }));
const startOf = (s: SessionLog) => (s.startedAt ? new Date(s.startedAt) : s.completedAt ? new Date(s.completedAt) : null);

/** A session without marks, in a line: its rounds, or how long it took. */
function sessionScore(s: SessionLog, _units: Units): string {
  if (s.roundsCompleted != null) return `${s.roundsCompleted} ${s.roundsCompleted === 1 ? 'ronda' : 'rondas'}`;
  return s.durationSeconds ? mmss(s.durationSeconds) : 'Sin marcas';
}

/**
 * Which rutina the sessions are of, under the screen's title: its name (a skill
 * level's already says the skill and the level) and, on a program's day, the day.
 */
function RutinaName({ workout, blockName }: { workout: WorkoutDetail; blockName: string | null }) {
  const p = workout.partOf;
  // A skill level's rutina is named «Skill · Nivel»: shown as the skill and the level.
  const rows: [string, string][] =
    p?.kind === 'skill'
      ? [
          ['Skill', p.name],
          ['Nivel', p.label ?? workout.name],
        ]
      : p?.kind === 'program'
        ? [['Programa', p.name], ...(p.label ? [['Día', p.label] as [string, string]] : []), ['Rutina', workout.name]]
        : [['Rutina', workout.name]];
  // A session is of one block of the rutina: which.
  if (blockName) rows.push(['Bloque', blockName]);
  return (
    <Card>
      {rows.map(([label, value], i) => (
        <CardRow key={label} label={label} value={value} first={i === 0} />
      ))}
    </Card>
  );
}

/**
 * The header's title as the page scrolls: the screen's own («Nueva sesión»)
 * while the rutina's card is in view, the rutina's name once the
 * card has scrolled under the header (as a program's or a skill's page does),
 * with a line under the header. Put `onScroll` on the `Animated.ScrollView`
 * and `onNameLayout` on the card's wrapper, the first thing in the content.
 */
function useScrollTitle(screen: string, name: string) {
  const scrollY = useSharedValue(0);
  // The card's bottom edge, in content coordinates (far down until measured).
  const nameBottom = useSharedValue(10_000);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  // `layout.y` is within the wrapper's parent, which sits at the content's top padding (8).
  const onNameLayout = (e: LayoutChangeEvent) => {
    nameBottom.value = 8 + e.nativeEvent.layout.y + e.nativeEvent.layout.height;
  };
  // One after the other, so the two titles are never both readable: the screen's goes first, then the name comes.
  const fadeOut = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [nameBottom.value - 64, nameBottom.value - 36], [1, 0], Extrapolation.CLAMP),
  }));
  const fadeIn = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [nameBottom.value - 28, nameBottom.value], [0, 1], Extrapolation.CLAMP),
  }));
  const center = (
    <View className="min-h-[40px] flex-1 justify-center">
      <Animated.Text style={fadeOut} numberOfLines={1} className="font-heading text-[22px] tracking-tight text-ink">
        {screen}
      </Animated.Text>
      <Animated.View pointerEvents="none" style={fadeIn} className="absolute inset-0 justify-center">
        <Text numberOfLines={1} className="font-subheading text-[18px] tracking-tight text-ink">
          {name}
        </Text>
      </Animated.View>
    </View>
  );
  const line = <Animated.View style={fadeIn} className="h-px bg-line-2" />;
  return { onScroll, onNameLayout, center, line };
}

/**
 * «Nueva sesión» (marking a rutina as done), from the check on it: the member did it on
 * their own (or away from the app) and logs it — the day, when it started, how
 * long, the results and a note — without playing it. On a rutina with sessions
 * already, the screen opens on the list of them: any one can be looked at,
 * corrected (its marks too) or removed, and «Registrar sesión» adds one.
 * Sessions count like any other: the program's day, the history, the skills
 * (a skill level's goals are read from the results, which is why they are
 * always on the form). `day`: the program day it was opened from; `skill`: the
 * skill whose level it is.
 */
export default function Sesiones() {
  // `block`: the block of the rutina a new session is of; `new=1` opens on its form (from the block's «Registrar»), not the list.
  const { workoutId, day, skill, session, block, variant, new: startNew } = useLocalSearchParams<{ workoutId: string; day?: string; skill?: string; session?: string; block?: string; variant?: string; new?: string }>();
  const q = useQuery({ queryKey: ['workout', workoutId, variant ?? null, day ?? skill ?? null], queryFn: () => api.workout(workoutId, variant, day, skill) });
  // Saved for offline use: from the copy kept with the download when the API cannot be reached.
  const download = useDownload(workoutId);
  const workout = q.data ?? (download?.status === 'done' ? download.workout : undefined);
  if (!workout) {
    return q.isError ? (
      <View className="flex-1 bg-bg">
        <ScreenHeader title="Nueva sesión" />
        <Text className="px-5 pt-6 font-sans text-[14px] text-accent">{es.common.error}</Text>
      </View>
    ) : (
      <Loading />
    );
  }
  return (
    <SessionsScreen
      key={workout.id}
      workout={workout}
      programDayId={day ?? null}
      openSession={session ?? null}
      openBlock={block ?? null}
      startNew={startNew === '1'}
    />
  );
}

function SessionsScreen({
  workout,
  programDayId,
  openSession,
  openBlock,
  startNew = false,
}: {
  workout: WorkoutDetail;
  programDayId: string | null;
  openSession: string | null;
  openBlock: string | null;
  /** Open on the form for `openBlock` even when there are sessions to list. */
  startNew?: boolean;
}) {
  const qc = useQueryClient();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { units } = useUnits();
  const hasSessions = !!workout.lastLog;
  // The blocks of the rutina: a session is of one of them.
  const several = workout.blocks.length > 1;
  const [newBlock, setNewBlock] = useState<string | null>(() => (blockOf(workout, openBlock) ?? nextBlock(workout, programDayId))?.id ?? null);
  const [pickBlock, setPickBlock] = useState(false);
  // What «Registrar sesión» offers: every block (the main ones first).
  const choices = [...mainBlocks(workout), ...workout.blocks.filter((b) => b.section !== 'main')].map((b) => ({
    id: b.id,
    name: blockTitle(b),
    done: blockDone(workout, b, programDayId),
  }));
  // The block a session is of, as the players see it (one whose block is gone from the rutina: the first block).
  const scoped = (s: SessionLog | null): PlayView => {
    const b = blockOf(workout, s ? s.workoutBlockId : newBlock) ?? workout.blocks[0];
    return b ? playView(workout, b) : { id: workout.id, name: workout.name, partOf: workout.partOf ?? null, block: null, revisionId: workout.revisionId ?? null, format: workout.format, formatConfig: null, hasVideo: false, isGuided: false, video: null, estimatedDurationSeconds: workout.estimatedDurationSeconds, blocks: [], goals: [], lastLog: workout.lastLog };
  };
  const sessions = useQuery({
    queryKey: ['workout-logs', workout.id],
    queryFn: () => api.workoutLogs(workout.id),
    // The rutina may not know yet of the one it was opened on (just left half-way).
    enabled: hasSessions || !!openSession,
  });
  // Opened from a block (its «Ver historial» or «Registrar sesión»): everything here is that block's.
  const onlyBlock = openBlock ? (blockOf(workout, openBlock) ?? null) : null;
  const list = useMemo(() => {
    const all = sessions.data?.data ?? [];
    return onlyBlock ? all.filter((x) => x.workoutBlockId === onlyBlock.id) : all;
  }, [sessions.data, onlyBlock]);
  // The list of sessions, or the form (for one of them, or a new one).
  const [view, setView] = useState<'list' | { session: SessionLog | null }>((hasSessions || openSession) && !startNew ? 'list' : { session: null });
  // Opened on one session (`?session=`): its form once the list has it.
  const opened = useRef(false);
  useEffect(() => {
    const s = openSession && !opened.current ? list.find((x) => x.id === openSession) : undefined;
    if (!s) return;
    opened.current = true;
    setView({ session: s });
  }, [openSession, list]);

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/(app)/(tabs)/inicio'));
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['workout-logs', workout.id] });
    void qc.invalidateQueries({ queryKey: ['my-programs'] });
    void qc.invalidateQueries({ queryKey: ['home'] });
    void qc.invalidateQueries({ queryKey: ['logs'] });
    void qc.invalidateQueries({ queryKey: ['program'] });
    void qc.invalidateQueries({ queryKey: ['skill'] });
    void qc.invalidateQueries({ queryKey: ['workout', workout.id] });
  };
  // The rutina's check reads `lastLog`: set at once (offline the session waits on the phone, and the refetch cannot say so).
  const markDone = (on: boolean) =>
    qc.setQueryData<WorkoutDetail>(['workout', workout.id], (old) =>
      old
        ? {
            ...old,
            lastLog: on
              ? (old.lastLog ?? {
                  id: 'pending',
                  roundsCompleted: null,
                  totalVolume: null,
                  durationSeconds: null,
                  startedAt: null,
                  completedAt: null,
                  notes: null,
                })
              : null,
          }
        : old,
    );

  if (view === 'list' && openSession && sessions.isFetching && !list.some((s) => s.id === openSession)) return <Loading />;
  if (view === 'list') {
    return (
      <View className="flex-1 bg-bg">
        <ScreenHeader title="Tus sesiones" />
        <Animated.ScrollView
          scrollEventThrottle={16}
          contentContainerClassName="px-5 pb-6 pt-2"
          showsVerticalScrollIndicator={false}
        >
          <View className="pb-1" />
          {sessions.isPending ? (
            <Text className="py-10 text-center font-sans text-[14px] text-ink-3">Cargando…</Text>
          ) : sessions.isError ? (
            <Text className="py-10 text-center font-sans text-[14px] text-accent">{es.common.error}</Text>
          ) : list.length === 0 ? (
            <Text className="py-10 text-center font-sans text-[14px] text-ink-3">Sin sesiones todavía.</Text>
          ) : (
            // The sessions as a plain list: the day (and the block, when the list is of the whole rutina), the time it started.
            <View className="border-t border-line-2">
              {list.map((s) => {
                const at = startOf(s);
                const name = several && !onlyBlock ? (s.blockName ?? (s.workoutBlockId ? blockTitle(blockOf(workout, s.workoutBlockId) ?? workout.blocks[0]!) : null)) : null;
                return (
                  <Pressable key={s.id} onPress={() => setView({ session: s })} accessibilityRole="button" className="gap-0.5 border-b border-line-2 py-3.5 active:opacity-70">
                    <View className="flex-row items-center gap-3">
                      <Text numberOfLines={1} className="min-w-0 flex-1 font-semibold text-[16px] text-ink">
                        {at ? longDay(at) : 'Sin fecha'}
                      </Text>
                      <Text className="font-mono text-[13px] text-ink-3">{at ? hhmm(at.getHours() * 60 + at.getMinutes()) : ''}</Text>
                      <ChevronRightIcon size={16} color={colors.ink4} />
                    </View>
                    {name || !s.completedAt ? (
                      <Text numberOfLines={1} className="font-sans text-[13px] text-ink-3">
                        {[name, s.completedAt ? null : 'Incompleta'].filter(Boolean).join(' · ')}
                      </Text>
                    ) : null}
                    {/* Its marks, as the results list reads them: the exercise (and its pass) on the left, the mark on the right */}
                    {s.results.length ? (
                      <View className="pt-1.5">
                        {sessionLines(scoped(s), s.results, units).map((l, i) => (
                          <View key={i} className="flex-row items-baseline gap-3 py-[3px]">
                            <Text numberOfLines={1} className="min-w-0 flex-1 font-sans text-[13px] text-ink-2">
                              {l.name}
                              {l.pass ? <Text className="text-ink-4"> · {l.pass}</Text> : null}
                            </Text>
                            <Text className="font-mono-semibold text-[13px] text-ink">{l.mark}</Text>
                          </View>
                        ))}
                      </View>
                    ) : (
                      <Text className="font-sans text-[13px] leading-5 text-ink-3">{sessionScore(s, units)}</Text>
                    )}
                  </Pressable>
                );
              })}
            </View>
          )}
        </Animated.ScrollView>
        <View className="px-5 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
          {/* With several blocks, «Registrar sesión» asks which one first. */}
          <Button
            label="Registrar sesión"
            variant="primary"
            onPress={() => {
              if (onlyBlock) {
                setNewBlock(onlyBlock.id);
                setView({ session: null });
              } else if (several) setPickBlock(true);
              else setView({ session: null });
            }}
          />
        </View>
        {pickBlock ? (
          <Sheet title="¿Qué bloque?" onClose={() => setPickBlock(false)}>
            <View className="pb-2">
              {choices.map((ch, i) => (
                <Pressable
                  key={ch.id}
                  onPress={() => {
                    setPickBlock(false);
                    setNewBlock(ch.id);
                    setView({ session: null });
                  }}
                  accessibilityRole="button"
                  className={`flex-row items-center gap-3 py-3.5 ${i ? 'border-t border-line-2' : ''}`}
                >
                  <Text className="min-w-0 flex-1 font-semibold text-[16px] text-ink">{ch.name}</Text>
                  {ch.done ? <Text className="font-mono text-[11px] uppercase tracking-wider text-ink-3">Hecho</Text> : null}
                </Pressable>
              ))}
            </View>
          </Sheet>
        ) : null}
      </View>
    );
  }
  return (
    <SessionForm
      key={view.session?.id ?? `new-${newBlock ?? ''}`}
      rutina={workout}
      workout={scoped(view.session)}
      programDayId={programDayId}
      session={view.session}
      // Back goes where the form was opened from: the rutina when it opened straight on the form, else the list.
      onBack={startNew && view.session === null ? leave : hasSessions ? () => setView('list') : leave}
      onSaved={() => {
        markDone(true);
        refresh();
        // A new session joins the list; a corrected one stays open (the header's back leaves).
        if (!view.session) setView('list');
      }}
      onDeleted={() => {
        const remaining = Math.max(0, list.length - 1);
        if (remaining > 0) {
          refresh();
          setView('list');
        } else {
          markDone(false);
          refresh();
          leave();
        }
      }}
    />
  );
}

/**
 * The form for one session: new, or one on record (then it can be corrected or
 * removed). The rutina, when and how long, and the notes as cards; then every
 * pass of the rutina as one row («Peso muerto · Ronda 1 — 5 reps @60 kg»), as
 * the player asks for them (`useResultsEditor`: tap a row to set its mark, tick
 * rows to set one part on all of them). The marks open on the prescription (or
 * as stored); what the list shows is what is saved. «Cancelar» and «Guardar»
 * are the header's, only once something changes («Cancelar» puts it back as it
 * was). «Marcar como completada» logs a new session just as prescribed, and
 * gives an end to one left half-way, which correcting it does not.
 */
function SessionForm({
  rutina,
  workout,
  programDayId,
  session,
  onBack,
  onSaved,
  onDeleted,
}: {
  rutina: WorkoutDetail;
  /** The block the session is of, as the players see it. */
  workout: PlayView;
  programDayId: string | null;
  session: SessionLog | null;
  onBack: () => void;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { units } = useUnits();
  const start = session ? startOf(session) : null;
  const [date, setDate] = useState(() => (start ? new Date(start.getFullYear(), start.getMonth(), start.getDate()) : today()));
  const [minutes, setMinutes] = useState(() => {
    const seconds = session?.durationSeconds ?? workout.estimatedDurationSeconds ?? 1800;
    return seconds > 0 ? Math.min(180, Math.max(5, round5(seconds / 60))) : 30;
  });
  // When it started, as minutes from midnight: the session's, else now.
  const [startMin, setStartMin] = useState(() => {
    const n = start ?? new Date();
    return n.getHours() * 60 + n.getMinutes();
  });
  const [notes, setNotes] = useState(session?.notes ?? '');
  // A picker's drawer.
  const [sub, setSub] = useState<'date' | 'time' | 'minutes' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // The results, part by part (one section each when the block has several; an AMRAP's is its total of reps
  // and the weights used): the session's marks when it has them, else the block's exercises as prescribed.
  const stored = !!session?.results.length;
  // `filled`: with the passes that were missing («Agregar lo que falta»).
  const [filled, setFilled] = useState<ResultsPart[] | null>(null);
  const parts = filled ?? (stored ? partsOfSession(workout, session!.results, units) : partsOfWorkout(workout, units));
  // The block as it was when the session was done, when it changed since: the member sees what they did.
  const changed = session?.blockRevision?.changed ? session.blockRevision : null;
  const changedLines = (changed?.sourceText ?? '').split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'));
  const entries = entriesOfParts(parts, units);
  const [values, setValues] = useState<Record<string, MarkValues>>({});
  const editor = useResultsEditor({ entries, values, onChange: setValues, stored });
  // What the form holds, to know whether anything changed since it opened (or was last saved).
  const form = { date, minutes, startMin, notes, values, filled };
  const [baseline, setBaseline] = useState(form);
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline);
  // On record without an end: left half-way, and so it stays until marked as completed.
  const [incomplete, setIncomplete] = useState(!!session && !session.completedAt);
  const toComplete = !session || incomplete;
  // What it would look like with the rest of the block, from the marks as they stand.
  const rest = incomplete && stored && !filled && !changed ? partsCompleted(workout, resultsOfParts(parts, entries, values, units).flat(), units) : null;
  const fill = () => {
    setFilled(rest);
    setValues({});
  };
  const [confirmLeave, setConfirmLeave] = useState(false);
  // Leaving the screen with changes (the back gesture, a link) asks first: the navigation is
  // held and dispatched only on «Descartar y salir».
  const navigation = useNavigation();
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  });
  const held = useRef<Parameters<typeof navigation.dispatch>[0] | null>(null);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (!dirtyRef.current) return;
        e.preventDefault();
        held.current = e.data.action;
        setConfirmLeave(true);
      }),
    [navigation],
  );
  const leaveAnyway = () => {
    dirtyRef.current = false;
    const action = held.current;
    held.current = null;
    if (action) navigation.dispatch(action);
  };

  const save = useMutation({
    // `form`: what is being saved, which is the form's new baseline once it is. `complete`: whether the session has
    // an end (one left half-way keeps being so when only corrected).
    mutationFn: async ({ form: { date, minutes, startMin, notes, values }, complete }: { form: typeof baseline; complete: boolean }) => {
      // The day and the start time as given; it ended `minutes` later.
      const from = new Date(date.getFullYear(), date.getMonth(), date.getDate(), Math.floor(startMin / 60), startMin % 60);
      const end = new Date(from.getTime() + minutes * 60_000);
      const when = {
        startedAt: from.toISOString(),
        completedAt: end.toISOString(),
        durationSeconds: minutes * 60,
        notes: notes.trim() || null,
      };
      // The marks go as the list shows them (the prescription where nothing was changed); an AMRAP's, from its total.
      const lists = resultsOfParts(parts, entries, values, units);
      let pos = 0;
      const marks = lists.flatMap((list) => list.map((x) => ({ ...x, position: pos++ })));
      const rounds = parts.map((p, i) => (p.amrap ? splitTotal(p.amrap, amrapTotal(p.amrap, lists[i]!)).rounds : null)).find((r) => r != null) ?? null;
      if (session) {
        const { completedAt, ...rest } = when;
        // Left half-way without marks, and none entered now: the prescription on the list is not what was done.
        const unmarked = !complete && !stored && !Object.keys(values).length;
        return api.updateLog(session.id, { ...rest, ...(complete ? { completedAt } : {}), ...(unmarked ? {} : { results: marks }) });
      }
      const payload: CreateWorkoutLogInput = {
        workoutId: workout.id,
        programDayId,
        workoutName: workout.name,
        ...blockFields(workout),
        format: workout.format,
        mode: null,
        ...when,
        roundsCompleted: rounds,
        results: marks,
      };
      return saveLog(payload);
    },
    onSuccess: (_, sent) => {
      setBaseline(sent.form);
      if (sent.complete) setIncomplete(false);
      onSaved();
    },
  });
  const submit = (complete: boolean) => save.mutate({ form, complete });
  // Back to the session as it was when it opened (or was last saved).
  const undo = () => {
    setDate(baseline.date);
    setMinutes(baseline.minutes);
    setStartMin(baseline.startMin);
    setNotes(baseline.notes);
    setValues(baseline.values);
    setFilled(baseline.filled);
    save.reset();
  };
  const remove = useMutation({
    mutationFn: () => api.deleteLog(session!.id),
    onSuccess: onDeleted,
  });
  const formTitle = useScrollTitle(!session ? 'Nueva sesión' : incomplete ? 'Sesión incompleta' : 'Sesión completada', headingOf(workout).title);

  return (
    <View className="flex-1 bg-bg">
      {dirty ? (
        <EditHeader
          title={session ? undefined : 'Nueva sesión'}
          onCancel={undo}
          onSave={() => submit(!incomplete)}
          saving={save.isPending}
        />
      ) : (
        <ScreenHeader
          center={formTitle.center}
          start={
            <Pressable
              onPress={onBack}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Volver"
              className="h-10 w-10 items-center justify-center rounded-full bg-surface-2"
            >
              <BackIcon size={22} color={colors.ink} />
            </Pressable>
          }
          end={
            session ? (
              <Pressable
                onPress={() => setConfirmDelete(true)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Quitar esta sesión"
                className="h-10 w-10 items-center justify-center rounded-full bg-surface-2"
              >
                <TrashIcon size={20} color={colors.accent} />
              </Pressable>
            ) : null
          }
        />
      )}
      {formTitle.line}
      {/* Under the header, where «Guardar» is, so it is seen wherever the page is scrolled to. */}
      {save.isError || remove.isError ? <Text className="px-5 py-2 font-sans text-[13px] text-accent">{es.common.error}</Text> : null}
      <Animated.ScrollView
        onScroll={formTitle.onScroll}
        scrollEventThrottle={16}
        contentContainerClassName="px-5 pt-2"
        // Without the button below, room for the selection bar (56, and 12 under it): at the end of the page it covers nothing.
        contentContainerStyle={{ paddingBottom: toComplete ? 24 : insets.bottom + 12 + 56 + 16 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-4">
          <View onLayout={formTitle.onNameLayout}>
            <RutinaName workout={rutina} blockName={rutina.blocks.length > 1 && workout.block ? blockTitle(workout.block) : null} />
          </View>
          {changed ? (
            <Card>
              <View className="gap-2 px-4 py-3.5">
                <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-accent">Este bloque cambió desde que lo hiciste</Text>
                <Text className="font-sans text-[13px] leading-5 text-ink-3">Así era cuando lo hiciste (v{changed.number}):</Text>
                {changedLines.map((l, i) => (
                  <Text key={i} className="font-mono text-[12px] leading-5 text-ink">
                    {l}
                  </Text>
                ))}
              </View>
            </Card>
          ) : null}
          {/* The session's when, a card of its own: each row opens its picker. */}
          <Card>
            <CardRow label="Fecha" value={relativeDay(date)} onPress={() => setSub('date')} first />
            <CardRow label="Inicio" value={hhmm(startMin)} onPress={() => setSub('time')} />
            <CardRow label="Duración" value={`${minutes} min`} onPress={() => setSub('minutes')} />
          </Card>
          {/* The notes, above the marks so they are not missed under a long list. */}
          <Card>
            <View className="px-4 py-3.5">
              <Text className="font-mono-semibold text-[10px] uppercase tracking-wider text-ink-3">Notas · opcional</Text>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="¿Cómo te fue?"
                placeholderTextColor={colors.ink3}
                selectionColor={colors.accent}
                multiline
                className="min-h-[44px] pt-1 font-sans text-[15px] text-ink"
              />
            </View>
          </Card>
        </View>
        {editor.list ? <View className="pt-7">{editor.list}</View> : null}
        {rest ? <Button label="Agregar lo que falta" variant="surface" className="mt-4" onPress={fill} /> : null}
      </Animated.ScrollView>

      {/* Not completed yet (a new session, or one left half-way): always at hand, under the page. The selection bar takes its place. */}
      {toComplete ? (
        <View
          pointerEvents={editor.bar ? 'none' : 'auto'}
          className="border-t border-line-2 bg-bg px-5 pt-3"
          style={{ paddingBottom: insets.bottom + 12 }}
        >
          <View className={`gap-2 ${editor.bar ? 'opacity-0' : ''}`}>
            {incomplete ? <Text className="text-center font-sans text-[13px] leading-5 text-ink-3">La dejaste a medias: aún no cuenta como hecha.</Text> : null}
            <Button label="Marcar como completada" variant="primary" loading={save.isPending} onPress={() => submit(true)} />
          </View>
        </View>
      ) : null}

      {/* With passes ticked, what to set on them: floating over the end of the page (or over the button's place). */}
      {editor.bar ? (
        <View pointerEvents="box-none" className="absolute inset-x-5" style={{ bottom: insets.bottom + 12 }}>
          {editor.bar}
        </View>
      ) : null}

      {editor.overlays}
      <ConfirmDialog
        visible={confirmLeave}
        title="Cambios sin guardar"
        message="Si sales ahora, se pierden."
        stacked
        onClose={() => setConfirmLeave(false)}
        actions={[
          { label: 'Descartar y salir', style: 'cancel', onPress: leaveAnyway },
          { label: 'Seguir editando', style: 'primary', onPress: () => (held.current = null) },
        ]}
      />
      {sub === 'date' ? (
        <Sheet onClose={() => setSub(null)} onDone={() => setSub(null)}>
          {/* As iOS's date wheels: the day and the month wrap around, the year lists those within the last year. */}
          {(() => {
            const max = today();
            const min = addDays(max, -365);
            const y = date.getFullYear();
            const m = date.getMonth();
            const years = Array.from({ length: max.getFullYear() - min.getFullYear() + 1 }, (_, i) => min.getFullYear() + i);
            const set = (ny: number, nm: number, nd: number) =>
              setDate(clampDate(new Date(ny, nm, Math.min(nd, daysIn(ny, nm))), min, max));
            return (
              <View className="flex-row gap-2">
                <WheelPicker
                  className="flex-1"
                  loop
                  options={Array.from({ length: daysIn(y, m) }, (_, i) => ({ value: i + 1, label: String(i + 1) }))}
                  value={date.getDate()}
                  onChange={(d) => set(y, m, d)}
                />
                <WheelPicker className="flex-[1.7]" loop options={MONTHS} value={m} onChange={(nm) => set(y, nm, date.getDate())} />
                <WheelPicker
                  className="flex-1"
                  options={years.map((v) => ({ value: v, label: String(v) }))}
                  value={y}
                  onChange={(ny) => set(ny, m, date.getDate())}
                />
              </View>
            );
          })()}
        </Sheet>
      ) : null}
      {sub === 'time' ? (
        <Sheet onClose={() => setSub(null)} onDone={() => setSub(null)}>
          {/* As the iPhone's alarm: the hour (1–12) and the minute wrap around, then a. m. / p. m. */}
          {(() => {
            const h24 = Math.floor(startMin / 60);
            const pm = h24 >= 12;
            const h12 = h24 % 12 || 12;
            const mm = startMin % 60;
            const set = (h: number, m: number, isPm: boolean) => setStartMin(((h % 12) + (isPm ? 12 : 0)) * 60 + m);
            return (
              <View className="flex-row gap-2">
                <WheelPicker className="flex-1" loop options={HOURS12} value={h12} onChange={(h) => set(h, mm, pm)} />
                <WheelPicker className="flex-1" loop options={MINUTES60} value={mm} onChange={(m) => set(h12, m, pm)} />
                <WheelPicker
                  className="flex-1"
                  options={[
                    { value: 'am', label: 'a. m.' },
                    { value: 'pm', label: 'p. m.' },
                  ]}
                  value={pm ? 'pm' : 'am'}
                  onChange={(v) => set(h12, mm, v === 'pm')}
                />
              </View>
            );
          })()}
        </Sheet>
      ) : null}
      {sub === 'minutes' ? (
        <Sheet onClose={() => setSub(null)} onDone={() => setSub(null)}>
          <WheelPicker options={MINUTES.map((m) => ({ value: m, label: `${m} min` }))} value={minutes} onChange={setMinutes} />
        </Sheet>
      ) : null}
      <ConfirmDialog
        visible={confirmDelete}
        title="¿Quitar esta sesión?"
        message="Dejará de contar en tu calendario y tu historial, con sus marcas."
        onClose={() => setConfirmDelete(false)}
        actions={[
          { label: 'No', style: 'cancel' },
          { label: 'Sí, quitar', style: 'destructive', onPress: () => remove.mutate() },
        ]}
      />
    </View>
  );
}
