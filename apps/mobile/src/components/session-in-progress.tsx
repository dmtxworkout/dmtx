import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAccess } from '../lib/access';
import { ApiError, api } from '../lib/api';
import { agoLabel, durationLabel } from '../lib/format';
import { clearInProgress, hrefToResume, useKeptSession, type InProgress } from '../lib/in-progress';
import { useColors } from '../theme';
import { BottomSheet } from './bottom-sheet';
import { CalendarIcon, ChevronRightIcon, ListIcon, PlayIcon, TrashIcon } from './icons';
import { SheetOption } from './sheet';
import { Button, Thumb } from './ui';

/** «Sesión en progreso» on Inicio: the one left half-way, there until the member does something with it. */
export function SessionInProgress() {
  const colors = useColors();
  const kept = useKeptSession();
  const access = useAccess();
  const [open, setOpen] = useState(false);
  if (!kept || !access) return null;
  const { workoutName, blockName, durationSeconds } = kept.partial;
  // Whose it is, unless its name says so already («Dominadas · Colgarse y remar»).
  const detail = [workoutName.startsWith(kept.title) ? null : kept.title, blockName].filter(Boolean).join(' · ');
  return (
    <View className="gap-2.5 px-5 pt-4">
      <Text className="font-subheading text-[16px] tracking-tight text-ink">Sesión en progreso</Text>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" className="flex-row items-center gap-3 rounded-2xl border border-line bg-surface p-3 active:opacity-80">
        <Thumb uri={kept.thumbnailUrl} className="aspect-video w-28" radius={10} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text numberOfLines={2} className="font-bold text-[15px] leading-5 text-ink">
            {workoutName}
          </Text>
          {detail ? (
            <Text numberOfLines={1} className="font-sans text-[13px] text-ink-2">
              {detail}
            </Text>
          ) : null}
          <Text numberOfLines={1} className="font-mono text-[11px] text-ink-3">
            {[durationLabel(durationSeconds), agoLabel(kept.updatedAt)].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <ChevronRightIcon size={16} color={colors.ink3} />
      </Pressable>
      {open ? <Options kept={kept} name={workoutName} onClose={() => setOpen(false)} /> : null}
    </View>
  );
}

/** What to do with it: go on, see its rutina, keep what was marked in the history as incomplete, or delete it (which asks). */
function Options({ kept, name, onClose }: { kept: InProgress; name: string; onClose: () => void }) {
  const colors = useColors();
  const router = useRouter();
  const qc = useQueryClient();
  const [dropping, setDropping] = useState(false);
  // «Guardar como incompleta»: saved as it stands, then opened to enter what is missing. It stays in progress when it cannot be saved.
  const finish = useMutation({
    mutationFn: () => api.saveLog(kept.partial),
    onSuccess: ({ id }) => {
      onClose();
      clearInProgress();
      void qc.invalidateQueries();
      router.push({
        pathname: '/(app)/sesiones/[workoutId]',
        params: { workoutId: kept.workoutId, session: id, ...(kept.variantId ? { variant: kept.variantId } : {}), ...(kept.programDayId ? { day: kept.programDayId } : {}), ...(kept.skillId ? { skill: kept.skillId } : {}) },
      });
    },
  });
  return (
    <BottomSheet
      onClose={onClose}
      panelClassName="rounded-t-3xl bg-bg px-5 pt-3"
      backdropClassName="bg-black/50"
      overlay={
        dropping ? (
          <View className="absolute inset-0 items-center justify-center bg-black/60 px-8">
            <View className="w-full max-w-[360px] gap-4 rounded-3xl bg-surface-2 p-6">
              <Text className="text-center font-subheading text-[18px] text-ink">¿Eliminar la sesión?</Text>
              <Text className="text-center font-sans text-[14px] leading-6 text-ink-2">Se borra lo que marcaste y no queda en tu historial.</Text>
              <View className="flex-row gap-3">
                <Button label="No" variant="surface" className="flex-1" onPress={() => setDropping(false)} />
                <Button
                  label="Eliminar"
                  className="flex-1"
                  onPress={() => {
                    onClose();
                    clearInProgress();
                  }}
                />
              </View>
            </View>
          </View>
        ) : null
      }
    >
      <Text className="mb-2 font-subheading text-[18px] text-ink">{name}</Text>
      <SheetOption
        first
        icon={<PlayIcon size={18} color={colors.ink} />}
        label="Continuar"
        disabled={finish.isPending}
        onPress={() => {
          onClose();
          router.push(hrefToResume(kept));
        }}
      />
      <SheetOption
        icon={<ListIcon size={18} color={colors.ink} />}
        label="Ver rutina"
        disabled={finish.isPending}
        onPress={() => {
          onClose();
          router.push({
            pathname: '/(app)/rutinas/[id]',
            params: { id: kept.workoutId, ...(kept.variantId ? { variant: kept.variantId } : {}), ...(kept.programDayId ? { day: kept.programDayId } : {}), ...(kept.skillId ? { skill: kept.skillId } : {}) },
          });
        }}
      />
      <SheetOption icon={<CalendarIcon size={18} color={colors.ink} />} label={finish.isPending ? 'Guardando…' : 'Guardar como incompleta'} disabled={finish.isPending} onPress={() => finish.mutate()} />
      <SheetOption icon={<TrashIcon size={18} color={colors.ink} />} label="Eliminar" disabled={finish.isPending} onPress={() => setDropping(true)} />
      {finish.isError ? (
        <Text className="pb-2 pt-1 font-sans text-[13px] leading-5 text-accent">
          {finish.error instanceof ApiError ? 'No se pudo guardar. Inténtalo de nuevo en un momento.' : 'Necesitas conexión para guardarla. Sigue en progreso.'}
        </Text>
      ) : null}
    </BottomSheet>
  );
}
