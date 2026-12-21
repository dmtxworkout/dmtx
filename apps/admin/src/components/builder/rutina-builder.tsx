'use client';

// The rutina page: the same block nodes and floating card as the program
// builder, for one rutina and its FAMILY — its variants («Gym», «Casa»…), each
// a rutina of its own, all editable here and saved together with one «Guardar»
// (the version in progress keeps the siblings beside the rutina it belongs to;
// publishing writes each one). Saving follows use-versioning: a published
// rutina is never saved onto — its changes go to a new version, published apart.
import { useRouter } from 'next/navigation';
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type Draft, type RevisionDetail, type SavedBlockListItem, type Workout, type WorkoutDraftInput, type WorkoutRevisionSnapshot } from '@dmtx/schemas';
import type { Catalog } from '@dmtx/core';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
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
import { blockFromApi, blockInput, copyBlockDraft, copyWorkoutDraft, hydrateLinkedBlocks, insertBlock, insertBlockAfter, isOrphanLinked, linkedBlockDraft, listNames, moveBlock, newBlockDraft, workoutFromApi, workoutFromInput, workoutFromRevision, workoutInput, type BlockDraft, type WorkoutDraft } from './model';
import { BlockChain, DAY_W, DayBranch, DayNode, NewVariantMenu, TOOL_PATHS, VariantNames, VariantPill, fanPos } from './nodes';
import { VariantRow, VariantScreenBody } from './variant-screen';
import { VariantDialog } from './variant-dialog';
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

/** What is selected: the rutina's card, or a block (`m` the key of the family member it belongs to). */
type Sel = { k: 'rutina' } | { k: 'block'; m: string; b: string };

/**
 * The family's other rutinas as the canvas opens them: as the draft left them
 * (one added live since is kept, one deleted since is left out), else as saved.
 */
function siblingDrafts(siblings: Workout[], draft: WorkoutDraftInput | null, own: WorkoutDraft): WorkoutDraft[] {
  const saved = siblings.map((s) => workoutFromApi(s, null));
  if (!draft?.siblings) return saved;
  const byId = new Map(saved.map((s) => [s.id!, s]));
  const fromDraft = draft.siblings.filter((d) => !d.id || byId.has(d.id)).map((d) => workoutFromInput(d, d.id ? byId.get(d.id) : undefined, { status: own.status, difficulty: own.difficulty }));
  const inDraft = new Set(fromDraft.map((d) => d.id).filter((id): id is string => !!id));
  return [...fromDraft, ...saved.filter((s) => !inDraft.has(s.id!))];
}

/** What a family shares: its variants are the same rutina for other places, so the name, the description and the covers are the rutina's, never a variant's own. */
const sharedOf = (w: WorkoutDraft) => ({ name: w.name, description: w.description, thumbnailAssetId: w.thumbnailAssetId, posterAssetId: w.posterAssetId, thumbnailCrop: w.thumbnailCrop, posterCrop: w.posterCrop });
/** A sibling as it is written: its own blocks, muscles, variants and settings, the shared fields from the rutina of the page. */
const siblingInput = (m: WorkoutDraft, own: WorkoutDraft, catalog: Catalog) => workoutInput({ ...m, ...sharedOf(own) }, catalog);
/** What «Guardar» sends and a version in progress holds: the rutina, with the rest of its family under `siblings`. */
const familyInput = (ms: WorkoutDraft[], catalog: Catalog): WorkoutDraftInput => ({ ...workoutInput(ms[0]!, catalog), siblings: ms.slice(1).map((m) => ({ key: m.key, id: m.id, ...siblingInput(m, ms[0]!, catalog) })) });

