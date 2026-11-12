import { useState } from 'react';
import { ScrollView } from 'react-native';
import { Stack } from 'expo-router';
import { EditHeader, Group, MiniSegmented, Row, ScreenHeader } from '../../components/settings';
import {
  QUALITIES,
  setDownloadQuality,
  useDownloadQuality,
  type DownloadQuality,
} from '../../lib/downloads';
import type { Units } from '../../lib/units';
import { useUnits } from '../../lib/units-context';

/**
 * «Ajustes»: the units the app shows and the quality of the next downloads.
 * Changes wait for «Guardar» (or go with «Cancelar»), like «Tus datos».
 */
export default function Ajustes() {
  const { units, setUnits } = useUnits();
  const quality = useDownloadQuality();
  const [draft, setDraft] = useState<Units>(units);
  const [draftQuality, setDraftQuality] = useState<DownloadQuality>(quality);
  const change = (patch: Partial<Units>) => setDraft((d) => ({ ...d, ...patch }));

  const dirty = JSON.stringify(draft) !== JSON.stringify(units) || draftQuality !== quality;
  const cancel = () => {
    setDraft(units);
    setDraftQuality(quality);
  };
  const save = () => {
    setUnits(draft);
    setDownloadQuality(draftQuality);
  };

  return (
    <>
      <Stack.Screen options={{ gestureEnabled: !dirty }} />
      {dirty ? <EditHeader onCancel={cancel} onSave={save} /> : <ScreenHeader title="Ajustes" />}
      <ScrollView contentContainerClassName="px-5 pb-12">
        <Group title="Unidades">
          <Row
            label="Peso"
            end={
              <MiniSegmented
                value={draft.weight}
                onChange={(weight) => change({ weight })}
                options={[
                  { value: 'lb', label: 'lb' },
                  { value: 'kg', label: 'kg' },
                ]}
              />
            }
          />
          <Row
            label="Distancia"
            end={
              <MiniSegmented
                value={draft.distance}
                onChange={(distance) => change({ distance })}
                options={[
                  { value: 'km', label: 'km' },
                  { value: 'mi', label: 'mi' },
                ]}
              />
            }
          />
          <Row
            label="Altura"
            end={
              <MiniSegmented
                value={draft.height}
                onChange={(height) => change({ height })}
                options={[
                  { value: 'cm', label: 'cm' },
                  { value: 'ft', label: 'ft' },
                ]}
              />
            }
          />
        </Group>

        <Group
          title="Descargas"
          note={`${QUALITIES.find((q) => q.value === draftQuality)?.hint}. Solo afecta a las próximas descargas.`}
        >
          <Row
            label="Calidad"
            end={
              <MiniSegmented<DownloadQuality>
                value={draftQuality}
                onChange={setDraftQuality}
                options={QUALITIES.map((q) => ({ value: q.value, label: q.label }))}
              />
            }
          />
        </Group>
      </ScrollView>
    </>
  );
}
