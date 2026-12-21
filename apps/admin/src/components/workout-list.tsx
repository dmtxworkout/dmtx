'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CONTENT_STATUS } from '@dmtx/schemas';
import { variantNames } from '@/components/ui/variant-picker';
import type { ContentStatus, WorkoutListItem, WorkoutUsage } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { formatDateEs } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ActionsMenu } from '@/components/ui/actions-menu';
import { confirm as confirmDialog } from '@/components/ui/confirm';
import { SearchField } from '@/components/ui/search-field';
import { ListBody, SelectionBar, TableHead, TableLabels, rowClass } from '@/components/ui/data-table';
import { Checkbox } from '@/components/ui/checkbox';
import { MediaThumb } from '@/components/media-thumb';
import { UsageCell, type UsageGroup } from '@/components/ui/usage-cell';
import { Loader } from '@/components/ui/gorilla-loader';
import { Pager } from '@/components/ui/pager';
import { toast } from '@/components/ui/toast';

const FORMAT_LABEL: Record<string, string> = {
  amrap: 'AMRAP',
  emom: 'EMOM',
  tabata: 'Tabata',
  strength: 'Fuerza',
  chipper: 'Chipper',
  for_time: 'Por tiempo',
  circuit: 'Circuito',
};

const COLS = 'grid-cols-[34px_58px_minmax(0,2fr)_110px_70px_110px_120px_130px_34px] items-center gap-3 px-4';

/** Where a rutina is used: the programs (with their days) and the skills that link it. */
const usageGroups = (u: WorkoutUsage): UsageGroup[] => [
  { title: 'Programas', items: u.programs.map((p) => ({ id: p.id, name: p.name, href: `/programas/${p.id}`, note: p.days.length === 1 ? `día ${p.days[0]}` : `días ${p.days.join(', ')}` })) },
  { title: 'Skills', items: u.skills.map((sk) => ({ id: sk.id, name: sk.name, href: `/skills/${sk.id}` })) },
];

