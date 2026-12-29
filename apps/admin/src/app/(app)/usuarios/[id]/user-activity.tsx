'use client';

// The left column of a user's page: their numbers, the programs and skills they
// follow, their last sessions, what the app recommends them, what they search for, and the
// last things they did.
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { UserActivity as Activity, UserHistoryItem, UserHistoryPage, UserHistoryType } from '@dmtx/api-client';
import { api } from '@/lib/api';
import { cn, formatDateEs, many } from '@/lib/utils';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { CONTENT_LABEL, ago, detailOf, didOf, hrefOf, titleOf, trained } from './history';
import { SessionBadge, useSessionDialog } from './session-dialog';

/** How many rows a list shows before «Ver todas». */
const SHORT = 5;
const LAST = 10;

function Stat({ label, value, note }: { label: string; value: string; note?: string | null }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-line bg-surface px-5 py-4 shadow-card">
      <span className="text-[13px] font-semibold text-ink-3">{label}</span>
      <span className="truncate text-[22px] font-bold leading-tight tracking-[-0.02em] text-ink first-letter:uppercase">{value}</span>
      {note && <span className="text-[13px] text-ink-3">{note}</span>}
    </div>
  );
}

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <div className="flex items-baseline justify-between gap-3 px-5 py-3.5">
        <h2 className="text-[15px] font-bold text-ink">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const ROW = 'block border-t border-line-3 px-5 py-3';
const MORE = 'text-[13px] font-semibold text-accent-dark hover:underline';

/** A row that opens what it is about (while that exists) or, with `onOpen`, does that. */
function Row({ href, onOpen, className, children }: { href?: string | null; onOpen?: () => void; className?: string; children: ReactNode }) {
  if (onOpen)
    return (
      <button type="button" onClick={onOpen} className={cn(ROW, 'w-full text-left hover:bg-surface-2', className)}>
        {children}
      </button>
    );
  return href ? (
    <Link href={href} className={cn(ROW, 'hover:bg-surface-2', className)}>
      {children}
    </Link>
  ) : (
    <div className={cn(ROW, className)}>{children}</div>
  );
}

/** The first rows, and a button for the rest. */
function Short<T>({ items, all, children }: { items: T[]; /** «Ver las 12», agreed with what they are. */ all: string; children: (item: T) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {(open ? items : items.slice(0, SHORT)).map(children)}
      {items.length > SHORT && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn(ROW, MORE, 'w-full text-left')}>
          {open ? 'Ver menos' : `${all} ${items.length}`}
        </button>
      )}
    </>
  );
}

const NAME = 'truncate text-sm font-semibold text-ink';
const META = 'text-[13px] text-ink-3';

/** A program or a skill: how far along they are, large enough to compare at a glance. */
function Progress({ name, href, status: [tone, status], done, total, label, meta }: { name: string; href: string | null; status: [BadgeTone, string]; done: number; total: number; label: string; meta: string }) {
  return (
    <Row href={href}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className={NAME}>{name}</span>
          <Badge tone={tone} className="shrink-0">
            {status}
          </Badge>
        </span>
        <span className="shrink-0 text-[13px] font-semibold text-ink-2">{label}</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line-3">
        <div className="h-full rounded-full bg-accent" style={{ width: `${total ? Math.min(100, (done / total) * 100) : 0}%` }} />
      </div>
      <div className={cn(META, 'mt-1.5')}>{meta}</div>
    </Row>
  );
}

const sessions = (n: number) => many(n, 'sesión', 'sesiones');

/** Two cards side by side; one alone takes the whole width. */
function Pair({ children }: { children: ReactNode[] }) {
  const shown = children.filter(Boolean);
  return shown.length ? <div className={cn('grid gap-4', shown.length > 1 && 'xl:grid-cols-2')}>{shown}</div> : null;
}

const COMPLETED: [BadgeTone, string] = ['trialing', 'Completado'];
const lastOf = (x: { sessions: number; lastAt: string | null }) => (x.lastAt ? `${sessions(x.sessions)}, la última ${ago(x.lastAt)}` : 'Aún sin sesiones');

