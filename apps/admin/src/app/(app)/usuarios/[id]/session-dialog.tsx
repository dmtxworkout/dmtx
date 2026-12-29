'use client';

import { useCallback, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { UserSession } from '@dmtx/api-client';
import { api } from '@/lib/api';
import { many } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Loader } from '@/components/ui/gorilla-loader';
import { CONTENT_LABEL, hrefOf } from './history';

type Mark = UserSession['marks'][number];

export const SessionBadge = ({ completed }: { completed: boolean }) => <Badge tone={completed ? 'published' : 'draft'}>{completed ? 'Completa' : 'Incompleta'}</Badge>;

const kg = (n: number) => `${n.toLocaleString('es-US', { maximumFractionDigits: 2 })} kg`;
/** «45 s», «1:20», «29 min». */
function lasted(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const rest = seconds % 60;
  return rest ? `${Math.floor(seconds / 60)}:${String(rest).padStart(2, '0')} min` : `${seconds / 60} min`;
}
const markOf = (m: Mark) =>
  [
    m.reps !== null && many(m.reps, 'rep', 'reps'),
    m.seconds !== null && lasted(m.seconds),
    m.meters !== null && `${m.meters.toLocaleString('es-US')} m`,
    m.loadKg !== null && kg(m.loadKg),
  ]
    .filter(Boolean)
    .join(' × ') || '—';

/** Which pass of the exercise it was; nothing for one done once. */
function passOf(m: Mark, format: string | null): string {
  const round = m.round && `${format === 'tabata' || format === 'emom' ? 'Intervalo' : 'Ronda'} ${m.round}`;
  const set = m.set && `${round ? 'serie' : 'Serie'} ${m.set}`;
  return [round, set].filter(Boolean).join(', ');
}

/** The dialog with one session of a member and what they did in it; `open` it with a session's id. */
export function useSessionDialog(userId: string): { open: (id: string) => void; dialog: ReactNode } {
  const [id, setId] = useState<string | null>(null);
  const close = useCallback(() => setId(null), []);
  return {
    open: setId,
    dialog: id && (
      <Dialog open onClose={close} title="Sesión" className="max-w-lg">
        <Session userId={userId} id={id} />
      </Dialog>
    ),
  };
}

function Session({ userId, id }: { userId: string; id: string }) {
  const q = useQuery({ queryKey: ['admin-user-session', userId, id], queryFn: () => api.subscriptions.userSession(userId, id) });
  if (q.isLoading) return <Loader className="h-[360px]" />;
  if (!q.data) return <p className="p-10 text-center text-sm text-accent-dark">No se pudo cargar.</p>;
  const s = q.data;
  const href = hrefOf(s.link);
  const when = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Guayaquil' }).format(new Date(s.startedAt ?? s.at));
  const facts: [string, string | null][] = [
    s.origin ? [CONTENT_LABEL[s.origin.type], s.origin.name] : ['Origen', 'Rutina suelta'],
    ['Variante', s.variant],
    ['Bloque', s.block],
    ['Modo', s.mode && (s.mode === 'class' ? 'Clase en video' : 'Guiado')],
    ['Duración', s.seconds ? lasted(s.seconds) : null],
    ['Rondas', s.rounds !== null ? String(s.rounds) : null],
    ['Volumen total', s.volumeKg ? kg(s.volumeKg) : null],
  ];
  const lines = [...new Set(s.marks.map((m) => m.line))].map((line) => s.marks.filter((m) => m.line === line));
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[17px] font-bold text-ink">{s.title}</h3>
            <p className="mt-0.5 text-[13px] text-ink-3 first-letter:uppercase">{when}</p>
          </div>
          <SessionBadge completed={s.completed} />
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          {facts
            .filter(([, v]) => v)
            .map(([label, v]) => (
              <div key={label} className="min-w-0">
                <dt className="text-[13px] text-ink-3">{label}</dt>
                <dd className="truncate text-sm font-semibold text-ink">{v}</dd>
              </div>
            ))}
        </dl>
        {s.notes && <p className="mt-4 whitespace-pre-line rounded-lg bg-surface-2 px-3.5 py-2.5 text-[13px] text-ink-2">{s.notes}</p>}
        <h4 className="mt-5 text-[15px] font-bold text-ink">Resultados</h4>
        {lines.length === 0 ? (
          <p className="mt-1.5 text-[13px] text-ink-3">No anotó marcas en esta sesión.</p>
        ) : (
          <ul className="mt-1">
            {lines.map((marks) => (
              <li key={marks[0]!.line} className="border-b border-line-3 py-3 last:border-0">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 font-semibold text-ink">{marks[0]!.exercise}</span>
                  {marks.length === 1 && <span className="shrink-0 tabular-nums text-ink">{markOf(marks[0]!)}</span>}
                </div>
                {marks.length > 1 && (
                  <ul className="mt-1.5 flex flex-col gap-1">
                    {marks.map((m, n) => (
                      <li key={m.id} className="flex items-baseline justify-between gap-3 text-[13px]">
                        <span className="text-ink-3">{passOf(m, s.format) || n + 1}</span>
                        <span className="tabular-nums text-ink">{markOf(m)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {href && (
        <div className="flex justify-end border-t border-line-3 px-5 py-3">
          <Link href={href} className={buttonVariants({ variant: 'outline' })}>
            {s.link!.type === 'skill' ? 'Ver el skill' : 'Ver la rutina'}
          </Link>
        </div>
      )}
    </>
  );
}
