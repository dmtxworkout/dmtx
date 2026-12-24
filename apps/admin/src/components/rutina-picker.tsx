'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { WorkoutListItem } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { MediaThumb } from '@/components/media-thumb';
import { UsageCell, workoutUsageGroups } from '@/components/ui/usage-cell';
import { TableHead, TableLabels, rowClass } from '@/components/ui/data-table';
import { Badge } from '@/components/ui/badge';
import { Loader } from '@/components/ui/gorilla-loader';

const COLS = 'grid-cols-[58px_minmax(0,1fr)_100px_110px] items-center gap-3 px-3';

/**
 * Pick a rutina for a program's day or a skill's level: any rutina of the portal (the catalog's
 * and the ones written in programs), searched by name, as a table (name, «N usos»
 * with where it is used, and status). It then links that very
 * rutina: editing it edits it wherever it is used.
 */
export function RutinaPicker({
  open,
  onClose,
  onPick,
  current,
  excludeIds = [],
  title = 'Rutina del día',
  currentLabel = 'este día',
}: {
  open: boolean;
  onClose: () => void;
  onPick: (w: WorkoutListItem) => void;
  /** The rutina it has now (marked with `currentLabel`). */
  current: string | null;
  /** Rutinas not offered (the ones on the skill's other levels); those written in a skill the API already leaves out. */
  excludeIds?: string[];
  title?: string;
  currentLabel?: string;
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
    <Dialog open={open} onClose={onClose} title={title} className="max-w-2xl md:h-[min(85vh,40rem)]">
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="border-b border-line-3 px-5 py-3">
          <Input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar rutina por nombre…" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5">
          <TableHead cols={COLS} className="h-9">
            <TableLabels labels={['', 'Nombre', 'Usos', 'Estado']} />
          </TableHead>
          {q.isLoading ? (
            <Loader className="h-40" />
          ) : q.isError ? (
            <div className="p-8 text-center text-sm text-accent-dark">{es.app.error}</div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted">{search ? 'Ninguna rutina con ese nombre.' : 'Aún no hay rutinas.'}</div>
          ) : (
            items.map((w) => (
              // A div, not a button: the «N usos» cell has its own button.
              <div
                key={w.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  onPick(w);
                  onClose();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onPick(w);
                    onClose();
                  }
                }}
                className={rowClass(COLS, { on: w.id === current })}
              >
                {w.thumbnailAssetId ? (
                  <MediaThumb assetId={w.thumbnailAssetId} className="h-9 w-[52px] rounded-md" />
                ) : (
                  <div className="h-9 w-[52px] rounded-md" style={{ background: 'repeating-linear-gradient(135deg,#eeeae2 0 5px,#e4dfd5 5px 10px)' }} />
                )}
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-[13.5px] font-semibold text-ink">{w.name}</span>
                  {w.id === current && <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-accent-dark">{currentLabel}</span>}
                </span>
                <UsageCell groups={workoutUsageGroups(w.usedIn)} align="end" />
                <span>
                  <Badge tone={w.status}>{es.status[w.status]}</Badge>
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </Dialog>
  );
}