function UnderWay({ data }: { data: Activity }) {
  return (
    <Pair>
      {[
        <Card key="programs" title="Programas">
          {data.programs.length === 0 && <p className={cn(ROW, META)}>Sin programas.</p>}
          <Short items={data.programs} all="Ver los">
            {(p) => (
              <Progress
                key={p.id}
                name={p.name}
                href={hrefOf(p.link)}
                status={p.daysTotal > 0 && p.daysDone >= p.daysTotal ? COMPLETED : p.left ? ['neutral', 'Lo dejó'] : ['active', 'Inscrito']}
                done={p.daysDone}
                total={p.daysTotal}
                label={`${p.daysDone} de ${many(p.daysTotal, 'día', 'días')}`}
                meta={lastOf(p)}
              />
            )}
          </Short>
        </Card>,
        <Card key="skills" title="Skills">
          {data.skills.length === 0 && <p className={cn(ROW, META)}>Sin skills en curso.</p>}
          <Short items={data.skills} all="Ver los">
            {(s) => (
              <Progress
                key={s.id}
                name={s.name}
                href={hrefOf(s.link)}
                status={s.completed ? COMPLETED : ['active', 'En curso']}
                // The level they are on is still to be passed.
                done={s.completed ? s.levels : s.level - 1}
                total={s.levels}
                label={`Nivel ${s.level} de ${s.levels}`}
                meta={lastOf(s)}
              />
            )}
          </Short>
        </Card>,
      ]}
    </Pair>
  );
}

function Sessions({ userId, page, onOpen }: { userId: string; page: UserHistoryPage; onOpen: (id: string) => void }) {
  return (
    <Card
      title="Sesiones"
      action={
        page.total > page.items.length && (
          <Link href={`/usuarios/${userId}/historial?actividad=sesiones`} className={MORE}>
            Ver las {page.total} →
          </Link>
        )
      }
    >
      {page.items.length === 0 && <p className={cn(ROW, META)}>Aún no ha entrenado.</p>}
      {page.items.map((i) => (
        <Row key={i.id} onOpen={() => onOpen(i.id)} className="grid grid-cols-[minmax(0,1fr)_88px_70px_110px] items-center gap-3">
          <span className="min-w-0">
            <span className={cn(NAME, 'block')}>{titleOf(i)}</span>
            <span className={cn(META, 'block truncate')}>{detailOf(i)}</span>
          </span>
          <span>
            <SessionBadge completed={!!i.completed} />
          </span>
          <span className={cn(META, 'text-right')}>{i.minutes ? trained(i.minutes) : ''}</span>
          <span className={cn(META, 'text-right')}>{ago(i.at)}</span>
        </Row>
      ))}
    </Card>
  );
}

const WHY: Record<Activity['recommended'][number]['why'], string> = {
  featured: 'Destacado para todos',
  halfway: 'Lo dejó a medias',
  opened: 'Lo ha estado viendo',
  searched: 'Por lo que busca',
  seen: 'Se parece a lo que ha visto',
  liked: 'Por lo que le gusta',
  trained: 'Por lo que entrena',
  popular: 'Popular entre gente parecida',
  new: 'Nuevo',
  other: 'Por descubrir',
};

/** What the app's home shows them, and why. */
function Recommended({ items }: { items: Activity['recommended'] }) {
  return (
    <Card title="Recomendaciones en la app">
      {items.length === 0 && <p className={cn(ROW, META)}>Nada publicado que recomendar.</p>}
      <Short items={items} all="Ver las">
        {(i) => (
          <Row key={i.id} href={hrefOf(i)} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0">
              <span className={cn(NAME, 'block')}>{i.name}</span>
              <span className={META}>
                {CONTENT_LABEL[i.type]}
                {i.top && ' · Arriba en Inicio'}
              </span>
            </span>
            <span className={cn(META, 'shrink-0')}>{WHY[i.why]}</span>
          </Row>
        )}
      </Short>
    </Card>
  );
}

