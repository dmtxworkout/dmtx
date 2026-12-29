'use client';

import Link from 'next/link';
import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { Dashboard, Pending } from '@dmtx/api-client';
import { api } from '@/lib/api';
import { money, wholeMoney } from '@/lib/payments';
import { periodFromUrl, rangeLabel, tickLabel } from '@/lib/period';
import { cn, formatDateEs, many } from '@/lib/utils';
import { usePending } from '@/components/notifications';
import { PeriodFilter } from '@/components/panel/period-filter';
import { Tile } from '@/components/panel/tile';
import { TrendChart } from '@/components/panel/trend-chart';
import { Loader } from '@/components/ui/gorilla-loader';
import { PageHeader } from '@/components/ui/page-header';

// useSearchParams needs a Suspense boundary above it for the build's static pass.
export default function PanelPage() {
  return (
    <Suspense fallback={null}>
      <Panel />
    </Suspense>
  );
}

/** The period, and the numbers, charts and lists it is about. What needs attention is in the notifications. */
function Panel() {
  const router = useRouter();
  const period = periodFromUrl(useSearchParams());
  const pending = usePending();
  const numbers = useQuery({
    queryKey: ['panel', 'numbers', period.from, period.to],
    queryFn: () => api.reports.dashboard(period.from, period.to),
    placeholderData: keepPreviousData,
  });

  if (pending.isLoading || numbers.isLoading) return <Loader className="flex-1" />;
  if (!pending.data || !numbers.data) return <div className="p-10 text-center text-sm text-accent-dark">Ocurrió un error.</div>;
  const d = numbers.data;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader
        title="Panel"
        actions={
          <div className="flex items-center gap-3">
            <p className="text-right text-[13px] text-ink-3">
              {period.preset && `${rangeLabel(d.from, d.to)}, `}
              {period.preset ? 'comparado' : 'Comparado'} con {rangeLabel(d.previousFrom, d.previousTo)}
            </p>
            <PeriodFilter period={period} onChange={(query) => router.replace(`/?${query}`, { scroll: false })} />
          </div>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-10 pt-5">
        <div className={cn('flex flex-col gap-3.5 transition-opacity', numbers.isPlaceholderData && 'opacity-60')} aria-busy={numbers.isPlaceholderData}>
          <Numbers d={d} />
          <Charts d={d} />
          <div className="grid items-start gap-3.5 lg:grid-cols-2">
            <Trained items={d.trained} />
            <Drafts pending={pending.data} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Numbers({ d }: { d: Dashboard }) {
  return (
    <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
      <Tile label="Ingresos" value={money(d.revenue.total)} now={d.revenue.total} before={d.revenue.previous} show={money}>
        {many(d.revenue.charges, 'cobro', 'cobros')}
        {d.revenue.refunded > 0 && `, ${money(d.revenue.refunded)} reembolsados`}
      </Tile>
      <Tile label="Suscriptores" value={d.subscribers.total.toLocaleString('es-US')} now={d.subscribers.total} before={d.subscribers.atStart} show={String} since="al empezar">
        {many(d.subscribers.joined, 'nuevo', 'nuevos')}, {many(d.subscribers.left, 'baja', 'bajas')}
      </Tile>
      <Tile label="Cuentas nuevas" value={d.accounts.total.toLocaleString('es-US')} now={d.accounts.total} before={d.accounts.previous} show={String}>
        {many(d.trials.total, 'persona', 'personas')} en prueba ahora
        {d.trials.total > 0 && `, ${d.trials.withCard} con tarjeta`}
      </Tile>
      <Tile label="Personas que entrenaron" value={d.training.people.toLocaleString('es-US')} now={d.training.people} before={d.training.previous} show={String}>
        {many(d.training.sessions, 'entrenamiento', 'entrenamientos')}
      </Tile>
    </div>
  );
}

function Charts({ d }: { d: Dashboard }) {
  const per = { day: 'por día', week: 'por semana', month: 'por mes' }[d.bucket];
  const part = (p: Dashboard['series'][number]) => ({ key: p.from, tick: tickLabel(p.from, d.bucket), label: rangeLabel(p.from, p.to) });
  return (
    <div className="grid gap-3.5 lg:grid-cols-2">
      <TrendChart
        title={`Ingresos ${per}`}
        summary={d.revenue.monthly > 0 ? `Los suscriptores de hoy suman ${money(d.revenue.monthly)} al mes.` : undefined}
        measure="Ingresos"
        form="columns"
        points={d.series.map((p) => ({ ...part(p), value: p.revenue, note: p.charges ? many(p.charges, 'cobro', 'cobros') : undefined }))}
        format={money}
        formatTick={wholeMoney}
        minStep={100}
        empty="No hubo cobros en estas fechas."
      />
      <TrendChart
        title="Suscriptores"
        summary={d.subscribers.total > 0 || d.subscribers.left > 0 ? 'Cuántos había al cierre de cada fecha.' : undefined}
        measure="Suscriptores"
        form="line"
        points={d.series.map((p) => ({
          ...part(p),
          value: p.subscribers,
          note: [p.joined && many(p.joined, 'nuevo', 'nuevos'), p.left && many(p.left, 'baja', 'bajas')].filter(Boolean).join(', ') || undefined,
        }))}
        format={(n) => many(n, 'suscriptor', 'suscriptores')}
        formatTick={(n) => n.toLocaleString('es-US')}
        empty="No había suscriptores en estas fechas."
      />
    </div>
  );
}

const LIST = 'overflow-hidden rounded-xl border border-line bg-surface shadow-card';
const ROW = 'flex items-center gap-3 border-t border-line-3 px-[18px] py-2.5 text-sm';

function Trained({ items }: { items: Dashboard['trained'] }) {
  return (
    <section className={LIST}>
      <h2 className="px-[18px] py-3.5 text-[15px] font-bold">Lo más entrenado</h2>
      {items.length === 0 && <p className={cn(ROW, 'text-[13px] text-ink-3')}>Nadie entrenó en estas fechas.</p>}
      {items.map((t) => {
        const href = t.skillId ? `/skills/${t.skillId}` : t.workoutId ? `/rutinas/${t.workoutId}` : null;
        const row = (
          <>
            <span className="min-w-0 flex-1 truncate font-medium text-ink">{t.name}</span>
            <span className="shrink-0 text-[13px] text-ink-3">
              {many(t.sessions, 'vez', 'veces')}, {many(t.people, 'persona', 'personas')}
            </span>
          </>
        );
        return href ? (
          <Link key={href + t.name} href={href} className={cn(ROW, 'hover:bg-surface-2')}>
            {row}
          </Link>
        ) : (
          <div key={t.name} className={ROW}>
            {row}
          </div>
        );
      })}
    </section>
  );
}

const KIND = { workout: ['Rutina', '/rutinas'], program: ['Programa', '/programas'], skill: ['Skill', '/skills'] } as const;

/** What was left unpublished, last touched first: each opens where it was left. */
function Drafts({ pending }: { pending: Pending }) {
  const more = pending.draftsTotal - pending.drafts.length;
  return (
    <section className={LIST}>
      <h2 className="px-[18px] py-3.5 text-[15px] font-bold">Sin publicar</h2>
      {pending.drafts.length === 0 && <p className={cn(ROW, 'text-[13px] text-ink-3')}>Todo está publicado.</p>}
      {pending.drafts.map((f) => {
        const [label, page] = KIND[f.kind];
        return (
          <Link key={f.draftId ?? f.id} href={`${page}/${f.id}${f.draftId ? `?v=${f.draftId}` : ''}`} className={cn(ROW, 'hover:bg-surface-2')}>
            <span className="min-w-0 flex-1 truncate font-medium text-ink">
              {f.name}
              <span className="ml-2 text-[13px] font-normal text-ink-3">{[label, f.version].filter(Boolean).join(', ')}</span>
            </span>
            <span className="shrink-0 text-[13px] text-ink-3">{formatDateEs(f.updatedAt)}</span>
          </Link>
        );
      })}
      {more > 0 && <p className={cn(ROW, 'text-[13px] text-ink-3')}>Y {more} más.</p>}
    </section>
  );
}
