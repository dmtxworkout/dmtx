import { useState, type ReactNode, type Ref } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BottomSheet, type BottomSheetHandle } from './bottom-sheet';
import { WheelPicker, type WheelOption } from './wheel-picker';
import { ArrowRightIcon, BackspaceIcon, KeyboardIcon, WheelIcon } from './icons';
import { setPlayerSetting, usePlayerSettings } from '../lib/player-settings';
import { useUnits } from '../lib/units-context';
import { fmtNum } from '../lib/units';
import { mmss } from '../lib/format';
import { useColors } from '../theme';
import type { ExerciseStep } from '../lib/session';

/** What the member did on an exercise, as entered (the weight in the display unit). */
export interface MarkValues {
  reps: number;
  weight: number;
  meters: number;
  /** A timed exercise: how long it was held / run. */
  seconds: number;
}

/** What an exercise asks for: its measure, whether per side, and whether a weight goes with it. */
export interface MarkSpec {
  measure: 'reps' | 'time' | 'distance';
  perSide: boolean;
  withWeight: boolean;
}

const REPS: WheelOption<number>[] = Array.from({ length: 151 }, (_, i) => ({ value: i, label: String(i) }));
const WHOLE: WheelOption<number>[] = Array.from({ length: 301 }, (_, i) => ({ value: i, label: String(i) }));
// The decimals, after the point drawn between the wheels: «0», «25», «5», «75».
const FRACTIONS: WheelOption<number>[] = [0, 0.25, 0.5, 0.75].map((f) => ({ value: f, label: f ? String(f).slice(2) : '0' }));
const METERS: WheelOption<number>[] = Array.from({ length: 201 }, (_, i) => ({ value: i * 10, label: String(i * 10) }));
const SIXTY: WheelOption<number>[] = Array.from({ length: 60 }, (_, i) => ({ value: i, label: String(i).padStart(2, '0') }));

const num = (text: string) => Number(text.replace(',', '.')) || 0;

type Field = 'reps' | 'weight' | 'meters' | 'min' | 'sec';

/**
 * Our own number pad, drawn inside the drawer (the system keyboard of iOS 26
 * floats with rounded corners over it and leaves a gap). Digits, a decimal
 * point when the field takes one, and delete.
 */
export function NumPad({ decimal, onKey }: { decimal: boolean; onKey: (key: string) => void }) {
  const colors = useColors();
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', decimal ? '.' : '', '0', '⌫'];
  return (
    <View className="flex-row flex-wrap gap-2">
      {keys.map((k, i) => (
        <Pressable
          key={i}
          disabled={!k}
          onPress={() => onKey(k)}
          accessibilityLabel={k === '⌫' ? 'Borrar' : k}
          // Delete sits on the pad's surface without a key of its own, as on iOS's keypad.
          className={`h-12 w-[31.5%] items-center justify-center rounded-xl ${k === '⌫' ? 'active:opacity-50' : k ? 'bg-bg active:bg-surface-2' : ''}`}
        >
          {k === '⌫' ? <BackspaceIcon size={28} color={colors.ink} /> : <Text className="font-semibold text-[22px] text-ink">{k}</Text>}
        </Pressable>
      ))}
    </View>
  );
}

/**
 * The inputs for one exercise's mark: the reps (and the weight when one goes
 * with it), the metres, or the time. Two ways to enter them, wheels or typed
 * on our pad, switched with the button at the bottom left and remembered from
 * then on. `footer` gets a reader of the values as they stand, to put them
 * wherever the caller confirms. Used by the player's drawer and by «Marcar
 * como completada».
 */
