'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { BlockSection, SavedBlockListItem } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { cn } from '@/lib/utils';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Loader } from '@/components/ui/gorilla-loader';
import { SECTION_LABEL, fmtMinutes } from './model';

/** Pick a saved block to link: the day's rutina then reads the block through the link. */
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
        <p className="border-b border-line-3 bg-surface-2 px-5 py-2 text-[12px] leading-4 text-ink-3">La rutina lee el bloque tal cual: un cambio en el bloque guardado llega a todas las rutinas que lo usan. «Desvincular» hace una copia propia.</p>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {q.isLoading ? (
            <Loader className="h-40" />
          ) : q.isError ? (
            <div className="p-8 text-center text-sm text-accent-dark">{es.app.error}</div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted">{search ? 'Ningún bloque con ese nombre.' : 'Aún no hay bloques guardados. Guarda uno desde un bloque de una rutina.'}</div>
          ) : (
            items.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  onPick(s);
                  onClose();
                }}
                className={cn('flex w-full items-center gap-3 border-b border-line-2 px-5 py-2.5 text-left last:border-b-0 hover:bg-surface-2')}
              >
                <span className="min-w-0 flex-1">
                  <span className="truncate text-[13.5px] font-semibold text-ink">{s.name}</span>
                  <span className="mt-0.5 flex items-center gap-2 font-mono text-[11px] text-muted">
                    {SECTION_LABEL[s.section]} · {fmtMinutes(s.durationSeconds)} · en {s.usedIn.workouts.length} {s.usedIn.workouts.length === 1 ? 'rutina' : 'rutinas'}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </Dialog>
  );
}
