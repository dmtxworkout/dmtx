'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { WorkoutListItem, WorkoutUsage } from '@dmtx/schemas';
import { variantNames } from '@/components/ui/variant-picker';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { MediaThumb } from '@/components/media-thumb';
import { UsageCell, type UsageGroup } from '@/components/ui/usage-cell';
import { TableHead, TableLabels, rowClass } from '@/components/ui/data-table';
import { Badge } from '@/components/ui/badge';
import { Loader } from '@/components/ui/gorilla-loader';

const COLS = 'grid-cols-[58px_minmax(0,1fr)_70px_110px_100px] items-center gap-3 px-3';

/** Where a rutina is used: the programs (with their days) and the skills that link it. */
const usageGroups = (u: WorkoutUsage): UsageGroup[] => [
  { title: 'Programas', items: u.programs.map((p) => ({ id: p.id, name: p.name, href: `/programas/${p.id}`, note: p.days.length === 1 ? `día ${p.days[0]}` : `días ${p.days.join(', ')}` })) },
  { title: 'Skills', items: u.skills.map((sk) => ({ id: sk.id, name: sk.name, href: `/skills/${sk.id}` })) },
];

/**
 * Pick a rutina for a program's day: any rutina of the portal (the catalog's
 * and the ones written in programs), searched by name, as a table (name, variant,
 * status and «N usos» with where it is used). The day then links that very
 * rutina: editing it edits it wherever it is used.
 */
export function RutinaPicker({
  open,
  onClose,
  onPick,
  current,
  excludeIds = [],
}: {
  open: boolean;
  onClose: () => void;
  onPick: (w: WorkoutListItem) => void;
  /** The day's rutina now (marked). */
  current: string | null;
  /** Rutinas not offered (e.g. the skills' levels, which the API already leaves out). */
  excludeIds?: string[];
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
        <div className="min-h-0 flex-1 overflow-y-auto px-5">
          <TableHead cols={COLS} className="h-9">
            <TableLabels labels={['', 'Nombre', 'Variantes', 'Estado', 'Usos']} />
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
                  {w.id === current && <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-accent-dark">este día</span>}
                </span>
                <span className="truncate text-[13px] text-ink-2">{variantNames(w.variants)}</span>
                <span>
                  <Badge tone={w.status}>{es.status[w.status]}</Badge>
                </span>
                <UsageCell groups={usageGroups(w.usedIn)} align="end" />
              </div>
            ))
          )}
        </div>
      </div>
    </Dialog>
  );
}
