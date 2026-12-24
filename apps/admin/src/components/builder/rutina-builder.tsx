'use client';

// The rutina page: the same block nodes and floating card as the program
// builder, for one rutina and its VARIANTS («Gym», «Casa»…: the same rutina for
// another place, each with its own blocks; every rutina has at least one). One
// «Guardar» writes it all. Saving follows use-versioning: a published rutina is
// never saved onto — its changes go to a new version, published apart.
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type Draft, type RevisionDetail, type SavedBlockListItem, type Workout, type WorkoutDraftInput, type WorkoutRevisionSnapshot } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { Emph } from '@/components/emph';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useVariants } from '@/components/ui/variant-picker';
import { UsageCell, workoutUsageGroups } from '@/components/ui/usage-cell';
import { toast } from '@/components/ui/toast';
import { confirm } from '@/components/ui/confirm';
import { useCatalog } from './catalog';
import { BlockEditor, SaveBlockDialog, blockMenu } from './block-editor';
import { allBlocksOf, blockInput, copyBlockDraft, copyVariantDraft, hydrateLinkedBlocks, insertBlock, insertBlockAfter, isOrphanLinked, keepWorkoutKeys, linkedBlockDraft, listNames, moveBlock, newBlockDraft, workoutFromApi, workoutFromRevision, workoutInput, type BlockDraft, type VariantDraft, type WorkoutDraft } from './model';
import { BlockChain, DAY_W, DayBranch, DayNode, NewVariantMenu, TOOL_PATHS, VariantPill, fanPos } from './nodes';
import { VariantRow, VariantScreenBody } from './variant-screen';
import { VariantDialog } from './variant-dialog';
import { applySavedEdits } from './program-builder';
import { BuilderTools, EditorCard, versionsCard, type CardSpec } from './builder-tools';
import type { VersionSource } from './revision-history';
import { STATS_ICON, StatsBody } from './stats-dialog';
import { VersionBadge, useLeaveGuard, useVersioning, versionActions } from './use-versioning';
import { useUndoable } from './use-undoable';
import { SavedBlockPicker } from './saved-block-picker';
import { CanvasFrame, ICONS, Panel, TopBar, Wire } from './ui';
import { WorkoutAppPanel, WorkoutDetailsPanel, WorkoutMediaPanel } from './workout-panels';
import { stampedName } from '@/lib/utils';

/** What is selected: the rutina's card, or a block (`v` the key of the variant it belongs to). */
type Sel = { k: 'rutina' } | { k: 'block'; v: string; b: string };

