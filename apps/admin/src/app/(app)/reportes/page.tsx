'use client';

import { Suspense, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import type { RevenueReport } from '@dmtx/api-client';
import { planCadence } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { money, wholeMoney } from '@/lib/payments';
import { dayInEcuador, periodFromUrl, rangeLabel, tickLabel } from '@/lib/period';
import { cn, many } from '@/lib/utils';
import { PeriodFilter } from '@/components/panel/period-filter';
import { Tile } from '@/components/panel/tile';
import { TrendChart } from '@/components/panel/trend-chart';
import { ReportTabs } from '@/components/report-tabs';
import { Button } from '@/components/ui/button';
import { Loader } from '@/components/ui/gorilla-loader';
import { PageHeader } from '@/components/ui/page-header';
import { toast } from '@/components/ui/toast';

// useSearchParams needs a Suspense boundary above it for the build's static pass.
export default function ReportesPage() {
  return (
    <Suspense fallback={null}>
      <Ingresos />
    </Suspense>
  );
}

/** The money of a period: how much, from which plans, first charges against renewals, who cancels and what the bank refused. */
function Ingresos() {
  const router = useRouter();
  const period = periodFromUrl(useSearchParams(), '12m');
  const q = useQuery({
    queryKey: ['revenue-report', period.from, period.to],
    queryFn: () => api.reports.revenue(period.from, period.to),
    placeholderData: keepPreviousData,
  });
  const csv = useMutation({
    mutationFn: () => api.reports.revenueCharges(period.from, period.to),
    onSuccess: ({ from, to, charges }) =>
      downloadCsv(`cobros-${from}-a-${to}.csv`, [
        ['Fecha', 'Factura', 'Nombre', 'Correo', 'Plan', 'Cubre desde', 'Cubre hasta', 'Precio', 'Descuento', 'Cobrado', 'Reembolsado', 'Neto', 'Moneda'],
        ...charges.map((c) => [
          dayInEcuador(c.paidAt),
          c.number,
          c.name,
          c.email,
          c.plan,
          c.periodStart && dayInEcuador(c.periodStart),
          c.periodEnd && dayInEcuador(c.periodEnd),
          c.subtotal / 100,
          c.discount / 100,
          c.paid / 100,
          c.refunded / 100,
          (c.paid - c.refunded) / 100,
          c.currency.toUpperCase(),
        ]),
      ]),
    onError: (e) => toast(e instanceof Error ? e.message : 'No se pudo descargar', 'error'),
  });

  if (q.isLoading) return <Loader className="flex-1" />;
  if (!q.data) return <div className="p-10 text-center text-sm text-accent-dark">Ocurrió un error.</div>;
  const d = q.data;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader
        title="Reportes"
        actions={
          <div className="flex items-center gap-3">
            <p className="text-right text-[13px] text-ink-3">
              {period.preset && `${rangeLabel(d.from, d.to)}, `}
              {period.preset ? 'comparado' : 'Comparado'} con {rangeLabel(d.previousFrom, d.previousTo)}
            </p>
            <PeriodFilter period={period} onChange={(query) => router.replace(`/reportes?${query}`, { scroll: false })} />
            <Button variant="outline" disabled={csv.isPending || q.isPlaceholderData || d.revenue.charges === 0} onClick={() => csv.mutate()}>
              {csv.isPending ? 'Descargando…' : 'Descargar CSV'}
            </Button>
          </div>
        }
      >
        <ReportTabs current="ingresos" />
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-10 pt-5">
        <div className={cn('flex flex-col gap-3.5 transition-opacity', q.isPlaceholderData && 'opacity-60')} aria-busy={q.isPlaceholderData}>
          <Numbers d={d} />
          <TrendChart
            title={`Ingresos ${{ day: 'por día', week: 'por semana', month: 'por mes' }[d.bucket]}`}
            measure="Ingresos"
            form="columns"
            points={d.series.map((p) => ({
              key: p.from,
              tick: tickLabel(p.from, d.bucket),
              label: rangeLabel(p.from, p.to),
              value: p.revenue,
              note: p.charges ? many(p.charges, 'cobro', 'cobros') : undefined,
            }))}
            format={money}
            formatTick={wholeMoney}
            minStep={100}
            empty="No hubo cobros en estas fechas."
          />
          <Plans d={d} />
          <Kinds d={d} />
        </div>
      </div>
    </div>
  );
}

/** Who left, out of everyone who was subscribed at some point of the period; null when nobody was. */
const leaving = (s: { atStart: number; joined: number; left: number }) => (s.atStart + s.joined > 0 ? (s.left / (s.atStart + s.joined)) * 100 : undefined);
const percent = (n: number) => `${n.toLocaleString('es-US', { maximumFractionDigits: 1 })}%`;