export function MarkEditor({
  spec,
  initial,
  only,
  footer,
}: {
  spec: MarkSpec;
  initial: MarkValues;
  /** Of a reps-and-weight mark, ask for one part alone (editing several passes at once). */
  only?: 'reps' | 'weight';
  footer: (values: () => MarkValues) => ReactNode;
}) {
  const colors = useColors();
  const { units } = useUnits();
  const { marksInput } = usePlayerSettings();
  const distance = spec.measure === 'distance';
  const time = spec.measure === 'time';
  const askReps = !distance && !time && only !== 'weight';
  const withWeight = spec.withWeight && !distance && !time && only !== 'reps';
  const [reps, setReps] = useState(initial.reps);
  const [weight, setWeight] = useState(initial.weight);
  const [meters, setMeters] = useState(initial.meters);
  const [seconds, setSeconds] = useState(initial.seconds);
  // Typed: the texts, so a half-typed decimal survives.
  const [repsText, setRepsText] = useState(String(initial.reps));
  const [weightText, setWeightText] = useState(fmtNum(initial.weight));
  const [metersText, setMetersText] = useState(String(initial.meters));
  const [minText, setMinText] = useState(String(Math.floor(initial.seconds / 60)));
  const [secText, setSecText] = useState(String(initial.seconds % 60));
  // Typed: the field the keys go to; the first key after picking a field replaces what it shows.
  const [focus, setFocus] = useState<Field>(
    distance ? 'meters' : time ? (initial.seconds >= 60 ? 'min' : 'sec') : askReps ? 'reps' : 'weight',
  );
  const [fresh, setFresh] = useState(true);
  const texts: Record<Field, [string, (t: string) => void]> = {
    reps: [repsText, setRepsText],
    weight: [weightText, setWeightText],
    meters: [metersText, setMetersText],
    min: [minText, setMinText],
    sec: [secText, setSecText],
  };
  const pick = (f: Field) => {
    setFocus(f);
    setFresh(true);
  };
  const key = (k: string) => {
    const [text, setText] = texts[focus];
    const current = fresh ? '' : text;
    setFresh(false);
    if (k === '⌫') return setText(current.length > 1 ? current.slice(0, -1) : '0');
    if (k === '.') return setText(current.includes('.') ? current : `${current || '0'}.`);
    const next = current === '0' ? k : current + k;
    if (focus === 'sec') {
      if (next.length > 2) return;
      // With no minutes set, «60» and up carry to them: 60 is 1 min 0 seg, 90 is 1 min 30 seg. With some, up to 59.
      if (Number(next) >= 60) {
        if (num(minText) > 0) return;
        setMinText('1');
        return setSecText(String(Number(next) - 60));
      }
    }
    if (next.replace('.', '').length <= 5) setText(next);
  };

  const whole = Math.floor(weight);
  const fraction = Math.round((weight - whole) * 4) / 4;
  const values = (): MarkValues =>
    marksInput === 'pad'
      ? {
          reps: Math.max(0, Math.round(num(repsText))),
          weight: Math.max(0, num(weightText)),
          meters: Math.max(0, Math.round(num(metersText))),
          seconds: Math.max(0, Math.round(num(minText)) * 60 + Math.round(num(secText))),
        }
      : { reps, weight, meters, seconds };
  const switchInput = () => {
    // Carry what is set across the two ways.
    const v = values();
    setReps(v.reps);
    setWeight(v.weight);
    setMeters(v.meters);
    setSeconds(v.seconds);
    setRepsText(String(v.reps));
    setWeightText(fmtNum(v.weight));
    setMetersText(String(v.meters));
    setMinText(String(Math.floor(v.seconds / 60)));
    setSecText(String(v.seconds % 60));
    setPlayerSetting('marksInput', marksInput === 'pad' ? 'wheel' : 'pad');
  };

  const field = (f: Field, unit: string) => {
    const on = focus === f;
    return (
      <Pressable
        onPress={() => pick(f)}
        className={`h-16 min-w-[128px] flex-row items-center justify-center gap-2 rounded-2xl border bg-bg px-4 ${on ? 'border-accent' : 'border-line'}`}
      >
        <Text className={`min-w-[36px] text-center font-heading text-[26px] ${on && fresh ? 'text-accent' : 'text-ink'}`}>{texts[f][0]}</Text>
        <Text className="font-semibold text-[15px] text-ink-3">{unit}</Text>
      </Pressable>
    );
  };
  const caption = (label: string) => (
    <Text className="pt-2 text-center font-mono text-[14px] text-ink-3">{label}</Text>
  );
  const repsUnit = spec.perSide ? 'reps/lado' : 'reps';

  return (
    <View>
      <View className="items-center justify-center py-5">
        {marksInput === 'pad' ? (
          <View className="w-full gap-5">
            <View className="flex-row items-center justify-center gap-3">
              {time ? (
                <>
                  {field('min', 'min')}
                  {field('sec', 'seg')}
                </>
              ) : distance ? (
                field('meters', 'm')
              ) : askReps ? (
                field('reps', repsUnit)
              ) : null}
              {withWeight ? field('weight', units.weight) : null}
            </View>
            <NumPad decimal={focus === 'weight'} onKey={key} />
          </View>
        ) : (
          <View className="w-full flex-row items-start justify-center gap-4">
            {time ? (
              <View className="w-[200px]">
                <View className="flex-row items-center gap-1">
                  <View className="flex-1">
                    <WheelPicker large options={SIXTY} value={Math.min(59, Math.floor(seconds / 60))} onChange={(m) => setSeconds(m * 60 + (seconds % 60))} />
                  </View>
                  <Text className="font-heading text-[28px] text-ink">:</Text>
                  <View className="flex-1">
                    <WheelPicker large options={SIXTY} value={seconds % 60} onChange={(s) => setSeconds(Math.floor(seconds / 60) * 60 + s)} />
                  </View>
                </View>
                {caption('min : seg')}
              </View>
            ) : distance ? (
              <View className="w-[140px]">
                <WheelPicker large options={METERS} value={Math.round(meters / 10) * 10} onChange={setMeters} />
                {caption('m')}
              </View>
            ) : askReps ? (
              <View className="w-[140px]">
                <WheelPicker large options={REPS} value={Math.min(150, reps)} onChange={setReps} />
                {caption(repsUnit)}
              </View>
            ) : null}
            {withWeight ? (
              <View className="w-[170px]">
                <View className="flex-row items-center gap-1">
                  <View className="flex-1">
                    <WheelPicker large options={WHOLE} value={Math.min(300, whole)} onChange={(w) => setWeight(w + fraction)} />
                  </View>
                  <Text className="font-heading text-[28px] text-ink">.</Text>
                  <View className="w-[72px]">
                    <WheelPicker large options={FRACTIONS} value={fraction} onChange={(f) => setWeight(whole + f)} />
                  </View>
                </View>
                {caption(units.weight)}
              </View>
            ) : null}
          </View>
        )}
      </View>

      <View className="flex-row items-center justify-between pb-1">
        <Pressable
          onPress={switchInput}
          hitSlop={10}
          accessibilityLabel={marksInput === 'pad' ? 'Elegir con ruedas' : 'Escribir el número'}
          className="h-12 w-12 items-center justify-center"
        >
          {marksInput === 'pad' ? <WheelIcon size={24} color={colors.accent} /> : <KeyboardIcon size={24} color={colors.accent} />}
        </Pressable>
        {footer(values)}
      </View>
    </View>
  );
}

