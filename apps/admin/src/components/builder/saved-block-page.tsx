'use client';

// «Bloques guardados»: the list (name, section, usage, updated) and one block's
// page — the block editor with its usage and version history. Saving publishes
// a revision of the saved block; every rutina linking it sees the change.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SavedBlock, SavedBlockListItem } from '@dmtx/schemas';
import { splitSections } from '@dmtx/core';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { formatDateEs } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Loader } from '@/components/ui/gorilla-loader';
import { SearchField } from '@/components/ui/search-field';
import { ListBody, TableHead, TableLabels, rowClass } from '@/components/ui/data-table';
import { UsageCell } from '@/components/ui/usage-cell';
import { toast } from '@/components/ui/toast';
import { confirm } from '@/components/ui/confirm';
import { useUnsavedChanges } from '@/components/unsaved-changes';
import { useCatalog } from './catalog';
import { BlockEditor } from './block-editor';
import { RevisionHistory } from './revision-history';
import { VERSIONS_ICON } from './builder-tools';
import { SECTION_LABEL, blockInput, fmtMinutes, type BlockDraft } from './model';
import { IconButton, inputClass, Panel, Seg, TopBar } from './ui';

const COLS = 'grid-cols-[minmax(0,1fr)_130px_120px_150px] items-center gap-3.5 px-4';

export function SavedBlockList() {
  const [search, setSearch] = useState('');
  const router = useRouter();
  const { data, isLoading, isError } = useQuery({
    queryKey: ['saved-blocks', search],
    queryFn: () => api.savedBlocks.list({ search: search || undefined, pageSize: 100 }),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  if (isLoading) return <Loader className="flex-1" />;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader
        title={es.savedBlocks.title}
        actions={
          <Link href="/bloques/nuevo">
            <Button>{es.savedBlocks.new}</Button>
          </Link>
        }
      >
        <SearchField value={search} onChange={setSearch} placeholder="Buscar bloque guardado" />
      </PageHeader>
      <ListBody>
        <div>
          <TableHead cols={COLS}>
            <TableLabels labels={['Nombre', 'Sección', 'Usos', 'Actualizado']} right={[3]} />
          </TableHead>
          {isError ? (
            <div className="p-8 text-center text-sm text-accent-dark">{es.app.error}</div>
          ) : rows.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">{es.savedBlocks.empty}</div>
          ) : (
            rows.map((b: SavedBlockListItem) => (
              <div key={b.id} onClick={() => router.push(`/bloques/${b.id}`)} className={rowClass(COLS)}>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{b.name}</div>
                  <div className="font-mono text-[11px] text-muted">
                    {b.format ? b.format.toUpperCase() : b.hasVideo ? 'Video' : 'Secuencia'} · {fmtMinutes(b.durationSeconds)}
                  </div>
                </div>
                <span className="text-[13px] text-ink-2">{SECTION_LABEL[b.section]}</span>
                <UsageCell
                  groups={[
                    { title: 'Rutinas', items: b.usedIn.workouts.map((w) => ({ id: w.id, name: w.name, href: `/rutinas/${w.id}`, note: w.blockName ?? undefined })) },
                    { title: 'Programas publicados', items: b.usedIn.programs.map((p) => ({ id: p.id, name: p.name, href: `/programas/${p.id}` })) },
                  ]}
                />
                <span className="text-right font-mono text-[12px] text-muted">{formatDateEs(b.updatedAt)}</span>
              </div>
            ))
          )}
        </div>
      </ListBody>
    </div>
  );
}

const draftOf = (s: SavedBlock): BlockDraft => {
  const { main } = splitSections(s.sourceText ?? '');
  return { key: s.id, id: s.id, section: s.section, name: s.name, savedBlockId: null, savedBlock: null, text: main, goals: s.goals, videoAssetId: s.videoAssetId, videoSeconds: s.hasVideo && !s.isGuided ? s.durationSeconds : null, mode: s.videoAssetId && !main.trim() ? 'video' : 'text', currentRevision: s.currentRevision };
};

