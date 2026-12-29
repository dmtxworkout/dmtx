import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Bold, ConfirmDialog } from './confirm';
import { api } from '../lib/api';
import {
  allowMobile,
  downloadableRutinas,
  enqueueDownload,
  formatBytes,
  freedBytes,
  otherOwners,
  releaseDownload,
  rememberCollection,
  retryDownload,
  useDownloads,
  waitsForWifi,
  type DownloadOwner,
} from '../lib/downloads';
import type { ProgramDetail, SkillDetail, WorkoutSummary } from '../lib/types';
import { DownloadCircleIcon, DownloadedIcon, DownloadIcon } from './icons';
import { useColors } from '../theme';
import { ProgressRing } from './progress-ring';
import { useMobileAsk } from './mobile-data';
import { showToast } from './toast';

/** The programs and skills whose download was asked for: how it ends is told too. */
const asked = new Set<string>();

/**
 * The download button of a program or a skill: it downloads every rutina in it
 * (its videos, or its exercises' demos when guided) in the collection's name
 * (`owner`). Green only once all of them are on the device; until then it
 * downloads the ones missing (and tries the failed ones again). While they go,
 * the share done (tap to cancel the ones not finished); once all are in, tap to
 * delete them — a rutina another program or skill also downloaded, or the
 * member downloaded on their own, stays on the phone.
 */