/**
 * The drawer that asks what the member did, when they move on from an exercise
 * («Siguiente») or finish: the reps and, when the exercise carries a load, the
 * weight; the metres for a distance; the time held. «Saltar» moves on without
 * a mark.
 */
export function MarksSheet({
  ref,
  step,
  where,
  number,
  initial,
  withWeight,
  before,
  timer,
  onSkip,
  onDone,
}: {
  /** To close it from outside with its exit animation (the session moved on). */
  ref?: Ref<BottomSheetHandle>;
  step: ExerciseStep;
  /** «Triset · Ronda 1/3». */
  where: string;
  /** The exercise's number in the rutina. */
  number: number;
  initial: MarkValues;
  withWeight: boolean;
  /** The last time: «12 × 40 kg». */
  before: string | null;
  /** The session going on behind the drawer: its clock, what it is («Descanso») and what comes next; null when it waits. */
  timer?: { seconds: number; label: string; next: string | null } | null;
  onSkip: () => void;
  onDone: (values: MarkValues) => void;
}) {
  const colors = useColors();
  return (
    <BottomSheet ref={ref} onClose={onSkip} panelClassName="rounded-t-3xl bg-surface px-5 pt-3" backdropClassName={timer ? 'bg-black/25' : 'bg-black/60'}>
      {(close) => (
        <View>
          {timer ? (
            // The session going on behind, as the player draws a rest: the label, the clock large, and what comes next.
            <View className="items-center gap-0.5 pb-4 pt-2">
              <Text className="font-mono-semibold text-[12px] uppercase tracking-[0.2em] text-ink-3">{timer.label}</Text>
              <Text className="font-heading text-[56px] leading-[60px] tracking-tight text-ink">{mmss(timer.seconds)}</Text>
              {timer.next ? (
                <View className="items-center gap-0.5 pt-1">
                  <Text className="font-mono-medium text-[10px] uppercase tracking-widest text-ink-3">{timer.label === 'Descanso' ? 'Siguiente ejercicio' : 'Ahora'}</Text>
                  <Text numberOfLines={1} className="font-subheading text-[17px] text-ink">
                    {timer.next}
                  </Text>
                </View>
              ) : null}
              <View className="mt-4 h-px w-full bg-line-2" />
            </View>
          ) : null}
          {/* The heading: where and which exercise, with «Saltar» beside it */}
          <View className="flex-row items-start gap-4 pt-1">
            <View className="min-w-0 flex-1 gap-0.5">
              <Text numberOfLines={1} className="font-sans text-[13px] text-ink-3">
                {where}
              </Text>
              <Text numberOfLines={2} className="font-subheading text-[22px] leading-7 text-ink">
                {step.name}
              </Text>
              {before ? <Text className="font-mono text-[11px] text-ink-4">Antes: {before}</Text> : null}
            </View>
            <Pressable onPress={() => close(onSkip)} hitSlop={10} className="py-1">
              <Text className="font-semibold text-[15px] text-accent">Saltar</Text>
            </Pressable>
          </View>
          <MarkEditor
            spec={{ measure: step.scoreMeasure, perSide: step.perSide, withWeight }}
            initial={initial}
            footer={(values) => (
              <Pressable
                onPress={() => close(() => onDone(values()))}
                accessibilityLabel="Siguiente"
                className="h-16 w-16 items-center justify-center rounded-full bg-accent active:opacity-85"
              >
                <ArrowRightIcon size={28} color={colors.onAccent} />
              </Pressable>
            )}
          />
        </View>
      )}
    </BottomSheet>
  );
}
