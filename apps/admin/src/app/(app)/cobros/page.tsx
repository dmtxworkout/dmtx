'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatDateEs } from '@/lib/utils';
import { PAYMENT_STATUS, money } from '@/lib/payments';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Loader } from '@/components/ui/gorilla-loader';
import { toast } from '@/components/ui/toast';

const COLS = 'grid-cols-[110px_minmax(0,2fr)_100px_120px_minmax(0,1.5fr)] items-center gap-3 px-4';
const FILTERS = [
  { key: '', label: 'Todos' },
  { key: 'succeeded', label: 'Pagados' },
  { key: 'failed', label: 'Rechazados' },
  { key: 'pending', label: 'En proceso' },
  { key: 'refunded', label: 'Reembolsados' },
];

/**
 * «Cobros»: every charge we've made (or tried) with Stripe, newest first, and
 * this month's numbers. Charges run by themselves each day; «Cobrar ahora» runs
 * today's at once.
 */
export default function CobrosPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const q = useInfiniteQuery({
    queryKey: ['payments', status],
    queryFn: ({ pageParam }) =>
      api.subscriptions.payments({ status: status || undefined, before: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.hasMore ? last.data[last.data.length - 1]?.createdAt : undefined,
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
      void qc.invalidateQueries({ queryKey: ['payments'] });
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
      <PageHeader title="Cobros" subtitle="Lo que cobramos con Stripe">
        <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate()}>
          {run.isPending ? 'Cobrando…' : 'Cobrar ahora'}
        </Button>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-8 pb-10 pt-[22px]">
        <div className="grid grid-cols-4 gap-3">
          <StatCard label="Ingresos del mes" value={money(first.month.revenue)} />
          <StatCard label="Suscriptores que pagan" value={String(first.subscribers.paying)} />
          <StatCard label="En prueba con tarjeta" value={String(first.subscribers.trialWithCard)} />
          <StatCard
            label="Con cobro pendiente"
            value={String(first.subscribers.pastDue)}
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

        <div className="mt-3 overflow-hidden rounded-xl border border-line bg-surface">
          <div
            className={`grid border-b border-line bg-surface-2 py-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-muted-2 ${COLS}`}
          >
            <span>Fecha</span>
            <span>Usuario</span>
            <span className="text-right">Monto</span>
            <span>Estado</span>
            <span>Detalle</span>
          </div>
          {rows.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">Todavía no hay cobros.</div>
          ) : (
            rows.map((p) => {
              const s = PAYMENT_STATUS[p.status] ?? { label: p.status, tone: 'neutral' as const };
              return (
                <div
                  key={p.id}
                  onClick={() => router.push(`/usuarios/${p.userId}`)}
                  className={`grid cursor-pointer border-b border-line-2 py-2.5 text-sm transition-colors last:border-b-0 hover:bg-surface-2 ${COLS}`}
                >
                  <span className="font-mono text-[12px] text-muted">
                    {formatDateEs(p.createdAt)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-ink">{p.name || '—'}</div>
                    <div className="truncate font-mono text-[11px] text-muted">{p.email}</div>
                  </div>
                  <span className="text-right font-semibold tabular-nums">
                    {money(p.amount, p.currency)}
                  </span>
                  <span>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </span>
                  <span className="truncate text-[12px] text-muted">
                    {p.status === 'succeeded' && p.periodEnd
                      ? `Cubre hasta ${formatDateEs(p.periodEnd)}`
                      : p.failureReason
                        ? `Intento ${p.attempt} · ${p.failureReason}`
                        : p.attempt > 1
                          ? `Intento ${p.attempt}`
                          : ''}
                  </span>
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
      </div>
    </div>
  );
}
