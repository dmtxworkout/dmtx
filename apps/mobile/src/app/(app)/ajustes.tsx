import { ScrollView } from 'react-native';
import { Group, MiniSegmented, Row, ScreenHeader } from '../../components/settings';
import { QUALITIES, setDownloadQuality, useDownloadQuality, type DownloadQuality } from '../../lib/downloads';
import { useUnits } from '../../lib/units-context';

/** «Ajustes»: the units the app shows and the quality of the next downloads. */
export default function Ajustes() {
  const { units, setWeight, setDistance, setHeight } = useUnits();
  const quality = useDownloadQuality();

  return (
    <>
      <ScreenHeader title="Ajustes" />
      <ScrollView contentContainerClassName="px-5 pb-12">
        <Group title="Unidades">
          <Row
            label="Peso"
            end={
              <MiniSegmented
                value={units.weight}
                onChange={setWeight}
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
                value={units.distance}
                onChange={setDistance}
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
                value={units.height}
                onChange={setHeight}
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
          note={`${QUALITIES.find((q) => q.value === quality)?.hint}. Solo afecta a las próximas descargas.`}
        >
          <Row
            label="Calidad"
            end={
              <MiniSegmented<DownloadQuality>
                value={quality}
                onChange={setDownloadQuality}
                options={QUALITIES.map((q) => ({ value: q.value, label: q.label }))}
              />
            }
          />
        </Group>
      </ScrollView>
    </>
  );
}
