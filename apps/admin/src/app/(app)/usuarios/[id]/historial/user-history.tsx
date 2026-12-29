'use client';

import { Fragment } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { UserHistoryContent, UserHistoryItem, UserHistoryType } from '@dmtx/api-client';
import { api } from '@/lib/api';
import { dayInEcuador, periodFromUrl, rangeLabel, todayInEcuador } from '@/lib/period';
import { cn } from '@/lib/utils';
import { PeriodFilter } from '@/components/panel/period-filter';
import { Button } from '@/components/ui/button';
import { ListBody, TableHead, TableLabels, rowClass } from '@/components/ui/data-table';
import { Dropdown, type DropdownOption } from '@/components/ui/dropdown';
import { Loader } from '@/components/ui/gorilla-loader';
import { Pager } from '@/components/ui/pager';
import { didOf, detailOf, hrefOf, titleOf, trained } from '../history';
import { useSessionDialog } from '../session-dialog';

const PAGE_SIZE = 25;
const COLS = 'grid-cols-[72px_84px_minmax(0,1.3fr)_minmax(0,1fr)_84px] items-center gap-3 px-4';

/** What the address calls each kind of activity. */
const DOING: { key: string; type: UserHistoryType; label: string }[] = [
  { key: '', type: 'all', label: 'Toda la actividad' },
  { key: 'sesiones', type: 'session', label: 'Sesiones' },
  { key: 'incompletas', type: 'partial', label: 'Sesiones incompletas' },
  { key: 'empezo', type: 'start', label: 'Empezó' },
  { key: 'abrio', type: 'view', label: 'Abrió' },
  { key: 'busco', type: 'search', label: 'Buscó' },
  { key: 'sin-resultados', type: 'missed', label: 'Buscó y no encontró' },
];
const GROUPS: { type: UserHistoryContent; label: string }[] = [
  { type: 'program', label: 'Programas' },
  { type: 'skill', label: 'Skills' },
  { type: 'workout', label: 'Rutinas' },
  { type: 'exercise', label: 'Ejercicios' },
];

const hour = (at: string) => new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Guayaquil' }).format(new Date(at));
function dayLabel(day: string): string {
  const today = todayInEcuador();
  if (day === today) return 'Hoy';
  if (day === dayInEcuador(new Date(Date.now() - 86_400_000))) return 'Ayer';
  return rangeLabel(day, day);
}