export function RutinaBuilder({ workout, siblings, draft, revision = null, openSettings = false }: { workout: Workout; /** The rest of its family («Casa» to its «Gym»), whole: edited and saved along with it. */ siblings: Workout[]; /** Open on the rutina's details (one just created: `?nueva`). */ openSettings?: boolean; /** The version in progress on the canvas (`?v=` in the URL), or the live one. */ draft: Draft | null; /** A published version on the canvas (`?r=`): read like the live one, saved only as a new version. */ revision?: RevisionDetail | null }) {
  const draftPayload = (draft?.payload as WorkoutDraftInput | undefined) ?? null;
  const revisionSnapshot = (revision?.snapshot as WorkoutRevisionSnapshot | undefined) ?? null;
  /** What the canvas shows at open: the draft, the published version asked for, or the live one — this rutina first, then the rest of the family. */
  const initialState = (): WorkoutDraft[] => {
    const own = draftPayload ? workoutFromApi(workout, draftPayload) : revisionSnapshot ? workoutFromRevision(workout, revisionSnapshot) : workoutFromApi(workout, null);
    return [own, ...siblingDrafts(siblings, draftPayload, own)];
  };
  const router = useRouter();
  const qc = useQueryClient();
  const { catalog, exerciseMuscles, exerciseMedia, ready, refetch } = useCatalog();
  const { state: ms, setState: setMs, reset, undo, redo, canUndo, canRedo } = useUndoable<WorkoutDraft[]>(initialState);
  /** The rutina of the page (the first member); the others are its variants. */
  const w = ms[0]!;
  const memberOf = (mkey: string) => ms.find((m) => m.key === mkey);
  // Nothing selected on open; a rutina just created opens on its details.
  const [sel, setSel] = useState<Sel | null>(openSettings ? { k: 'rutina' } : null);
  const [zoom, setZoom] = useState(0.85);
  // «Usar un bloque guardado» on an empty block: that block becomes a link to the one picked.
  const [pickingSaved, setPickingSaved] = useState<{ m: string; bkey: string } | null>(null);
  // «Guardar como bloque guardado» on a block: which one and the name proposed.
  const [naming, setNaming] = useState<{ m: string; bkey: string; name: string } | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  // «Estadísticas»: shown in the card in the editor's place until a node is clicked.
  const [statsOpen, setStatsOpen] = useState(false);
  // The family member open on the card's second screen (its blocks, length and muscles), and the one being duplicated («Duplicar variante»).
  const [openAlt, setOpenAlt] = useState<string | null>(null);
  const [duplicating, setDuplicating] = useState<string | null>(null);
  const select = (s: Sel | null) => {
    setOpenAlt(null);
    setVersionsOpen(false);
    setStatsOpen(false);
    setSel(s);
  };
  /** A variant's screen, from a pill on the canvas or a row of the panel. */
  const openVariant = (mkey: string) => {
    setVersionsOpen(false);
    setStatsOpen(false);
    setSel({ k: 'rutina' });
    setOpenAlt(mkey);
  };

  // What is live and what the draft holds, to know when there is something to save; see use-versioning.
  const publishedJson = useMemo(() => (ready ? JSON.stringify(familyInput([revisionSnapshot ? workoutFromRevision(workout, revisionSnapshot) : workoutFromApi(workout, null), ...siblings.map((s) => workoutFromApi(s, null))], catalog)) : null), [workout, siblings, revisionSnapshot, catalog, ready]);
  const draftJson = useMemo(() => {
    if (!ready || !draftPayload) return null;
    const own = workoutFromApi(workout, draftPayload);
    return JSON.stringify(familyInput([own, ...siblingDrafts(siblings, draftPayload, own)], catalog));
  }, [workout, siblings, draftPayload, catalog, ready]);
  const payload = useMemo(() => (ready ? familyInput(ms, catalog) : null), [ms, catalog, ready]);
  const payloadJson = payload ? JSON.stringify(payload) : null;
  const draftRef = draft ? { id: draft.id, name: draft.name, createdAt: draft.createdAt, updatedAt: draft.updatedAt, updatedBy: draft.updatedBy } : null;
  // A family with a published member is never saved onto: its edits go to a version in progress, like a published rutina's.
  const familyStatus = [workout, ...siblings].some((x) => x.status === 'published') ? 'published' : workout.status;
  const versioning = useVersioning({ kind: 'workout', ownerId: workout.id, status: familyStatus, draft: draftRef, payload, payloadJson, publishedJson, draftJson });

  useEffect(() => {
    const all = ms.flatMap((m) => m.blocks);
    if (!ready || !all.some(isOrphanLinked)) return;
    void hydrateLinkedBlocks(all).then((fixed) => {
      if (fixed.size) setMs((cur) => cur.map((m) => ({ ...m, blocks: m.blocks.map((b) => fixed.get(b.key) ?? b) })));
    });
  }, [ready, ms]);

  const reload = useCallback(async () => {
    const fresh = await api.workouts.get(workout.id);
    const sibs = await Promise.all(fresh.siblings.map((s) => api.workouts.get(s.id)));
    for (const s of sibs) qc.setQueryData(['workout', s.id], s);
    qc.setQueryData(['workout', workout.id], fresh);
    reset([workoutFromApi(fresh, null), ...sibs.map((s) => workoutFromApi(s, null))]);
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
    if (source === 'live') return versioning.createFrom(familyInput([workoutFromApi(workout, null), ...siblings.map((s) => workoutFromApi(s, null))], catalog));
    if ('draftId' in source) return versioning.createFrom((await api.drafts.get('workout', workout.id, source.draftId)).payload);
    const rev = await api.revisions.get('workout', workout.id, source.revisionId);
    return versioning.createFrom(familyInput([workoutFromRevision(workout, rev.snapshot as WorkoutRevisionSnapshot), ...siblings.map((s) => workoutFromApi(s, null))], catalog));
  };

  // Each sibling as saved, to write only the ones that changed.
  const savedSiblings = useMemo(() => new Map(siblings.map((s) => [s.id, { status: s.status, json: ready ? JSON.stringify(workoutInput(workoutFromApi(s, null), catalog)) : null }])), [siblings, catalog, ready]);
  const save = useMutation({
    /** Writes the family: a variant added here is created (a copy in the family, then its content), a changed one updated, this rutina last (its draft goes with it). */
    mutationFn: async (status?: 'published') => {
      if (!payload) return;
      await applySavedEdits({ workouts: Object.fromEntries(ms.map((m) => [m.key, m])) }, catalog);
      const extra = status ? { status } : {};
      await Promise.all(
        ms.slice(1).map(async (m) => {
          const base = siblingInput(m, w, catalog);
          const input = { ...base, ...(m.status === 'archived' ? {} : extra) };
          if (!m.id) {
            const copy = await api.workouts.duplicate(workout.id, { variantIds: m.variantIds, name: w.name });
            await api.workouts.update(copy.id, input);
          } else {
            const saved = savedSiblings.get(m.id);
            // Written when anything differs from what is saved, the shared fields included (a sibling named apart gets the rutina's name).
            if ((status && saved?.status !== 'published') || JSON.stringify(base) !== saved?.json) await api.workouts.update(m.id, input);
          }
        }),
      );
      await api.workouts.update(workout.id, { ...workoutInput(w, catalog), ...extra, draftId: draft?.id });
    },
    onSuccess: async () => {
      toast(ms.length > 1 ? 'Rutina y variantes guardadas' : 'Rutina guardada');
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

  const patchMember = (mkey: string, p: Partial<WorkoutDraft>) => setMs((cur) => cur.map((m) => (m.key === mkey ? { ...m, ...p } : m)));
  const patch = (p: Partial<WorkoutDraft>) => patchMember(w.key, p);
  /** The whole family at once (its status: variants publish together); an archived sibling stays archived. */
  const patchAll = (p: Partial<WorkoutDraft>) => setMs((cur) => cur.map((m) => (m.key !== cur[0]!.key && m.status === 'archived' ? m : { ...m, ...p })));
  const patchBlocks = (mkey: string, fn: (blocks: BlockDraft[]) => BlockDraft[]) => setMs((cur) => cur.map((m) => (m.key === mkey ? { ...m, blocks: fn(m.blocks) } : m)));
  // An edit on a linked block's content edits the saved block: every block of the family linking it shows it too.
  const patchBlock = (mkey: string, bkey: string, p: Partial<BlockDraft>) =>
    setMs((cur) => {
      const target = cur.find((m) => m.key === mkey)?.blocks.find((b) => b.key === bkey);
      const shared = !!target?.savedBlockId && (p.text !== undefined || p.goals !== undefined);
      return cur.map((m) => ({ ...m, blocks: m.blocks.map((b) => (m.key === mkey && b.key === bkey ? { ...b, ...p } : shared && b.savedBlockId === target!.savedBlockId ? { ...b, text: p.text ?? b.text, goals: p.goals ?? b.goals, editingSaved: true } : b)) }));
    });
  const addBlock = (mkey: string, section: BlockDraft['section']) => {
    const b = newBlockDraft(section);
    patchBlocks(mkey, (blocks) => insertBlock(blocks, b));
    select({ k: 'block', m: mkey, b: b.key });
  };
  const addBlockAfter = (mkey: string, afterKey: string | null) => {
    const b = newBlockDraft('main');
    patchBlocks(mkey, (blocks) => insertBlockAfter(blocks, afterKey, b));
    select({ k: 'block', m: mkey, b: b.key });
  };
  const linkSaved = (mkey: string, bkey: string, s: SavedBlockListItem) => {
    const b = linkedBlockDraft({ ...s, usedIn: s.usedIn.workouts.length + 1 });
    patchBlocks(mkey, (blocks) => blocks.map((x) => (x.key === bkey ? { ...b, key: bkey, section: x.section } : x)));
  };
  const duplicateBlock = (mkey: string, bkey: string) => {
    patchBlocks(mkey, (blocks) => {
      const at = blocks.findIndex((b) => b.key === bkey);
      return at < 0 ? blocks : [...blocks.slice(0, at + 1), copyBlockDraft(blocks[at]!), ...blocks.slice(at + 1)];
    });
  };
  const removeBlock = async (mkey: string, bkey: string) => {
    const b = memberOf(mkey)?.blocks.find((x) => x.key === bkey);
    if (!(await confirm({ title: 'Eliminar este bloque', message: b?.savedBlockId ? 'El bloque guardado deja de estar en esta rutina; sigue existiendo en Bloques guardados.' : 'El bloque desaparece de la rutina. Las sesiones ya hechas conservan su versión.', confirmLabel: 'Eliminar' }))) return;
    patchBlocks(mkey, (blocks) => blocks.filter((x) => x.key !== bkey));
    if (sel?.k === 'block' && sel.b === bkey) select(null);
  };
  // «Desvincular»: a copy of the saved block's content, made here. It reaches the server with the draft / on publish, never before.
  const unlink = (mkey: string, bkey: string) => {
    patchBlocks(mkey, (blocks) => blocks.map((x) => (x.key === bkey ? { ...x, savedBlockId: null, savedBlock: null, editingSaved: false, currentRevision: null, name: x.name ?? x.savedBlock?.name ?? null } : x)));
  };
  const saveAs = async (mkey: string, bkey: string, name: string) => {
    const m = memberOf(mkey)!;
    const b = m.blocks.find((x) => x.key === bkey)!;
    try {
      if (m.id && b.id) {
        const fresh = await api.workouts.saveBlock(m.id, b.id, name);
        const fb = fresh.blocks.find((x) => x.id === b.id);
        if (fb) patchBlocks(mkey, (blocks) => blocks.map((x) => (x.key === bkey ? { ...blockFromApi(fb), key: bkey } : x)));
      } else {
        const input = blockInput(b, catalog);
        const saved = await api.savedBlocks.create({ name, sourceText: input.sourceText, format: input.format, groups: input.groups, videoAssetId: input.videoAssetId, goals: input.goals });
        patchBlocks(mkey, (blocks) => blocks.map((x) => (x.key === bkey ? { ...x, savedBlockId: saved.id, savedBlock: { id: saved.id, name: saved.name, usedIn: 1 }, currentRevision: saved.currentRevision } : x)));
      }
      qc.invalidateQueries({ queryKey: ['saved-blocks'] });
      toast(`Bloque guardado «${name}» creado`);
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };

  const variantList = useVariants();
  const variantNamesOf = (ids: string[]) => ids.map((id) => variantList.find((v) => v.id === id)?.name).filter((n): n is string => !!n);
  /** The variants as a sentence, for a title; on screen they are chips (`VariantNames`, `VariantPill`). */
  const variantsLabel = (ids: string[], fallback: string) => listNames(variantNamesOf(ids)) || fallback;
  const chips = (ids: string[], size: 'sm' | 'md' = 'md') => <VariantNames names={variantNamesOf(ids)} size={size} />;
  /**
   * «Nueva variante» / «Duplicar variante»: another rutina of the family for that
   * variant, at once and here — a copy of `from` (this rutina unless told otherwise:
   * the same saved blocks, copies of its own blocks), created on the server when
   * the family is saved. A lone rutina without a variant is simply given it.
   */
  const addMember = (variantId: string, from?: WorkoutDraft) => {
    if (ms.length === 1 && !w.variantIds.length) {
      patch({ variantIds: [variantId] });
      return;
    }
    const src = from ?? w;
    const copy = { ...copyWorkoutDraft(src), variantIds: [variantId], listed: src.listed };
    setMs((cur) => [...cur, copy]);
    openVariant(copy.key);
  };
  const addMemberForNew = async (name: string, from?: WorkoutDraft) => {
    try {
      const created = await api.taxonomy.createVariant({ name });
      qc.invalidateQueries({ queryKey: ['taxonomy'] });
      addMember(created.id, from);
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };
  /** «Quitar variante» on one added here and not saved yet: it just goes. */
  const dropMember = (mkey: string) => {
    setMs((cur) => cur.filter((m) => m.key !== mkey));
    if (openAlt === mkey) setOpenAlt(null);
    if (sel?.k === 'block' && sel.m === mkey) select({ k: 'rutina' });
  };
  /** «Archivar variante» on a saved sibling: its status becomes Archivado at save (out of the app and off this page; nothing is deleted — the Rutinas list brings it back). */
  const archiveMember = async (mkey: string) => {
    const m = memberOf(mkey);
    if (!m || m.key === w.key) return;
    const ok = await confirm({
      title: `Archivar la variante ${variantsLabel(m.variantIds, 'sin nombre')}`,
      message: 'Al guardar, la variante pasa a Archivado: desaparece de la app y de esta página. Nada se borra: desde la lista de Rutinas puedes volver a publicarla; las sesiones ya hechas conservan su versión.',
      confirmLabel: 'Archivar variante',
    });
    if (!ok) return;
    patchMember(mkey, { status: 'archived' });
    if (openAlt === mkey) setOpenAlt(null);
    if (sel?.k === 'block' && sel.m === mkey) select({ k: 'rutina' });
  };
  /** The members on the page: an archived sibling is kept in the state (and saved as such) but not shown. */
  const visible = ms.filter((m) => m.key === w.key || m.status !== 'archived');
  const family = visible.length > 1 || w.variantIds.length > 0;
  const freeVariants = variantList.filter((v) => !ms.some((m) => m.variantIds.includes(v.id)));
  /** «Variantes»: one row per rutina of the family, each opening its screen, and «Nueva variante». */
  const familyPanel = (
    <Panel title="Variantes">
      {family && (
        <div className="flex flex-col gap-1.5">
          {visible.map((m) => (
            <VariantRow key={m.key} label={chips(m.variantIds)} blocks={m.blocks} catalog={catalog} onOpen={() => openVariant(m.key)} action={m.key === w.key ? undefined : m.id ? { label: 'Archivar', onClick: () => void archiveMember(m.key) } : { label: 'Quitar', onClick: () => dropMember(m.key) }} />
          ))}
        </div>
      )}
      <NewVariantMenu align="start" options={freeVariants} onPick={(id) => addMember(id)} onCreate={(name) => addMemberForNew(name)} />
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
    const bm = memberOf(sel.m);
    const b = bm?.blocks.find((x) => x.key === sel.b);
    if (bm && b) {
      const title = b.savedBlock?.name || b.name?.trim() || (b.section === 'warmup' ? 'Calentamiento' : b.section === 'cooldown' ? 'Estiramiento' : 'Bloque');
      card = {
        icon: ICONS.block,
        title,
        // Where we are: the rutina › the variant the block belongs to (when the family has any) › this block.
        crumbs: [{ label: w.name || 'Rutina', onClick: () => select({ k: 'rutina' }) }, ...(family ? [{ label: chips(bm.variantIds, 'sm'), onClick: () => openVariant(bm.key) }] : []), { label: title }],
        body: (
          <BlockEditor
            key={b.key}
            block={b}
            onChange={(p) => patchBlock(bm.key, b.key, p)}
            catalog={catalog}
            exerciseMedia={exerciseMedia}
            onRemove={() => void removeBlock(bm.key, b.key)}
            onUnlink={b.savedBlockId ? () => unlink(bm.key, b.key) : undefined}
            onPickSaved={!b.savedBlockId ? () => setPickingSaved({ m: bm.key, bkey: b.key }) : undefined}
            onCatalogChanged={() => void refetch()}
          />
        ),
        history: b.savedBlockId ? { kind: 'saved_block', ownerId: b.savedBlockId } : b.id ? { kind: 'block', ownerId: b.id } : null,
        menu: blockMenu(b, { unlink: () => unlink(bm.key, b.key), pickSaved: () => setPickingSaved({ m: bm.key, bkey: b.key }), saveAs: () => setNaming({ m: bm.key, bkey: b.key, name: b.name ?? '' }), remove: () => void removeBlock(bm.key, b.key) }),
      };
    }
  }
  if (!card && sel) {
    const vm = openAlt ? memberOf(openAlt) : undefined;
    card = {
      icon: ICONS.day,
      title: w.name || 'Rutina',
      crumbs: [{ label: w.name || 'Rutina' }],
      body: (
        <>
          <WorkoutDetailsPanel w={w} onChange={patch} idPrefix="r" />
          <WorkoutMediaPanel w={w} onChange={patch} />
          {familyPanel}
          {/* The status is the family's: its variants publish together. The rest is this rutina's own. */}
          <WorkoutAppPanel w={w} onChange={(p) => (p.status !== undefined ? patchAll({ status: p.status }) : patch(p))} inProgram={false} />
        </>
      ),
      menu: [{ label: 'Eliminar rutina', danger: true, onSelect: () => void remove() }],
      // A member of the family on the second screen: its blocks, length and muscles, with «Duplicar variante».
      screen: vm
        ? {
            crumbs: [{ label: w.name || 'Rutina', onClick: () => setOpenAlt(null) }, { label: chips(vm.variantIds, 'sm') }],
            onBack: () => setOpenAlt(null),
            // «Archivar» as on the program's day: a sibling's status becomes Archivado; one added and not saved yet just goes; this rutina itself is archived from its Estado.
            menu: [
              { label: 'Duplicar variante', onSelect: () => setDuplicating(vm.key) },
              vm.id ? { label: 'Archivar variante', danger: true, disabled: vm.key === w.key, onSelect: () => void archiveMember(vm.key) } : { label: 'Quitar variante', danger: true, onSelect: () => dropMember(vm.key) },
            ],
            body: <VariantScreenBody w={vm} catalog={catalog} exerciseMuscles={exerciseMuscles} onPatch={(p) => patchMember(vm.key, p)} onOpenBlock={(b) => select({ k: 'block', m: vm.key, b: b.key })} />,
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

  /** A member's blocks on the canvas, every one editable. */
  const chainOf = (m: WorkoutDraft, wired: boolean) => (
    <BlockChain
      blocks={m.blocks}
      catalog={catalog}
      wired={wired}
      isOn={(b) => sel?.k === 'block' && sel.m === m.key && sel.b === b.key}
      onOpen={(b) => select({ k: 'block', m: m.key, b: b.key })}
      tools={(b) => [
        ...(b.section === 'main' ? [{ label: 'Duplicar bloque', path: TOOL_PATHS.copy, onClick: () => duplicateBlock(m.key, b.key) }] : []),
        { label: 'Eliminar bloque', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeBlock(m.key, b.key) },
      ]}
      onAdd={(section) => addBlock(m.key, section)}
      onInsertAfter={(key) => addBlockAfter(m.key, key)}
      onMove={(key, dir) => patchBlocks(m.key, (blocks) => moveBlock(blocks, key, dir))}
    />
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <TopBar
        crumbs={[{ label: 'Rutinas', href: '/rutinas' }, { label: `${w.name || 'Rutina'}${versionSuffix}`, title: 'Ver las versiones', onClick: () => setVersionsOpen((v) => !v) }]}
        actions={bar}
        right={
          <>
            {/* Where the rutina is used («N usos ▾»: the programs and skills that link it), like the list's cell; nothing when it is used nowhere. */}
            <UsageCell groups={workoutUsageGroups(workout.usedIn)} align="end" empty={null} />
            <BuilderTools undo={undo} redo={redo} canUndo={canUndo} canRedo={canRedo} onVersions={() => setVersionsOpen(true)} onStats={() => setStatsOpen(true)} onSettings={() => select({ k: 'rutina' })} />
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
          <NewVariantMenu options={freeVariants} onPick={(id) => addMember(id)} onCreate={(name) => addMemberForNew(name)} />
          {family ? (
            // Like a program's day: one branch per rutina of the family, each with its blocks, its pill opening its screen.
            <>
              <Wire />
              <div className="flex items-start gap-6">
                {visible.map((m, i) => (
                  <DayBranch
                    key={m.key}
                    fan={fanPos(i, visible.length)}
                    pill={
                      <VariantPill
                        names={variantNamesOf(m.variantIds)}
                        on={openAlt === m.key || (sel?.k === 'block' && sel.m === m.key)}
                        onClick={() => openVariant(m.key)}
                        title={m.name || 'Sin nombre'}
                        // What the variant's screen offers under «···», on the canvas too: the page's own rutina is archived from its Estado, so only the siblings get the trash.
                        tools={[
                          { label: 'Duplicar variante', path: TOOL_PATHS.copy, onClick: () => setDuplicating(m.key) },
                          ...(m.key === w.key ? [] : m.id ? [{ label: 'Archivar variante', path: TOOL_PATHS.trash, danger: true, onClick: () => void archiveMember(m.key) }] : [{ label: 'Quitar variante', path: TOOL_PATHS.trash, danger: true, onClick: () => dropMember(m.key) }]),
                        ]}
                      />
                    }
                  >
                    {chainOf(m, false)}
                  </DayBranch>
                ))}
              </div>
            </>
          ) : (
            <>
              {chainOf(w, true)}
              {!w.blocks.length && (
                <p style={{ width: DAY_W }} className="mt-3 text-center text-[12px] leading-snug text-ink-3">
                  Agrega un bloque: cada uno se hace y se registra aparte.
                </p>
              )}
            </>
          )}
        </div>
      </CanvasFrame>
      {duplicating && (() => {
        const src = memberOf(duplicating);
        if (!src) return null;
        return (
          <VariantDialog
            title={`Duplicar ${variantsLabel(src.variantIds, src.name || 'Rutina')}`}
            intro="La copia nace con los mismos bloques. Elige para qué variante es."
            options={freeVariants}
            onClose={() => setDuplicating(null)}
            onPick={(id) => {
              setDuplicating(null);
              addMember(id, src);
            }}
            onCreate={async (name) => {
              await addMemberForNew(name, src);
              setDuplicating(null);
            }}
          />
        );
      })()}
      <SavedBlockPicker open={pickingSaved !== null} onClose={() => setPickingSaved(null)} onPick={(s) => pickingSaved && linkSaved(pickingSaved.m, pickingSaved.bkey, s)} exclude={pickingSaved ? (memberOf(pickingSaved.m)?.blocks.map((b) => b.savedBlockId).filter((x): x is string => !!x) ?? []) : []} />
      {naming && (
        <SaveBlockDialog
          initial={naming.name}
          onClose={() => setNaming(null)}
          onSave={(name) => {
            void saveAs(naming.m, naming.bkey, name);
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
