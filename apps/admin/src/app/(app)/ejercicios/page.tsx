'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BulkExerciseInput } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { formatDateEs } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog } from '@/components/ui/dialog';
import { PageHeader } from '@/components/ui/page-header';
import { SearchField } from '@/components/ui/search-field';
import { ListBody, SelectionBar, TableHead, TableLabels, rowClass } from '@/components/ui/data-table';
import { ChipsCell } from '@/components/ui/chips-cell';
import { Select } from '@/components/ui/select';
import { Thumb } from '@/components/ui/thumb';
import { ActionsMenu } from '@/components/ui/actions-menu';
import { toast } from '@/components/ui/toast';
import { MediaThumb } from '@/components/media-thumb';
import { EquipmentPicker, MusclePicker, useTaxonomy } from '@/components/tag-pickers';
import { Loader } from '@/components/ui/gorilla-loader';

const COLS = 'grid-cols-[36px_74px_minmax(0,1.3fr)_minmax(0,1.7fr)_minmax(0,1fr)_110px_96px_140px] items-center gap-3.5 px-4';

type Archived = 'false' | 'true' | 'all';
/** A bulk dialog: which tags to add or remove, or the delete confirmation. */
type Bulk = 'add_muscles' | 'add_equipment' | 'remove_muscles' | 'remove_equipment' | 'delete';

// useSearchParams needs a Suspense boundary above it for the build's static pass.
export default function ExercisesPage() {
  return (
    <Suspense fallback={null}>
      <Exercises />
    </Suspense>
  );
}

/** What an exercise may lack (`?falta=`): the Panel links here with one. */
const MISSING = { video: 'video', musculos: 'muscles' } as const;
type Missing = keyof typeof MISSING;

