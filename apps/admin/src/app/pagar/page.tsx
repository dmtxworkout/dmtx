'use client';

import { useSession } from '@/lib/auth-client';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Loader } from '@/components/ui/gorilla-loader';
import { returnToApp } from './return-url';

/**
 * Subscribing: the member arrives signed in from the app. For now (phase 1) it
 * only proves the round trip — who's here, and the way back; the card form
 * comes with Stripe.
 */
export default function Pagar() {
  const { data: session, isPending } = useSession();

  if (isPending) return <Loader className="min-h-[50dvh]" />;
  if (!session) {
    return (
      <Card className="px-6 py-7 text-center">
        <h1 className="text-[20px] font-bold tracking-[-0.02em]">Abre esta página desde la app</h1>
        <p className="mt-2 text-sm text-ink-3">
          Para suscribirte, toca «Suscribirme» en la app de DMTX.
        </p>
      </Card>
    );
  }

  return (
    <Card className="px-6 py-7">
      <p className="font-mono text-[11px] uppercase tracking-wider text-ink-3">Suscripción</p>
      <h1 className="mt-2 text-[24px] font-bold tracking-[-0.02em]">Hola, {session.user.name}</h1>
      <p className="mt-2 text-sm leading-6 text-ink-3">
        Aquí vas a agregar tu tarjeta para suscribirte. Muy pronto.
      </p>
      <Button className="mt-6 w-full" onClick={() => window.location.assign(returnToApp('prueba'))}>
        Volver a la app
      </Button>
    </Card>
  );
}
