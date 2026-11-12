import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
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
import {
  QUESTIONS,
  allAnswers,
  draftOf,
  maskBirth,
  type Draft,
} from '../../components/profile-questions';
import { CheckIcon, ChevronDownIcon } from '../../components/icons';
import { api } from '../../lib/api';
import { figureOf } from '../../lib/profile';
import type { Profile } from '../../lib/types';
import { useUnits } from '../../lib/units-context';
import { useColors } from '../../theme';

/**
 * «Tus datos»: what the member told us about themselves, edited in place. Once
 * something changes, the header's back button and title make way for «Cancelar»
 * and «Guardar» (and the swipe back is off, so nothing is lost by accident).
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
  const [pickActivity, setPickActivity] = useState(false);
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
    setPickActivity(false);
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
    <KeyboardAvoidingView
      className="flex-1"
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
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
            end={
              <Input
                value={draft.birth}
                onChangeText={(t) => change({ birth: maskBirth(t) })}
                placeholder="DD/MM/AAAA"
                keyboardType="number-pad"
                width={112}
              />
            }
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
            end={
              <Input
                value={draft.weight}
                onChangeText={(weight) => change({ weight })}
                placeholder={units.weight === 'lb' ? '165' : '75'}
                keyboardType="decimal-pad"
                suffix={units.weight}
              />
            }
          />
          <Row
            label="Altura"
            end={
              units.height === 'cm' ? (
                <Input
                  value={draft.cm}
                  onChangeText={(cm) => change({ cm })}
                  placeholder="175"
                  keyboardType="number-pad"
                  suffix="cm"
                />
              ) : (
                <View className="flex-row items-center gap-3">
                  <Input
                    value={draft.feet}
                    onChangeText={(feet) => change({ feet })}
                    placeholder="5"
                    keyboardType="number-pad"
                    suffix="ft"
                    width={28}
                  />
                  <Input
                    value={draft.inches}
                    onChangeText={(inches) => change({ inches })}
                    placeholder="9"
                    keyboardType="number-pad"
                    suffix="in"
                    width={28}
                  />
                </View>
              )
            }
          />
          <Row
            label="Actividad"
            value={draft.activityLevel ? ACTIVITY_LEVEL_LABEL[draft.activityLevel].label : 'Elegir'}
            end={
              <View style={{ transform: [{ rotate: pickActivity ? '180deg' : '0deg' }] }}>
                <ChevronDownIcon size={18} color={colors.ink4} />
              </View>
            }
            onPress={() => setPickActivity((o) => !o)}
            plain
          />
          {pickActivity
            ? ACTIVITY_LEVEL.map((level) => (
                <Row
                  key={level}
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
                    setPickActivity(false);
                  }}
                  plain
                  inset
                />
              ))
            : null}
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
    </KeyboardAvoidingView>
  );
}

/** A number typed at the right of a row, with its unit after it. */
function Input({
  suffix,
  width = 56,
  ...props
}: React.ComponentProps<typeof TextInput> & { suffix?: string; width?: number }) {
  const colors = useColors();
  return (
    <View className="flex-row items-center gap-1">
      <TextInput
        className="py-1 text-right font-sans text-[15px] text-ink"
        style={{ minWidth: width }}
        placeholderTextColor={colors.ink4}
        selectionColor={colors.accent}
        selectTextOnFocus
        hitSlop={{ top: 12, bottom: 12, left: 24, right: 8 }}
        {...props}
      />
      {suffix ? <Text className="font-sans text-[15px] text-ink-3">{suffix}</Text> : null}
    </View>
  );
}
