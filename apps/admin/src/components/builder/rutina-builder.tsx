'use client';

// The rutina page: the same block nodes and floating card as the program
// builder, for one rutina (no weeks). Saving follows use-versioning: a published
// rutina is never saved onto — its changes go to a new version, published apart.
import { useRouter } from 'next/navigation';
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { type Draft, type RevisionDetail, type SavedBlockListItem, type Workout, type WorkoutDraftInput, type WorkoutRevisionSnapshot } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useVariants } from '@/components/ui/variant-picker';
import { toast } from '@/components/ui/toast';
import { confirm } from '@/components/ui/confirm';
import { useCatalog } from './catalog';
import { BlockEditor, SaveBlockDialog, blockMenu } from './block-editor';
import { blockFromApi, blockInput, copyBlockDraft, hydrateLinkedBlocks, isOrphanLinked, linkedBlockDraft, newBlockDraft, workoutFromApi, workoutFromRevision, workoutInput, type BlockDraft, type WorkoutDraft } from './model';
import { BlockChain, BlockNode, DAY_W, DayBranch, DayNode, NewVariantMenu, TOOL_PATHS, fanPos } from './nodes';
import { DuplicateVariantDialog, VariantRow, VariantScreenBody } from './variant-screen';
import { cn } from '@/lib/utils';
import { applySavedEdits } from './program-builder';
import { BuilderTools, EditorCard, versionsCard, type CardSpec } from './builder-tools';
import type { VersionSource } from './revision-history';
import { STATS_ICON, StatsBody } from './stats-dialog';
import { useLeaveGuard, useVersioning, versionActions } from './use-versioning';
import { useUndoable } from './use-undoable';
import { SavedBlockPicker } from './saved-block-picker';
import { CanvasFrame, ICONS, Panel, TopBar, Wire } from './ui';
import { WorkoutAppPanel, WorkoutDetailsPanel, WorkoutMediaPanel } from './workout-panels';
import { stampedName } from '@/lib/utils';

type Sel = { k: 'rutina' } | { k: 'block'; b: string };

const orderBlocks = (blocks: BlockDraft[]) => [...blocks.filter((b) => b.section === 'warmup'), ...blocks.filter((b) => b.section === 'main'), ...blocks.filter((b) => b.section === 'cooldown')];
function insertBlock(blocks: BlockDraft[], b: BlockDraft): BlockDraft[] {
  if (b.section === 'warmup') return [b, ...blocks];
  if (b.section === 'cooldown') return [...blocks, b];
  const at = blocks.findIndex((x) => x.section === 'cooldown');
  return at < 0 ? [...blocks, b] : [...blocks.slice(0, at), b, ...blocks.slice(at)];
}

/** A new main block right after `afterKey`, in the order the day plays the blocks (so «+» between two blocks puts it there). */
function insertBlockAfter(blocks: BlockDraft[], afterKey: string, b: BlockDraft): BlockDraft[] {
  const ordered = orderBlocks(blocks);
  const at = ordered.findIndex((x) => x.key === afterKey) + 1;
  return [...ordered.slice(0, at), b, ...ordered.slice(at)];
}