export function CollectionDownloadButton({
  name,
  owner,
  detail,
  workouts,
  variant = 'square',
}: {
  name: string;
  /** The collection, as the downloads' owner (`program:<id>` / `skill:<id>` and its name). */
  owner: DownloadOwner;
  /** The collection itself, kept with its downloads. */
  detail: ProgramDetail | SkillDetail;
  workouts: (WorkoutSummary | null | undefined)[];
  /** `round`: the dark circle on a cover's corner. */
  variant?: 'square' | 'round';
}) {
  const colors = useColors();
  const qc = useQueryClient();
  const all = useDownloads();
  const wanted = downloadableRutinas(workouts);
  const mine = wanted.map((w) => all.find((d) => d.id === w.id));
  const done = mine.filter((d) => d?.status === 'done');
  const going = mine.filter((d) => d && (d.status === 'queued' || d.status === 'downloading'));
  const allDone = wanted.length > 0 && done.length === wanted.length;
  const fraction = wanted.length
    ? mine.reduce((n, d) => n + (d ? (d.status === 'done' ? 1 : d.fraction) : 0), 0) / wanted.length
    : 0;
  // Of the finished ones, those somebody else keeps: they stay when this collection's downloads go.
  const kept = done.filter((d) => d && otherOwners(d, owner.key).length > 0);
  const freed = done.filter((d) => d && !otherOwners(d, owner.key).length);

  // Fetching the rutinas missing before they are queued.
  const [fetching, setFetching] = useState(false);
  const [ask, setAsk] = useState<'delete' | 'cancel' | 'waiting' | null>(null);
  const mobile = useMobileAsk();
  const waiting = going.length > 0 && going.every((d) => d && waitsForWifi(d));

  // It ends once nothing is left to fetch or to download.
  const ended = !fetching && !going.length;
  const failed = mine.some((d) => d?.status === 'error');
  useEffect(() => {
    if (!ended || !(allDone || failed) || !asked.delete(owner.key)) return;
    showToast(allDone ? 'Descarga completa' : 'No se pudo descargar todo');
  }, [ended, allDone, failed, owner.key]);

  // A skill's rutinas come as its levels (their name and goals), also when the rutina is linked from elsewhere.
  const skill = owner.key.startsWith('skill:') ? owner.key.slice('skill:'.length) : null;
  async function downloadMissing(overMobile: boolean) {
    asked.add(owner.key);
    setFetching(true);
    try {
      for (const [i, w] of wanted.entries()) {
        const d = mine[i];
        if (d?.status === 'error') retryDownload(d.id, overMobile);
        else
          enqueueDownload(
            d
              ? d.workout
              : await qc.fetchQuery({ queryKey: ['workout', w.id, null, skill], queryFn: () => api.workout(w.id, null, null, skill) }),
            owner,
            { overMobile },
          );
      }
    } catch {
      // Offline or the API failed: what was queued goes on; a tap tries the rest.
      asked.delete(owner.key);
      showToast('No se pudo descargar todo');
    } finally {
      // Its screen keeps it too, but it may be gone by now.
      void rememberCollection(owner.key, detail);
      setFetching(false);
    }
  }

  function cancelGoing() {
    asked.delete(owner.key);
    going.forEach((d) => d && void releaseDownload(d.id, owner.key));
  }

  function onPress() {
    if (fetching) return;
    if (allDone) setAsk('delete');
    else if (going.length) setAsk(waiting ? 'waiting' : 'cancel');
    else mobile.ask({ name }, (overMobile) => void downloadMissing(overMobile));
  }

  const bytes = freedBytes(freed.filter((d) => !!d));
  const count = wanted.length === 1 ? '1 rutina' : `${wanted.length} rutinas`;
  const pct = Math.round(fraction * 100);
  return (
    <Pressable
      onPress={onPress}
      disabled={!wanted.length}
      accessibilityLabel={allDone ? 'Descargado' : waiting ? 'Esperando Wi‑Fi' : going.length ? `${pct} %` : 'Descargar'}
      className={`items-center justify-center ${
        variant === 'round'
          ? 'h-10 w-10 rounded-full bg-bg shadow-sm'
          : `h-12 w-12 rounded-xl ${allDone ? 'bg-success' : 'bg-surface-2'}`
      } ${wanted.length ? '' : 'opacity-40'}`}
    >
      {fetching && !going.length ? (
        <ActivityIndicator color={colors.ink} size="small" />
      ) : waiting ? (
        <Text className="text-[19px] text-ink">…</Text>
      ) : going.length ? (
        // The ring stands in for the icon while it downloads; the filled icon comes back when it's done.
        <ProgressRing
          size={24}
          stroke={3}
          fraction={pct / 100}
          color={colors.accent}
          trackColor={colors.line}
        />
      ) : allDone ? (
        variant === 'round' ? (
          <DownloadCircleIcon size={24} color={colors.accent} filled />
        ) : (
          <DownloadedIcon color={colors.white} />
        )
      ) : variant === 'round' ? (
        <DownloadCircleIcon size={24} color={colors.ink} />
      ) : (
        <DownloadIcon color={colors.ink} />
      )}
      <ConfirmDialog
        visible={ask === 'delete'}
        title="Eliminar descargas"
        message={
          kept.length === done.length ? (
            <>
              Las {count} de <Bold>{name}</Bold> también las descargaste aparte o son de otro programa
              o skill, así que se quedan en el teléfono.
            </>
          ) : (
            <>
              Las {count} de <Bold>{name}</Bold> dejarán de estar disponibles sin conexión
              {bytes ? ` (${formatBytes(bytes)})` : ''}.
              {kept.length
                ? ` ${kept.length === 1 ? 'Una de ellas se queda' : `${kept.length} de ellas se quedan`} porque también ${kept.length === 1 ? 'la' : 'las'} descargaste aparte o ${kept.length === 1 ? 'es' : 'son'} de otro programa o skill.`
                : ''}
            </>
          )
        }
        actions={[
          { label: 'Cancelar', style: 'cancel' },
          {
            label: kept.length === done.length ? 'Quitar de aquí' : 'Eliminar',
            style: 'destructive',
            onPress: () => done.forEach((d) => d && void releaseDownload(d.id, owner.key)),
          },
        ]}
        onClose={() => setAsk(null)}
      />
      {mobile.dialog}
      <ConfirmDialog
        visible={ask === 'waiting'}
        title="Esperando Wi‑Fi"
        message={
          <>
            Las rutinas de <Bold>{name}</Bold> que faltan se descargarán cuando tengas Wi‑Fi.
          </>
        }
        stacked
        actions={[
          {
            label: 'Descargar ahora',
            style: 'primary',
            onPress: () => {
              asked.add(owner.key);
              showToast('Descargando…');
              allowMobile(going.flatMap((d) => (d ? [d.id] : [])));
            },
          },
          { label: 'Seguir esperando', style: 'cancel' },
          { label: 'Cancelar descarga', style: 'link', onPress: cancelGoing },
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
            onPress: cancelGoing,
          },
        ]}
        onClose={() => setAsk(null)}
      />
    </Pressable>
  );
}
