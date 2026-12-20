'use client';

// The rutina page: the same block nodes and floating card as the program
// builder, for one rutina (no weeks). Saving follows use-versioning: a published
// rutina is never saved onto — its changes go to a new version, published apart.
import { useRouter } from 'next/navigation';
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { VARIANT, type Draft, type RevisionDetail, type SavedBlockListItem, type Variant, type Workout, type WorkoutDraftInput, type WorkoutRevisionSnapshot } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { VariantPicker } from '@/components/ui/variant-picker';
import { toast } from '@/components/ui/toast';
import { confirm } from '@/components/ui/confirm';
import { useCatalog } from './catalog';
import { BlockEditor } from './block-editor';
import { blockFromApi, blockInput, copyBlockDraft, hydrateLinkedBlocks, isOrphanLinked, linkedBlockDraft, newBlockDraft, workoutFromApi, workoutFromRevision, workoutInput, type BlockDraft, type WorkoutDraft } from './model';
import { AddBlockMenu, BlockNode, DAY_W, DayBranch, DayNode, Pill, TOOL_PATHS } from './nodes';
import { applySavedEdits } from './program-builder';
import { BuilderTools, EditorCard, versionsCard, type CardSpec } from './builder-tools';
import type { VersionSource } from './revision-history';
import { STATS_ICON, StatsBody } from './stats-dialog';
import { useLeaveGuard, useVersioning, versionActions } from './use-versioning';
import { useUndoable } from './use-undoable';
import { SavedBlockPicker } from './saved-block-picker';
import { CanvasFrame, GateLink, ICONS, Notice, SharedGate, TopBar, Wire } from './ui';
import { WorkoutAppPanel, WorkoutDetailsPanel, WorkoutMediaPanel, WorkoutMusclesPanel } from './workout-panels';

type Sel = { k: 'rutina' } | { k: 'block'; b: string };

