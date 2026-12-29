import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Thumb } from './ui';
import { Bold, ConfirmDialog } from './confirm';
import { CloseIcon, TrashIcon } from './icons';
import { allowMobile, formatBytes, freedBytes, removeDownloadEntry, retryDownload, waitsForWifi, type Download } from '../lib/downloads';
import { durationLabel } from '../lib/format';
import { useColors } from '../theme';

/** «Descargando 40 % · 12 MB», «180 MB · 720p», «Guiada», «En cola», or why it failed. */
export function statusLine(d: Download): string {
  if (waitsForWifi(d)) return 'Esperando Wi‑Fi';
  switch (d.status) {
    case 'queued':
      return 'En cola';
    case 'downloading':
      return `Descargando ${Math.round(d.fraction * 100)} %${d.bytes ? ` · ${formatBytes(d.bytes)}` : ''}`;
    case 'done': {
      // A guided rutina keeps only its demos (or nothing to fetch at all).
      const line = !d.videos.some((v) => !v.section.startsWith('demo:'))
        ? ['Guiada', formatBytes(d.bytes)].filter(Boolean).join(' · ')
        : `${formatBytes(d.bytes)} · ${d.quality}p`;
      return d.durationSeconds ? `${line} · ${durationLabel(d.durationSeconds)}` : line;
    }
    case 'error':
      return d.error ?? 'No se pudo descargar';
  }
}

/**
 * A row of the downloads screens: a small cover, a title, a line under it (and
 * a progress bar while something downloads) and a control at the end. `dim`
 * greys the row out (a rutina of a program not downloaded yet).
 */
export function MediaRow({
  uri,
  title,
  subtitle,
  alert = false,
  progress,
  dim = false,
  onPress,
  end,
}: {
  uri: string | null | undefined;
  title: string;
  subtitle?: string;
  /** The subtitle reads in the accent (an error). */
  alert?: boolean;
  /** 0..1 while downloading. */
  progress?: number;
  dim?: boolean;
  onPress?: () => void;
  end?: ReactNode;
}) {
  return (
    <Pressable onPress={onPress} className="flex-row items-center gap-3 py-3 active:opacity-80">
      <View className={`min-w-0 flex-1 flex-row items-center gap-3 ${dim ? 'opacity-40' : ''}`}>
        <Thumb uri={uri} className="h-[54px] w-24" radius={8} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text numberOfLines={1} className="font-semibold text-[15px] text-ink">
            {title}
          </Text>
          {subtitle ? (
            <Text numberOfLines={1} className={`font-mono text-[11px] ${alert ? 'text-accent' : 'text-ink-3'}`}>
              {subtitle}
            </Text>
          ) : null}
          {progress != null ? (
            <View className="mt-1 h-[3px] overflow-hidden rounded-full bg-line">
              <View className="h-full rounded-full bg-accent" style={{ width: `${Math.round(progress * 100)}%` }} />
            </View>
          ) : null}
        </View>
      </View>
      {end}
    </Pressable>
  );
}

/** The control at the end of a download's row: a bin once it is in, «!» if it failed, a cross while it goes. */
export function DownloadControl({ d, onPress }: { d: Download; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} hitSlop={10} className="h-9 w-9 items-center justify-center rounded-full bg-surface-2">
      {d.status === 'done' ? (
        <TrashIcon size={18} color={colors.ink3} />
      ) : d.status === 'error' ? (
        <Text className="font-bold text-[15px] text-accent">!</Text>
      ) : (
        <CloseIcon size={18} color={colors.ink} />
      )}
    </Pressable>
  );
}

/**
 * What a download's control asks before acting: retry or drop a failed one,
 * cancel one on its way, delete one that is in. `onRemove` is what removing
 * means here (the whole download by default; a collection's screen only lets
 * go of its share). `note` adds to the delete message.
 */
export function DownloadActionDialog({
  d,
  note,
  onRemove = (id) => void removeDownloadEntry(id),
  onClose,
}: {
  d: Download;
  note?: ReactNode;
  onRemove?: (id: string) => void;
  onClose: () => void;
}) {
  const inFlight = d.status !== 'done';
  const waiting = waitsForWifi(d);
  const freed = inFlight ? 0 : freedBytes([d]);
  return (
    <ConfirmDialog
      visible
      title={d.status === 'error' ? 'No se pudo descargar' : waiting ? 'Esperando Wi‑Fi' : inFlight ? 'Cancelar descarga' : 'Eliminar descarga'}
      message={
        d.status === 'error' ? (
          (d.error ?? 'Inténtalo de nuevo.')
        ) : (
          <>
            <Bold>{d.name}</Bold>
            {freed ? ` · ${formatBytes(freed)}` : ''}
            {note}
          </>
        )
      }
      stacked={waiting}
      actions={
        d.status === 'error'
          ? [
              { label: 'Quitar', style: 'destructive', onPress: () => onRemove(d.id) },
              { label: 'Reintentar', onPress: () => retryDownload(d.id) },
            ]
          : waiting
          ? [
              { label: 'Descargar ahora', style: 'primary', onPress: () => allowMobile([d.id]) },
              { label: 'Seguir esperando', style: 'cancel' },
              { label: 'Cancelar descarga', style: 'link', onPress: () => onRemove(d.id) },
            ]
          : [
              { label: inFlight ? 'Seguir' : 'Cancelar', style: 'cancel' },
              { label: inFlight ? 'Cancelar descarga' : 'Eliminar', style: 'destructive', onPress: () => onRemove(d.id) },
            ]
      }
      onClose={onClose}
    />
  );
}
