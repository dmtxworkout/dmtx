import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Bold, ConfirmDialog } from './confirm';
import { enqueueDownload, formatBytes, removeDownloadEntry, retryDownload, canDownload, useDownload } from '../lib/downloads';
import type { WorkoutDetail } from '../lib/types';
import { DownloadedIcon, DownloadIcon } from './icons';
import { useColors } from '../theme';

/**
 * Square control next to «Empezar rutina» for a rutina with a video or one the app guides: an arrow to
 * download, the percentage while it goes (tap to cancel), the button turns green with a white arrow once it is
 * on the device (tap to delete), a «!» if it failed (tap to retry).
 */
export function DownloadButton({ workout }: { workout: WorkoutDetail }) {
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
  const question =
    d?.status === 'done'
      ? {
          title: 'Eliminar descarga',
          message: (
            <>
              <Bold>{d.name}</Bold> dejará de estar disponible sin conexión{size}.
            </>
          ),
          actions: [
            { label: 'Cancelar', style: 'cancel' as const },
            { label: 'Eliminar', style: 'destructive' as const, onPress: () => void removeDownloadEntry(d.id) },
          ],
        }
      : d?.status === 'error'
        ? {
            title: 'No se pudo descargar',
            message: d.error ?? 'Inténtalo de nuevo.',
            actions: [
              { label: 'Quitar', style: 'destructive' as const, onPress: () => void removeDownloadEntry(d.id) },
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
                { label: 'Cancelar descarga', style: 'destructive' as const, onPress: () => void removeDownloadEntry(d.id) },
              ],
            }
          : null;

  const label =
    !d ? '↓' : d.status === 'done' ? '✓' : d.status === 'error' ? '!' : d.status === 'queued' ? '…' : `${Math.round(d.fraction * 100)}%`;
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
      className={`h-[52px] w-[52px] items-center justify-center rounded-xl ${d?.status === 'done' ? 'bg-success' : 'bg-surface-2'} ${disabled ? 'opacity-40' : ''}`}
    >
      {d?.status === 'downloading' ? (
        <View className="items-center">
          <Text className="font-mono-semibold text-[13px] text-accent">{label}</Text>
          <View className="mt-1 h-[3px] w-7 overflow-hidden rounded-full bg-line">
            <View className="h-full rounded-full bg-accent" style={{ width: `${Math.round(d.fraction * 100)}%` }} />
          </View>
        </View>
      ) : !d ? (
        <DownloadIcon color={colors.ink} />
      ) : d.status === 'done' ? (
        <DownloadedIcon color={colors.white} />
      ) : (
        <Text className={`text-[19px] ${d.status === 'error' ? 'text-accent' : 'text-ink'}`}>{label}</Text>
      )}
      {question ? <ConfirmDialog visible={ask} title={question.title} message={question.message} actions={question.actions} onClose={() => setAsk(false)} /> : null}
    </Pressable>
  );
}
