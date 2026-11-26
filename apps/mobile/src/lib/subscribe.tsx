import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '../components/confirm';
import { fetchMe } from './me';
import type { Me } from './types';
import { OfflineError, openOnWeb } from './web-checkout';

/**
 * «Suscríbete», from wherever it is: opens the payment page on the web (an
 * in-app browser) right away, no screen of our own in between. Back from the
 * page with the deed done, `/suscripcion` says what the member has now; a sheet
 * closed by hand just leaves them where they were, unless a plan appeared
 * meanwhile (paid, then closed before the page returned). Without network, a
 * dialog says so. Render `dialog` somewhere in the screen.
 */
export function useSubscribe() {
  const router = useRouter();
  const qc = useQueryClient();
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<{ title: string; message: string } | null>(null);

  const subscribe = async () => {
    if (opening) return;
    setOpening(true);
    const hadPlan = Boolean(qc.getQueryData<Me>(['me'])?.entitlement.plan);
    try {
      const status = await openOnWeb('/pagar');
      // What the member has now comes from /me, never from the page.
      const fresh = await qc.fetchQuery({ queryKey: ['me'], queryFn: fetchMe, staleTime: 0 });
      const subscribed = status === 'suscrito' || (!hadPlan && Boolean(fresh.entitlement.plan));
      if (subscribed || status === 'procesando') {
        // Everything loaded without access (the rutinas without their videos) loads again.
        void qc.invalidateQueries();
        router.push({ pathname: '/(app)/suscripcion', params: { estado: subscribed ? 'suscrito' : 'procesando' } });
      }
    } catch (e) {
      setProblem(
        e instanceof OfflineError
          ? { title: 'Sin conexión', message: 'Para suscribirte necesitas conexión a internet.' }
          : { title: 'No pudimos abrir el pago', message: e instanceof Error ? e.message : 'Intenta de nuevo en un momento.' },
      );
    } finally {
      setOpening(false);
    }
  };

  const dialog = (
    <ConfirmDialog
      visible={!!problem}
      title={problem?.title ?? ''}
      message={problem?.message ?? ''}
      actions={[{ label: 'Entendido', style: 'cancel' }]}
      onClose={() => setProblem(null)}
    />
  );
  return { subscribe, opening, dialog };
}