/** Everything a member did, by day, to look through: by what they did, what it was about and when. */
export function UserHistory({ userId }: { userId: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const doing = DOING.find((d) => d.key === params.get('actividad')) ?? DOING[0]!;
  const content = params.get('contenido') ?? '';
  const period = params.get('periodo') || params.get('desde') ? periodFromUrl(params) : null;
  const session = useSessionDialog(userId);
  const page = Math.max(1, Math.floor(Number(params.get('pagina'))) || 1);
  const filtered = !!(doing.key || content || period);

  const user = useQuery({ queryKey: ['admin-user', userId], queryFn: () => api.subscriptions.user(userId) });
  const about = useQuery({ queryKey: ['admin-user-history-content', userId], queryFn: () => api.subscriptions.activityContent(userId) });
  const query = { type: doing.type, content: content || null, from: period?.from, to: period?.to, page, limit: PAGE_SIZE };
  const q = useQuery({ queryKey: ['admin-user-history', userId, query], queryFn: () => api.subscriptions.activityHistory(userId, query), placeholderData: keepPreviousData });

  /** The filters live in the address: a change goes back to the first page. */
  const go = (change: Record<string, string>) => {
    const next = new URLSearchParams(params);
    next.delete('pagina');
    for (const [k, v] of Object.entries(change)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    router.replace(`/usuarios/${userId}/historial${next.size ? `?${next}` : ''}`, { scroll: false });
  };

  if (user.isLoading || about.isLoading || q.isLoading) return <Loader className="flex-1" />;

  const options: DropdownOption<string>[] = [
    { value: '', label: 'Todo el contenido' },
    ...GROUPS.flatMap((g) => (about.data ?? []).filter((c) => c.type === g.type).map((c) => ({ value: `${c.type}:${c.id}`, label: c.name, group: g.label }))),
  ];
  const items = q.data?.items ?? [];
  const day = (i?: UserHistoryItem) => i && dayInEcuador(i.at);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-col gap-3 border-b border-line bg-surface px-6 py-3">
        <h1 className="flex min-h-8 min-w-0 items-center gap-2 font-mono text-xs font-medium text-muted">
          <Link href="/usuarios" className="hover:text-ink-2">
            Usuarios
          </Link>
          <span>/</span>
          <Link href={`/usuarios/${userId}`} className="truncate hover:text-ink-2">
            {user.data?.name || user.data?.email || 'Detalle'}
          </Link>
          <span>/</span>
          <span className="text-[13px] font-semibold text-ink">Historial</span>
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <Dropdown aria-label="Contenido" value={content} options={options} onChange={(contenido) => go({ contenido })} search="Buscar programa, skill, rutina o ejercicio…" menuWidth={320} className="h-8 w-[240px] text-[13px] font-semibold" />
          <Dropdown aria-label="Actividad" value={doing.key} options={DOING.map((d) => ({ value: d.key, label: d.label }))} onChange={(actividad) => go({ actividad })} className="h-8 w-[190px] text-[13px] font-semibold" />
          <PeriodFilter
            period={period}
            all="Todas las fechas"
            onChange={(chosen) => go({ periodo: '', desde: '', hasta: '', ...Object.fromEntries(new URLSearchParams(chosen)) })}
          />
          {filtered && (
            <Button variant="ghost" onClick={() => router.replace(`/usuarios/${userId}/historial`, { scroll: false })}>
              Quitar filtros
            </Button>
          )}
        </div>
      </header>

      <ListBody>
        {q.isError || !q.data ? (
          <div className="p-10 text-center text-sm text-accent-dark">No se pudo cargar.</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted">{filtered ? 'Nada con estos filtros.' : 'Nada por aquí todavía.'}</div>
        ) : (
          <div className={cn('transition-opacity', q.isPlaceholderData && 'opacity-60')} aria-busy={q.isPlaceholderData}>
            <TableHead cols={COLS}>
              <TableLabels labels={['Hora', 'Actividad', 'Contenido', 'Detalle', 'Duración']} right={[4]} />
            </TableHead>
            {items.map((i, n) => (
              <Fragment key={i.id}>
                {day(i) !== day(items[n - 1]) && <h2 className={cn('px-4 pb-1.5 text-[13px] font-bold text-ink', n ? 'pt-6' : 'pt-3')}>{dayLabel(day(i)!)}</h2>}
                <Item item={i} onOpen={session.open} />
              </Fragment>
            ))}
          </div>
        )}
        {/* As in Rutinas: in view at the bottom while the rows scroll under it. */}
        {q.data && q.data.total > 0 && (
          <div className="pointer-events-none sticky bottom-2 z-20 mt-8 flex justify-start">
            <Pager page={page} pageSize={PAGE_SIZE} total={q.data.total} onPage={(p) => go({ pagina: p > 1 ? String(p) : '' })} className="pointer-events-auto" />
          </div>
        )}
      </ListBody>
      {session.dialog}
    </div>
  );
}

/** A session opens its results; anything else, what it is about. */
function Item({ item: i, onOpen }: { item: UserHistoryItem; onOpen: (id: string) => void }) {
  const href = hrefOf(i.link);
  const cells = (
    <>
      <span className="text-[13px] tabular-nums text-ink-3">{hour(i.at)}</span>
      <span className={cn('text-[13px]', i.type === 'session' ? 'font-semibold text-ink' : 'text-ink-3')}>{didOf(i)}</span>
      <span className="truncate font-semibold text-ink">{titleOf(i)}</span>
      <span className={cn('truncate text-[13px]', i.type === 'search' && !i.results ? 'font-semibold text-accent-dark' : 'text-ink-3')}>{detailOf(i)}</span>
      <span className="text-right text-[13px] tabular-nums text-ink-3">{i.minutes ? trained(i.minutes) : ''}</span>
    </>
  );
  if (i.type === 'session')
    return (
      <button type="button" onClick={() => onOpen(i.id)} className={rowClass(COLS, { className: 'w-full text-left' })}>
        {cells}
      </button>
    );
  return href ? (
    <Link href={href} className={rowClass(COLS)}>
      {cells}
    </Link>
  ) : (
    <div className={rowClass(COLS, { clickable: false })}>{cells}</div>
  );
}