/** The rutinas list. */
export function WorkoutList({
  basePath,
  title,
  newLabel,
  newHref,
  empty,
  searchPlaceholder,
}: {
  basePath: string;
  title: string;
  newLabel: string;
  newHref: string;
  empty: string;
  searchPlaceholder: string;
}) {
  const [search, setSearch] = useState('');
  // Pages of 25; a new search starts over on the first one.
  const PAGE_SIZE = 25;
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const router = useRouter();
  const qc = useQueryClient();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['workouts', 'list', search, page],
    queryFn: () => api.workouts.list({ search: search || undefined, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.workouts.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['workouts'] }),
    // Refused while a program's day or a skill's level uses it: the API says where.
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });
  const bulkStatusMut = useMutation({
    mutationFn: async ({ ids, status }: { ids: string[]; status: ContentStatus }) => {
      await Promise.all(ids.map((id) => api.workouts.update(id, { status })));
    },
    onSuccess: (_d, { ids, status }) => {
      qc.invalidateQueries({ queryKey: ['workouts'] });
      setSelected(new Set());
      toast(ids.length === 1 ? `Ahora está en ${es.status[status]}` : `${ids.length} rutinas ahora en ${es.status[status]}`);
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });

  // Deleted one by one: the API refuses a rutina a program's day or a skill's level uses, and says where.
  const bulkRemove = useMutation({
    mutationFn: async (ids: string[]) => {
      const results = await Promise.allSettled(ids.map((id) => api.workouts.remove(id)));
      return results.flatMap((r, i) => (r.status === 'rejected' ? [`${items.find((w) => w.id === ids[i])?.name ?? 'Rutina'}: ${r.reason instanceof Error ? r.reason.message : es.app.error}`] : []));
    },
    onSuccess: (failed, ids) => {
      qc.invalidateQueries({ queryKey: ['workouts'] });
      setSelected(new Set());
      if (failed.length) toast(failed.join(' · '), 'error');
      else toast(ids.length === 1 ? 'Rutina eliminada' : `${ids.length} rutinas eliminadas`);
    },
  });
  const busy = bulkStatusMut.isPending || bulkRemove.isPending;
  const removeSelected = async () => {
    const ids = [...selected];
    const names = items.filter((w) => ids.includes(w.id)).map((w) => w.name);
    const ok = await confirmDialog({
      title: ids.length === 1 ? `Eliminar «${names[0]}»` : `Eliminar ${ids.length} rutinas`,
      message: `${ids.length === 1 ? 'La rutina desaparece' : `${names.join(', ')} desaparecen`} del portal y de la app. Una rutina que use un programa o un skill no se elimina: el aviso dice dónde está.`,
      confirmLabel: ids.length === 1 ? 'Eliminar rutina' : `Eliminar ${ids.length} rutinas`,
    });
    if (ok) bulkRemove.mutate(ids);
  };

  const items = data?.data ?? [];
  const allSelected = items.length > 0 && items.every((w) => selected.has(w.id));
  const someSelected = items.some((w) => selected.has(w.id));

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(items.map((w) => w.id)));

  // The first load shows only the loader; searching keeps the previous rows meanwhile.
  if (isLoading) return <Loader className="flex-1" />;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader
        title={title}
        actions={
          <Link href={newHref}>
            <Button>{newLabel}</Button>
          </Link>
        }
      >
        <SearchField
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder={searchPlaceholder}
        />
      </PageHeader>

      <ListBody>
        {isError ? (
          <div className="p-10 text-center text-sm text-accent-dark">{es.app.error}</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted">{empty}</div>
        ) : (
          <div>
            <TableHead cols={COLS}>
              <Checkbox checked={allSelected} indeterminate={!allSelected && someSelected} onChange={toggleAll} label="Seleccionar todo" />
              {selected.size > 0 ? (
                <SelectionBar
                  count={selected.size}
                  noun={['seleccionada', 'seleccionadas']}
                  pageCount={items.length}
                  allSelected={allSelected}
                  onSelectPage={() => setSelected(new Set(items.map((w) => w.id)))}
                  onClear={() => setSelected(new Set())}
                  span={8}
                  actions={
                    <>
                      <ActionsMenu
                        label={bulkStatusMut.isPending ? es.app.saving : 'Cambiar estado'}
                        size="sm"
                        items={CONTENT_STATUS.map((st) => ({ label: es.status[st], disabled: busy, onSelect: () => bulkStatusMut.mutate({ ids: [...selected], status: st }) }))}
                      />
                      <Button variant="outline" size="sm" disabled={busy} onClick={() => void removeSelected()} className="border-accent-dark/30 text-accent-dark hover:bg-red-50">
                        {bulkRemove.isPending ? 'Eliminando…' : 'Eliminar'}
                      </Button>
                    </>
                  }
                />
              ) : (
                <TableLabels labels={['', 'Nombre', 'Formato', 'Variantes', 'Estado', 'Usos', 'Actualizado', '']} />
              )}
            </TableHead>
            <div>
              {/* The variants of a rutina (one family) sit together: the first on the page leads, the rest follow it marked as its variants. */}
              {items
                .flatMap((w: WorkoutListItem, i, all) => {
                  if (w.familyId && all.findIndex((x) => x.familyId === w.familyId) !== i) return [];
                  return [w, ...(w.familyId ? all.filter((x, k) => k !== i && x.familyId === w.familyId) : [])].map((x, k) => ({ w: x, nested: k > 0 }));
                })
                .map(({ w, nested }) => (
                <div key={w.id} onClick={() => router.push(`${basePath}/${w.id}`)} className={rowClass(COLS, { on: selected.has(w.id), className: nested ? 'bg-surface-2/40' : undefined })}>
                  <Checkbox checked={selected.has(w.id)} onChange={() => toggle(w.id)} label={`Seleccionar ${w.name}`} />
                  {w.thumbnailAssetId ? (
                    <MediaThumb assetId={w.thumbnailAssetId} className="h-9 w-[52px] rounded-md" />
                  ) : (
                    <div className="h-9 w-[52px] rounded-md" style={{ background: 'repeating-linear-gradient(135deg,#eeeae2 0 5px,#e4dfd5 5px 10px)' }} />
                  )}
                  <span className="flex min-w-0 items-center gap-2">
                    {nested && <span aria-hidden className="shrink-0 text-ink-4">↳</span>}
                    <span className="truncate font-semibold text-ink">{w.name}</span>
                    {!w.listed && (
                      <span
                        className="shrink-0 rounded border border-line-2 bg-surface-2 px-1.5 font-mono text-[9.5px] uppercase leading-4 tracking-wider text-ink-3"
                        title={
                          w.createdInProgram
                            ? `Escrita en el programa «${w.createdInProgram.name}». No aparece en la app por sí sola.`
                            : 'No aparece en la app por sí sola: solo dentro de los programas que la usan.'
                        }
                      >
                        Solo en programas
                      </span>
                    )}
                  </span>
                  <span className="text-[13px] text-ink-2">{w.isGuided && w.format ? (FORMAT_LABEL[w.format] ?? w.format) : w.hasVideo ? 'Video' : '—'}</span>
                  <span className="truncate text-[13px] text-ink-2">{variantNames(w.variants)}</span>
                  <span>
                    <Badge tone={w.status}>{es.status[w.status]}</Badge>
                  </span>
                  <UsageCell groups={usageGroups(w.usedIn)} />
                  <span className="font-mono text-[12px] text-muted">{formatDateEs(w.updatedAt)}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm(es.app.confirmDelete)) remove.mutate(w.id);
                    }}
                    className="text-faint-2 opacity-0 transition-opacity hover:text-accent-dark group-hover:opacity-100"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
        {/* The page pill stays in view at the bottom while the rows scroll under it. */}
        {data && data.total > 0 && !isError && (
          <div className="pointer-events-none sticky bottom-2 z-20 mt-8 flex justify-start">
            <Pager page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} className="pointer-events-auto" />
          </div>
        )}
      </ListBody>
    </div>
  );
}
