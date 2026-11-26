import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, LogoMark } from './ui';
import type { Entitlement } from '../lib/types';

const fmtDate = (iso: string | null | undefined) =>
  iso
    ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('es', {
        day: 'numeric',
        month: 'long',
      })
    : null;

const UNIT: Record<string, string> = { day: 'día', week: 'semana', month: 'mes', year: 'año' };

/** «9,99 US$ al mes». */
function price(plan: NonNullable<Entitlement['plan']>): string {
  const amount = new Intl.NumberFormat('es', { style: 'currency', currency: plan.currency.toUpperCase() }).format(
    plan.amountCents / 100,
  );
  const unit = UNIT[plan.intervalUnit] ?? plan.intervalUnit;
  return plan.intervalCount === 1 ? `${amount} al ${unit}` : `${amount} cada ${plan.intervalCount} ${unit}${unit.endsWith('s') ? '' : 'es'}`;
}

/**
 * Back in the app after the payment page: what the member has now, in a word,
 * before they go on. `processing`: the bank has not confirmed the charge yet.
 */
export function Subscribed({
  entitlement,
  processing = false,
  onClose,
}: {
  entitlement: Entitlement;
  processing?: boolean;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const plan = entitlement.plan ?? null;
  const trialEnd = entitlement.source === 'trial' ? fmtDate(entitlement.trialEndsAt) : null;
  const renews = fmtDate(plan?.nextChargeDate ?? entitlement.currentPeriodEnd);

  const title = processing ? 'Pago en proceso' : '¡Ya estás dentro!';
  const line = processing
    ? 'Tu banco todavía está procesando el pago. En cuanto se confirme, tu suscripción quedará activa sin que tengas que hacer nada más.'
    : trialEnd && plan
      ? `Tu prueba gratis sigue hasta el ${trialEnd}. Ese día se hará el primer cobro, de ${price(plan)}, y a partir de ahí se renueva sola.`
      : renews && plan
        ? `Tu suscripción está activa: ${price(plan)}. Se renueva el ${renews}.`
        : 'Tu suscripción está activa. Todas las rutinas, programas y skills son tuyos.';

  return (
    <View className="flex-1 bg-bg px-7" style={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 20 }}>
      <View className="flex-1 items-center justify-center gap-6">
        <LogoMark height={96} />
        <View className="items-center gap-2.5">
          <Text className="text-center font-extrabold text-[27px] leading-tight text-ink">{title}</Text>
          <Text className="max-w-[300px] text-center font-sans text-[15px] leading-6 text-ink-3">{line}</Text>
        </View>
      </View>
      <Button label={processing ? 'Entendido' : 'Empezar a entrenar'} variant="primary" onPress={onClose} />
    </View>
  );
}
