import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ACTIVITY_LEVEL,
  ACTIVITY_LEVEL_LABEL,
  ageOn,
  type BodyFigure,
  type Gender,
} from '@dmtx/schemas';
import { metabolicRates } from '@dmtx/core';
import { Loading } from '../../components/ui';
import { Group, MiniSegmented, Row, ScreenHeader } from '../../components/settings';
import { QUESTIONS, allAnswers, draftOf, type Draft } from '../../components/profile-questions';
import { Calendar, type Day } from '../../components/date-picker';
import { NumPad } from '../../components/num-pad';
import { Sheet } from '../../components/sheet';
import { CheckIcon, MinusIcon, PlusIcon } from '../../components/icons';
import { api } from '../../lib/api';
import { figureOf } from '../../lib/profile';
import type { Profile } from '../../lib/types';
import { useUnits } from '../../lib/units-context';
import { useColors } from '../../theme';

/**
 * «Tus datos»: what the member told us about themselves. Birth date, weight,
 * height and activity open a drawer to edit (a calendar for the date); gender
 * and figure switch in their rows. Once something changes, the header shows
 * «Cancelar» and «Guardar» (and the swipe back is off, so nothing is lost by accident).
 */
export default function TusDatos() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const profile = me.data?.profile;
  // A fresh form once the saved profile comes back, so it starts clean again.
  return profile ? (
    <Form key={JSON.stringify(profile)} profile={profile} />
  ) : (
    <>
      <ScreenHeader title="Tus datos" />
      <Loading />
    </>
  );
}

function Form({ profile }: { profile: Profile }) {
  const colors = useColors();
  const qc = useQueryClient();
  const { units } = useUnits();
  const [saved] = useState(() => draftOf(profile, units));
  const [draft, setDraft] = useState<Draft>(saved);
  const [figure, setFigure] = useState<BodyFigure>(figureOf(profile));
  const [editing, setEditing] = useState<'birth' | 'weight' | 'height' | 'activity' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const change = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved) || figure !== figureOf(profile);
  const save = useMutation({
    mutationFn: () => api.updateProfile({ ...allAnswers(draft, units), bodyFigure: figure }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }),
    onError: (e) => setProblem(e.message),
  });

  const cancel = () => {
    setDraft(saved);
    setFigure(figureOf(profile));
    setProblem(null);
  };
  const submit = () => {
    const wrong = QUESTIONS.map((q) => q.problem(draft, units)).find(Boolean) ?? null;
    setProblem(wrong);
    if (!wrong) save.mutate();
  };

  const rates = metabolicRates(profile);
  const age = profile.dateOfBirth ? ageOn(profile.dateOfBirth) : null;

  return (
    <View className="flex-1">
      <Stack.Screen options={{ gestureEnabled: !dirty }} />
      {dirty ? (
        <ScreenHeader
          start={
            <Pressable
              onPress={cancel}
              disabled={save.isPending}
              className="h-10 items-center justify-center rounded-full bg-surface-2 px-5 active:opacity-80"
            >
              <Text className="font-semibold text-[15px] text-ink">Cancelar</Text>
            </Pressable>
          }
          end={
            <Pressable
              onPress={submit}
              disabled={save.isPending}
              className="h-10 min-w-[96px] items-center justify-center rounded-full bg-accent px-5 active:opacity-80"
            >
              {save.isPending ? (
                <ActivityIndicator color={colors.white} size="small" />
              ) : (
                <Text className="font-semibold text-[15px] text-white">Guardar</Text>
              )}
            </Pressable>
          }
        />
      ) : (
        <ScreenHeader title="Tus datos" />
      )}

      <ScrollView contentContainerClassName="px-5 pb-12" keyboardShouldPersistTaps="handled">
        {problem ? (
          <Text className="mt-4 px-4 font-medium text-[13px] text-accent">{problem}</Text>
        ) : null}

        <Group>
          <Row
            label="Fecha de nacimiento"
            detail={age !== null ? `${age} años` : undefined}
            value={draft.birth || 'Elegir'}
            onPress={() => setEditing('birth')}
          />
          <Row
            label="Género"
            end={
              <MiniSegmented<Gender>
                value={draft.gender}
                onChange={(gender) => change({ gender })}
                options={[
                  { value: 'male', label: 'Hombre' },
                  { value: 'female', label: 'Mujer' },
                ]}
              />
            }
          />
          <Row
            label="Peso"
            value={draft.weight ? `${draft.weight} ${units.weight}` : 'Elegir'}
            onPress={() => setEditing('weight')}
          />
          <Row
            label="Altura"
            value={
              units.height === 'cm'
                ? draft.cm
                  ? `${draft.cm} cm`
                  : 'Elegir'
                : draft.feet
                  ? `${draft.feet} ft ${draft.inches || 0} in`
                  : 'Elegir'
            }
            onPress={() => setEditing('height')}
          />
          <Row
            label="Actividad"
            value={draft.activityLevel ? ACTIVITY_LEVEL_LABEL[draft.activityLevel].label : 'Elegir'}
            onPress={() => setEditing('activity')}
          />
        </Group>

        {rates ? (
          <Group
            title="Metabolismo"
            note="Calculado con tu edad, peso, altura y actividad guardados."
          >
            <Row label="Tasa basal" value={`${rates.basal} kcal/día`} />
            <Row label="Tasa activa" value={`${rates.active} kcal/día`} />
          </Group>
        ) : null}

        <Group title="Cuerpo" note="La figura que se usa para mostrar los músculos que trabajas.">
          <Row
            label="Figura del cuerpo"
            end={
              <MiniSegmented<BodyFigure>
                value={figure}
                onChange={setFigure}
                options={[
                  { value: 'male', label: 'Hombre' },
                  { value: 'female', label: 'Mujer' },
                ]}
              />
            }
          />
        </Group>
      </ScrollView>

      {editing === 'birth' ? (
        <BirthSheet
          value={draft.birth}
          onClose={() => setEditing(null)}
          onDone={(birth) => change({ birth })}
        />
      ) : null}
      {editing === 'weight' ? (
        <NumPad
          label="Peso"
          unit={units.weight}
          allowDecimal
          initial={num(draft.weight)}
          onClose={() => setEditing(null)}
          onSubmit={(n) => change({ weight: n ? String(n) : '' })}
        />
      ) : null}
      {editing === 'height' && units.height === 'cm' ? (
        <NumPad
          label="Altura"
          unit="cm"
          initial={num(draft.cm)}
          onClose={() => setEditing(null)}
          onSubmit={(n) => change({ cm: n ? String(Math.round(n)) : '' })}
        />
      ) : null}
      {editing === 'height' && units.height === 'ft' ? (
        <FeetSheet
          draft={draft}
          onClose={() => setEditing(null)}
          onDone={(feet, inches) => change({ feet, inches })}
        />
      ) : null}
      {editing === 'activity' ? (
        <Sheet title="Actividad" onClose={() => setEditing(null)}>
          <View className="overflow-hidden rounded-2xl bg-surface">
            {ACTIVITY_LEVEL.map((level, i) => (
              <View key={level}>
                {i ? <View className="ml-4 h-px bg-line" /> : null}
                <Row
                  label={ACTIVITY_LEVEL_LABEL[level].label}
                  detail={ACTIVITY_LEVEL_LABEL[level].hint}
                  end={
                    draft.activityLevel === level ? (
                      <CheckIcon size={18} color={colors.accent} />
                    ) : (
                      <View className="w-[18px]" />
                    )
                  }
                  onPress={() => {
                    change({ activityLevel: level });
                    setEditing(null);
                  }}
                  plain
                />
              </View>
            ))}
          </View>
        </Sheet>
      ) : null}
    </View>
  );
}

