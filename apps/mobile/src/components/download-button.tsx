import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { Bold, ConfirmDialog } from './confirm';
import {
  SELF_OWNER,
  enqueueDownload,
  formatBytes,
  otherOwners,
  removeDownloadEntry,
  retryDownload,
  canDownload,
  useDownload,
} from '../lib/downloads';
import type { WorkoutDetail } from '../lib/types';
import { DownloadCircleIcon, DownloadedIcon, DownloadIcon } from './icons';
import { useColors } from '../theme';
import { ProgressRing } from './progress-ring';

/**
 * Square control next to «Empezar rutina» for a rutina with a video or one the app guides: an arrow to
 * download, the percentage while it goes (tap to cancel), the button turns green with a white arrow once it is
 * on the device (tap to delete), a «!» if it failed (tap to retry).
 */
export function DownloadButton({
  workout,
  variant = 'square',
}: {
  workout: WorkoutDetail;
  variant?: 'square' | 'round';
}) {
  const colors = useColors();
  const d = useDownload(workout.id);
  const disabled = !canDownload(workout) && !d;

  // What the button asks before acting on a download that exists.
  const [ask, setAsk] = useState(false);
  function onPress() {
    if (!d) enqueueDownload(workout);
    else setAsk(true);
  }
  const size = d?.bytes ? ` (${formatBytes(d.bytes)})` : '';
  // The programs or skills whose download this rutina is part of: deleting it here takes it from them too.
  const partOf = d ? otherOwners(d, SELF_OWNER.key).map((o) => o.name).filter((n): n is string => !!n) : [];
  const question =
    d?.status === 'done'
      ? {
          title: 'Eliminar descarga',
          message: (
            <>
              <Bold>{d.name}</Bold> dejará de estar disponible sin conexión{size}.
              {partOf.length ? (
                <>
                  {' '}
                  También forma parte de la descarga de <Bold>{partOf.join(', ')}</Bold>, que quedará
                  incompleta.
                </>
              ) : null}
            </>
          ),
          actions: [
            { label: 'Cancelar', style: 'cancel' as const },
            {
              label: 'Eliminar',
              style: 'destructive' as const,
              onPress: () => void removeDownloadEntry(d.id),
            },
          ],
        }
      : d?.status === 'error'
        ? {
            title: 'No se pudo descargar',
            message: d.error ?? 'Inténtalo de nuevo.',
            actions: [
              {
                label: 'Quitar',
                style: 'destructive' as const,
                onPress: () => void removeDownloadEntry(d.id),
              },
              { label: 'Reintentar', onPress: () => retryDownload(d.id) },
            ],
          }
        : d
          ? {
              title: 'Cancelar descarga',
              message: (
                <>
                  Se detendrá la descarga de <Bold>{d.name}</Bold>.
                </>
              ),
              actions: [
                { label: 'Seguir', style: 'cancel' as const },
                {
                  label: 'Cancelar descarga',
                  style: 'destructive' as const,
                  onPress: () => void removeDownloadEntry(d.id),
                },
              ],
            }
          : null;

  const label = !d
    ? '↓'
    : d.status === 'done'
      ? '✓'
      : d.status === 'error'
        ? '!'
        : d.status === 'queued'
          ? '…'
          : `${Math.round(d.fraction * 100)}%`;
  const hint = !d
    ? 'Descargar'
    : d.status === 'done'
      ? 'Descargada'
      : d.status === 'error'
        ? 'Error'
        : d.status === 'queued'
          ? 'En cola'
          : `${Math.round(d.fraction * 100)} %`;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={hint}
      className={`items-center justify-center ${
        variant === 'round' ? 'h-10 w-10 rounded-full' : 'h-12 w-12 rounded-xl'
      } ${variant === 'round' ? 'bg-white shadow-sm' : d?.status === 'done' ? 'bg-success' : 'bg-surface-2'} ${disabled ? 'opacity-40' : ''}`}
    >
      {d?.status === 'downloading' ? (
        // The ring stands in for the icon while it downloads; the filled icon comes back when it's done.
        <ProgressRing
          size={24}
          stroke={3}
          fraction={d.fraction}
          color={colors.accent}
          trackColor={colors.line}
        />
      ) : !d ? (
        variant === 'round' ? (
          <DownloadCircleIcon size={24} color={colors.ink} />
        ) : (
          <DownloadIcon color={colors.ink} />
        )
      ) : d.status === 'done' ? (
        variant === 'round' ? (
          <DownloadCircleIcon size={24} color={colors.accent} filled />
        ) : (
          <DownloadedIcon color={colors.white} />
        )
      ) : (
        <Text className={`text-[19px] ${d.status === 'error' ? 'text-accent' : 'text-ink'}`}>
          {label}
        </Text>
      )}
      {question ? (
        <ConfirmDialog
          visible={ask}
          title={question.title}
          message={question.message}
          actions={question.actions}
          onClose={() => setAsk(false)}
        />
      ) : null}
    </Pressable>
  );
}
