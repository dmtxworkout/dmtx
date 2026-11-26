import { useState } from 'react';
import { ScrollView } from 'react-native';
import { Stack } from 'expo-router';
import { EditHeader, Group, MiniSegmented, Row, ScreenHeader } from '../../components/settings';
import { Bold, ConfirmDialog } from '../../components/confirm';
import {
  QUALITIES,
  downloadsToRedo,
  estimateBytesAt,
  formatBytes,
  redownload,
  setDownloadQuality,
  useDownloadQuality,
  type DownloadQuality,
} from '../../lib/downloads';
import type { Units } from '../../lib/units';
import { useUnits } from '../../lib/units-context';

/** «resolución baja», «resolución media», «resolución alta» — joined by a no-break space so a line never ends in «resolución». */
const resolution = (q: DownloadQuality) =>
  `resolución ${(QUALITIES.find((x) => x.value === q)?.label ?? `${q}p`).toLowerCase()}`;

/**
 * «Ajustes»: the units the app shows and the quality of the downloads.
 * Changes wait for «Guardar» (or go with «Cancelar»), like «Tus datos». A new
 * quality applies to the next downloads; if some rutinas are already on the
 * phone in the old one, it offers to fetch them again.
 */
export default function Ajustes() {
  const { units, setUnits } = useUnits();
  const quality = useDownloadQuality();
  const [draft, setDraft] = useState<Units>(units);
  const [draftQuality, setDraftQuality] = useState<DownloadQuality>(quality);
  // The rutinas already downloaded in the old quality, once the new one is saved.
  const [redo, setRedo] = useState<{ ids: string[]; count: number; from: DownloadQuality; to: DownloadQuality; bytes: number; estimate: number } | null>(null);
  const change = (patch: Partial<Units>) => setDraft((d) => ({ ...d, ...patch }));

  const dirty = JSON.stringify(draft) !== JSON.stringify(units) || draftQuality !== quality;
  const cancel = () => {
    setDraft(units);
    setDraftQuality(quality);
  };
  const save = () => {
    setUnits(draft);
    const done = draftQuality !== quality ? downloadsToRedo(draftQuality) : [];
    const from = quality;
    setDownloadQuality(draftQuality);
    if (done.length) {
      setRedo({
        ids: done.map((d) => d.id),
        count: done.length,
        from,
        to: draftQuality,
        bytes: done.reduce((n, d) => n + (d.bytes ?? 0), 0),
        estimate: estimateBytesAt(done, draftQuality),
      });
    }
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
          note={`${QUALITIES.find((q) => q.value === draftQuality)?.hint}. Si cambias la calidad, te preguntaremos si quieres volver a descargar lo que ya tienes.`}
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

      <ConfirmDialog
        visible={redo !== null}
        title={`¿Volver a descargar en ${redo ? resolution(redo.to) : ''}?`}
        message={
          redo ? (
            <>
              Tienes {redo.count === 1 ? '1 rutina descargada' : `${redo.count} rutinas descargadas`} en{' '}
              <Bold>{resolution(redo.from)}</Bold>
              {redo.bytes ? ` (${formatBytes(redo.bytes)})` : ''}. Se borrarán y se volverán a descargar en{' '}
              <Bold>{resolution(redo.to)}</Bold>
              {redo.estimate ? ` (unos ${formatBytes(redo.estimate)})` : ''}. Hasta entonces no estarán
              disponibles sin conexión.
            </>
          ) : null
        }
        stacked
        actions={[
          { label: 'Volver a descargar', onPress: () => void redownload(redo?.ids ?? []) },
          { label: 'Mantener', style: 'cancel' },
        ]}
        onClose={() => setRedo(null)}
      />
    </>
  );
}
