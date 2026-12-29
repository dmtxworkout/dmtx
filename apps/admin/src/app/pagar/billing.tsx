'use client';

// What the subscription pages (/pagar, /cuenta) share: the member's billing
// from the API, how a price reads, and Stripe's card form.
import { useState, type FormEvent } from 'react';
import { loadStripe } from '@stripe/stripe-js';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import type { Plan } from '@dmtx/schemas';
import { Button } from '@/components/ui/button';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';
export const stripePromise = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
  ? loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)
  : null;

type Price = { amountCents: number; currency: string; intervalUnit: string; intervalCount: number };

export interface Billing {
  /** What a subscriber pays; null for who isn't one yet, who chooses from `plans`. */
  price: Price | null;
  plans: Plan[];
  trialEndsAt: string | null;
  subscribed: boolean;
  status: string | null;
  nextChargeDate: string | null;
  /** Canceled: when access ends. */
  endsAt: string | null;
  card: {
    brand: string | null;
    last4: string;
    expMonth: number | null;
    expYear: number | null;
  } | null;
  /** What they were billed, newest first. */
  invoices: {
    id: string;
    number: string;
    status: 'open' | 'paid' | 'void' | 'uncollectible';
    total: number;
    amountRefunded: number;
    currency: string;
    issuedAt: string;
    paidAt: string | null;
    periodStart: string | null;
    periodEnd: string | null;
  }[];
}

export async function billingCall<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}/api/app/me/billing${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? 'Algo salió mal. Intenta de nuevo.');
  return body;
}

export const money = (cents: number, currency: string) =>
  new Intl.NumberFormat('es-US', { style: 'currency', currency: currency.toUpperCase() }).format(
    cents / 100,
  );

// [each one, every N]: «$9.99 al mes», «$49.99 cada 6 meses».
const UNIT: Record<string, [string, string]> = {
  day: ['al día', 'días'],
  week: ['a la semana', 'semanas'],
  month: ['al mes', 'meses'],
  year: ['al año', 'años'],
};

export function priceLine(p: Price): string {
  const amount = money(p.amountCents, p.currency);
  const [one, many] = UNIT[p.intervalUnit] ?? [p.intervalUnit, p.intervalUnit];
  return p.intervalCount === 1 ? `${amount} ${one}` : `${amount} cada ${p.intervalCount} ${many}`;
}

/** «18 de noviembre de 2026»; a bare date (YYYY-MM-DD) reads as that day wherever you are. */
export const longDate = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('es', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

/** Stripe's card form on a SetupIntent; `onReady` once it has drawn. */
export function CardForm({
  clientSecret,
  planId,
  label,
  onReady,
  onLoadError,
  onDone,
  onFailed,
}: {
  clientSecret: string;
  /** The plan being taken; none when only the card changes. */
  planId?: string;
  label: string;
  onReady: () => void;
  onLoadError: () => void;
  /** With how the API answered: `processing` when the first charge is still with Stripe. */
  onDone: (kind: string) => void;
  /** The API refused (the charge did not go through): the page offers a fresh form for another card. */
  onFailed: (message: string) => void;
}) {
  return (
    <Elements
      stripe={stripePromise}
      options={{
        clientSecret,
        locale: 'es',
        appearance: {
          theme: 'stripe',
          variables: {
            colorPrimary: '#d1502a',
            colorText: '#1a1a17',
            borderRadius: '10px',
            fontFamily: 'Archivo, system-ui, sans-serif',
          },
        },
      }}
    >
      <Form clientSecret={clientSecret} planId={planId} label={label} onReady={onReady} onLoadError={onLoadError} onDone={onDone} onFailed={onFailed} />
    </Elements>
  );
}

function Form({
  clientSecret,
  planId,
  label,
  onReady,
  onLoadError,
  onDone,
  onFailed,
}: {
  clientSecret: string;
  planId?: string;
  label: string;
  onReady: () => void;
  onLoadError: () => void;
  /** With how the API answered: `processing` when the first charge is still with Stripe. */
  onDone: (kind: string) => void;
  /** The API refused (the charge did not go through): the page offers a fresh form for another card. */
  onFailed: (message: string) => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true);
    setProblem(null);
    try {
      // On the SetupIntent before it is confirmed, so Stripe's webhook knows the plan even if this page closes.
      if (planId) await billingCall(`/setup-intent/${clientSecret.split('_secret_')[0]}/plan`, { method: 'PUT', body: JSON.stringify({ planId }) });
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'Algo salió mal.');
      setBusy(false);
      return;
    }
    const { error, setupIntent } = await stripe.confirmSetup({
      elements,
      confirmParams: { return_url: window.location.href },
      redirect: 'if_required',
    });
    if (error || !setupIntent) {
      setProblem(error?.message ?? 'No pudimos guardar la tarjeta.');
      setBusy(false);
      return;
    }
    try {
      const r = await billingCall<{ result: { kind: string } }>('/subscribe', {
        method: 'POST',
        body: JSON.stringify({ setupIntentId: setupIntent.id }),
      });
      onDone(r.result.kind);
    } catch (err) {
      // A SetupIntent confirmed once cannot be confirmed again: the page starts over with a new one.
      onFailed(err instanceof Error ? err.message : 'Algo salió mal.');
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <PaymentElement
        onReady={onReady}
        onLoadError={onLoadError}
        options={{
          layout: 'tabs',
          wallets: { applePay: 'never', googlePay: 'never', link: 'never' },
        }}
      />
      {problem ? <p className="text-sm text-accent-dark">{problem}</p> : null}
      <Button type="submit" className="w-full" disabled={!stripe || busy}>
        {busy ? 'Procesando…' : label}
      </Button>
    </form>
  );
}
