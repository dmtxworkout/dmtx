'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { formatDateEs } from '@/lib/utils';
import { CONTENT_STATUS, VARIANT_LABEL, type ContentStatus, type ProgramListItem } from '@dmtx/schemas';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { ActionsMenu } from '@/components/ui/actions-menu';
import { confirm } from '@/components/ui/confirm';
import { toast } from '@/components/ui/toast';
import { PageHeader } from '@/components/ui/page-header';
import { Loader } from '@/components/ui/gorilla-loader';
import { SearchField } from '@/components/ui/search-field';
import { ListBody, SelectionBar, TableHead, TableLabels, rowClass } from '@/components/ui/data-table';

const COLS = 'grid-cols-[34px_minmax(0,1fr)_80px_260px_150px] items-center gap-3.5 px-4';

/** Runs an action on each program and tells which ones the API refused (with its reason). */
async function eachProgram(rows: ProgramListItem[], ids: string[], run: (id: string) => Promise<unknown>): Promise<string[]> {
  const results = await Promise.allSettled(ids.map((id) => run(id)));
  return results.flatMap((r, i) => (r.status === 'rejected' ? [`${rows.find((p) => p.id === ids[i])?.name ?? 'Programa'}: ${r.reason instanceof Error ? r.reason.message : es.app.error}`] : []));
}

export default function ProgramasPage() {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const router = useRouter();
  const qc = useQueryClient();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['programs', search],
    queryFn: () => api.programs.list({ search: search || undefined, pageSize: 60 }),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];

  // Done one by one: publishing checks each program (no empty day, videos in place) and may refuse some.
  const finish = (failed: string[], ok: string) => {
    qc.invalidateQueries({ queryKey: ['programs'] });
    setSelected(new Set());
    if (failed.length) toast(failed.join(' · '), 'error');
    else toast(ok);
  };
  const bulkStatus = useMutation({
    mutationFn: ({ ids, status }: { ids: string[]; status: ContentStatus }) => eachProgram(rows, ids, (id) => api.programs.update(id, { status })),
    onSuccess: (failed, { ids, status }) => finish(failed, ids.length === 1 ? `Ahora está en ${es.status[status]}` : `${ids.length} programas ahora en ${es.status[status]}`),
  });
  const bulkRemove = useMutation({
    mutationFn: (ids: string[]) => eachProgram(rows, ids, (id) => api.programs.remove(id)),
    onSuccess: (failed, ids) => finish(failed, ids.length === 1 ? 'Programa eliminado' : `${ids.length} programas eliminados`),
  });
  const busy = bulkStatus.isPending || bulkRemove.isPending;

  const removeSelected = async () => {
    const ids = [...selected];
    const names = rows.filter((p) => ids.includes(p.id)).map((p) => p.name);
    const ok = await confirm({
      title: ids.length === 1 ? `Eliminar «${names[0]}»` : `Eliminar ${ids.length} programas`,
      message: `${ids.length === 1 ? 'El programa desaparece' : `${names.join(', ')} desaparecen`} del portal y de la app. Los miembros que lo estén siguiendo dejan de verlo. Sus rutinas siguen en Rutinas si están en el catálogo; las escritas solo aquí se retiran.`,
      confirmLabel: ids.length === 1 ? 'Eliminar programa' : `Eliminar ${ids.length} programas`,
    });
    if (ok) bulkRemove.mutate(ids);
  };

  const allSelected = rows.length > 0 && rows.every((p) => selected.has(p.id));
  const someSelected = rows.some((p) => selected.has(p.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(rows.map((p) => p.id)));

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
            <Checkbox checked={allSelected} indeterminate={!allSelected && someSelected} onChange={toggleAll} label="Seleccionar todo" />
            {selected.size > 0 ? (
              <SelectionBar
                count={selected.size}
                noun={['seleccionado', 'seleccionados']}
                pageCount={rows.length}
                allSelected={allSelected}
                onSelectPage={() => setSelected(new Set(rows.map((p) => p.id)))}
                onClear={() => setSelected(new Set())}
                span={4}
                actions={
                  <>
                    <ActionsMenu
                      label={bulkStatus.isPending ? es.app.saving : 'Cambiar estado'}
                      size="sm"
                      items={CONTENT_STATUS.map((st) => ({ label: es.status[st], disabled: busy, onSelect: () => bulkStatus.mutate({ ids: [...selected], status: st }) }))}
                    />
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => void removeSelected()} className="border-accent-dark/30 text-accent-dark hover:bg-red-50">
                      {bulkRemove.isPending ? 'Eliminando…' : 'Eliminar'}
                    </Button>
                  </>
                }
              />
            ) : (
              <TableLabels labels={['Nombre', 'Variantes', 'Estado', 'Actualizado']} right={[3]} />
            )}
          </TableHead>

          {isError ? (
            <div className="p-8 text-center text-sm text-accent-dark">{es.app.error}</div>
          ) : rows.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">{es.programs.empty}</div>
          ) : (
            rows.map((p) => (
              <div key={p.id} onClick={() => router.push(`/programas/${p.id}`)} className={rowClass(COLS, { on: selected.has(p.id) })}>
                <Checkbox checked={selected.has(p.id)} onChange={() => toggle(p.id)} label={`Seleccionar ${p.name}`} />
                <div className="min-w-0 truncate text-sm font-semibold">{p.name}</div>
                <span className="text-[13px] text-ink-2">{p.variants.map((v) => VARIANT_LABEL[v]).join(' · ')}</span>
                {/* Versions in progress (not published) show beside the published state. */}
                <span className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={p.status}>{es.status[p.status]}</Badge>
                  {p.draftCount > 0 && (
                    <Badge tone="draft" title="Versiones en curso, sin publicar">
                      {p.draftCount === 1 ? '1 versión en curso' : `${p.draftCount} versiones en curso`}
                    </Badge>
                  )}
                </span>
                <span className="text-right font-mono text-[12px] text-muted">{formatDateEs(p.updatedAt)}</span>
              </div>
            ))
          )}
        </div>
      </ListBody>
    </div>
  );
}