const num = (text: string) => Number(text.replace(',', '.')) || 0;
const pad = (n: number) => String(n).padStart(2, '0');

function today(): Day {
  const t = new Date();
  return { year: t.getFullYear(), month: t.getMonth(), day: t.getDate() };
}

/** The birth date on a calendar; «DD/MM/AAAA» in and out. */
function BirthSheet({
  value,
  onClose,
  onDone,
}: {
  value: string;
  onClose: () => void;
  onDone: (birth: string) => void;
}) {
  const [d, m, y] = value.split('/').map(Number);
  const [day, setDay] = useState<Day | null>(
    y && m && d ? { year: y, month: m - 1, day: d } : null,
  );
  return (
    <Sheet
      title="Fecha de nacimiento"
      onClose={onClose}
      onDone={() => {
        if (day) onDone(`${pad(day.day)}/${pad(day.month + 1)}/${day.year}`);
        onClose();
      }}
    >
      <Calendar value={day} onChange={setDay} max={today()} />
    </Sheet>
  );
}

/** Height in feet and inches, each with − and +. */
function FeetSheet({
  draft,
  onClose,
  onDone,
}: {
  draft: Draft;
  onClose: () => void;
  onDone: (feet: string, inches: string) => void;
}) {
  const [feet, setFeet] = useState(num(draft.feet) || 5);
  const [inches, setInches] = useState(num(draft.inches));
  return (
    <Sheet
      title="Altura"
      onClose={onClose}
      onDone={() => {
        onDone(String(feet), String(inches));
        onClose();
      }}
    >
      <View className="flex-row gap-3">
        <Stepper value={feet} unit="ft" min={3} max={8} onChange={setFeet} />
        <Stepper value={inches} unit="in" min={0} max={11} onChange={setInches} />
      </View>
    </Sheet>
  );
}

function Stepper({
  value,
  unit,
  min,
  max,
  onChange,
}: {
  value: number;
  unit: string;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  const colors = useColors();
  return (
    <View className="flex-1 flex-row items-center justify-between rounded-2xl bg-surface p-2">
      <Pressable
        onPress={() => onChange(Math.max(min, value - 1))}
        className="h-11 w-11 items-center justify-center rounded-full bg-surface-2 active:opacity-70"
      >
        <MinusIcon size={20} color={colors.ink} />
      </Pressable>
      <Text className="font-extrabold text-[24px] text-ink">
        {value} <Text className="font-semibold text-[15px] text-ink-3">{unit}</Text>
      </Text>
      <Pressable
        onPress={() => onChange(Math.min(max, value + 1))}
        className="h-11 w-11 items-center justify-center rounded-full bg-surface-2 active:opacity-70"
      >
        <PlusIcon size={20} color={colors.ink} />
      </Pressable>
    </View>
  );
}