const orderBlocks = (blocks: BlockDraft[]) => [...blocks.filter((b) => b.section === 'warmup'), ...blocks.filter((b) => b.section === 'main'), ...blocks.filter((b) => b.section === 'cooldown')];
function insertBlock(blocks: BlockDraft[], b: BlockDraft): BlockDraft[] {
  if (b.section === 'warmup') return [b, ...blocks];
  if (b.section === 'cooldown') return [...blocks, b];
  const at = blocks.findIndex((x) => x.section === 'cooldown');
  return at < 0 ? [...blocks, b] : [...blocks.slice(0, at), b, ...blocks.slice(at)];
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
  const [pickingSaved, setPickingSaved] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  // «Estadísticas»: shown in the card in the editor's place until a node is clicked.
  const [statsOpen, setStatsOpen] = useState(false);
  // A rutina used elsewhere opens on a gate; «Editar en todos» lets the editor through until another node is clicked.
  const [editAll, setEditAll] = useState(false);
  const select = (s: Sel | null) => {
    setEditAll(false);
    setVersionsOpen(false);
    setStatsOpen(false);
    setSel(s);
  };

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
  const addSaved = (s: SavedBlockListItem) => {
    const b = linkedBlockDraft({ ...s, usedIn: s.usedIn.workouts.length + 1 });
    patch({ blocks: insertBlock(w.blocks, b) });
    select({ k: 'block', b: b.key });
  };
  const duplicateBlock = (bkey: string) => {
    const at = w.blocks.findIndex((b) => b.key === bkey);
    if (at < 0) return;
    const copy = copyBlockDraft(w.blocks[at]!);
    patch({ blocks: [...w.blocks.slice(0, at + 1), copy, ...w.blocks.slice(at + 1)] });
  };
  const removeBlock = async (bkey: string) => {
    const b = w.blocks.find((x) => x.key === bkey);
    if (!(await confirm({ title: 'Quitar este bloque', message: b?.savedBlockId ? 'El bloque guardado deja de estar en esta rutina; sigue existiendo en Bloques guardados.' : 'El bloque desaparece de la rutina. Las sesiones ya hechas conservan su versión.', confirmLabel: 'Quitar' }))) return;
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
        const saved = await api.savedBlocks.create({ name, section: b.section, sourceText: input.sourceText, format: input.format, groups: input.groups, videoAssetId: input.videoAssetId, goals: input.goals });
        patch({ blocks: w.blocks.map((x) => (x.key === bkey ? { ...x, savedBlockId: saved.id, savedBlock: { id: saved.id, name: saved.name, usedIn: 1 }, currentRevision: saved.currentRevision } : x)) });
      }
      qc.invalidateQueries({ queryKey: ['saved-blocks'] });
      toast(`Bloque guardado «${name}» creado`);
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };
  const duplicate = async () => {
    const variant = w.variant === 'home' ? 'gym' : 'home';
    try {
      const copy = await api.workouts.duplicate(workout.id, { variant });
      qc.invalidateQueries({ queryKey: ['workouts'] });
      toast(`Copia creada como ${variant === 'home' ? 'Casa' : 'Gym'}`);
      router.push(`/rutinas/${copy.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };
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
      card = {
        icon: ICONS.block,
        title: b.savedBlock?.name || b.name?.trim() || (b.section === 'warmup' ? 'Calentamiento' : b.section === 'cooldown' ? 'Estiramiento' : 'Bloque'),
        help: w.name,
        body: (
          <BlockEditor
            key={b.key}
            block={b}
            onChange={(p) => patchBlock(b.key, p)}
            catalog={catalog}
            exerciseMedia={exerciseMedia}
            onRemove={() => void removeBlock(b.key)}
            onUnlink={b.savedBlockId ? () => unlink(b.key) : undefined}
            onSaveAsBlock={!b.savedBlockId ? (name) => void saveAs(b.key, name) : undefined}
            onCatalogChanged={() => void refetch()}
          />
        ),
        history: b.savedBlockId ? { kind: 'saved_block', ownerId: b.savedBlockId } : b.id ? { kind: 'block', ownerId: b.id } : null,
      };
    }
  }
  if (!card && sel) {
    const used = [...w.usedIn.programs.map((p) => `el programa «${p.name}» (${p.days.map((d) => `día ${d}`).join(', ')})`), ...w.usedIn.skills.map((s) => `el skill «${s.name}»`)];
    card = {
      icon: ICONS.day,
      title: w.name || 'Rutina',
      help: 'Ajustes de la rutina',
      body:
        used.length > 0 && !editAll ? (
          <SharedGate
            where={<>Usada en {used.join(' y ')}.</>}
            primary={{ label: 'Editar en todos', onClick: () => setEditAll(true) }}
            explain="Lo que edites cambia en cada programa y skill que la usa, al publicar. Para una variante, duplícala. Las sesiones ya hechas no cambian."
          >
            <GateLink onClick={() => void duplicate()}>{w.variant === 'home' ? 'Duplicar como Gym' : 'Duplicar como Casa'}</GateLink>
          </SharedGate>
        ) : (
        <>
          {used.length > 0 && <Notice>Editando en todos: usada en {used.join(' y ')}.</Notice>}
          <WorkoutDetailsPanel w={w} onChange={patch} idPrefix="r" />
          <WorkoutMediaPanel w={w} onChange={patch} />
          <WorkoutAppPanel w={w} onChange={patch} catalog={catalog} inProgram={false} />
          <WorkoutMusclesPanel w={w} onChange={patch} catalog={catalog} exerciseMuscles={exerciseMuscles} />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void duplicate()}>
              {w.variant === 'home' ? 'Duplicar como Gym' : 'Duplicar como Casa'}
            </Button>
            <Button variant="outline" className="text-accent-dark" onClick={() => void remove()}>
              Eliminar rutina
            </Button>
          </div>
        </>
        ),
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
        <DayBranch pill={<Pill>Rutina</Pill>}>
          <DayNode
            on={sel?.k === 'rutina'}
            onClick={() => select({ k: 'rutina' })}
            kind="rutina"
            name={w.name || 'Sin nombre'}
            meta={w.blocks.length ? '' : 'Sin bloques'}
            cover={w.thumbnailAssetId}
            tools={[{ label: 'Estadísticas', path: TOOL_PATHS.stats, onClick: () => setStatsOpen(true) }]}
          />
          {orderBlocks(w.blocks).map((b) => (
            <div key={b.key} className="flex flex-col items-center">
              <Wire />
              <BlockNode
                block={b}
                catalog={catalog}
                on={sel?.k === 'block' && sel.b === b.key}
                onClick={() => select({ k: 'block', b: b.key })}
                tools={[
                  ...(b.section === 'main' ? [{ label: 'Duplicar bloque', path: TOOL_PATHS.copy, onClick: () => duplicateBlock(b.key) }] : []),
                  { label: 'Quitar bloque', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeBlock(b.key) },
                ]}
              />
            </div>
          ))}
          <Wire />
          <AddBlockMenu onAdd={addBlock} onPickSaved={() => setPickingSaved(true)} hasWarmup={w.blocks.some((b) => b.section === 'warmup')} hasCooldown={w.blocks.some((b) => b.section === 'cooldown')} size={32} />
          {!w.blocks.length && (
            <p style={{ width: DAY_W }} className="mt-3 text-center text-[12px] leading-snug text-ink-3">
              Agrega un bloque: cada uno se hace y se registra aparte.
            </p>
          )}
        </DayBranch>
      </CanvasFrame>
      <SavedBlockPicker open={pickingSaved} onClose={() => setPickingSaved(false)} onPick={addSaved} exclude={w.blocks.map((b) => b.savedBlockId).filter((x): x is string => !!x)} />
    </div>
  );
}

/** «Nueva rutina»: a draft is created on the server and the builder opens on it. */
/** The name offered to a new rutina, so two of them tell apart: «Rutina 20/12/2026 19:05». */
const defaultRutinaName = () => `Rutina ${new Date().toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '')}`;

/**
 * «Nueva rutina»: the name, offered with the date and the time and free to
 * change, its variant (Gym or Casa) and «Crear rutina». The draft is created
 * on the server and the builder opens on its details.
 */
export function NewRutina() {
  const router = useRouter();
  const [name, setName] = useState(defaultRutinaName);
  // The variant, none ticked until the admin chooses.
  const [chosen, setChosen] = useState<Set<Variant>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    const variant = VARIANT.find((v) => chosen.has(v));
    if (!trimmed) return setError('Escribe un nombre para la rutina.');
    if (!variant) return setError('Elige la variante: Gym o Casa.');
    setBusy(true);
    setError(null);
    api.workouts
      .create({ name: trimmed, difficulty: 'intermediate', status: 'draft', variant, listed: true, blocks: [] })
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
              <p className="text-[13px] text-ink-3">Puedes cambiar el nombre y la variante cuando quieras desde los detalles de la rutina.</p>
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
            <div>
              <Label>Variante</Label>
              <VariantPicker
                value={chosen}
                invalid={error !== null && chosen.size === 0}
                onChange={(next) => {
                  setChosen(next);
                  setError(null);
                }}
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