export function SavedBlockEditor({ saved }: { saved: SavedBlock }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { catalog, exerciseMedia, ready, refetch } = useCatalog();
  const [b, setB] = useState<BlockDraft>(() => draftOf(saved));
  const payload = useMemo(() => {
    if (!ready) return null;
    const input = blockInput({ ...b, savedBlockId: null }, catalog);
    return { name: b.name ?? '', section: b.section, sourceText: input.sourceText, format: input.format, groups: input.groups, videoAssetId: input.videoAssetId, goals: input.goals };
  }, [b, catalog, ready]);
  const baseline = useMemo(() => {
    const input = blockInput(draftOf(saved), catalog);
    return JSON.stringify({ name: saved.name, section: saved.section, sourceText: input.sourceText, format: input.format, groups: input.groups, videoAssetId: input.videoAssetId, goals: input.goals });
  }, [saved, catalog]);
  const dirty = !!payload && JSON.stringify(payload) !== baseline;
  const save = useMutation({
    mutationFn: () => api.savedBlocks.update(saved.id, payload!),
    onSuccess: (fresh) => {
      qc.setQueryData(['saved-block', saved.id], fresh);
      qc.invalidateQueries({ queryKey: ['saved-blocks'] });
      qc.invalidateQueries({ queryKey: ['revisions'] });
      setB(draftOf(fresh));
      toast(fresh.usedIn.workouts.length ? `Bloque guardado. Cambió en ${fresh.usedIn.workouts.length} ${fresh.usedIn.workouts.length === 1 ? 'rutina' : 'rutinas'}.` : 'Bloque guardado');
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });
  const { bar } = useUnsavedChanges({ dirty, saving: save.isPending, onSave: () => save.mutate(), onDiscard: () => setB(draftOf(saved)), canSave: !!b.name?.trim() });
  const [historyOpen, setHistoryOpen] = useState(false);
  const remove = async () => {
    if (!(await confirm({ title: 'Eliminar el bloque guardado', message: 'Se rechaza mientras alguna rutina lo use: desvincúlalo ahí primero.', confirmLabel: 'Eliminar' }))) return;
    try {
      await api.savedBlocks.remove(saved.id);
      qc.invalidateQueries({ queryKey: ['saved-blocks'] });
      router.push('/bloques');
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };
  if (!ready) return <Loader className="flex-1" />;
  const uses = saved.usedIn.workouts.length;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <TopBar
        crumbs={[{ label: es.savedBlocks.title, href: '/bloques' }, { label: b.name || 'Bloque guardado', title: 'Ver las versiones', onClick: () => setHistoryOpen((v) => !v) }]}
        status={<Badge tone="neutral">{SECTION_LABEL[b.section]}</Badge>}
        actions={[]}
        right={<IconButton label="Versiones" path={VERSIONS_ICON} onClick={() => setHistoryOpen((v) => !v)} />}
      />
      {bar}
      <div className="min-h-0 flex-1 overflow-y-auto bg-paper px-6 py-5">
        {historyOpen ? (
          // The versions, in the form's place (like a builder card's second screen), with a way back.
          <div className="mx-auto flex max-w-[640px] flex-col gap-4">
            <div className="flex items-center gap-3">
              <button type="button" aria-label="Volver" onClick={() => setHistoryOpen(false)} className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-line-3 text-ink hover:bg-line-2">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
              <span className="flex min-w-0 flex-col">
                <span className="text-[16px] font-bold text-ink">Versiones del bloque guardado</span>
                <span className="truncate text-[13px] text-ink-3">{b.name || 'Bloque guardado'}</span>
              </span>
            </div>
            <div className="rounded-[18px] border border-line bg-surface px-4 py-3">
              <RevisionHistory kind="saved_block" ownerId={saved.id} catalog={catalog} current="live" onShow={() => undefined} onRestored={() => qc.invalidateQueries({ queryKey: ['saved-block', saved.id] })} bare />
            </div>
          </div>
        ) : (
        <div className="mx-auto flex max-w-[640px] flex-col gap-4">
          <div className="rounded-[14px] border border-[#c9d8ef] bg-[#f1f6fd] px-3.5 py-2.5 text-[13px] leading-snug text-[#1f3d66]">
            {uses ? (
              <>
                En {uses} {uses === 1 ? 'rutina' : 'rutinas'}
                {saved.usedIn.programs.length ? ` · ${saved.usedIn.programs.length} ${saved.usedIn.programs.length === 1 ? 'programa publicado' : 'programas publicados'}` : ''}. Lo que guardes aquí cambia en todas.
              </>
            ) : (
              'Ninguna rutina lo usa todavía: agrégalo desde el «+» de una rutina, «Bloque guardado…».'
            )}
          </div>
          <Panel title="Detalles">
            <input aria-label="Nombre" value={b.name ?? ''} onChange={(e) => setB({ ...b, name: e.target.value })} placeholder="Nombre del bloque guardado" className={inputClass} />
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-ink">Sección</span>
              <Seg
                label="Sección"
                value={b.section}
                onChange={(section) => setB({ ...b, section })}
                options={[
                  { value: 'warmup', label: 'Calentamiento' },
                  { value: 'main', label: 'Bloque' },
                  { value: 'cooldown', label: 'Estiramiento' },
                ]}
              />
            </div>
          </Panel>
          <BlockEditor block={{ ...b, name: null, section: 'main' }} onChange={(p) => setB((x) => ({ ...x, ...p, name: x.name, section: x.section }))} catalog={catalog} exerciseMedia={exerciseMedia} onCatalogChanged={() => void refetch()} hideName />
          <Button variant="outline" className="self-start text-accent-dark" onClick={() => void remove()}>
            Eliminar bloque guardado
          </Button>
        </div>
        )}
      </div>
    </div>
  );
}

/** «Nuevo bloque guardado»: created empty on the server, then edited. */
export function NewSavedBlock() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const create = useMutation({
    mutationFn: () => api.savedBlocks.create({ name: 'Nuevo bloque guardado', section: 'main', sourceText: '', groups: [], goals: [] }),
    onSuccess: (sb) => router.replace(`/bloques/${sb.id}`),
    onError: () => setFailed(true),
  });
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    create.mutate();
  }, [create]);
  return <div className="flex flex-1 items-center justify-center text-[13px] text-muted">{failed ? es.app.error : 'Creando el bloque…'}</div>;
}
