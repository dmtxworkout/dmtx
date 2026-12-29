'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/auth-client';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Loader } from '@/components/ui/gorilla-loader';
import { Logo } from '@/components/ui/logo';
import { returnToApp } from '../pagar/return-url';
import { CardForm, billingCall, longDate, money, priceLine, type Billing } from '../pagar/billing';

const INVOICE_STATUS: Record<string, { label: string; tone: string }> = {
  paid: { label: 'Pagada', tone: 'text-ink-3' },
  open: { label: 'Pendiente de cobro', tone: 'text-accent-dark' },
  uncollectible: { label: 'No se pudo cobrar', tone: 'text-accent-dark' },
  void: { label: 'Anulada', tone: 'text-ink-3' },
};

/**
 * The member's subscription, opened from the app («Tarjeta y pago»): what they
 * pay and when, the card (and changing it), the charges so far, and canceling
 * (access lasts until the paid time ends) or resuming. Who isn't subscribed goes
 * on to /pagar. One loader, then the page whole.
 */
export default function Cuenta() {
  const router = useRouter();
  const { data: session, isPending } = useSession();
  const [billing, setBilling] = useState<Billing | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [changing, setChanging] = useState<{ clientSecret: string | null; ready: boolean } | null>(
    null,
  );
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      billingCall<Billing>('')
        .then((b) => (b.subscribed ? setBilling(b) : router.replace('/pagar')))
        .catch((e: Error) => setProblem(e.message)),
    [router],
  );
  useEffect(() => {
    if (session) void load();
  }, [session, load]);

  const startChange = () => {
    setNotice(null);
    setChanging({ clientSecret: null, ready: false });
    billingCall<{ clientSecret: string }>('/setup-intent', { method: 'POST' })
      .then((r) => setChanging({ clientSecret: r.clientSecret, ready: false }))
      .catch((e: Error) => setProblem(e.message));
  };

  const setRenewal = async (cancel: boolean) => {
    setBusy(true);
    try {
      await billingCall(cancel ? '/cancel' : '/resume', { method: 'POST' });
      await load();
      setNotice(cancel ? 'Cancelamos tu suscripción.' : 'Tu suscripción sigue activa.');
      setConfirmCancel(false);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Algo salió mal.');
    } finally {
      setBusy(false);
    }
  };

  if (!isPending && !session) {
    return (
      <Card className="mt-8 px-6 py-7 text-center">
        <h1 className="text-[20px] font-bold tracking-[-0.02em]">Abre esta página desde la app</h1>
        <p className="mt-2 text-sm text-ink-3">En la app de DMTX, entra a Perfil → Suscripción.</p>
      </Card>
    );
  }
  if (problem) return <p className="mt-8 text-center text-sm text-accent-dark">{problem}</p>;
  if (!billing) return <Loader className="min-h-[80dvh]" />;

  const b = billing;
  const status = b.endsAt
    ? `Cancelada. Tienes acceso hasta el ${longDate(b.endsAt)}.`
    : b.status === 'past_due'
      ? `No pudimos cobrar tu última renovación. Lo intentaremos de nuevo el ${b.nextChargeDate ? longDate(b.nextChargeDate) : 'próximo día'}; cambia tu tarjeta para evitarlo.`
      : b.trialEndsAt
        ? `Prueba gratis hasta el ${longDate(b.trialEndsAt)}. Tu primer cobro será ese día.`
        : b.nextChargeDate
          ? `Próximo cobro: ${longDate(b.nextChargeDate)}.`
          : 'Activa.';

  return (
    <div className="flex flex-col gap-4">
      <Logo className="mx-auto mb-4 h-12" />
      {notice ? (
        <p className="rounded-xl bg-surface px-4 py-3 text-center text-sm font-medium">{notice}</p>
      ) : null}

      <Card className="px-6 py-6">
        <p className="font-mono text-[11px] uppercase tracking-wider text-ink-3">Tu suscripción</p>
        <h1 className="mt-2 text-[26px] font-bold tracking-[-0.02em]">{b.price ? priceLine(b.price) : null}</h1>
        <p
          className={`mt-1.5 text-sm leading-6 ${b.status === 'past_due' ? 'text-accent-dark' : 'text-ink-3'}`}
        >
          {status}
        </p>
      </Card>

      {changing ? (
        <Card className="min-h-[280px] px-6 py-6">
          <p className="mb-4 text-sm font-semibold">Nueva tarjeta</p>
          {changing.clientSecret ? (
            <CardForm
              clientSecret={changing.clientSecret}
              label="Guardar tarjeta"
              onReady={() => setChanging((c) => (c ? { ...c, ready: true } : c))}
              onLoadError={() => setProblem('No pudimos cargar el formulario de la tarjeta.')}
              key={changing.clientSecret}
              onDone={() => {
                setChanging(null);
                void load().then(() => setNotice('Guardamos tu nueva tarjeta.'));
              }}
              // The card was kept but the pending charge did not go through:
              // say so and offer a fresh form (a confirmed SetupIntent cannot be reused).
              onFailed={(message) => {
                startChange();
                setNotice(`${message} Prueba con otra tarjeta.`);
                void load();
              }}
            />
          ) : null}
          <button
            type="button"
            onClick={() => setChanging(null)}
            className="mt-3 w-full text-center text-sm text-ink-3"
          >
            Cancelar
          </button>
        </Card>
      ) : b.card ? (
        <Card className="flex items-center justify-between px-6 py-5">
          <div>
            <p className="text-sm font-semibold capitalize">
              {b.card.brand} •••• {b.card.last4}
            </p>
            {b.card.expMonth ? (
              <p className="text-xs text-ink-3">
                Vence {String(b.card.expMonth).padStart(2, '0')}/{b.card.expYear}
              </p>
            ) : null}
          </div>
          <Button variant="outline" onClick={startChange}>
            Cambiar
          </Button>
        </Card>
      ) : null}

      {b.invoices.length ? (
        <Card className="px-6 py-5">
          <p className="mb-2 font-mono text-[11px] uppercase tracking-wider text-ink-3">Facturas</p>
          <ul className="divide-y divide-line">
            {b.invoices.map((i) => {
              const s = i.amountRefunded > 0 ? { label: 'Reembolsada', tone: 'text-ink-3' } : (INVOICE_STATUS[i.status] ?? { label: i.status, tone: 'text-ink-3' });
              return (
                <li key={i.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block">{longDate(i.paidAt ?? i.issuedAt)}</span>
                    <span className="block font-mono text-[11px] text-ink-3">
                      Nº {i.number}
                      {i.periodEnd ? ` · cubre hasta el ${longDate(i.periodEnd)}` : ''}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-baseline gap-3">
                    <span className={`text-xs ${s.tone}`}>{s.label}</span>
                    <span className="font-semibold tabular-nums">{money(i.total, i.currency)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}

      {b.endsAt ? (
        <Button className="w-full" disabled={busy} onClick={() => void setRenewal(false)}>
          {busy ? 'Un momento…' : 'Reanudar suscripción'}
        </Button>
      ) : confirmCancel ? (
        <Card className="px-6 py-5">
          <p className="text-sm leading-6">
            {b.trialEndsAt
              ? `No se te cobrará nada. Sigues con acceso hasta el ${longDate(b.trialEndsAt)}.`
              : `No se renovará. Sigues con acceso hasta el ${b.nextChargeDate ? longDate(b.nextChargeDate) : 'fin de tu periodo'}.`}
          </p>
          <div className="mt-4 flex gap-3">
            <Button variant="outline" className="flex-1" onClick={() => setConfirmCancel(false)}>
              No, seguir
            </Button>
            <Button
              variant="destructive"
              className="flex-1"
              disabled={busy}
              onClick={() => void setRenewal(true)}
            >
              {busy ? 'Un momento…' : 'Sí, cancelar'}
            </Button>
          </div>
        </Card>
      ) : null}

      <Button
        className="w-full"
        variant={b.endsAt ? 'outline' : 'default'}
        onClick={() => window.location.assign(returnToApp('cuenta'))}
      >
        Volver a la app
      </Button>
      {!b.endsAt && !confirmCancel ? (
        <button
          type="button"
          onClick={() => setConfirmCancel(true)}
          className="mt-1 text-center text-sm text-ink-3 underline-offset-2 hover:underline"
        >
          Cancelar suscripción
        </button>
      ) : null}
    </div>
  );
}
