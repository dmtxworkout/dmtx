'use client';

// The Equipos and Variantes pages: one flat list of tags in a table with search,
// an add row, inline rename, and bulk select → delete. Deleting a tag simply
// takes it off the exercises (or rutinas) that carried it.
import { useMemo, useState, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { PageHeader } from '@/components/ui/page-header';
import { SearchField } from '@/components/ui/search-field';
import { ListBody, SelectionBar, TableHead, TableLabels, rowClass } from '@/components/ui/data-table';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog } from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { Loader } from '@/components/ui/gorilla-loader';

type Row = { id: string; name: string; /** What carries it: exercises, or rutinas. */ count: number };

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

interface Kind {
  /** "músculo" — used in copy. */
  singular: string;
  plural: string;
  title: string;
  empty: string;
  /** What the count column counts («ejercicio» / «rutina»). */
  countNoun: [string, string];
  countLabel: string;
  placeholder: string;
  rows: (t: Awaited<ReturnType<typeof api.taxonomy.get>>) => Row[];
  create: (name: string) => Promise<unknown>;
  rename: (id: string, name: string) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
}

export const EQUIPMENT: Kind = {
  singular: 'equipo',
  plural: 'equipos',
  title: 'Equipos',
  empty: 'Aún no hay equipo. Empieza por Peso corporal, Mancuernas, Barra…',
  countNoun: ['ejercicio', 'ejercicios'],
  countLabel: 'Ejercicios',
  placeholder: '+ Equipo (Enter para agregar)',
  rows: (t) => t.equipment.map((e) => ({ id: e.id, name: e.name, count: e.exerciseCount })),
  create: (name) => api.taxonomy.createEquipment({ name }),
  rename: (id, name) => api.taxonomy.updateEquipment(id, { name }),
  remove: (id) => api.taxonomy.removeEquipment(id),
};

export const VARIANTS: Kind = {
  singular: 'variante',
  plural: 'variantes',
  title: 'Variantes',
  empty: 'Aún no hay variantes. Empieza por Gym y Casa: dónde o cómo se hace una rutina.',
  countNoun: ['rutina', 'rutinas'],
  countLabel: 'Rutinas',
  placeholder: '+ Variante (Enter para agregar)',
  rows: (t) => t.variants.map((v) => ({ id: v.id, name: v.name, count: v.workoutCount })),
  create: (name) => api.taxonomy.createVariant({ name }),
  rename: (id, name) => api.taxonomy.updateVariant(id, { name }),
  remove: (id) => api.taxonomy.removeVariant(id),
};

const COLS = 'grid-cols-[36px_minmax(0,1fr)_140px] items-center gap-3.5 px-4';

