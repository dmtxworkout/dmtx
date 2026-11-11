import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CloseIcon } from './icons';
import { Logo } from './ui';
import { useColors } from '../theme';
import type { Entitlement } from '../lib/types';

function fmtDate(iso: string | null): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * The subscription screen, opened over the catalog when a member without an
 * active entitlement (trial lapsed or no subscription) wants to train.
 * Subscriptions are sold on the web, so this points there and offers a
 * re-check.
 */
export function Paywall({
  entitlement,
  checking,
  onRetry,
  onClose,
}: {
  entitlement: Entitlement;
  checking: boolean;
  onRetry: () => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const trialEnded =
    (entitlement.status === 'trialing' || entitlement.status === 'expired') &&
    Boolean(entitlement.trialEndsAt);
  const endDate = fmtDate(entitlement.trialEndsAt ?? entitlement.currentPeriodEnd);

  return (
    <View
      className="flex-1 bg-bg px-7"
      style={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 20 }}
    >
      <Pressable
        onPress={onClose}
        hitSlop={10}
        accessibilityLabel="Cerrar"
        className="h-10 w-10 items-center justify-center self-end rounded-full bg-surface"
      >
        <CloseIcon size={20} color={colors.ink2} />
      </Pressable>

      <View className="flex-1 items-center justify-center gap-5">
        <Logo height={30} />
        <View className="items-center gap-2.5">
          <Text className="text-center font-extrabold text-[27px] leading-tight text-ink">
            {trialEnded ? 'Tu prueba terminó' : 'Suscríbete para entrenar'}
          </Text>
          <Text className="text-center font-sans text-[15px] leading-6 text-ink-3">
            {trialEnded
              ? 'Suscríbete para seguir entrenando con todas las rutinas y programas.'
              : 'Con tu suscripción tienes todas las rutinas, programas y habilidades, con sus videos.'}
          </Text>
          {trialEnded && endDate ? (
            <Text className="mt-0.5 font-mono text-[12px] text-ink-4">Terminó el {endDate}</Text>
          ) : null}
        </View>
        <View className="mt-1 w-full rounded-2xl bg-surface p-4">
          <Text className="text-center font-sans text-[13px] leading-5 text-ink-3">
            Las suscripciones se gestionan en la web. Suscríbete en{' '}
            <Text className="font-semibold text-ink-2">dmtxworkout.com</Text> y vuelve a la app.
          </Text>
        </View>
      </View>

      <Pressable
        onPress={onRetry}
        disabled={checking}
        className="h-[54px] items-center justify-center rounded-xl bg-accent active:opacity-80"
      >
        <Text className="font-bold text-[16px] text-white">{checking ? 'Revisando…' : 'Ya me suscribí · Revisar'}</Text>
      </Pressable>
    </View>
  );
}
