'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { WorkoutListItem } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { cn } from '@/lib/utils';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { MediaThumb } from '@/components/media-thumb';
import { KindIcon } from '@/components/kind-icon';
import { Badge } from '@/components/ui/badge';
import { Loader } from '@/components/ui/gorilla-loader';

/**
 * Pick a rutina for a program's day: any rutina of the portal (the catalog's
 * and the ones written in programs), searched by name. The day then links that very rutina — editing it edits it wherever
 * it is used — so each row says where it is.
 */
export function RutinaPicker({
  open,
  onClose,
  onPick,
  current,
  excludeIds = [],
  programId,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (w: WorkoutListItem) => void;
  /** The day's rutina now (marked). */
  current: string | null;
  /** Rutinas not offered (e.g. the skills' levels, which the API already leaves out). */
  excludeIds?: string[];
  /** The program being edited: its own rutinas are named as such. */
  programId: string | null;
}) {
  const [search, setSearch] = useState('');
  const q = useQuery({
    queryKey: ['workouts', 'list', search],
    queryFn: () => api.workouts.list({ search: search || undefined, pageSize: 100 }),
    enabled: open,
    placeholderData: keepPreviousData,
  });
  const items = (q.data?.data ?? []).filter((w) => !excludeIds.includes(w.id));
  return (
    <Dialog open={open} onClose={onClose} title="Rutina del día" className="max-w-2xl md:h-[min(85vh,40rem)]">
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="border-b border-line-3 px-5 py-3">
          <Input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar rutina por nombre…" />
        </div>
        <p className="border-b border-line-3 bg-surface-2 px-5 py-2 text-[12px] leading-4 text-ink-3">
          El día usa la rutina tal cual: lo que edites después cambia en todos los programas donde esté y en el catálogo. Para una copia aparte, elígela y pulsa «Editar solo aquí».
        </p>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {q.isLoading ? (
            <Loader className="h-40" />
          ) : q.isError ? (
            <div className="p-8 text-center text-sm text-accent-dark">{es.app.error}</div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted">{search ? 'Ninguna rutina con ese nombre.' : 'Aún no hay rutinas.'}</div>
          ) : (
            items.map((w) => {
              const here = w.createdInProgram && programId && w.createdInProgram.id === programId;
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => {
                    onPick(w);
                    onClose();
                  }}
                  className={cn(
                    'flex w-full items-center gap-3 border-b border-line-2 px-5 py-2.5 text-left last:border-b-0 hover:bg-surface-2',
                    w.id === current && 'bg-accent-tint/40',
                  )}
                >
                  {w.thumbnailAssetId ? (
                    <MediaThumb assetId={w.thumbnailAssetId} className="h-9 w-[52px] shrink-0 rounded-md" />
                  ) : (
                    <div className="h-9 w-[52px] shrink-0 rounded-md" style={{ background: 'repeating-linear-gradient(135deg,#eeeae2 0 5px,#e4dfd5 5px 10px)' }} />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[13.5px] font-semibold text-ink">{w.name}</span>
                      {w.id === current && <span className="font-mono text-[10px] uppercase tracking-wider text-accent-dark">este día</span>}
                    </span>
                    <span className="mt-0.5 flex items-center gap-2 font-mono text-[11px] text-muted">
                      {w.listed ? 'En el catálogo' : w.createdInProgram ? (here ? 'De este programa' : `Del programa «${w.createdInProgram.name}»`) : 'Fuera del catálogo'}
                      <span className="flex items-center gap-1 text-ink-3">
                        {w.isGuided && <KindIcon kind="text" className="h-3.5 w-3.5" />}
                        {w.hasVideo && <KindIcon kind="video" className="h-3.5 w-3.5" />}
                      </span>
                    </span>
                  </span>
                  <Badge tone={w.status}>{es.status[w.status]}</Badge>
                </button>
              );
            })
          )}
        </div>
      </div>
    </Dialog>
  );
}
