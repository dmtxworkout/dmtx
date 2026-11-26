import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  formatBytes,
  ownersOf,
  useDownloads,
  type Download,
  type DownloadOwner,
} from '../../../lib/downloads';
import { ChevronRightIcon } from '../../../components/icons';
import { ScreenHeader } from '../../../components/settings';
import { DownloadActionDialog, DownloadControl, MediaRow, statusLine } from '../../../components/download-row';
import { useColors } from '../../../theme';

/** The downloads of one program or skill, as the list shows them. */
interface Group {
  owner: DownloadOwner;
  items: Download[];
}

function groupLine(items: Download[]): string {
  const going = items.filter((d) => d.status === 'queued' || d.status === 'downloading');
  const done = items.filter((d) => d.status === 'done');
  const count = items.length === 1 ? '1 rutina' : `${items.length} rutinas`;
  if (going.length) return `Descargando ${done.length + 1} de ${items.length}`;
  const bytes = done.reduce((n, d) => n + (d.bytes ?? 0), 0);
  return bytes ? `${count} · ${formatBytes(bytes)}` : count;
}

function SectionTitle({ children }: { children: string }) {
  return (
    <Text className="pb-1 pt-6 font-mono-semibold text-[10px] uppercase tracking-wider text-ink-3">{children}</Text>
  );
}

/**
 * Everything saved for offline use: the programs and skills whose rutinas were
 * downloaded from their page (one row each, opening the collection's own list),
 * then the rutinas downloaded on their own, with a way to delete each.
 */
export default function Descargas() {
  const colors = useColors();
  const router = useRouter();
  const downloads = useDownloads();

  // One group per program or skill that asked for any of the downloads.
  const groups = new Map<string, Group>();
  for (const d of downloads) {
    for (const o of ownersOf(d)) {
      if (o.key === 'self') continue;
      const g = groups.get(o.key) ?? { owner: o, items: [] };
      g.items.push(d);
      groups.set(o.key, g);
    }
  }
  // The rutinas the member downloaded on their own (also those from before collections were told apart).
  const own = downloads.filter((d) => ownersOf(d).some((o) => o.key === 'self'));

  // The download whose control was tapped: asked about before acting.
  const [asking, setAsking] = useState<Download | null>(null);

  return (
    <View className="flex-1 bg-bg">
      <ScreenHeader title="Descargas" />
      <ScrollView contentContainerClassName="px-5 pb-10">
        {!downloads.length ? (
          <Text className="pt-10 text-center font-sans text-[14px] leading-6 text-ink-3">
            Abre una rutina en video y toca ↓ para tenerla sin conexión.
          </Text>
        ) : null}

        {/* Programs, then skills; a section with nothing in it is left out. */}
        {(['program', 'skill'] as const).map((kind) => {
          const list = [...groups.values()].filter((g) => g.owner.key.startsWith(`${kind}:`));
          if (!list.length) return null;
          return (
            <View key={kind}>
              <SectionTitle>{kind === 'program' ? 'Programas' : 'Skills'}</SectionTitle>
              {list.map((g, i) => (
                <View key={g.owner.key}>
                  {i ? <View className="h-px bg-line-2" /> : null}
                  <MediaRow
                    uri={g.owner.thumbnailUrl ?? g.items[0]?.thumbnailUrl}
                    title={g.owner.name ?? (kind === 'program' ? 'Programa' : 'Skill')}
                    subtitle={groupLine(g.items)}
                    // The collection's own screen, which opens offline too and greys out what is not on the phone.
                    onPress={() =>
                      router.push(`/(app)/${kind === 'program' ? 'programas' : 'skills'}/${g.owner.key.slice(kind.length + 1)}`)
                    }
                    end={<ChevronRightIcon size={18} color={colors.ink3} />}
                  />
                </View>
              ))}
            </View>
          );
        })}

        {own.length ? (
          <>
            <SectionTitle>Rutinas</SectionTitle>
            {own.map((d, i) => (
              <View key={d.id}>
                {i ? <View className="h-px bg-line-2" /> : null}
                <MediaRow
                  uri={d.thumbnailUrl}
                  title={d.name}
                  subtitle={statusLine(d)}
                  alert={d.status === 'error'}
                  progress={d.status === 'downloading' ? d.fraction : undefined}
                  onPress={() => router.push(`/(app)/rutinas/${d.id}`)}
                  end={<DownloadControl d={d} onPress={() => setAsking(d)} />}
                />
              </View>
            ))}
          </>
        ) : null}
      </ScrollView>
      {asking ? <DownloadActionDialog d={asking} onClose={() => setAsking(null)} /> : null}
    </View>
  );
}