function Exercises() {
  const qc = useQueryClient();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState<Archived>('false');
  const asked = useSearchParams().get('falta');
  const missing = asked && asked in MISSING ? (asked as Missing) : null;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<Bulk | null>(null);
  const [muscleIds, setMuscleIds] = useState<string[]>([]);
  const [equipmentIds, setEquipmentIds] = useState<string[]>([]);
  const [ticked, setTicked] = useState<Set<string>>(new Set());

  const { data, isLoading, isError } = useQuery({
    queryKey: ['exercises', 'list', search, archived, missing],
    queryFn: () => api.exercises.list({ search: search || undefined, pageSize: 50, archived, missing: missing ? MISSING[missing] : undefined }),
    placeholderData: keepPreviousData,
  });
  const rows = useMemo(() => data?.data ?? [], [data]);
  const { data: taxonomy, isLoading: taxonomyLoading } = useTaxonomy();
  const muscleName = (id: string) => taxonomy?.muscles.find((m) => m.id === id)?.name ?? '';
  const equipmentName = (id: string) => taxonomy?.equipment.find((q) => q.id === id)?.name ?? '';

  const pageIds = rows.map((r) => r.id);
  const allSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const chosen = rows.filter((r) => selected.has(r.id));
  const clear = () => setSelected(new Set());

  // Tags the selected exercises carry, for the "Quitar…" dialogs.
  const removable = useMemo(() => {
    const ms = new Set(chosen.flatMap((e) => e.muscleIds));
    const eqs = new Set(chosen.flatMap((e) => e.equipmentIds));
    return {
      muscles: (taxonomy?.muscles ?? []).filter((m) => ms.has(m.id)),
      equipment: (taxonomy?.equipment ?? []).filter((e) => eqs.has(e.id)),
    };
  }, [chosen, taxonomy]);

  const openBulk = (b: Bulk) => {
    setMuscleIds([]);
    setEquipmentIds([]);
    setTicked(new Set());
    setBulk(b);
  };
  const run = useMutation({
    mutationFn: (input: Omit<BulkExerciseInput, 'ids'>) => api.exercises.bulk({ ids: [...selected], ...input } as BulkExerciseInput),
    onSuccess: (res, input) => {
      setBulk(null);
      qc.invalidateQueries({ queryKey: ['exercises'] });
      qc.invalidateQueries({ queryKey: ['taxonomy'] });
      const n = res.done;
      const verb: Record<BulkExerciseInput['action'], string> = {
        archive: 'archivado',
        restore: 'restaurado',
        delete: 'eliminado',
        add_muscles: 'actualizado',
        remove_muscles: 'actualizado',
        add_equipment: 'actualizado',
        remove_equipment: 'actualizado',
      };
      if (n > 0) toast(`${n} ejercicio${n === 1 ? '' : 's'} ${verb[input.action]}${n === 1 ? '' : 's'}`);
      if (res.refused.length) {
        toast(`Sin eliminar: ${res.refused.map((r) => `${r.name} (${r.reason})`).join('; ')}. Archívalos en su lugar.`, 'error');
      }
      if (input.action === 'delete' || input.action === 'archive' || input.action === 'restore') {
        // Keep only what stayed on this list.
        setSelected(new Set(res.refused.map((r) => r.id)));
      }
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });

  const tick = (id: string, on: boolean) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  // The first load shows only the loader, until the rows and their muscle names are both in;
  // searching or filtering keeps the previous rows meanwhile.
  if (isLoading || taxonomyLoading) return <Loader className="flex-1" />;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader
        title={es.exercises.title}
        actions={
          <>
            <Button variant="outline">Exportar</Button>
            <Link href="/ejercicios/nuevo">
              <Button>{es.exercises.new}</Button>
            </Link>
          </>
        }
      >
        <div className="flex items-center gap-2.5">
          <SearchField value={search} onChange={setSearch} placeholder="Buscar por nombre o alias" />
          <Select
            value={archived}
            onChange={(e) => {
              setArchived(e.target.value as Archived);
              clear();
            }}
            className="h-10 w-[150px] shrink-0"
            aria-label="Estado"
          >
            <option value="false">Activos</option>
            <option value="true">Archivados</option>
            <option value="all">Todos</option>
          </Select>
          <Select
            value={missing ?? ''}
            onChange={(e) => {
              router.replace(e.target.value ? `/ejercicios?falta=${e.target.value}` : '/ejercicios');
              clear();
            }}
            className="h-10 w-[170px] shrink-0"
            aria-label="Lo que les falta"
          >
            <option value="">Completos o no</option>
            <option value="video">Sin video</option>
            <option value="musculos">Sin músculos</option>
          </Select>
        </div>
      </PageHeader>

      <ListBody>
        <div>
          <TableHead cols={COLS}>
            <Checkbox
              checked={allSelected}
              indeterminate={!allSelected && selected.size > 0}
              onChange={(on) => setSelected(on ? new Set(pageIds) : new Set())}
              label={allSelected ? 'Quitar la selección' : 'Seleccionar todo'}
            />
            {selected.size > 0 ? (
              <SelectionBar
                count={selected.size}
                noun={['seleccionado', 'seleccionados']}
                pageCount={pageIds.length}
                allSelected={allSelected}
                onSelectPage={() => setSelected(new Set(pageIds))}
                onClear={clear}
                span={7}
                actions={
                  <>
                    <Button type="button" variant="outline" size="sm" onClick={() => openBulk('add_muscles')} disabled={run.isPending}>
                      Agregar músculos
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => openBulk('add_equipment')} disabled={run.isPending}>
                      Agregar equipo
                    </Button>
                    {archived !== 'true' && (
                      <Button type="button" variant="outline" size="sm" onClick={() => run.mutate({ action: 'archive', muscleIds: [], equipmentIds: [] })} disabled={run.isPending}>
                        Archivar
                      </Button>
                    )}
                    {archived !== 'false' && (
                      <Button type="button" variant="outline" size="sm" onClick={() => run.mutate({ action: 'restore', muscleIds: [], equipmentIds: [] })} disabled={run.isPending}>
                        Restaurar
                      </Button>
                    )}
                    <ActionsMenu
                      label="···"
                      chevron={false}
                      size="sm"
                      ariaLabel="Más acciones"
                      items={[
                        { label: 'Quitar músculos', onSelect: () => openBulk('remove_muscles'), disabled: removable.muscles.length === 0 },
                        { label: 'Quitar equipo', onSelect: () => openBulk('remove_equipment'), disabled: removable.equipment.length === 0 },
                        { label: 'Eliminar', onSelect: () => openBulk('delete'), danger: true },
                      ]}
                    />
                  </>
                }
              />
            ) : (
              <TableLabels labels={['', 'Nombre', 'Músculos', 'Equipo', 'Dificultad', '', 'Actualizado']} right={[6]} />
            )}
          </TableHead>

          {isError ? (
            <div className="p-8 text-center text-sm text-accent-dark">{es.app.error}</div>
          ) : rows.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">{es.exercises.empty}</div>
          ) : (
            rows.map((e) => {
              const on = selected.has(e.id);
              return (
                <div
                  key={e.id}
                  onClick={() => router.push(`/ejercicios/${e.id}`)}
                  className={rowClass(COLS, { on })}
                >
                  <Checkbox
                    checked={on}
                    onChange={(v) =>
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (v) next.add(e.id);
                        else next.delete(e.id);
                        return next;
                      })
                    }
                    label={`Seleccionar ${e.name}`}
                  />
                  {e.thumbnailAssetId ? (
                    <MediaThumb assetId={e.thumbnailAssetId} className="h-[46px] w-[74px] rounded-[7px]" />
                  ) : (
                    <Thumb className="h-[46px] w-[74px] rounded-[7px]" ratio="auto" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{e.name}</div>
                    {e.description && <div className="truncate font-mono text-[11px] text-muted">{e.description}</div>}
                  </div>
                  {/* Its muscles and its equipment as chips: two, and «+N» with the rest on hover. */}
                  <ChipsCell names={e.muscleIds.map(muscleName).filter(Boolean)} />
                  <ChipsCell names={e.equipmentIds.map(equipmentName).filter(Boolean)} />
                  <span className="text-[13px] text-ink-2">{es.difficulty[e.difficulty]}</span>
                  <span>{e.archivedAt && <Badge tone="archived">Archivado</Badge>}</span>
                  <span className="text-right font-mono text-[12px] text-muted">{formatDateEs(e.updatedAt)}</span>
                </div>
              );
            })
          )}
        </div>
      </ListBody>

      {/* Add tags: the same pickers as the exercise form, applied to every selected exercise. */}
      <Dialog
        open={bulk === 'add_muscles' || bulk === 'add_equipment'}
        onClose={() => setBulk(null)}
        title={bulk === 'add_muscles' ? 'Agregar músculos' : 'Agregar equipo'}
        className="max-w-md"
      >
        <div className="flex flex-col gap-4 p-5">
          <p className="text-[13px] text-ink-2">
            A {selected.size === 1 ? '1 ejercicio' : `${selected.size} ejercicios`}. Lo que ya tengan se mantiene.
          </p>
          {bulk === 'add_muscles' ? <MusclePicker value={muscleIds} onChange={setMuscleIds} /> : <EquipmentPicker value={equipmentIds} onChange={setEquipmentIds} />}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setBulk(null)}>
              {es.app.cancel}
            </Button>
            <Button
              type="button"
              disabled={run.isPending || (bulk === 'add_muscles' ? muscleIds.length === 0 : equipmentIds.length === 0)}
              onClick={() =>
                run.mutate(
                  bulk === 'add_muscles'
                    ? { action: 'add_muscles', muscleIds, equipmentIds: [] }
                    : { action: 'add_equipment', muscleIds: [], equipmentIds },
                )
              }
            >
              {run.isPending ? es.app.saving : 'Agregar'}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Remove tags: tick which of the tags the selection carries to take off. */}
      <Dialog
        open={bulk === 'remove_muscles' || bulk === 'remove_equipment'}
        onClose={() => setBulk(null)}
        title={bulk === 'remove_muscles' ? 'Quitar músculos' : 'Quitar equipo'}
        className="max-w-md"
      >
        <div className="flex flex-col gap-4 p-5">
          <p className="text-[13px] text-ink-2">
            Se quitará de {selected.size === 1 ? '1 ejercicio' : `los ${selected.size} ejercicios seleccionados`} que lo tengan.
          </p>
          <div className="flex flex-col gap-1">
            {/* Rows are not <label>s: a label would forward the click to the button and toggle twice. */}
            {(bulk === 'remove_muscles' ? removable.muscles : removable.equipment).map((t) => (
              <div
                key={t.id}
                onClick={() => tick(t.id, !ticked.has(t.id))}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px] text-ink hover:bg-surface-2"
              >
                <Checkbox checked={ticked.has(t.id)} onChange={(on) => tick(t.id, on)} label={t.name} />
                <span className="font-medium">{t.name}</span>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setBulk(null)}>
              {es.app.cancel}
            </Button>
            <Button
              type="button"
              disabled={run.isPending || ticked.size === 0}
              onClick={() =>
                run.mutate(
                  bulk === 'remove_muscles'
                    ? { action: 'remove_muscles', muscleIds: [...ticked], equipmentIds: [] }
                    : { action: 'remove_equipment', muscleIds: [], equipmentIds: [...ticked] },
                )
              }
            >
              {run.isPending ? es.app.saving : 'Quitar'}
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={bulk === 'delete'} onClose={() => setBulk(null)} title="Eliminar ejercicios" className="max-w-sm">
        <div className="flex flex-col gap-4 p-5">
          <p className="text-[14px] leading-relaxed text-ink-2">
            ¿Eliminar {selected.size === 1 ? 'este ejercicio' : `estos ${selected.size} ejercicios`}? Los que use alguna rutina, bloque
            reutilizable o resultado de usuarios no se eliminarán; archívalos en su lugar.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setBulk(null)}>
              {es.app.cancel}
            </Button>
            <Button type="button" disabled={run.isPending} onClick={() => run.mutate({ action: 'delete', muscleIds: [], equipmentIds: [] })}>
              {run.isPending ? es.app.saving : es.app.delete}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
