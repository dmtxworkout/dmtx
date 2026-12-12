'use client';

// Saved blocks ("bloques reutilizables"): reusable rutina text the editor suggests
// by name. Created from the rutina editor ("Guardar bloque") or here; each
// opens in the full rutina editor at /bloques/[id].
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReusableBlock } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { formatDateEs } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Loader } from '@/components/ui/gorilla-loader';
import { UsageCell } from '@/components/ui/usage-cell';
import { SearchField } from '@/components/ui/search-field';
import { ListBody, TableHead, TableLabels, rowClass } from '@/components/ui/data-table';

const COLS = 'grid-cols-[minmax(0,1fr)_140px_130px_34px] items-center gap-3 px-4';

export function ReusableBlockList() {
  const qc = useQueryClient();
  const router = useRouter();
  const [search, setSearch] = useState('');

  const { data, isLoading, isError } = useQuery({
    queryKey: ['reusable-blocks', 'list', search],
    queryFn: () => api.reusableBlocks.list({ search: search || undefined, pageSize: 200 }),
    placeholderData: keepPreviousData,
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: ['reusable-blocks'] });
  const remove = useMutation({ mutationFn: (id: string) => api.reusableBlocks.remove(id), onSuccess: invalidate });

  const items = data?.data ?? [];

  // The first load shows only the loader; searching keeps the previous rows meanwhile.
  if (isLoading) return <Loader className="flex-1" />;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader
        title={es.reusableBlocks.title}
        actions={
          <Button type="button" onClick={() => router.push('/bloques/nuevo')}>
            Nuevo fragmento
          </Button>
        }
      >
        <SearchField value={search} onChange={setSearch} placeholder="Buscar fragmento" />
      </PageHeader>

      <ListBody>
        {isError ? (
          <div className="p-10 text-center text-sm text-accent-dark">{es.app.error}</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted">{es.reusableBlocks.empty}</div>
        ) : (
          <div>
            <TableHead cols={COLS}>
              <TableLabels labels={['Nombre', 'Usos', 'Actualizado', '']} />
            </TableHead>
            {items.map((sn: ReusableBlock) => (
              <div key={sn.id} onClick={() => router.push(`/bloques/${sn.id}`)} className={rowClass(COLS)}>
                <span className="truncate font-semibold text-ink">{sn.name}</span>
                <UsageCell
                  groups={[
                    { title: 'Rutinas', items: (sn.usedIn?.workouts ?? []).map((w) => ({ id: w.id, name: w.name, href: `/rutinas/${w.id}` })) },
                    { title: 'Skills', items: (sn.usedIn?.skills ?? []).map((sk) => ({ id: sk.id, name: sk.name, href: `/skills/${sk.id}` })) },
                  ]}
                />
                <span className="font-mono text-[12px] text-muted">{formatDateEs(sn.updatedAt)}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (confirm(es.app.confirmDelete)) remove.mutate(sn.id);
                  }}
                  className="text-faint-2 opacity-0 transition-opacity hover:text-accent-dark group-hover:opacity-100"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </ListBody>
    </div>
  );
}
