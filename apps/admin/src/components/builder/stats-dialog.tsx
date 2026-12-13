'use client';

// «Estadísticas» of a rutina (a program's day, a level, a rutina): who has
// trained it and how, from the members' sessions.
import { useQuery } from '@tanstack/react-query';
import { formatDuration } from '@dmtx/core';
import { api } from '@/lib/api';
import { formatDateEs } from '@/lib/utils';
import { Dialog } from '@/components/ui/dialog';
import { Loader } from '@/components/ui/gorilla-loader';

export function StatsDialog({ workoutId, programDayId, title, help, onClose }: { workoutId: string; programDayId?: string; title: string; help?: string; onClose: () => void }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['workout-stats', workoutId, programDayId ?? null],
    queryFn: () => api.workouts.stats(workoutId, { programDayId }),
  });
  const tile = (label: string, value: string, note?: string) => (
    <div className="flex flex-col gap-1 rounded-[14px] border border-line bg-surface px-4 py-3">
      <span className="text-[12px] font-medium text-ink-3">{label}</span>
      <span className="text-[22px] font-bold leading-none text-ink">{value}</span>
      {note && <span className="text-[11px] text-muted">{note}</span>}
    </div>
  );
  return (
    <Dialog open onClose={onClose} title={`Estadísticas · ${title}`} className="max-w-xl">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        {help && <p className="text-[13px] text-ink-3">{help}</p>}
        {isLoading ? (
          <Loader className="py-10" />
        ) : isError || !data ? (
          <p className="text-sm text-accent-dark">No se pudieron cargar las estadísticas.</p>
        ) : data.sessions === 0 ? (
          <p className="rounded-[14px] border border-dashed border-line-2 px-4 py-6 text-center text-[13px] text-muted">Nadie la ha entrenado todavía.</p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2.5">
              {tile('Personas', String(data.people), 'hicieron al menos un bloque')}
              {tile('Sesiones', String(data.sessions), 'un bloque hecho = una sesión')}
              {tile('Completadas', `${Math.round((data.completed / data.sessions) * 100)} %`, `${data.completed} de ${data.sessions}`)}
              {tile('Duración media', data.avgDurationSeconds ? formatDuration(data.avgDurationSeconds) : '—', 'de las completadas')}
              {tile('Últimos 30 días', String(data.last30Days), 'sesiones')}
              {tile('Última vez', data.lastAt ? formatDateEs(data.lastAt) : '—')}
            </div>
            {data.byBlock.length > 1 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-semibold text-ink">Por bloque</span>
                <div className="overflow-hidden rounded-[14px] border border-line">
                  {data.byBlock.map((b, i) => (
                    <div key={i} className="flex items-center justify-between border-b border-line-3 px-4 py-2 text-[13px] last:border-b-0">
                      <span className="font-medium text-ink">{b.blockName ?? 'Bloque sin nombre'}</span>
                      <span className="font-mono text-[12px] text-ink-3">
                        {b.sessions} {b.sessions === 1 ? 'sesión' : 'sesiones'} · {b.people} {b.people === 1 ? 'persona' : 'personas'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
