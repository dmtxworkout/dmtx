import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { ageOn } from '@dmtx/schemas';
import { Loading } from '../../../components/ui';
import { Group, Row } from '../../../components/settings';
import { api } from '../../../lib/api';
import { fetchMe } from '../../../lib/me';
import { signOutQuietly } from '../../../lib/auth';
import { setAside } from '../../../lib/in-progress';
import { formatBytes, sizeOf, useDownloads } from '../../../lib/downloads';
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
  if (entitlement.source === 'grant') return 'Acceso gratis';
  return 'Suscripción activa';
}

/** «Perfil»: who is signed in, then a list like the iPhone's Settings that opens each part on its own screen. */
export default function Perfil() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const { units } = useUnits();
  const downloads = useDownloads();
  const saved = downloads.filter((d) => d.status === 'done');
  const savedBytes = sizeOf(saved);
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
    // The room for the status bar is outside the scroll: nothing passes under the clock.
    <View className="flex-1 bg-bg" style={{ paddingTop: insets.top }}>
      <ScrollView className="flex-1" contentContainerClassName="px-5 pb-12">
        <View className="mt-8 items-center">
          <View className="h-20 w-20 items-center justify-center rounded-full bg-accent">
            <Text className="font-bold text-[30px] text-on-accent">{user?.name ? initials(user.name) : '·'}</Text>
          </View>
          {/* Without network and no copy on the phone yet, say so instead of an empty head. */}
          <Text className="mt-3 font-subheading text-[20px] text-ink">{user?.name ?? (me.isError ? 'Sin conexión' : '')}</Text>
          <Text className="mt-0.5 font-sans text-[14px] text-ink-3">
            {user?.email ?? (me.isError ? 'No pudimos cargar tus datos.' : '')}
          </Text>
        </View>

        {entitlement ? (
          <Group>
            <Row
              icon={<StarIcon size={18} color={colors.accent} />}
              label="Suscripción"
              detail={accessLine(entitlement)}
              onPress={() => router.push('/(app)/mi-suscripcion')}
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
            icon={<HeartIcon size={18} color={colors.accent} filled />}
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
          <Row label="Cerrar sesión" destructive onPress={() => void setAside().then(signOutQuietly)} />
        </Group>
      </ScrollView>
    </View>
  );
}
