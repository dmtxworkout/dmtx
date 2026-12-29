import type { BadgeTone } from '@/components/ui/badge';

/** How an invoice reads in the admin. */
export const INVOICE_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  paid: { label: 'Pagada', tone: 'active' },
  open: { label: 'Pendiente', tone: 'paused' },
  void: { label: 'Anulada', tone: 'neutral' },
  uncollectible: { label: 'Incobrable', tone: 'past_due' },
};

/** How a charge attempt reads in the admin. */
export const PAYMENT_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  succeeded: { label: 'Pagado', tone: 'active' },
  failed: { label: 'Rechazado', tone: 'past_due' },
  requires_action: { label: 'Sin confirmar', tone: 'past_due' },
  refunded: { label: 'Reembolsado', tone: 'neutral' },
  pending: { label: 'En proceso', tone: 'paused' },
};

/** The invoice's badge: a refund shows over a paid one. */
export const invoiceBadge = (i: { status: string; amountRefunded: number }) =>
  i.amountRefunded > 0 ? { label: 'Reembolsada', tone: 'neutral' as BadgeTone } : (INVOICE_STATUS[i.status] ?? { label: i.status, tone: 'neutral' as BadgeTone });

export const money = (cents: number, currency = 'usd') =>
  new Intl.NumberFormat('es-US', { style: 'currency', currency: currency.toUpperCase() }).format(
    cents / 100,
  );

/** For a chart's axis: no cents unless there are some, and short from $10,000 on. */
export const wholeMoney = (cents: number) =>
  new Intl.NumberFormat('es-US', {
    style: 'currency',
    currency: 'USD',
    ...(cents >= 1_000_000 ? { notation: 'compact' } : {}),
    minimumFractionDigits: 0,
    maximumFractionDigits: cents % 100 ? 2 : 1,
  }).format(cents / 100);