export function RutinaBuilder({ workout, draft, revision = null, openSettings = false }: { workout: Workout; /** Open on the rutina's details (one just created: `?nueva`). */ openSettings?: boolean; /** The version in progress on the canvas (`?v=` in the URL), or the live one. */ draft: Draft | null; /** A published version on the canvas (`?r=`): read like the live one, saved only as a new version. */ revision?: RevisionDetail | null }) {
  const draftPayload = (draft?.payload as WorkoutDraftInput | undefined) ?? null;
  const revisionSnapshot = (revision?.snapshot as WorkoutRevisionSnapshot | undefined) ?? null;
  /** What the canvas shows at open: the draft, the published version asked for, or the live one. */
  const initialState = (): WorkoutDraft => (draftPayload ? workoutFromApi(workout, draftPayload) : revisionSnapshot ? workoutFromRevision(workout, revisionSnapshot) : workoutFromApi(workout, null));
  const router = useRouter();
  const qc = useQueryClient();
  const { catalog, exerciseMuscles, exerciseMedia, ready, refetch } = useCatalog();
  const { state: w, setState: setW, reset, undo, redo, canUndo, canRedo } = useUndoable<WorkoutDraft>(initialState);
  const variantOf = (vkey: string) => w.variants.find((v) => v.key === vkey);
  // Nothing selected on open; a rutina just created opens on its details.
  const [sel, setSel] = useState<Sel | null>(openSettings ? { k: 'rutina' } : null);
  const [zoom, setZoom] = useState(0.85);
  // «Usar un bloque guardado» on an empty block: that block becomes a link to the one picked.
  const [pickingSaved, setPickingSaved] = useState<{ v: string; bkey: string } | null>(null);
  // «Guardar como bloque guardado» on a block: which one and the name proposed.
  const [naming, setNaming] = useState<{ v: string; bkey: string; name: string } | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  // «Estadísticas»: shown in the card in the editor's place until a node is clicked.
  const [statsOpen, setStatsOpen] = useState(false);
  // The variant open on the card's second screen (its blocks, length and muscles), and the one being duplicated («Duplicar variante»).
  const [openAlt, setOpenAlt] = useState<string | null>(null);
  const [duplicating, setDuplicating] = useState<string | null>(null);
  const select = (s: Sel | null) => {
    setOpenAlt(null);
    setVersionsOpen(false);
    setStatsOpen(false);
    setSel(s);
  };
  /** A variant's screen, from a pill on the canvas or a row of the panel. */
  const openVariant = (vkey: string) => {
    setVersionsOpen(false);
    setStatsOpen(false);
    setSel({ k: 'rutina' });
    setOpenAlt(vkey);
  };

  // What is live and what the draft holds, to know when there is something to save; see use-versioning.
  const publishedJson = useMemo(() => (ready ? JSON.stringify(workoutInput(revisionSnapshot ? workoutFromRevision(workout, revisionSnapshot) : workoutFromApi(workout, null), catalog)) : null), [workout, revisionSnapshot, catalog, ready]);
  const draftJson = useMemo(() => (ready && draftPayload ? JSON.stringify(workoutInput(workoutFromApi(workout, draftPayload), catalog)) : null), [workout, draftPayload, catalog, ready]);
  const payload = useMemo(() => (ready ? workoutInput(w, catalog) : null), [w, catalog, ready]);
  const payloadJson = payload ? JSON.stringify(payload) : null;
  const draftRef = draft ? { id: draft.id, name: draft.name, createdAt: draft.createdAt, updatedAt: draft.updatedAt, updatedBy: draft.updatedBy } : null;
  const versioning = useVersioning({ kind: 'workout', ownerId: workout.id, status: workout.status, draft: draftRef, payload, payloadJson, publishedJson, draftJson });

  useEffect(() => {
    const all = allBlocksOf(w);
    if (!ready || !all.some(isOrphanLinked)) return;
    void hydrateLinkedBlocks(all).then((fixed) => {
      if (fixed.size) setW((cur) => ({ ...cur, variants: cur.variants.map((v) => ({ ...v, blocks: v.blocks.map((b) => fixed.get(b.key) ?? b) })) }));
    });
  }, [ready, w]);

  /** Put what the server has now on the canvas. */
  const show = (fresh: Workout) => {
    qc.setQueryData(['workout', workout.id], fresh);
    reset((cur) => keepWorkoutKeys(cur, workoutFromApi(fresh, null)));
    versioning.reset();
    // Saved or published from a version in progress: it is spent, the live one is what shows now.
    if (draft || revision) versioning.goLive();
  };
  const reload = async () => show(await api.workouts.get(workout.id));
  /** A version in progress goes to the bin (the open one, or another from the panel). */
  const deleteDraft = async (draftId: string) => {
    const name = workout.drafts.find((d) => d.id === draftId)?.name ?? 'esta versión';
    if (!(await confirm({ title: `Eliminar ${name}`, message: 'Se pierde esa versión entera. La publicada no cambia.', confirmLabel: 'Eliminar versión' }))) return;
    await versioning.remove(draftId);
  };
  /** «Copiar»: a new version in progress from a draft, the live one or a published version, then opened. */
  const copyFrom = (source: VersionSource) =>
    versioning.createFrom(async () => {
      if (source === 'live') return workoutInput(workoutFromApi(workout, null), catalog);
      if ('draftId' in source) return (await api.drafts.get('workout', workout.id, source.draftId)).payload;
      const rev = await api.revisions.get('workout', workout.id, source.revisionId);
      return workoutInput(workoutFromRevision(workout, rev.snapshot as WorkoutRevisionSnapshot), catalog);
    });

  /** Whether a save of the rutina publishes it (and isn't only a draft being written). */
  const publishes = (status: 'published' | undefined) => (status ?? w.status) === 'published';

  const save = useMutation({
    /** Writes the rutina with every variant (the saved-block edits first); the version in progress goes with it. */
    mutationFn: async (status?: 'published') => {
      if (!payload) throw new Error('Todavía está cargando');
      await applySavedEdits({ workouts: { [w.key]: w } }, catalog);
      return api.workouts.update(workout.id, { ...payload, ...(status ? { status } : {}), draftId: draft?.id });
    },
    // The answer is the rutina as it is now: the bar, the canvas and the toast change together.
    onSuccess: (fresh, status) => {
      show(fresh);
      toast(publishes(status) ? 'Rutina publicada' : 'Rutina guardada');
      qc.invalidateQueries({ queryKey: ['workouts'] });
      qc.invalidateQueries({ queryKey: ['revisions'] });
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });

  const bar = versionActions({ mode: versioning.mode, unsaved: versioning.unsaved, busy: save.isPending, publishing: publishes(save.variables), saving: versioning.saving, draft: draftRef, save: versioning.save, onSaveLive: () => save.mutate(undefined), onPublish: () => save.mutate(versioning.mode === 'unpublished' ? 'published' : undefined), onDeleteDraft: () => draft && void deleteDraft(draft.id) });
  /** What the canvas says while it is published, saved or copied as another version. */
  const working = save.isPending ? (publishes(save.variables) ? `Publicando${draft ? ` ${draft.name}` : ''}…` : 'Guardando…') : versioning.working;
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

  const patch = (p: Partial<WorkoutDraft>) => setW((cur) => ({ ...cur, ...p }));
  const patchVariant = (vkey: string, p: Partial<VariantDraft>) => setW((cur) => ({ ...cur, variants: cur.variants.map((v) => (v.key === vkey ? { ...v, ...p } : v)) }));
  const patchBlocks = (vkey: string, fn: (blocks: BlockDraft[]) => BlockDraft[]) => setW((cur) => ({ ...cur, variants: cur.variants.map((v) => (v.key === vkey ? { ...v, blocks: fn(v.blocks) } : v)) }));
  // An edit on a linked block's content edits the saved block: every block of the rutina linking it shows it too.
  const patchBlock = (vkey: string, bkey: string, p: Partial<BlockDraft>) =>
    setW((cur) => {
      const target = cur.variants.find((v) => v.key === vkey)?.blocks.find((b) => b.key === bkey);
      const shared = !!target?.savedBlockId && (p.text !== undefined || p.goals !== undefined);
      return { ...cur, variants: cur.variants.map((v) => ({ ...v, blocks: v.blocks.map((b) => (v.key === vkey && b.key === bkey ? { ...b, ...p } : shared && b.savedBlockId === target!.savedBlockId ? { ...b, text: p.text ?? b.text, goals: p.goals ?? b.goals, editingSaved: true } : b)) })) };
    });
  const addBlock = (vkey: string, section: BlockDraft['section']) => {
    const b = newBlockDraft(section);
    patchBlocks(vkey, (blocks) => insertBlock(blocks, b));
    select({ k: 'block', v: vkey, b: b.key });
  };
  const addBlockAfter = (vkey: string, afterKey: string | null) => {
    const b = newBlockDraft('main');
    patchBlocks(vkey, (blocks) => insertBlockAfter(blocks, afterKey, b));
    select({ k: 'block', v: vkey, b: b.key });
  };
  const linkSaved = (vkey: string, bkey: string, s: SavedBlockListItem) => {
    const b = linkedBlockDraft({ ...s, usedIn: s.usedIn.workouts.length + 1 });
    patchBlocks(vkey, (blocks) => blocks.map((x) => (x.key === bkey ? { ...b, key: bkey, section: x.section } : x)));
  };
  const duplicateBlock = (vkey: string, bkey: string) => {
    patchBlocks(vkey, (blocks) => {
      const at = blocks.findIndex((b) => b.key === bkey);
      return at < 0 ? blocks : [...blocks.slice(0, at + 1), copyBlockDraft(blocks[at]!), ...blocks.slice(at + 1)];
    });
  };
  const removeBlock = async (vkey: string, bkey: string) => {
    const b = variantOf(vkey)?.blocks.find((x) => x.key === bkey);
    if (!(await confirm({ title: 'Eliminar este bloque', message: b?.savedBlockId ? 'El bloque guardado deja de estar en esta rutina; sigue existiendo en Bloques guardados.' : 'El bloque desaparece de la rutina. Las sesiones ya hechas conservan su versión.', confirmLabel: 'Eliminar' }))) return;
    patchBlocks(vkey, (blocks) => blocks.filter((x) => x.key !== bkey));
    if (sel?.k === 'block' && sel.b === bkey) select(null);
  };
  // «Desvincular»: a copy of the saved block's content, made here. It reaches the server with the draft / on publish, never before.
  const unlink = (vkey: string, bkey: string) => {
    patchBlocks(vkey, (blocks) => blocks.map((x) => (x.key === bkey ? { ...x, savedBlockId: null, savedBlock: null, editingSaved: false, currentRevision: null, name: x.name ?? x.savedBlock?.name ?? null } : x)));
  };
  const saveAs = async (vkey: string, bkey: string, name: string) => {
    const v = variantOf(vkey)!;
    const b = v.blocks.find((x) => x.key === bkey)!;
    try {
      if (b.id) {
        const fresh = await api.workouts.saveBlock(workout.id, b.id, name);
        const fb = allBlocksOf(workoutFromApi(fresh, null)).find((x) => x.id === b.id);
        if (fb) patchBlocks(vkey, (blocks) => blocks.map((x) => (x.key === bkey ? { ...fb, key: bkey } : x)));
      } else {
        const input = blockInput(b, catalog);
        const saved = await api.savedBlocks.create({ name, sourceText: input.sourceText, format: input.format, groups: input.groups, videoAssetId: input.videoAssetId, goals: input.goals });
        patchBlocks(vkey, (blocks) => blocks.map((x) => (x.key === bkey ? { ...x, savedBlockId: saved.id, savedBlock: { id: saved.id, name: saved.name, usedIn: 1 }, currentRevision: saved.currentRevision } : x)));
      }
      qc.invalidateQueries({ queryKey: ['saved-blocks'] });
      toast(`Bloque guardado «${name}» creado`);
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };

  const variantList = useVariants();
  const variantNamesOf = (ids: string[]) => ids.map((id) => variantList.find((v) => v.id === id)?.name).filter((n): n is string => !!n);
  /** The tags as a sentence («Gym y Casa»), for titles, crumbs and the Variantes rows; only the canvas pills draw them as chips (`VariantPill`). */
  const variantsLabel = (ids: string[], fallback: string) => listNames(variantNamesOf(ids)) || fallback;
  /**
   * «Nueva variante» / «Duplicar variante»: another variant of the rutina for that
   * tag, at once and here — a copy of `from` (the first variant unless told otherwise:
   * the same saved blocks, copies of its own blocks), written when the rutina is
   * saved. A lone variant without a tag is simply given it.
   */
  const addVariant = (variantId: string, from?: VariantDraft) => {
    const first = w.variants[0]!;
    if (!from && w.variants.length === 1 && !first.variantIds.length) {
      patchVariant(first.key, { variantIds: [variantId] });
      return;
    }
    const copy = copyVariantDraft(from ?? first, [variantId]);
    setW((cur) => ({ ...cur, variants: [...cur.variants, copy] }));
    openVariant(copy.key);
  };
  const addVariantForNew = async (name: string, from?: VariantDraft) => {
    try {
      const created = await api.taxonomy.createVariant({ name });
      qc.invalidateQueries({ queryKey: ['taxonomy'] });
      addVariant(created.id, from);
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };
  /** «Eliminar variante»: it leaves the rutina at save (the sessions done on it keep their place); never the last one. */
  const removeVariant = async (vkey: string) => {
    const v = variantOf(vkey);
    if (!v || w.variants.length < 2) return;
    const ok = v.id
      ? await confirm({
          title: `Eliminar la variante ${variantsLabel(v.variantIds, 'sin etiqueta')}`,
          message: 'Al guardar, la variante desaparece de la rutina con sus bloques. Las sesiones ya hechas conservan su versión.',
          confirmLabel: 'Eliminar variante',
        })
      : true;
    if (!ok) return;
    setW((cur) => ({ ...cur, variants: cur.variants.filter((x) => x.key !== vkey) }));
    if (openAlt === vkey) setOpenAlt(null);
    if (sel?.k === 'block' && sel.v === vkey) select({ k: 'rutina' });
  };
  /** Several variants, or one with a tag: the canvas fans out, the panel lists them. */
  const family = w.variants.length > 1 || w.variants[0]!.variantIds.length > 0;
  const freeVariants = variantList.filter((v) => !w.variants.some((x) => x.variantIds.includes(v.id)));
  /** «Variantes»: one row per variant, each opening its screen, and «Nueva variante». */
  const variantsPanel = (
    <Panel title="Variantes">
      {family && (
        <div className="flex flex-col gap-1.5">
          {w.variants.map((v) => (
            <VariantRow key={v.key} label={variantsLabel(v.variantIds, 'Sin etiqueta')} blocks={v.blocks} catalog={catalog} onOpen={() => openVariant(v.key)} action={w.variants.length > 1 ? { label: v.id ? 'Eliminar' : 'Quitar', onClick: () => void removeVariant(v.key) } : undefined} />
          ))}
        </div>
      )}
      <NewVariantMenu align="start" options={freeVariants} onPick={(id) => addVariant(id)} onCreate={(name) => addVariantForNew(name)} />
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
    const bv = variantOf(sel.v);
    const b = bv?.blocks.find((x) => x.key === sel.b);
    if (bv && b) {
      const title = b.savedBlock?.name || b.name?.trim() || (b.section === 'warmup' ? 'Calentamiento' : b.section === 'cooldown' ? 'Estiramiento' : 'Bloque');
      card = {
        icon: ICONS.block,
        title,
        // Where we are: the rutina › the variant the block belongs to (when it has any) › this block.
        crumbs: [{ label: w.name || 'Rutina', onClick: () => select({ k: 'rutina' }) }, ...(family ? [{ label: variantsLabel(bv.variantIds, 'Sin etiqueta'), onClick: () => openVariant(bv.key) }] : []), { label: title }],
        body: (
          <BlockEditor
            key={b.key}
            block={b}
            onChange={(p) => patchBlock(bv.key, b.key, p)}
            catalog={catalog}
            exerciseMedia={exerciseMedia}
            onRemove={() => void removeBlock(bv.key, b.key)}
            onUnlink={b.savedBlockId ? () => unlink(bv.key, b.key) : undefined}
            onPickSaved={!b.savedBlockId ? () => setPickingSaved({ v: bv.key, bkey: b.key }) : undefined}
            onCatalogChanged={() => void refetch()}
          />
        ),
        history: b.savedBlockId ? { kind: 'saved_block', ownerId: b.savedBlockId } : b.id ? { kind: 'block', ownerId: b.id } : null,
        menu: blockMenu(b, { unlink: () => unlink(bv.key, b.key), pickSaved: () => setPickingSaved({ v: bv.key, bkey: b.key }), saveAs: () => setNaming({ v: bv.key, bkey: b.key, name: b.name ?? '' }), remove: () => void removeBlock(bv.key, b.key) }),
      };
    }
  }
  if (!card && sel) {
    const vm = openAlt ? variantOf(openAlt) : undefined;
    card = {
      icon: ICONS.day,
      title: w.name || 'Rutina',
      crumbs: [{ label: w.name || 'Rutina' }],
      body: (
        <>
          <WorkoutAppPanel w={w} onChange={patch} inProgram={false} />
          <WorkoutDetailsPanel w={w} onChange={patch} idPrefix="r" />
          <WorkoutMediaPanel w={w} onChange={patch} />
          {variantsPanel}
        </>
      ),
      menu: [{ label: 'Eliminar rutina', danger: true, onSelect: () => void remove() }],
      // A variant on the second screen: its blocks, length and muscles, with «Duplicar variante» and «Eliminar variante».
      screen: vm
        ? {
            crumbs: [{ label: w.name || 'Rutina', onClick: () => setOpenAlt(null) }, { label: variantsLabel(vm.variantIds, 'Sin etiqueta') }],
            onBack: () => setOpenAlt(null),
            menu: [
              { label: 'Duplicar variante', onSelect: () => setDuplicating(vm.key) },
              { label: vm.id ? 'Eliminar variante' : 'Quitar variante', danger: true, disabled: w.variants.length < 2, onSelect: () => void removeVariant(vm.key) },
            ],
            body: <VariantScreenBody v={vm} extraMuscleIds={w.extraMuscleIds} catalog={catalog} exerciseMuscles={exerciseMuscles} onBlocks={(blocks) => patchVariant(vm.key, { blocks })} onExtraChange={(extraMuscleIds) => patch({ extraMuscleIds })} onOpenBlock={(b) => select({ k: 'block', v: vm.key, b: b.key })} />,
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

  /** A variant's blocks on the canvas, every one editable. */
  const chainOf = (v: VariantDraft, wired: boolean) => (
    <BlockChain
      blocks={v.blocks}
      catalog={catalog}
      wired={wired}
      isOn={(b) => sel?.k === 'block' && sel.v === v.key && sel.b === b.key}
      onOpen={(b) => select({ k: 'block', v: v.key, b: b.key })}
      tools={(b) => [
        ...(b.section === 'main' ? [{ label: 'Duplicar bloque', path: TOOL_PATHS.copy, onClick: () => duplicateBlock(v.key, b.key) }] : []),
        { label: 'Eliminar bloque', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeBlock(v.key, b.key) },
      ]}
      onAdd={(section) => addBlock(v.key, section)}
      onInsertAfter={(key) => addBlockAfter(v.key, key)}
      onMove={(key, dir) => patchBlocks(v.key, (blocks) => moveBlock(blocks, key, dir))}
    />
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <TopBar
        crumbs={[{ label: 'Rutinas', href: '/rutinas' }, { label: `${w.name || 'Rutina'}${versionSuffix}`, title: 'Ver las versiones', onClick: () => setVersionsOpen((v) => !v) }]}
        status={<VersionBadge status={workout.status} draft={draft} revision={revision} current={workout.currentRevision} />}
        actions={bar}
        right={
          <>
            {/* Where the rutina is used («N usos ▾»: the programs and skills that link it), like the list's cell; nothing when it is used nowhere. */}
            <UsageCell groups={workoutUsageGroups(workout.usedIn)} align="end" empty={null} />
            <BuilderTools undo={undo} redo={redo} canUndo={canUndo && !working} canRedo={canRedo && !working} onVersions={() => setVersionsOpen(true)} onStats={() => setStatsOpen(true)} onSettings={() => select({ k: 'rutina' })} />
          </>
        }
      />
      {leave.dialog}
      <CanvasFrame zoom={zoom} setZoom={setZoom} cardOpen={!!shown} working={working} card={shown && <EditorCard card={shown} catalog={catalog} onClose={() => select(null)} onRestored={() => void reload()} />}>
        <div className="flex flex-col items-center">
          <DayNode
            on={sel?.k === 'rutina'}
            onClick={() => select({ k: 'rutina' })}
            kind="rutina"
            name={w.name || 'Sin nombre'}
            meta=""
            cover={w.thumbnailAssetId}
            coverCrop={w.thumbnailCrop}
            wideCover
            tools={[{ label: 'Estadísticas', path: TOOL_PATHS.stats, onClick: () => setStatsOpen(true) }]}
          />
          <Wire />
          <NewVariantMenu options={freeVariants} onPick={(id) => addVariant(id)} onCreate={(name) => addVariantForNew(name)} />
          {family ? (
            // Like a program's day: one branch per variant, each with its blocks, its pill opening its screen.
            <>
              <Wire />
              <div className="flex items-start gap-6">
                {w.variants.map((v, i) => (
                  <DayBranch
                    key={v.key}
                    fan={fanPos(i, w.variants.length)}
                    pill={
                      <VariantPill
                        names={variantNamesOf(v.variantIds)}
                        fallback="Sin etiqueta"
                        on={openAlt === v.key || (sel?.k === 'block' && sel.v === v.key)}
                        onClick={() => openVariant(v.key)}
                        // What the variant's screen offers under «···», on the canvas too; the last variant has no bin (a rutina always has one).
                        tools={[
                          { label: 'Duplicar variante', path: TOOL_PATHS.copy, onClick: () => setDuplicating(v.key) },
                          ...(w.variants.length > 1 ? [{ label: v.id ? 'Eliminar variante' : 'Quitar variante', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeVariant(v.key) }] : []),
                        ]}
                      />
                    }
                  >
                    {chainOf(v, false)}
                  </DayBranch>
                ))}
              </div>
            </>
          ) : (
            <>
              {chainOf(w.variants[0]!, true)}
              {!w.variants[0]!.blocks.length && (
                <p style={{ width: DAY_W }} className="mt-3 text-center text-[12px] leading-snug text-ink-3">
                  Agrega un bloque: cada uno se hace y se registra aparte.
                </p>
              )}
            </>
          )}
        </div>
      </CanvasFrame>
      {duplicating && (() => {
        const src = variantOf(duplicating);
        if (!src) return null;
        return (
          <VariantDialog
            title={`Duplicar ${variantsLabel(src.variantIds, 'la variante')}`}
            intro="La copia nace con los mismos bloques. Elige para qué variante es."
            options={freeVariants}
            onClose={() => setDuplicating(null)}
            onPick={(id) => {
              setDuplicating(null);
              addVariant(id, src);
            }}
            onCreate={async (name) => {
              await addVariantForNew(name, src);
              setDuplicating(null);
            }}
          />
        );
      })()}
      <SavedBlockPicker open={pickingSaved !== null} onClose={() => setPickingSaved(null)} onPick={(s) => pickingSaved && linkSaved(pickingSaved.v, pickingSaved.bkey, s)} exclude={pickingSaved ? (variantOf(pickingSaved.v)?.blocks.map((b) => b.savedBlockId).filter((x): x is string => !!x) ?? []) : []} />
      {naming && (
        <SaveBlockDialog
          initial={naming.name}
          onClose={() => setNaming(null)}
          onSave={(name) => {
            void saveAs(naming.v, naming.bkey, name);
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
      .create({ name: trimmed, difficulty: 'intermediate', status: 'draft', listed: true, variants: [{ variantIds: [], blocks: [] }] })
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
            {error && <p className="text-[13px] text-red-600"><Emph text={error} /></p>}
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