function Numbers({ d }: { d: RevenueReport }) {
  const gone = leaving(d.subscribers);
  const { monthly, refused } = d;
  return (
    <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
      <Tile label="Ingresos" value={money(d.revenue.total)} now={d.revenue.total} before={d.revenue.previous} show={money}>
        {many(d.revenue.charges, 'cobro', 'cobros')}
        {d.revenue.refunded > 0 && `, ${money(d.revenue.refunded)} reembolsados`}
      </Tile>
      <Tile label="Ingreso mensual" value={money(monthly.total)} moved="Lo que suman al mes los suscriptores de hoy">
        {monthly.subscribers > 0 ? `${many(monthly.subscribers, 'suscriptor', 'suscriptores')}, ${money(Math.round(monthly.total / monthly.subscribers))} en promedio` : 'Nadie tiene un cobro por delante'}
      </Tile>
      <Tile label="Cancelaciones" value={gone === undefined ? '—' : percent(gone)} now={gone} before={leaving(d.previousSubscribers)} show={percent} percent={false} goodUp={false}>
        {many(d.subscribers.left, 'baja', 'bajas')} de {many(d.subscribers.atStart + d.subscribers.joined, 'suscriptor', 'suscriptores')}
      </Tile>
      <Tile label="Cobros rechazados" value={refused.total.toLocaleString('es-US')} now={refused.total} before={refused.previous} goodUp={false}>
        {refused.total === 0
          ? 'Ninguno en estas fechas'
          : [
              refused.recovered > 0 && `${refused.recovered} se ${refused.recovered === 1 ? 'cobró' : 'cobraron'} después`,
              refused.retrying > 0 && `${money(refused.owed)} por cobrar`,
              refused.total > refused.recovered + refused.retrying && `${refused.total - refused.recovered - refused.retrying} sin cobrar`,
            ]
              .filter(Boolean)
              .join(', ')}
      </Tile>
    </div>
  );
}

const HEAD = 'border-t border-line-3 py-2 text-[12px] font-semibold text-ink-3';
const CELL = 'border-t border-line-3 py-2.5 text-sm tabular-nums';

function Table({ title, heads, children }: { title: string; heads: string[]; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <h2 className="px-[18px] py-3.5 text-[15px] font-bold">{title}</h2>
      <table className="w-full table-fixed">
        <thead>
          <tr>
            {heads.map((h, i) => (
              <th key={h} scope="col" className={cn(HEAD, i === 0 ? 'w-[34%] pl-[18px] text-left' : 'pr-[18px] text-right')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </section>
  );
}

function Row({ name, note, cells }: { name: string; note?: string; cells: string[] }) {
  return (
    <tr>
      <th scope="row" className={cn(CELL, 'truncate pl-[18px] pr-3 text-left font-medium text-ink')}>
        {name}
        {note && <span className="ml-2 text-[13px] font-normal text-ink-3">{note}</span>}
      </th>
      {cells.map((c, i) => (
        <td key={i} className={cn(CELL, 'pr-[18px] text-right', i === 0 ? 'font-semibold text-ink' : 'text-ink-3')}>
          {c}
        </td>
      ))}
    </tr>
  );
}

/** A part of the period's money; nothing to divide when nothing came in. */
const share = (part: number, total: number) => (total > 0 ? percent((part / total) * 100) : '—');

/** Its price, and how often it is charged unless the name says it already. */
function planNote(p: RevenueReport['plans'][number]): string {
  const cadence = planCadence(p.intervalUnit, p.intervalCount);
  return [money(p.amount), cadence !== p.name && cadence.toLowerCase(), !p.active && 'ya no se ofrece'].filter(Boolean).join(', ');
}

function Plans({ d }: { d: RevenueReport }) {
  return (
    <Table title="Por plan" heads={['Plan', 'Ingresos', 'Del total', 'Cobros', 'Suscriptores hoy', 'Al mes']}>
      {d.plans.map((p) => (
        <Row
          key={p.id ?? 'deleted'}
          name={p.name ?? 'Planes borrados'}
          note={p.id ? planNote(p) : undefined}
          cells={[money(p.revenue), share(p.revenue, d.revenue.total), p.charges.toLocaleString('es-US'), p.subscribers.toLocaleString('es-US'), money(p.monthly)]}
        />
      ))}
      {d.plans.length === 0 && (
        <tr>
          <td colSpan={6} className={cn(CELL, 'pl-[18px] text-[13px] text-ink-3')}>
            Todavía no hay planes.
          </td>
        </tr>
      )}
    </Table>
  );
}

function Kinds({ d }: { d: RevenueReport }) {
  return (
    <Table title="Nuevos y renovaciones" heads={['Cobro', 'Ingresos', 'Del total', 'Cobros']}>
      {(
        [
          ['Primer cobro', d.first],
          ['Renovaciones', d.renewals],
        ] as const
      ).map(([name, k]) => (
        <Row key={name} name={name} cells={[money(k.revenue), share(k.revenue, d.revenue.total), k.charges.toLocaleString('es-US')]} />
      ))}
    </Table>
  );
}
