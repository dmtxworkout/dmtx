'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatMoney, historyLabel, planLabel } from '@/lib/user-access';
import { formatDateEs } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { ListBody, TableHead, TableLabels, rowClass } from '@/components/ui/data-table';
import { Loader } from '@/components/ui/gorilla-loader';

const COLS = 'grid-cols-[minmax(0,1.2fr)_120px_100px_130px_130px_24px] items-center gap-3 px-4';

/** A member's subscription episodes, newest first, as a table; a row opens the episode. */
export function SubscriptionHistory({ userId }: { userId: string }) {
  const router = useRouter();
  const q = useQuery({ queryKey: ['admin-user', userId], queryFn: () => api.subscriptions.user(userId) });
  const history = q.data?.history ?? [];

  // The breadcrumb names the user, so the page waits for them whole.
  if (q.isLoading) return <Loader className="flex-1" />;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex min-h-14 items-center border-b border-line bg-surface px-7">
        <h1 className="flex min-w-0 items-center gap-2 font-mono text-xs font-medium text-muted">
          <Link href="/usuarios" className="hover:text-ink-2">
            Usuarios
          </Link>
          <span>/</span>
          <Link href={`/usuarios/${userId}`} className="truncate hover:text-ink-2">
            {q.data?.name || 'Detalle'}
          </Link>
          <span>/</span>
          <span className="text-[13px] font-semibold text-ink">Suscripciones</span>
        </h1>
      </header>

      {q.isError || !q.data ? (
        <div className="p-10 text-center text-sm text-accent-dark">No encontrado.</div>
      ) : (
        <ListBody>
          <TableHead cols={COLS}>
            <TableLabels labels={['Tipo', 'Estado', 'Precio', 'Desde', 'Hasta', '']} right={[2]} />
          </TableHead>
          {history.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">Sin suscripciones.</div>
          ) : (
            history.map((h, i) => {
              const hl = historyLabel(h);
              // Where it ended, or where it is due to: a trial's end, a paid period's end, nothing for free-for-good.
              const until = h.endedAt ?? h.currentPeriodEnd ?? h.trialEnd;
              return (
                <div key={h.id} onClick={() => router.push(`/usuarios/${userId}/suscripciones/${h.id}`)} className={rowClass(COLS)}>
                  <span className="truncate font-semibold text-ink">{planLabel(h)}</span>
                  <span>
                    <Badge tone={hl.tone}>{hl.label}</Badge>
                  </span>
                  <span className="text-right font-mono text-[12px] tabular-nums text-ink-2">{h.unitAmount > 0 ? formatMoney(h.unitAmount, h.currency) : '—'}</span>
                  <span className="font-mono text-[12px] text-muted">{h.startedAt ? formatDateEs(h.startedAt) : '—'}</span>
                  <span className="font-mono text-[12px] text-muted">{until ? formatDateEs(until) : i === 0 ? 'Sin fin' : '—'}</span>
                  <span className="text-right text-faint-2">›</span>
                </div>
              );
            })
          )}
        </ListBody>
      )}
    </div>
  );
}
