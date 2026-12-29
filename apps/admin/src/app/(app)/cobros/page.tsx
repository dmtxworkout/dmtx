'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatDateEs } from '@/lib/utils';
import { PAYMENT_STATUS, invoiceBadge, money } from '@/lib/payments';
import { PageHeader } from '@/components/ui/page-header';
import { ListBody, TableHead, TableLabels, rowClass } from '@/components/ui/data-table';
import { StatCard } from '@/components/ui/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Loader } from '@/components/ui/gorilla-loader';
import { toast } from '@/components/ui/toast';

const COLS = 'grid-cols-[110px_110px_minmax(0,2fr)_100px_120px_minmax(0,1.5fr)] items-center gap-3 px-4';
const FILTERS = [
  { key: '', label: 'Todas' },
  { key: 'paid', label: 'Pagadas' },
  { key: 'open', label: 'Pendientes' },
  { key: 'uncollectible', label: 'Incobrables' },
  { key: 'refunded', label: 'Reembolsadas' },
  { key: 'void', label: 'Anuladas' },
];

/**
 * «Cobros»: every invoice issued (a period that came due: the first charge, each
 * renewal), newest first, with how collecting it went, and this month's numbers.
 * Charges run by themselves each day; «Cobrar ahora» runs today's at once.
 */
export default function CobrosPage() {
  // useSearchParams needs a Suspense boundary above it for the build's static pass.
  return (
    <Suspense fallback={null}>
      <Cobros />
    </Suspense>
  );
}

function Cobros() {
  const router = useRouter();
  const qc = useQueryClient();
  // The Panel links here with a filter on (`?estado=open`).
  const asked = useSearchParams().get('estado');
  const [status, setStatus] = useState(FILTERS.some((f) => f.key === asked) ? asked! : '');
  const q = useInfiniteQuery({
    queryKey: ['invoices', status],
    queryFn: ({ pageParam }) =>
      api.subscriptions.invoices({ status: status || undefined, before: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.hasMore ? last.data[last.data.length - 1]?.issuedAt : undefined,
    placeholderData: keepPreviousData,
  });
  const run = useMutation({
    mutationFn: () => api.subscriptions.chargeDue(),
    onSuccess: (r) => {
      toast(
        r.due
          ? `${r.charged} cobrados, ${r.failed} rechazados${r.pending ? `, ${r.pending} en proceso` : ''}${r.canceled ? `, ${r.canceled} cancelados` : ''}`
          : 'No hay cobros pendientes hoy',
      );
      void qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (e) => toast(e instanceof Error ? e.message : 'No se pudo cobrar', 'error'),
  });

  if (q.isLoading) return <Loader className="flex-1" />;
  if (q.isError || !q.data)
    return <div className="p-10 text-center text-sm text-accent-dark">Ocurrió un error.</div>;

  const first = q.data.pages[0]!;
  const rows = q.data.pages.flatMap((p) => p.data);
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader
        title="Cobros"
        actions={
          <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate()}>
            {run.isPending ? 'Cobrando…' : 'Cobrar ahora'}
          </Button>
        }
      />
      <ListBody>
        <div className="grid grid-cols-4 gap-3 pt-5">
          <StatCard label="Ingresos del mes" value={money(first.month.revenue)} />
          <StatCard label="Suscriptores que pagan" value={String(first.subscribers.paying)} />
          <StatCard label="En prueba con tarjeta" value={String(first.subscribers.trialWithCard)} />
          <StatCard
            label="Facturas pendientes"
            value={String(first.month.open)}
            delta={first.month.failed ? `${first.month.failed} rechazos este mes` : undefined}
            deltaTone="neg"
          />
        </div>

        <div className="mt-6 flex gap-2">
          {FILTERS.map((f) => (
            <Chip key={f.key} active={status === f.key} onClick={() => setStatus(f.key)}>
              {f.label}
            </Chip>
          ))}
        </div>

        <div>
          <TableHead cols={COLS}>
            <TableLabels labels={['Fecha', 'Factura', 'Usuario', 'Total', 'Estado', 'Detalle']} right={[3]} />
          </TableHead>
          {rows.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">Todavía no hay facturas.</div>
          ) : (
            rows.map((i) => {
              const s = invoiceBadge(i);
              const last = i.attempts[0];
              const detail =
                i.status === 'paid' && i.periodEnd
                  ? `Cubre hasta ${formatDateEs(i.periodEnd)}`
                  : last && last.status !== 'succeeded'
                    ? `${i.attempts.length > 1 ? `${i.attempts.length} intentos · ` : ''}${PAYMENT_STATUS[last.status]?.label ?? last.status}${last.failureReason ? `: ${last.failureReason}` : ''}`
                    : '';
              return (
                <div
                  key={i.id}
                  onClick={() => router.push(`/usuarios/${i.userId}`)}
                  className={rowClass(COLS)}
                >
                  <span className="font-mono text-[12px] text-muted">
                    {formatDateEs(i.paidAt ?? i.issuedAt)}
                  </span>
                  <span className="font-mono text-[12px] text-ink-2">{i.number}</span>
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-ink">{i.name || '—'}</div>
                    <div className="truncate font-mono text-[11px] text-muted">{i.email}</div>
                  </div>
                  <span className="text-right font-semibold tabular-nums">
                    {money(i.total, i.currency)}
                  </span>
                  <span>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </span>
                  <span className="truncate text-[12px] text-muted">{detail}</span>
                </div>
              );
            })
          )}
        </div>
        {q.hasNextPage ? (
          <div className="mt-4 text-center">
            <Button
              variant="ghost"
              disabled={q.isFetchingNextPage}
              onClick={() => void q.fetchNextPage()}
            >
              {q.isFetchingNextPage ? 'Cargando…' : 'Ver más'}
            </Button>
          </div>
        ) : null}
      </ListBody>
    </div>
  );
}
