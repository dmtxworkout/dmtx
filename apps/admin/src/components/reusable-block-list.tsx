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

const COLS = 'grid-cols-[minmax(0,1fr)_minmax(0,2fr)_130px_34px] items-center gap-3 px-4';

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
        subtitle={data ? `${es.reusableBlocks.count(data.total)} · ${es.reusableBlocks.subtitle}` : es.reusableBlocks.subtitle}
        actions={
          <Button type="button" onClick={() => router.push('/bloques/nuevo')}>
            Nuevo bloque
          </Button>
        }
      >
        <div className="flex h-9 w-[300px] items-center gap-2 rounded-lg border border-line-2 bg-surface px-2.5">
          <span className="text-muted-2">⌕</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar bloque"
            className="h-full flex-1 bg-transparent text-sm text-ink placeholder:text-muted-2 focus:outline-none"
          />
        </div>
      </PageHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-8 pb-10 pt-[22px]">
        {isError ? (
          <div className="p-10 text-center text-sm text-accent-dark">{es.app.error}</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted">{es.reusableBlocks.empty}</div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line bg-surface">
            <div
              className={`grid border-b border-line bg-surface-2 py-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-muted-2 ${COLS}`}
            >
              <span>Nombre</span>
              <span>Contenido</span>
              <span>Actualizado</span>
              <span />
            </div>
            {items.map((sn: ReusableBlock) => (
              <div
                key={sn.id}
                onClick={() => router.push(`/bloques/${sn.id}`)}
                className={`group grid cursor-pointer border-b border-line-2 py-2.5 text-sm transition-colors last:border-b-0 hover:bg-surface-2 ${COLS}`}
              >
                <span className="truncate font-semibold text-ink">{sn.name}</span>
                <span className="truncate font-mono text-[12px] text-ink-3">
                  {sn.text.split('\n').filter(Boolean).join(' · ')}
                </span>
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
      </div>

    </div>
  );
}
