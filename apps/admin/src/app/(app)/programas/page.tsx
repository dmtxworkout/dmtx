'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { formatDateEs } from '@/lib/utils';
import { PLACE_LABEL } from '@dmtx/schemas';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { Loader } from '@/components/ui/gorilla-loader';
import { SearchField } from '@/components/ui/search-field';
import { ListBody, TableHead, TableLabels, rowClass } from '@/components/ui/data-table';

const COLS = 'grid-cols-[minmax(0,1fr)_80px_260px_150px] items-center gap-3.5 px-4';

export default function ProgramasPage() {
  const [search, setSearch] = useState('');
  const router = useRouter();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['programs', search],
    queryFn: () => api.programs.list({ search: search || undefined, pageSize: 60 }),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];

  // The first load shows only the loader; searching keeps the previous rows meanwhile.
  if (isLoading) return <Loader className="flex-1" />;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader
        title={es.programs.title}
        actions={
          <Link href="/programas/nuevo">
            <Button>{es.programs.new}</Button>
          </Link>
        }
      >
        <SearchField value={search} onChange={setSearch} placeholder="Buscar programa" />
      </PageHeader>

      <ListBody>
        <div>
          <TableHead cols={COLS}>
            <TableLabels labels={['Nombre', 'Lugar', 'Estado', 'Actualizado']} right={[3]} />
          </TableHead>

          {isError ? (
            <div className="p-8 text-center text-sm text-accent-dark">{es.app.error}</div>
          ) : rows.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">{es.programs.empty}</div>
          ) : (
            rows.map((p) => {
              return (
                <div
                  key={p.id}
                  onClick={() => router.push(`/programas/${p.id}`)}
                  className={rowClass(COLS)}
                >
                  <div className="min-w-0 truncate text-sm font-semibold">{p.name}</div>
                  <span className="text-[13px] text-ink-2">{PLACE_LABEL[p.place]}</span>
                  {/* Work autosaved in the editor and not yet published shows beside the published state. */}
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={p.status}>{es.status[p.status]}</Badge>
                    {p.draftUpdatedAt && (
                      <Badge tone="draft" title={`Borrador guardado el ${formatDateEs(p.draftUpdatedAt)}`}>
                        Cambios sin publicar
                      </Badge>
                    )}
                  </span>
                  <span className="text-right font-mono text-[12px] text-muted">{formatDateEs(p.draftUpdatedAt && p.draftUpdatedAt > p.updatedAt ? p.draftUpdatedAt : p.updatedAt)}</span>
                </div>
              );
            })
          )}
        </div>
      </ListBody>
    </div>
  );
}
