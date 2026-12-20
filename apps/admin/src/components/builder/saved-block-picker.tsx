'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { BlockSection, SavedBlockListItem } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Loader } from '@/components/ui/gorilla-loader';
import { UsageCell } from '@/components/ui/usage-cell';
import { TableHead, TableLabels, rowClass } from '@/components/ui/data-table';
import { SECTION_LABEL, fmtMinutes } from './model';

const COLS = 'grid-cols-[minmax(0,1fr)_120px_80px_100px] items-center gap-3 px-3';

/** Pick a saved block to link, from a table (name, section, length, «N usos»): the rutina then reads the block through the link. */
export function SavedBlockPicker({ open, onClose, onPick, exclude = [] }: { open: boolean; onClose: () => void; onPick: (s: SavedBlockListItem) => void; exclude?: string[] }) {
  const [search, setSearch] = useState('');
  const [section, setSection] = useState<BlockSection | ''>('');
  const q = useQuery({
    queryKey: ['saved-blocks', 'pick', search, section],
    queryFn: () => api.savedBlocks.list({ search: search || undefined, section: section || undefined, pageSize: 100 }),
    enabled: open,
    placeholderData: keepPreviousData,
  });
  const items = (q.data?.data ?? []).filter((s) => !exclude.includes(s.id));
  return (
    <Dialog open={open} onClose={onClose} title="Bloque guardado" className="max-w-2xl md:h-[min(85vh,40rem)]">
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex gap-2 border-b border-line-3 px-5 py-3">
          <Input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar bloque guardado…" />
          <select aria-label="Sección" value={section} onChange={(e) => setSection(e.target.value as BlockSection | '')} className="h-8 rounded-lg border border-line-2 bg-surface px-2 text-[13px]">
            <option value="">Todos</option>
            <option value="warmup">Calentamiento</option>
            <option value="main">Bloque</option>
            <option value="cooldown">Estiramiento</option>
          </select>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5">
          <TableHead cols={COLS} className="h-9">
            <TableLabels labels={['Nombre', 'Sección', 'Duración', 'Usos']} />
          </TableHead>
          {q.isLoading ? (
            <Loader className="h-40" />
          ) : q.isError ? (
            <div className="p-8 text-center text-sm text-accent-dark">{es.app.error}</div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted">{search ? 'Ningún bloque con ese nombre.' : 'Aún no hay bloques guardados. Guarda uno desde un bloque de una rutina.'}</div>
          ) : (
            items.map((s) => (
              // A div, not a button: the «N usos» cell has its own button.
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  onPick(s);
                  onClose();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onPick(s);
                    onClose();
                  }
                }}
                className={rowClass(COLS)}
              >
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-semibold text-ink">{s.name}</div>
                  <div className="font-mono text-[11px] text-muted">{s.format ? s.format.toUpperCase() : s.hasVideo ? 'Video' : 'Secuencia'}</div>
                </div>
                <span className="text-[13px] text-ink-2">{SECTION_LABEL[s.section]}</span>
                <span className="font-mono text-[12px] text-muted">{fmtMinutes(s.durationSeconds)}</span>
                <UsageCell
                  align="end"
                  groups={[
                    { title: 'Rutinas', items: s.usedIn.workouts.map((w) => ({ id: w.id, name: w.name, href: `/rutinas/${w.id}`, note: w.blockName ?? undefined })) },
                    { title: 'Programas publicados', items: s.usedIn.programs.map((p) => ({ id: p.id, name: p.name, href: `/programas/${p.id}` })) },
                  ]}
                />
              </div>
            ))
          )}
        </div>
      </div>
    </Dialog>
  );
}
