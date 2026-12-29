import { useState } from 'react';
import { ScrollView } from 'react-native';
import { Stack } from 'expo-router';
import { EditHeader, Group, MiniSegmented, Row, ScreenHeader } from '../../components/settings';
import { Bold, ConfirmDialog } from '../../components/confirm';
import {
  QUALITIES,
  asksForMobile,
  downloadsToRedo,
  estimateBytesAt,
  formatBytes,
  sizeOf,
  redownload,
  setDownloadQuality,
  setMobileData,
  useDownloadQuality,
  useMobileData,
  type DownloadQuality,
  type MobileData,
} from '../../lib/downloads';
import type { Units } from '../../lib/units';
import { useUnits } from '../../lib/units-context';

/** «resolución baja», «resolución media», «resolución alta» — joined by a no-break space so a line never ends in «resolución». */
const resolution = (q: DownloadQuality) =>
  `resolución ${(QUALITIES.find((x) => x.value === q)?.label ?? `${q}p`).toLowerCase()}`;

/**
 * «Ajustes»: the units the app shows, the quality of the downloads and what may use the mobile data.
 * Changes wait for «Guardar» (or go with «Cancelar»), like «Tus datos». A new
 * quality applies to the next downloads; if some rutinas are already on the
 * phone in the old one, it offers to fetch them again.
 */
export default function Ajustes() {
  const { units, setUnits } = useUnits();
  const quality = useDownloadQuality();
  const mobile = useMobileData();
  const [draft, setDraft] = useState<Units>(units);
  const [draftQuality, setDraftQuality] = useState<DownloadQuality>(quality);
  const [draftMobile, setDraftMobile] = useState<MobileData>(mobile);
  // The rutinas already downloaded in the old quality, once the new one is saved.
  const [redo, setRedo] = useState<{ ids: string[]; count: number; from: DownloadQuality; to: DownloadQuality; bytes: number; estimate: number; overMobile: boolean } | null>(null);
  const change = (patch: Partial<Units>) => setDraft((d) => ({ ...d, ...patch }));

  const picked = QUALITIES.find((q) => q.value === draftQuality)!;
  const dirty = JSON.stringify(draft) !== JSON.stringify(units) || draftQuality !== quality || JSON.stringify(draftMobile) !== JSON.stringify(mobile);
  const cancel = () => {
    setDraft(units);
    setDraftQuality(quality);
    setDraftMobile(mobile);
  };
  const save = () => {
    setUnits(draft);
    setMobileData(draftMobile);
    const done = draftQuality !== quality ? downloadsToRedo(draftQuality) : [];
    const from = quality;
    setDownloadQuality(draftQuality);
    if (done.length) {
      setRedo({
        ids: done.map((d) => d.id),
        count: done.length,
        from,
        to: draftQuality,
        bytes: sizeOf(done),
        estimate: estimateBytesAt(done, draftQuality),
        overMobile: asksForMobile(),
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
          note={`Calidad ${picked.label.toLowerCase()}: ${picked.hint}`}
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
          {(
            [
              ['downloads', 'Descargar con'],
              ['updates', 'Actualizar con'],
            ] as const
          ).map(([key, label]) => (
            <Row
              key={key}
              label={label}
              end={
                <MiniSegmented<'wifi' | 'any'>
                  value={draftMobile[key] ? 'any' : 'wifi'}
                  onChange={(v) => setDraftMobile((m) => ({ ...m, [key]: v === 'any' }))}
                  options={[
                    { value: 'wifi', label: 'Wi‑Fi' },
                    { value: 'any', label: 'Wi‑Fi y datos' },
                  ]}
                />
              }
            />
          ))}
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
          { label: redo?.overMobile ? 'Descargar con datos móviles' : 'Volver a descargar', onPress: () => void redownload(redo?.ids ?? [], redo?.overMobile) },
          { label: 'Mantener', style: 'cancel' },
        ]}
        onClose={() => setRedo(null)}
      />
    </>
  );
}
