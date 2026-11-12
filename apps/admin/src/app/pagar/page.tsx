'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { loadStripe } from '@stripe/stripe-js';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { useSession } from '@/lib/auth-client';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Loader } from '@/components/ui/gorilla-loader';
import { returnToApp } from './return-url';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';
const stripePromise = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
  ? loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)
  : null;

interface Billing {
  price: { amountCents: number; currency: string; intervalUnit: string; intervalCount: number };
  trialEndsAt: string | null;
  subscribed: boolean;
  card: { brand: string | null; last4: string; expMonth: number | null; expYear: number | null } | null;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}/api/app/me/billing${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? 'Algo salió mal. Intenta de nuevo.');
  return body;
}

// [each one, every N]: «$9.99 al mes», «$49.99 cada 6 meses».
const UNIT: Record<string, [string, string]> = {
  day: ['al día', 'días'],
  week: ['a la semana', 'semanas'],
  month: ['al mes', 'meses'],
  year: ['al año', 'años'],
};

function priceLine(p: Billing['price']): string {
  const amount = new Intl.NumberFormat('es', { style: 'currency', currency: p.currency.toUpperCase() }).format(p.amountCents / 100);
  const [one, many] = UNIT[p.intervalUnit] ?? [p.intervalUnit, p.intervalUnit];
  return p.intervalCount === 1 ? `${amount} ${one}` : `${amount} cada ${p.intervalCount} ${many}`;
}

const longDate = (iso: string) => new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Subscribing, opened from the app in an in-app browser with the member signed
 * in. Stripe's card form saves the card (a SetupIntent); the API then subscribes:
 * in the free trial nothing is charged until it ends, otherwise the first period
 * is charged now. Done, it goes back to the app, which closes this sheet.
 */
export default function Pagar() {
  const { data: session, isPending } = useSession();
  const [billing, setBilling] = useState<Billing | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);

  useEffect(() => {
    if (!session) return;
    call<Billing>('')
      .then(setBilling)
      .catch((e: Error) => setProblem(e.message));
  }, [session]);

  if (isPending || (session && !billing && !problem)) return <Loader className="min-h-[50dvh]" />;
  if (!session) {
    return (
      <Card className="px-6 py-7 text-center">
        <h1 className="text-[20px] font-bold tracking-[-0.02em]">Abre esta página desde la app</h1>
        <p className="mt-2 text-sm text-ink-3">Para suscribirte, toca «Suscribirme» en la app de DMTX.</p>
      </Card>
    );
  }
  if (!billing) return <p className="text-center text-sm text-accent-dark">{problem}</p>;

  const showForm = !billing.subscribed || changing;
  return (
    <div className="flex flex-col gap-4">
      <Card className="px-6 py-6">
        <p className="font-mono text-[11px] uppercase tracking-wider text-ink-3">Suscripción DMTX</p>
        <h1 className="mt-2 text-[26px] font-bold tracking-[-0.02em]">{priceLine(billing.price)}</h1>
        <p className="mt-1.5 text-sm leading-6 text-ink-3">
          {billing.subscribed
            ? 'Ya estás suscrito. Tienes acceso a todas las rutinas, programas y skills.'
            : billing.trialEndsAt
              ? `Hoy no se cobra nada. Tu primer cobro será el ${longDate(billing.trialEndsAt)}, cuando termine tu prueba gratis.`
              : 'Se cobra hoy y se renueva solo. Cancela cuando quieras.'}
        </p>
      </Card>

      {billing.subscribed && billing.card && !changing ? (
        <Card className="flex items-center justify-between px-6 py-5">
          <div>
            <p className="text-sm font-semibold capitalize">
              {billing.card.brand} •••• {billing.card.last4}
            </p>
            {billing.card.expMonth ? (
              <p className="text-xs text-ink-3">
                Vence {String(billing.card.expMonth).padStart(2, '0')}/{billing.card.expYear}
              </p>
            ) : null}
          </div>
          <Button variant="outline" onClick={() => setChanging(true)}>
            Cambiar
          </Button>
        </Card>
      ) : null}

      {showForm ? (
        stripePromise ? (
          <CardForm
            label={billing.subscribed ? 'Guardar tarjeta' : billing.trialEndsAt ? 'Suscribirme' : `Pagar y suscribirme`}
            onDone={() => window.location.assign(returnToApp(billing.subscribed ? 'tarjeta' : 'suscrito'))}
          />
        ) : (
          <p className="text-center text-sm text-accent-dark">Falta configurar Stripe.</p>
        )
      ) : (
        <Button className="w-full" onClick={() => window.location.assign(returnToApp('listo'))}>
          Volver a la app
        </Button>
      )}
    </div>
  );
}

/** Stripe's card form on a fresh SetupIntent. */
function CardForm({ label, onDone }: { label: string; onDone: () => void }) {
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    call<{ clientSecret: string }>('/setup-intent', { method: 'POST' })
      .then((r) => setClientSecret(r.clientSecret))
      .catch((e: Error) => setProblem(e.message));
  }, []);

  if (problem) return <p className="text-center text-sm text-accent-dark">{problem}</p>;
  if (!clientSecret) return <Loader className="min-h-[200px]" />;
  return (
    <Elements
      stripe={stripePromise}
      options={{
        clientSecret,
        locale: 'es',
        appearance: {
          theme: 'stripe',
          variables: { colorPrimary: '#d1502a', colorText: '#1a1a17', borderRadius: '10px', fontFamily: 'Archivo, system-ui, sans-serif' },
        },
      }}
    >
      <Form label={label} onDone={onDone} />
    </Elements>
  );
}

function Form({ label, onDone }: { label: string; onDone: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true);
    setProblem(null);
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
      await call('/subscribe', { method: 'POST', body: JSON.stringify({ setupIntentId: setupIntent.id }) });
      onDone();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'Algo salió mal.');
      setBusy(false);
    }
  };

  return (
    <Card className="px-6 py-6">
      <form onSubmit={submit} className="flex flex-col gap-5">
        <PaymentElement options={{ layout: 'tabs', wallets: { applePay: 'never', googlePay: 'never', link: 'never' } }} />
        {problem ? <p className="text-sm text-accent-dark">{problem}</p> : null}
        <Button type="submit" className="w-full" disabled={!stripe || busy}>
          {busy ? 'Procesando…' : label}
        </Button>
        <p className="text-center text-xs leading-5 text-ink-3">Pago seguro con Stripe. DMTX no guarda los datos de tu tarjeta.</p>
      </form>
    </Card>
  );
}
