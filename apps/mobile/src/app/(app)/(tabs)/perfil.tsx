import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { ageOn } from '@dmtx/schemas';
import { Loading } from '../../../components/ui';
import { Group, Row } from '../../../components/settings';
import { api } from '../../../lib/api';
import { signOut } from '../../../lib/auth';
import { formatBytes, useDownloads } from '../../../lib/downloads';
import { initials } from '../../../lib/profile';
import { formatHeight, formatWeight } from '../../../lib/units';
import { useUnits } from '../../../lib/units-context';
import { DownloadIcon, GearIcon, HeartIcon, ProfileIcon, StarIcon } from '../../../components/icons';
import { useColors } from '../../../theme';

function accessLine(entitlement: NonNullable<Awaited<ReturnType<typeof api.me>>>['entitlement']): string {
  if (!entitlement.active) return 'Sin suscripción activa';
  if (entitlement.source === 'trial' && entitlement.trialEndsAt) {
    const days = Math.max(
      0,
      Math.ceil((new Date(entitlement.trialEndsAt).getTime() - Date.now()) / 86_400_000),
    );
    return `Prueba gratis · ${days} día${days === 1 ? '' : 's'} restantes`;
  }
  if (entitlement.source === 'grant') return 'Acceso de cortesía';
  return 'Suscripción activa';
}

/** «Perfil»: who is signed in, then a list like the iPhone's Settings that opens each part on its own screen. */
export default function Perfil() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const { units } = useUnits();
  const downloads = useDownloads();
  const saved = downloads.filter((d) => d.status === 'done');
  const savedBytes = saved.reduce((n, d) => n + (d.bytes ?? 0), 0);
  const inFlight = downloads.length - saved.length;

  if (me.isLoading) return <Loading />;

  const user = me.data?.user;
  const entitlement = me.data?.entitlement;
  const profile = me.data?.profile;
  const facts = profile
    ? [
        profile.dateOfBirth ? `${ageOn(profile.dateOfBirth)} años` : '',
        profile.weightKg ? formatWeight(profile.weightKg, units.weight) : '',
        profile.heightCm ? formatHeight(profile.heightCm, units.height) : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const downloadsLine =
    saved.length === 0 && inFlight === 0
      ? 'Ninguna todavía'
      : [saved.length ? `${saved.length === 1 ? '1 rutina' : `${saved.length} rutinas`} · ${formatBytes(savedBytes)}` : '', inFlight ? `${inFlight} en curso` : '']
          .filter(Boolean)
          .join(' · ');

  return (
    <ScrollView className="flex-1 bg-bg" contentContainerClassName="px-5 pb-12" style={{ paddingTop: insets.top }}>
      <Text className="pt-2 font-extrabold text-[26px] tracking-tight text-ink">Perfil</Text>

      <View className="mt-6 items-center">
        <View className="h-20 w-20 items-center justify-center rounded-full bg-accent">
          <Text className="font-bold text-[30px] text-white">{user?.name ? initials(user.name) : '·'}</Text>
        </View>
        <Text className="mt-3 font-bold text-[20px] text-ink">{user?.name}</Text>
        <Text className="mt-0.5 font-sans text-[14px] text-ink-3">{user?.email}</Text>
      </View>

      {entitlement ? (
        <Group
          note={
            entitlement.source === 'trial'
              ? 'Suscríbete en la web para mantener el acceso cuando termine tu prueba.'
              : undefined
          }
        >
          <Row
            icon={<StarIcon size={18} color={colors.accent} />}
            label="Suscripción"
            detail={accessLine(entitlement)}
            onPress={entitlement.active ? undefined : () => router.push('/(app)/suscripcion')}
          />
        </Group>
      ) : null}

      <Group>
        <Row
          icon={<ProfileIcon size={18} color={colors.ink} />}
          label="Tus datos"
          detail={facts || undefined}
          onPress={() => router.push('/(app)/tus-datos')}
        />
        <Row
          icon={<GearIcon size={18} color={colors.ink} />}
          label="Ajustes"
          detail="Unidades y calidad de descarga"
          onPress={() => router.push('/(app)/ajustes')}
        />
      </Group>

      <Group>
        <Row
          icon={<HeartIcon size={18} color={colors.like} filled />}
          label="Me gusta"
          detail="Las rutinas, programas y skills que guardaste"
          onPress={() => router.push('/(app)/me-gusta')}
        />
        <Row
          icon={<DownloadIcon size={18} color={colors.ink} />}
          label="Descargas"
          detail={downloadsLine}
          onPress={() => router.push('/(app)/descargas')}
        />
      </Group>

      <Group>
        <Row label="Cerrar sesión" destructive onPress={() => void signOut()} />
      </Group>
    </ScrollView>
  );
}