export function TagTable({ kind }: { kind: Kind }) {
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery({
    queryKey: ['taxonomy'],
    queryFn: () => api.taxonomy.get(),
  });
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  // Names being created right now: shown as ghost rows until the list refetches.
  const [adding, setAdding] = useState<string[]>([]);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['taxonomy'] });
  const fail = (e: unknown) => toast(e instanceof Error ? e.message : es.app.error, 'error');

  const all = useMemo(() => (data ? kind.rows(data) : []), [data, kind]);
  const q = fold(search.trim());
  const rows = all.filter((r) => !q || fold(r.name).includes(q));
  const pageIds = rows.map((r) => r.id);
  const allSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const chosen = all.filter((r) => selected.has(r.id));
  const affected = chosen.reduce((n, r) => n + r.count, 0);

  const add = async () => {
    const name = draft.trim();
    if (!name) return;
    setDraft('');
    setAdding((xs) => [...xs, name]);
    try {
      await kind.create(name);
      await refresh();
    } catch (e) {
      setDraft(name);
      fail(e);
    } finally {
      setAdding((xs) => xs.filter((x) => x !== name));
    }
  };
  const submitRename = async () => {
    if (!editing) return;
    const { id, name } = editing;
    setEditing(null);
    const row = all.find((r) => r.id === id);
    if (!row || !name.trim() || name.trim() === row.name) return;
    try {
      await kind.rename(id, name.trim());
      await refresh();
    } catch (e) {
      fail(e);
    }
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>, fn: () => void, cancel?: () => void) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      fn();
    } else if (e.key === 'Escape' && cancel) cancel();
  };
  const remove = useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) await kind.remove(id);
      return ids.length;
    },
    onSuccess: (n) => {
      setSelected(new Set());
      setConfirm(false);
      refresh();
      qc.invalidateQueries({ queryKey: ['exercises'] });
      qc.invalidateQueries({ queryKey: ['workouts'] });
      toast(n === 1 ? `1 ${kind.singular} eliminado` : `${n} ${kind.plural} eliminados`);
    },
    onError: (e) => {
      setConfirm(false);
      refresh();
      fail(e);
    },
  });

  if (isLoading) return <Loader className="flex-1" />;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader title={kind.title}>
        <SearchField value={search} onChange={setSearch} placeholder="Buscar" />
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
                onClear={() => setSelected(new Set())}
                span={2}
                actions={
                  <Button type="button" variant="outline" size="sm" onClick={() => setConfirm(true)} disabled={remove.isPending}>
                    {es.app.delete}
                  </Button>
                }
              />
            ) : (
              <TableLabels labels={['Nombre', kind.countLabel]} right={[1]} />
            )}
          </TableHead>

          {/* The add row opens the list: type a name, Enter, and keep typing the next one. */}
          <div className={`grid ${COLS} border-b border-line py-2`}>
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => onKey(e, () => void add())}
                placeholder={kind.placeholder}
                aria-label={`Nuevo ${kind.singular}`}
                className="col-span-2 h-[30px] min-w-0 rounded-[7px] border border-dashed border-line-2 bg-surface-3 px-2.5 text-[13px] text-ink placeholder:text-muted-2 focus:border-accent focus:outline-none"
              />
            <span />
          </div>
          {adding.map((name, i) => (
            <div
              key={`adding-${i}`}
              className={`grid ${COLS} border-b border-line py-2.5 opacity-70`}
              aria-busy="true"
            >
              <span
                className="ml-0.5 block h-3.5 w-3.5 animate-spin rounded-full border-2 border-line-2 border-t-ink"
                aria-hidden
              />
              <span className="truncate text-sm font-semibold text-ink">{name}</span>
                  <span className="text-right font-mono text-[12px] text-muted">Agregando…</span>
            </div>
          ))}

          {isError ? (
            <div className="p-8 text-center text-sm text-accent-dark">{es.app.error}</div>
          ) : rows.length === 0 && adding.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">
              {q ? 'Sin resultados.' : kind.empty}
            </div>
          ) : (
            rows.map((r) => {
              const on = selected.has(r.id);
              return (
                <div
                  key={r.id}
                  className={rowClass(COLS, { on, clickable: false })}
                >
                  <Checkbox
                    checked={on}
                    onChange={(v) =>
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (v) next.add(r.id);
                        else next.delete(r.id);
                        return next;
                      })
                    }
                    label={`Seleccionar ${r.name}`}
                  />
                  {editing?.id === r.id ? (
                    <input
                      autoFocus
                      value={editing.name}
                      onChange={(e) => setEditing({ id: r.id, name: e.target.value })}
                      onBlur={() => void submitRename()}
                      onKeyDown={(e) =>
                        onKey(
                          e,
                          () => void submitRename(),
                          () => setEditing(null),
                        )
                      }
                      className="h-[30px] min-w-0 rounded-[7px] border border-accent bg-surface px-2 text-sm text-ink focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditing({ id: r.id, name: r.name })}
                      title="Clic para renombrar"
                      className="min-w-0 truncate text-left text-sm font-semibold text-ink"
                    >
                      {r.name}
                    </button>
                  )}
                  <span className="text-right font-mono text-[12px] text-muted">
                    {r.count} {r.count === 1 ? kind.countNoun[0] : kind.countNoun[1]}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </ListBody>

      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Eliminar"
        className="max-w-sm"
      >
        <div className="flex flex-col gap-4 p-5">
          <p className="text-[14px] leading-relaxed text-ink-2">
            ¿Eliminar{' '}
            {chosen.length === 1 ? (
              <strong className="font-semibold text-ink">{chosen[0]?.name}</strong>
            ) : (
              `estos ${chosen.length} ${kind.plural}`
            )}
            ?{' '}
            {affected > 0
              ? `Se quitará de ${kind.countNoun[1] === 'rutinas' ? 'las rutinas' : 'los ejercicios'} que lo usan (${affected} ${affected === 1 ? 'etiqueta' : 'etiquetas'} en total). Siguen igual, solo sin esta etiqueta.`
              : `${kind.countNoun[1] === 'rutinas' ? 'Ninguna rutina' : 'Ningún ejercicio'} lo usa.`}
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirm(false)}>
              {es.app.cancel}
            </Button>
            <Button
              type="button"
              disabled={remove.isPending}
              onClick={() => remove.mutate([...selected])}
            >
              {remove.isPending ? es.app.saving : es.app.delete}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