export function RutinaBuilder({ workout, draft, revision = null, openSettings = false }: { workout: Workout; /** Open on the rutina's details (one just created: `?nueva`). */ openSettings?: boolean; /** The version in progress on the canvas (`?v=` in the URL), or the live one. */ draft: Draft | null; /** A published version on the canvas (`?r=`): read like the live one, saved only as a new version. */ revision?: RevisionDetail | null }) {
  const draftPayload = (draft?.payload as WorkoutDraftInput | undefined) ?? null;
  const revisionSnapshot = (revision?.snapshot as WorkoutRevisionSnapshot | undefined) ?? null;
  /** What the canvas shows at open: the draft, the published version asked for, or the live one. */
  const initialState = () => (draftPayload ? workoutFromApi(workout, draftPayload) : revisionSnapshot ? workoutFromRevision(workout, revisionSnapshot) : workoutFromApi(workout, null));
  const router = useRouter();
  const qc = useQueryClient();
  const { catalog, exerciseMuscles, exerciseMedia, ready, refetch } = useCatalog();
  const { state: w, setState: setW, reset, undo, redo, canUndo, canRedo } = useUndoable<WorkoutDraft>(initialState);
  // Nothing selected on open; a rutina just created opens on its details.
  const [sel, setSel] = useState<Sel | null>(openSettings ? { k: 'rutina' } : null);
  const [zoom, setZoom] = useState(0.85);
  // «Usar un bloque guardado» on an empty block (its key): that block becomes a link to the one picked.
  const [pickingSaved, setPickingSaved] = useState<string | null>(null);
  // «Guardar como bloque guardado» on a block: its key and the name proposed.
  const [naming, setNaming] = useState<{ bkey: string; name: string } | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  // «Estadísticas»: shown in the card in the editor's place until a node is clicked.
  const [statsOpen, setStatsOpen] = useState(false);
  // This rutina's variant open on the card's second screen (its blocks, length and muscles), and «Duplicar variante» from it.
  const [openAlt, setOpenAlt] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const select = (s: Sel | null) => {
    setOpenAlt(false);
    setVersionsOpen(false);
    setStatsOpen(false);
    setSel(s);
  };

  // The family's other rutinas, with their blocks: drawn beside this one on the canvas (a click goes to their page).
  const siblingQueries = useQueries({ queries: workout.siblings.map((sb) => ({ queryKey: ['workout', sb.id], queryFn: () => api.workouts.get(sb.id) })) });
  const siblings = workout.siblings.map((sb, i) => {
    const full = siblingQueries[i]?.data;
    return { id: sb.id, name: sb.name, variantIds: sb.variants.map((v) => v.id), blocks: full ? workoutFromApi(full, null).blocks : [] };
  });

  // What is live and what the draft holds, to know when there is something to save; see use-versioning.
  const publishedJson = useMemo(() => (ready ? JSON.stringify(workoutInput(revisionSnapshot ? workoutFromRevision(workout, revisionSnapshot) : workoutFromApi(workout, null), catalog)) : null), [workout, revisionSnapshot, catalog, ready]);
  const draftJson = useMemo(() => (ready && draftPayload ? JSON.stringify(workoutInput(workoutFromApi(workout, draftPayload), catalog)) : null), [workout, draftPayload, catalog, ready]);
  const payload = useMemo(() => (ready ? workoutInput(w, catalog) : null), [w, catalog, ready]);
  const payloadJson = payload ? JSON.stringify(payload) : null;
  const draftRef = draft ? { id: draft.id, name: draft.name, createdAt: draft.createdAt, updatedAt: draft.updatedAt, updatedBy: draft.updatedBy } : null;
  const versioning = useVersioning({ kind: 'workout', ownerId: workout.id, status: workout.status, draft: draftRef, payload, payloadJson, publishedJson, draftJson });

  useEffect(() => {
    if (!ready || !w.blocks.some(isOrphanLinked)) return;
    void hydrateLinkedBlocks(w.blocks).then((fixed) => {
      if (fixed.size) setW((s) => ({ ...s, blocks: s.blocks.map((b) => fixed.get(b.key) ?? b) }));
    });
  }, [ready, w]);

  const reload = useCallback(async () => {
    const fresh = await api.workouts.get(workout.id);
    qc.setQueryData(['workout', workout.id], fresh);
    reset(workoutFromApi(fresh, null));
    versioning.reset();
    // Saved or published from a version in progress: it is spent, the live one is what shows now.
    if (draft || revision) router.replace(versioning.href(null));
  }, [workout.id, qc, reset, versioning, draft, revision, router]);
  /** A version in progress goes to the bin (the open one, or another from the panel). */
  const deleteDraft = async (draftId: string) => {
    const name = workout.drafts.find((d) => d.id === draftId)?.name ?? 'esta versión';
    if (!(await confirm({ title: `Eliminar ${name}`, message: 'Se pierde esa versión entera. La publicada no cambia.', confirmLabel: 'Eliminar versión' }))) return;
    await versioning.remove(draftId);
  };
  /** «Copiar»: a new version in progress from a draft, the live one or a published version, then opened. */
  const copyFrom = async (source: VersionSource) => {
    if (source === 'live') return versioning.createFrom(workoutInput(workoutFromApi(workout, null), catalog));
    if ('draftId' in source) return versioning.createFrom((await api.drafts.get('workout', workout.id, source.draftId)).payload);
    const rev = await api.revisions.get('workout', workout.id, source.revisionId);
    return versioning.createFrom(workoutInput(workoutFromRevision(workout, rev.snapshot as WorkoutRevisionSnapshot), catalog));
  };

  const save = useMutation({
    mutationFn: async (status?: 'published') => {
      if (!payload) return;
      await applySavedEdits({ workouts: { [w.key]: w } }, catalog);
      await api.workouts.update(workout.id, { ...payload, ...(status ? { status } : {}), draftId: draft?.id });
    },
    onSuccess: async () => {
      toast('Rutina guardada');
      await reload();
      qc.invalidateQueries({ queryKey: ['workouts'] });
      qc.invalidateQueries({ queryKey: ['revisions'] });
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });

  const bar = versionActions({ mode: versioning.mode, unsaved: versioning.unsaved, busy: save.isPending, saving: versioning.saving, draft: draftRef, save: versioning.save, onSaveLive: () => save.mutate(undefined), onPublish: () => save.mutate(versioning.mode === 'unpublished' ? 'published' : undefined), onDeleteDraft: () => draft && void deleteDraft(draft.id) });
  const leave = useLeaveGuard({ unsaved: versioning.unsaved, save: () => (versioning.mode === 'unpublished' ? save.mutateAsync(undefined) : versioning.save(false)) });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (versioning.mode !== 'unpublished' && versioning.unsaved) void versioning.save(false);
      else if (versioning.mode === 'unpublished' && versioning.unsaved) save.mutate(undefined);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const patch = (p: Partial<WorkoutDraft>) => setW((s) => ({ ...s, ...p }));
  const patchBlock = (bkey: string, p: Partial<BlockDraft>) =>
    setW((s) => {
      const target = s.blocks.find((b) => b.key === bkey);
      return { ...s, blocks: s.blocks.map((b) => (b.key === bkey ? { ...b, ...p } : target?.savedBlockId && b.savedBlockId === target.savedBlockId && (p.text !== undefined || p.goals !== undefined) ? { ...b, text: p.text ?? b.text, goals: p.goals ?? b.goals, editingSaved: true } : b)) };
    });
  const addBlock = (section: BlockDraft['section']) => {
    const b = newBlockDraft(section);
    patch({ blocks: insertBlock(w.blocks, b) });
    select({ k: 'block', b: b.key });
  };
  const addBlockAfter = (afterKey: string) => {
    const b = newBlockDraft('main');
    patch({ blocks: insertBlockAfter(w.blocks, afterKey, b) });
    select({ k: 'block', b: b.key });
  };
  const linkSaved = (bkey: string, s: SavedBlockListItem) => {
    const b = linkedBlockDraft({ ...s, usedIn: s.usedIn.workouts.length + 1 });
    patch({ blocks: w.blocks.map((x) => (x.key === bkey ? { ...b, key: bkey, section: x.section } : x)) });
  };
  const duplicateBlock = (bkey: string) => {
    const at = w.blocks.findIndex((b) => b.key === bkey);
    if (at < 0) return;
    const copy = copyBlockDraft(w.blocks[at]!);
    patch({ blocks: [...w.blocks.slice(0, at + 1), copy, ...w.blocks.slice(at + 1)] });
  };
  const removeBlock = async (bkey: string) => {
    const b = w.blocks.find((x) => x.key === bkey);
    if (!(await confirm({ title: 'Eliminar este bloque', message: b?.savedBlockId ? 'El bloque guardado deja de estar en esta rutina; sigue existiendo en Bloques guardados.' : 'El bloque desaparece de la rutina. Las sesiones ya hechas conservan su versión.', confirmLabel: 'Eliminar' }))) return;
    patch({ blocks: w.blocks.filter((x) => x.key !== bkey) });
    if (sel?.k === 'block' && sel.b === bkey) select(null);
  };
  // «Desvincular»: a copy of the saved block's content, made here. It reaches the server with the draft / on publish, never before.
  const unlink = (bkey: string) => {
    patch({ blocks: w.blocks.map((x) => (x.key === bkey ? { ...x, savedBlockId: null, savedBlock: null, editingSaved: false, currentRevision: null, name: x.name ?? x.savedBlock?.name ?? null } : x)) });
  };
  const saveAs = async (bkey: string, name: string) => {
    const b = w.blocks.find((x) => x.key === bkey)!;
    try {
      if (b.id) {
        const fresh = await api.workouts.saveBlock(workout.id, b.id, name);
        const fb = fresh.blocks.find((x) => x.id === b.id);
        if (fb) patch({ blocks: w.blocks.map((x) => (x.key === bkey ? { ...blockFromApi(fb), key: bkey } : x)) });
      } else {
        const input = blockInput(b, catalog);
        const saved = await api.savedBlocks.create({ name, sourceText: input.sourceText, format: input.format, groups: input.groups, videoAssetId: input.videoAssetId, goals: input.goals });
        patch({ blocks: w.blocks.map((x) => (x.key === bkey ? { ...x, savedBlockId: saved.id, savedBlock: { id: saved.id, name: saved.name, usedIn: 1 }, currentRevision: saved.currentRevision } : x)) });
      }
      qc.invalidateQueries({ queryKey: ['saved-blocks'] });
      toast(`Bloque guardado «${name}» creado`);
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };
  /** «Nueva variante»: a copy of this rutina for that variant — the same saved blocks, copies of its own blocks — in the same family, opened at once. */
  const variantList = useVariants();
  const variantNamesOf = (ids: string[]) => ids.map((id) => variantList.find((v) => v.id === id)?.name).filter((n): n is string => !!n);
  const variantsLabel = (ids: string[], fallback: string) => variantNamesOf(ids).join(' · ') || fallback;
  const duplicateFor = async (variantId: string) => {
    if (!w.variantIds.length && !workout.siblings.length) {
      patch({ variantIds: [variantId] });
      return;
    }
    try {
      const copy = await api.workouts.duplicate(workout.id, { variantIds: [variantId] });
      qc.invalidateQueries({ queryKey: ['workouts'] });
      toast(`Variante ${variantNamesOf([variantId])[0] ?? ''} creada`);
      router.push(`/rutinas/${copy.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };
  const duplicateForNew = async (name: string) => {
    try {
      const created = await api.taxonomy.createVariant({ name });
      qc.invalidateQueries({ queryKey: ['taxonomy'] });
      await duplicateFor(created.id);
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };
  const family = workout.siblings.length > 0 || w.variantIds.length > 0;
  const freeVariants = variantList.filter((v) => !w.variantIds.includes(v.id) && !workout.siblings.some((sb) => sb.variants.some((x) => x.id === v.id)));
  /** «Variantes»: one row per rutina of the family — this one opens its screen, a sibling opens its page — and «Nueva variante». */
  const familyPanel = (
    <Panel title="Variantes">
      {family && (
        <div className="flex flex-col gap-1.5">
          <VariantRow label={variantsLabel(w.variantIds, 'Sin variante')} blocks={w.blocks} catalog={catalog} onOpen={() => setOpenAlt(true)} />
          {siblings.map((sb) => (
            <VariantRow key={sb.id} label={variantsLabel(sb.variantIds, 'Sin variante')} blocks={sb.blocks} catalog={catalog} onOpen={() => leave.go(`/rutinas/${sb.id}`)} />
          ))}
        </div>
      )}
      <NewVariantMenu align="start" options={freeVariants} onPick={(id) => void duplicateFor(id)} onCreate={(name) => void duplicateForNew(name)} />
    </Panel>
  );
  const remove = async () => {
    if (!(await confirm({ title: 'Eliminar la rutina', message: 'Desaparece del portal y de la app. Se rechaza si un programa o un skill la usa.', confirmLabel: 'Eliminar' }))) return;
    try {
      await api.workouts.remove(workout.id);
      qc.invalidateQueries({ queryKey: ['workouts'] });
      router.push('/rutinas');
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };

  if (!ready) return <div className="flex flex-1 items-center justify-center text-[13px] text-muted">Cargando…</div>;

  let card: CardSpec | null = null;
  if (sel?.k === 'block') {
    const b = w.blocks.find((x) => x.key === sel.b);
    if (b) {
      const title = b.savedBlock?.name || b.name?.trim() || (b.section === 'warmup' ? 'Calentamiento' : b.section === 'cooldown' ? 'Estiramiento' : 'Bloque');
      card = {
        icon: ICONS.block,
        title,
        // Where we are: the rutina › its variant (when it has one) › this block.
        crumbs: [
          { label: w.name || 'Rutina', onClick: () => select({ k: 'rutina' }) },
          ...(w.variantIds.length
            ? [
                {
                  label: variantsLabel(w.variantIds, 'Sin variante'),
                  onClick: () => {
                    select({ k: 'rutina' });
                    setOpenAlt(true);
                  },
                },
              ]
            : []),
          { label: title },
        ],
        body: (
          <BlockEditor
            key={b.key}
            block={b}
            onChange={(p) => patchBlock(b.key, p)}
            catalog={catalog}
            exerciseMedia={exerciseMedia}
            onRemove={() => void removeBlock(b.key)}
            onUnlink={b.savedBlockId ? () => unlink(b.key) : undefined}
            onPickSaved={!b.savedBlockId ? () => setPickingSaved(b.key) : undefined}
            onCatalogChanged={() => void refetch()}
          />
        ),
        history: b.savedBlockId ? { kind: 'saved_block', ownerId: b.savedBlockId } : b.id ? { kind: 'block', ownerId: b.id } : null,
        menu: blockMenu(b, { unlink: () => unlink(b.key), pickSaved: () => setPickingSaved(b.key), saveAs: () => setNaming({ bkey: b.key, name: b.name ?? '' }), remove: () => void removeBlock(b.key) }),
      };
    }
  }
  if (!card && sel) {
    card = {
      icon: ICONS.day,
      title: w.name || 'Rutina',
      crumbs: [{ label: w.name || 'Rutina' }],
      body: (
        <>
          <WorkoutDetailsPanel w={w} onChange={patch} idPrefix="r" />
          <WorkoutMediaPanel w={w} onChange={patch} />
          {familyPanel}
          <WorkoutAppPanel w={w} onChange={patch} inProgram={false} />
        </>
      ),
      menu: [{ label: 'Eliminar rutina', danger: true, onSelect: () => void remove() }],
      // This rutina's variant on the second screen: its blocks, length and muscles, with «Duplicar variante».
      screen: openAlt
        ? {
            crumbs: [{ label: w.name || 'Rutina', onClick: () => setOpenAlt(false) }, { label: variantsLabel(w.variantIds, 'Sin variante') }],
            onBack: () => setOpenAlt(false),
            menu: [{ label: 'Duplicar variante', onSelect: () => setDuplicating(true) }],
            body: <VariantScreenBody w={w} catalog={catalog} exerciseMuscles={exerciseMuscles} onPatch={patch} onOpenBlock={(b) => select({ k: 'block', b: b.key })} />,
          }
        : null,
    };
  }

  const shown = versionsOpen ? versionsCard({
          kind: 'workout',
          ownerId: workout.id,
          catalog,
          drafts: workout.drafts,
          current: workout.status !== 'published' ? null : draft ? { draftId: draft.id } : revision ? { revisionId: revision.id } : 'live',
          onShow: (which) => leave.go(versioning.href(which)),
          onCopy: (source) => void copyFrom(source),
          onDeleteDraft: (id) => void deleteDraft(id),
          onRestored: () => void reload(),
        }) : statsOpen ? { icon: STATS_ICON, title: `Estadísticas · ${w.name || 'Rutina'}`, help: 'Todas las veces que se ha entrenado, desde cualquier programa o suelta.', body: <StatsBody workoutId={workout.id} /> } : card;
  // The name in the top bar carries the version on the canvas: the draft's name, or the live one's number.
  const versionSuffix = draft ? ` – ${draft.name}` : revision ? ` – v${revision.number}` : workout.currentRevision ? ` – v${workout.currentRevision.number}` : '';

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <TopBar
        crumbs={[{ label: 'Rutinas', href: '/rutinas' }, { label: `${w.name || 'Rutina'}${versionSuffix}`, title: 'Ver las versiones', onClick: () => setVersionsOpen((v) => !v) }]}
        actions={bar}
        right={
          <>
            {workout.createdInProgram && (
              <button type="button" onClick={() => router.push(`/programas/${workout.createdInProgram!.id}`)} className="text-[13px] text-ink-3 hover:text-ink">
                Escrita en el programa «{workout.createdInProgram.name}»
              </button>
            )}
            <BuilderTools undo={undo} redo={redo} canUndo={canUndo} canRedo={canRedo} onVersions={() => setVersionsOpen(true)} onSettings={() => select({ k: 'rutina' })} />
          </>
        }
      />
      {leave.dialog}
      <CanvasFrame zoom={zoom} setZoom={setZoom} cardOpen={!!shown} card={shown && <EditorCard card={shown} catalog={catalog} onClose={() => select(null)} onRestored={() => void reload()} />}>
        <div className="flex flex-col items-center">
          <DayNode
            on={sel?.k === 'rutina'}
            onClick={() => select({ k: 'rutina' })}
            kind="rutina"
            name={w.name || 'Sin nombre'}
            meta=""
            cover={w.thumbnailAssetId}
            tools={[{ label: 'Estadísticas', path: TOOL_PATHS.stats, onClick: () => setStatsOpen(true) }]}
          />
          <Wire />
          <NewVariantMenu options={freeVariants} onPick={(id) => void duplicateFor(id)} onCreate={(name) => void duplicateForNew(name)} />
          {family ? (
            // Like a program's day: one branch per rutina of the family, this one editable, the others a click away.
            <>
              <Wire />
              <div className="flex items-start gap-6">
                {[{ id: workout.id, name: w.name, variantIds: w.variantIds, blocks: w.blocks, here: true }, ...siblings.map((sb) => ({ ...sb, here: false }))].map((m, i, all) => (
                  <DayBranch
                    key={m.id}
                    fan={fanPos(i, all.length)}
                    pill={
                      <button
                        type="button"
                        onClick={() => (m.here ? setOpenAlt(true) : leave.go(`/rutinas/${m.id}`))}
                        title={m.name || 'Sin nombre'}
                        className={cn('rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors', m.here ? 'border-ink bg-ink text-white' : 'border-line bg-surface text-ink-2 hover:border-ink-3')}
                      >
                        {variantsLabel(m.variantIds, 'Sin variante')}
                      </button>
                    }
                  >
                    {m.here ? (
                      <BlockChain
                blocks={w.blocks}
                catalog={catalog}
                wired={false}
                isOn={(b) => sel?.k === 'block' && sel.b === b.key}
                onOpen={(b) => select({ k: 'block', b: b.key })}
                tools={(b) => [
                  ...(b.section === 'main' ? [{ label: 'Duplicar bloque', path: TOOL_PATHS.copy, onClick: () => duplicateBlock(b.key) }] : []),
                  { label: 'Eliminar bloque', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeBlock(b.key) },
                ]}
                onAdd={addBlock}
                onInsertAfter={addBlockAfter}
              />
                    ) : (
                      m.blocks.map((b, k) => (
                        <div key={b.key} className="flex flex-col items-center">
                          {k > 0 && <Wire />}
                          <BlockNode block={b} catalog={catalog} on={false} onClick={() => leave.go(`/rutinas/${m.id}`)} />
                        </div>
                      ))
                    )}
                  </DayBranch>
                ))}
              </div>
            </>
          ) : (
            <>
              <BlockChain
                blocks={w.blocks}
                catalog={catalog}
                wired={true}
                isOn={(b) => sel?.k === 'block' && sel.b === b.key}
                onOpen={(b) => select({ k: 'block', b: b.key })}
                tools={(b) => [
                  ...(b.section === 'main' ? [{ label: 'Duplicar bloque', path: TOOL_PATHS.copy, onClick: () => duplicateBlock(b.key) }] : []),
                  { label: 'Eliminar bloque', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeBlock(b.key) },
                ]}
                onAdd={addBlock}
                onInsertAfter={addBlockAfter}
              />
              {!w.blocks.length && (
                <p style={{ width: DAY_W }} className="mt-3 text-center text-[12px] leading-snug text-ink-3">
                  Agrega un bloque: cada uno se hace y se registra aparte.
                </p>
              )}
            </>
          )}
        </div>
      </CanvasFrame>
      {duplicating && (
        <DuplicateVariantDialog
          source={variantsLabel(w.variantIds, w.name || 'Rutina')}
          options={freeVariants}
          onClose={() => setDuplicating(false)}
          onPick={(id) => {
            setDuplicating(false);
            void duplicateFor(id);
          }}
          onCreate={(name) => {
            setDuplicating(false);
            void duplicateForNew(name);
          }}
        />
      )}
      <SavedBlockPicker open={pickingSaved !== null} onClose={() => setPickingSaved(null)} onPick={(s) => pickingSaved && linkSaved(pickingSaved, s)} exclude={w.blocks.map((b) => b.savedBlockId).filter((x): x is string => !!x)} />
      {naming && (
        <SaveBlockDialog
          initial={naming.name}
          onClose={() => setNaming(null)}
          onSave={(name) => {
            void saveAs(naming.bkey, name);
            setNaming(null);
          }}
        />
      )}
    </div>
  );
}

/** «Nueva rutina»: a draft is created on the server and the builder opens on it. */
/** The name offered to a new rutina, so two of them tell apart: «Rutina 20/12/2026 19:05». */
const defaultRutinaName = () => stampedName('Rutina');

/**
 * «Nueva rutina»: the name, offered with the date and the time and free to
 * change, its variants (Gym, Casa…: any, or none yet) and «Crear rutina». The
 * draft is created on the server and the builder opens on its details.
 */
export function NewRutina() {
  const router = useRouter();
  const [name, setName] = useState(defaultRutinaName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) return setError('Escribe un nombre para la rutina.');
    setBusy(true);
    setError(null);
    api.workouts
      .create({ name: trimmed, difficulty: 'intermediate', status: 'draft', listed: true, blocks: [] })
      .then((w) => router.replace(`/rutinas/${w.id}?nueva`))
      .catch(() => {
        setError(es.app.error);
        setBusy(false);
      });
  };

  return (
    <div className="flex flex-1 items-start justify-center px-6 py-16">
      <Card className="w-full max-w-[440px]">
        <CardContent className="px-6 py-6">
          <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            <div className="flex flex-col gap-1">
              <h1 className="text-[18px] font-bold tracking-tight text-ink">{es.workouts.new}</h1>
              <p className="text-[13px] text-ink-3">Puedes cambiar el nombre cuando quieras; la variante se la das en los detalles de la rutina.</p>
            </div>
            <div>
              <Label htmlFor="rutina-name">Nombre</Label>
              <Input
                id="rutina-name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                maxLength={200}
                autoFocus
                onFocus={(e) => e.target.select()}
              />
            </div>
            {error && <p className="text-[13px] text-red-600">{error}</p>}
            <div className="flex items-center justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => router.push('/rutinas')} disabled={busy}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy} className="bg-ink hover:bg-ink-2 disabled:opacity-40">
                {busy ? 'Creando…' : 'Crear rutina'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
