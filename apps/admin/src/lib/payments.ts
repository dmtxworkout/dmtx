import type { BadgeTone } from '@/components/ui/badge';

/** How a charge attempt reads in the admin. */
export const PAYMENT_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  succeeded: { label: 'Pagado', tone: 'active' },
  failed: { label: 'Rechazado', tone: 'past_due' },
  requires_action: { label: 'Sin confirmar', tone: 'past_due' },
  refunded: { label: 'Reembolsado', tone: 'neutral' },
  pending: { label: 'En proceso', tone: 'paused' },
};

export const money = (cents: number, currency = 'usd') =>
  new Intl.NumberFormat('es-US', { style: 'currency', currency: currency.toUpperCase() }).format(
    cents / 100,
  );