function Searches({ userId, page }: { userId: string; page: UserHistoryPage }) {
  return (
    <Card
      title="Qué busca"
      action={
        page.total > page.items.length && (
          <Link href={`/usuarios/${userId}/historial?actividad=busco`} className={MORE}>
            Ver las {page.total}
          </Link>
        )
      }
    >
      {page.items.map((s) => (
        <Row key={s.id} href={null}>
          <div className="flex items-baseline justify-between gap-3">
            <span className={NAME}>{titleOf(s)}</span>
            <span className={cn(META, 'shrink-0')}>{ago(s.at)}</span>
          </div>
          <div className={cn(META, 'mt-0.5', !s.results && 'font-semibold text-accent-dark')}>{detailOf(s)}</div>
        </Row>
      ))}
    </Card>
  );
}

function Last({ userId, items, onOpen }: { userId: string; items: UserHistoryItem[]; onOpen: (id: string) => void }) {
  return (
    <Card
      title="Última actividad"
      action={
        items.length > 0 && (
          <Link href={`/usuarios/${userId}/historial`} className={MORE}>
            Ver todo el historial →
          </Link>
        )
      }
    >
      {items.length === 0 && <p className={cn(ROW, META)}>Nada por aquí todavía.</p>}
      {items.map((i) => (
        <Row key={i.id} href={hrefOf(i.link)} onOpen={i.type === 'session' ? () => onOpen(i.id) : undefined} className="grid grid-cols-[76px_minmax(0,1fr)_120px] items-baseline gap-3 py-2.5">
          <span className={cn('text-[13px]', i.type === 'session' ? 'font-semibold text-ink' : 'text-ink-3')}>{didOf(i)}</span>
          <span className="truncate text-sm text-ink">
            <span className="font-semibold">{titleOf(i)}</span>
            {detailOf(i) && <span className="text-[13px] text-ink-3"> · {detailOf(i)}</span>}
          </span>
          <span className={cn(META, 'text-right')}>{ago(i.at)}</span>
        </Row>
      ))}
    </Card>
  );
}

const useUserActivity = (id: string) => useQuery({ queryKey: ['admin-user-activity', id], queryFn: () => api.subscriptions.activity(id) });
const useLatest = (id: string, type: UserHistoryType, limit: number) =>
  useQuery({ queryKey: ['admin-user-history', id, { type, limit }], queryFn: () => api.subscriptions.activityHistory(id, { type, limit }) });

/** All the column needs; the page waits for it whole. */
export function useActivityColumn(userId: string) {
  const activity = useUserActivity(userId);
  const searches = useLatest(userId, 'search', SHORT);
  const trainings = useLatest(userId, 'session', SHORT);
  const last = useLatest(userId, 'all', LAST);
  const data = activity.data && searches.data && trainings.data && last.data ? { activity: activity.data, searches: searches.data, trainings: trainings.data, last: last.data } : null;
  return { loading: activity.isLoading || searches.isLoading || trainings.isLoading || last.isLoading, data };
}

export function UserActivity({ userId, data }: { userId: string; data: ReturnType<typeof useActivityColumn>['data'] }) {
  const session = useSessionDialog(userId);
  if (!data) return <div className="p-10 text-center text-sm text-accent-dark">No se pudo cargar la actividad.</div>;
  const { activity, searches, trainings, last } = data;
  const { summary } = activity;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Sesiones completas" value={summary.sessions.toLocaleString('es-US')} note={`${summary.sessions30d.toLocaleString('es-US')} en los últimos 30 días`} />
        <Stat label="Tiempo entrenado" value={trained(summary.minutes)} note={summary.sessions ? `${trained(Math.round(summary.minutes / summary.sessions))} por sesión` : null} />
        <Stat label="Último entrenamiento" value={summary.lastSessionAt ? ago(summary.lastSessionAt) : 'Ninguno'} note={summary.lastSessionAt && formatDateEs(summary.lastSessionAt)} />
        <Stat label="Última vez en la app" value={summary.lastActiveAt ? ago(summary.lastActiveAt) : 'Nunca'} note={summary.lastActiveAt && formatDateEs(summary.lastActiveAt)} />
      </div>
      <UnderWay data={activity} />
      <Sessions userId={userId} page={trainings} onOpen={session.open} />
      <Pair>{[<Recommended key="recommended" items={activity.recommended} />, searches.total > 0 && <Searches key="searches" userId={userId} page={searches} />]}</Pair>
      <Last userId={userId} items={last.items} onOpen={session.open} />
      {session.dialog}
    </div>
  );
}
