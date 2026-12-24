'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/auth-client';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Loader } from '@/components/ui/gorilla-loader';
import { Logo } from '@/components/ui/logo';
import { returnToApp } from './return-url';
import { CardForm, billingCall, longDate, priceLine, stripePromise, type Billing } from './billing';

/**
 * Subscribing, opened from the app in an in-app browser with the member signed
 * in. Stripe's card form saves the card (a SetupIntent); the API then subscribes:
 * in the free trial nothing is charged until it ends, otherwise the first period
 * is charged now. Done, it goes back to the app, which closes this sheet.
 * Who's already subscribed goes on to /cuenta.
 *
 * One loader while the session, the price, the SetupIntent and Stripe's form
 * all get ready; then the page shows whole.
 */
export default function Pagar() {
  const router = useRouter();
  const { data: session, isPending } = useSession();
  const [billing, setBilling] = useState<Billing | null>(null);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [formReady, setFormReady] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The first charge is still with Stripe (rare with cards): the API finishes
  // subscribing when it lands, so the page says so instead of «listo».
  const [processing, setProcessing] = useState(false);
  // The charge was refused (a declined card): said above a fresh form. A
  // SetupIntent confirmed once cannot be confirmed again, so a new one is made.
  const [chargeProblem, setChargeProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    billingCall<Billing>('')
      .then((b) => (b.subscribed ? router.replace('/cuenta') : setBilling(b)))
      .catch((e: Error) => setProblem(e.message));
  }, [session, router]);

  useEffect(() => {
    if (!billing || clientSecret) return;
    billingCall<{ clientSecret: string }>('/setup-intent', { method: 'POST' })
      .then((r) => setClientSecret(r.clientSecret))
      .catch((e: Error) => setProblem(e.message));
  }, [billing, clientSecret]);

  if (!isPending && !session) {
    return (
      <Card className="mt-8 px-6 py-7 text-center">
        <h1 className="text-[20px] font-bold tracking-[-0.02em]">Abre esta página desde la app</h1>
        <p className="mt-2 text-sm text-ink-3">
          Para suscribirte, toca <strong className="font-semibold">Suscribirme</strong> en la app de DMTX.
        </p>
      </Card>
    );
  }
  if (problem) return <p className="mt-8 text-center text-sm text-accent-dark">{problem}</p>;
  if (processing) {
    return (
      <>
        <Logo className="mx-auto mb-8 h-12" />
        <Card className="px-6 py-7 text-center">
          <h1 className="text-[20px] font-bold tracking-[-0.02em]">Pago en proceso</h1>
          <p className="mt-2 text-sm leading-6 text-ink-3">
            Tu banco todavía está procesando el pago. Suele tardar unos minutos. En cuanto se confirme,
            tu suscripción quedará activa sin que tengas que hacer nada más.
          </p>
          <Button className="mt-5 w-full" onClick={() => window.location.assign(returnToApp('procesando'))}>
            Volver a la app
          </Button>
        </Card>
      </>
    );
  }

  const ready = Boolean(billing) && formReady;
  return (
    <>
      {ready ? null : <Loader className="min-h-[80dvh]" />}
      <div
        className={
          ready ? 'flex flex-col gap-4' : 'pointer-events-none invisible absolute inset-x-5'
        }
      >
        {billing ? (
          <>
            <Logo className="mx-auto mb-4 h-12" />
            <Card className="px-6 py-6">
              <p className="font-mono text-[11px] uppercase tracking-wider text-ink-3">
                Suscripción DMTX
              </p>
              <h1 className="mt-2 text-[26px] font-bold tracking-[-0.02em]">
                {priceLine(billing.price)}
              </h1>
              <p className="mt-1.5 text-sm leading-6 text-ink-3">
                {billing.trialEndsAt
                  ? `Hoy no se cobra nada. Tu primer cobro será el ${longDate(billing.trialEndsAt)}, cuando termine tu prueba gratis.`
                  : 'Se cobra hoy y se renueva solo. Cancela cuando quieras.'}
              </p>
            </Card>
            {chargeProblem ? (
              <p className="px-1 text-sm leading-6 text-accent-dark">{chargeProblem} Prueba con otra tarjeta.</p>
            ) : null}
            {stripePromise ? (
              <Card className="min-h-[280px] px-6 py-6">
                {clientSecret ? (
                  <CardForm
                    key={clientSecret}
                    onFailed={(message) => {
                      setChargeProblem(message);
                      setClientSecret(null);
                    }}
                    clientSecret={clientSecret}
                    label={billing.trialEndsAt ? 'Suscribirme' : 'Pagar y suscribirme'}
                    onReady={() => setFormReady(true)}
                    onLoadError={() =>
                      setProblem(
                        'No pudimos cargar el formulario de la tarjeta. Cierra y vuelve a intentarlo.',
                      )
                    }
                    onDone={(kind) =>
                      kind === 'processing' ? setProcessing(true) : window.location.assign(returnToApp('suscrito'))
                    }
                  />
                ) : null}
              </Card>
            ) : (
              <p className="text-center text-sm text-accent-dark">Falta configurar Stripe.</p>
            )}
          </>
        ) : null}
      </div>
    </>
  );
}
