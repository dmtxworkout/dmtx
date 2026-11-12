import { Pressable, ScrollView, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ACTIVITY_LEVEL_LABEL, ageOn, type BodyFigure } from '@dmtx/schemas';
import { metabolicRates } from '@dmtx/core';
import { Loading } from '../../components/ui';
import { Group, MiniSegmented, Row, ScreenHeader } from '../../components/settings';
import { api } from '../../lib/api';
import { figureOf } from '../../lib/profile';
import { formatHeight, formatWeight } from '../../lib/units';
import { useUnits } from '../../lib/units-context';

/** «Tus datos»: what the member told us about themselves, the rates worked out from it, and the body figure. */
export default function TusDatos() {
  const router = useRouter();
  const qc = useQueryClient();
  const { units } = useUnits();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const setFigure = useMutation({
    mutationFn: (bodyFigure: BodyFigure) => api.updateProfile({ bodyFigure }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }),
  });

  const profile = me.data?.profile;
  const rates = profile ? metabolicRates(profile) : null;

  return (
    <>
      <ScreenHeader
        title="Tus datos"
        end={
          <Pressable onPress={() => router.push('/(app)/mis-datos')} hitSlop={10}>
            <Text className="font-semibold text-[15px] text-accent">Editar</Text>
          </Pressable>
        }
      />
      {!profile ? (
        <Loading />
      ) : (
        <ScrollView contentContainerClassName="px-5 pb-12">
          <Group>
            <Row label="Edad" value={profile.dateOfBirth ? `${ageOn(profile.dateOfBirth)} años` : '—'} />
            <Row label="Peso" value={profile.weightKg ? formatWeight(profile.weightKg, units.weight) : '—'} />
            <Row label="Altura" value={profile.heightCm ? formatHeight(profile.heightCm, units.height) : '—'} />
            <Row
              label="Actividad"
              value={profile.activityLevel ? ACTIVITY_LEVEL_LABEL[profile.activityLevel].label : '—'}
            />
          </Group>

          {rates ? (
            <Group title="Metabolismo" note="Calculado con tu edad, peso, altura y actividad.">
              <Row label="Tasa basal" value={`${rates.basal} kcal/día`} />
              <Row label="Tasa activa" value={`${rates.active} kcal/día`} />
            </Group>
          ) : null}

          <Group title="Cuerpo" note="La figura que se usa para mostrar los músculos que trabajas.">
            <Row
              label="Figura del cuerpo"
              end={
                <MiniSegmented<BodyFigure>
                  value={setFigure.isPending ? setFigure.variables : figureOf(profile)}
                  onChange={(v) => setFigure.mutate(v)}
                  options={[
                    { value: 'male', label: 'Hombre' },
                    { value: 'female', label: 'Mujer' },
                  ]}
                />
              }
            />
          </Group>
        </ScrollView>
      )}
    </>
  );
}
