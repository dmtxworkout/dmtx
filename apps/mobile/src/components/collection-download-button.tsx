import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Bold, ConfirmDialog } from './confirm';
import { api } from '../lib/api';
import {
  enqueueDownload,
  formatBytes,
  removeDownloadEntry,
  retryDownload,
  useDownloads,
} from '../lib/downloads';
import type { WorkoutSummary } from '../lib/types';
import { DownloadedIcon, DownloadIcon } from './icons';
import { useColors } from '../theme';

/**
 * The download button of a program or a skill: it downloads every rutina in it
 * (its videos, or its exercises' demos when guided). Green only once all of them are on the device; until then it
 * downloads the ones missing (and tries the failed ones again). While they go,
 * the share done (tap to cancel the ones not finished); once all are in, tap to
 * delete them.
 */
export function CollectionDownloadButton({
  name,
  workouts,
}: {
  name: string;
  workouts: (WorkoutSummary | null | undefined)[];
}) {
  const colors = useColors();
  const qc = useQueryClient();
  const all = useDownloads();
  // Each rutina once (a program may repeat one on several days).
  const wanted = [
    ...new Map(
      workouts.filter((w): w is WorkoutSummary => !!w && (w.hasVideo || w.isGuided)).map((w) => [w.id, w]),
    ).values(),
  ];
  const mine = wanted.map((w) => all.find((d) => d.id === w.id));
  const done = mine.filter((d) => d?.status === 'done');
  const going = mine.filter((d) => d && (d.status === 'queued' || d.status === 'downloading'));
  const allDone = wanted.length > 0 && done.length === wanted.length;
  const fraction = wanted.length
    ? mine.reduce((n, d) => n + (d ? (d.status === 'done' ? 1 : d.fraction) : 0), 0) / wanted.length
    : 0;

  // Fetching the rutinas missing before they are queued.
  const [fetching, setFetching] = useState(false);
  const [ask, setAsk] = useState<'delete' | 'cancel' | null>(null);

  async function downloadMissing() {
    setFetching(true);
    try {
      for (const [i, w] of wanted.entries()) {
        const d = mine[i];
        if (d?.status === 'error') retryDownload(d.id);
        else if (!d)
          enqueueDownload(
            await qc.fetchQuery({ queryKey: ['workout', w.id], queryFn: () => api.workout(w.id) }),
          );
      }
    } catch {
      // Offline or the API failed: what was queued goes on; a tap tries the rest.
    } finally {
      setFetching(false);
    }
  }

  function onPress() {
    if (fetching) return;
    if (allDone) setAsk('delete');
    else if (going.length) setAsk('cancel');
    else void downloadMissing();
  }

  const bytes = done.reduce((n, d) => n + (d?.bytes ?? 0), 0);
  const count = wanted.length === 1 ? '1 rutina' : `${wanted.length} rutinas`;
  const pct = Math.round(fraction * 100);
  return (
    <Pressable
      onPress={onPress}
      disabled={!wanted.length}
      accessibilityLabel={allDone ? 'Descargado' : going.length ? `${pct} %` : 'Descargar'}
      className={`h-[52px] w-[52px] items-center justify-center rounded-xl ${allDone ? 'bg-success' : 'bg-surface-2'} ${wanted.length ? '' : 'opacity-40'}`}
    >
      {fetching && !going.length ? (
        <ActivityIndicator color={colors.ink} size="small" />
      ) : going.length ? (
        <View className="items-center">
          <Text className="font-mono-semibold text-[13px] text-accent">{pct}%</Text>
          <View className="mt-1 h-[3px] w-7 overflow-hidden rounded-full bg-line">
            <View className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
          </View>
        </View>
      ) : allDone ? (
        <DownloadedIcon color={colors.white} />
      ) : (
        <DownloadIcon color={colors.ink} />
      )}
      <ConfirmDialog
        visible={ask === 'delete'}
        title="Eliminar descargas"
        message={
          <>
            Las {count} de <Bold>{name}</Bold> dejarán de estar disponibles sin conexión
            {bytes ? ` (${formatBytes(bytes)})` : ''}.
          </>
        }
        actions={[
          { label: 'Cancelar', style: 'cancel' },
          {
            label: 'Eliminar',
            style: 'destructive',
            onPress: () => done.forEach((d) => d && void removeDownloadEntry(d.id)),
          },
        ]}
        onClose={() => setAsk(null)}
      />
      <ConfirmDialog
        visible={ask === 'cancel'}
        title="Cancelar descarga"
        message={
          <>
            Se detienen las rutinas de <Bold>{name}</Bold> que faltan. Las que ya terminaron se
            quedan.
          </>
        }
        actions={[
          { label: 'Seguir', style: 'cancel' },
          {
            label: 'Cancelar descarga',
            style: 'destructive',
            onPress: () => going.forEach((d) => d && void removeDownloadEntry(d.id)),
          },
        ]}
        onClose={() => setAsk(null)}
      />
    </Pressable>
  );
}
