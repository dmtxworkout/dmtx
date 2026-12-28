'use client';

// The skill page: the skill at the top, its levels as branches (each one a
// name, a description and a rutina: written here, or any of the portal linked,
// as on a program's day) and their blocks under them; levels and goals are pinned by the skill's
// revision when published. Saving follows use-versioning: a published skill is
// never saved onto — its changes go to a new version, published apart.
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Draft, RevisionDetail, RutinaConflict, SavedBlockListItem, Skill, SkillDraftInput, SkillGoal, WorkoutListItem } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { Emph } from '@/components/emph';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { MediaField } from '@/components/media-field';
import { RichTextField } from '@/components/rich-text';
import { RutinaPicker } from '@/components/rutina-picker';
import { ActionsMenu } from '@/components/ui/actions-menu';
import { useVariants } from '@/components/ui/variant-picker';
import { toast } from '@/components/ui/toast';
import { confirm } from '@/components/ui/confirm';
import { useCatalog } from './catalog';
import { BlockEditor, SaveBlockDialog, blockMenu } from './block-editor';
import { allBlocksOf, blockFromApi, blockInput, blocksDuration, copyBlockDraft, copyWorkoutDraft, fmtMinutes, hydrateLinkedBlocks, insertBlock, insertBlockAfter, isOrphanLinked, keepSkillKeys, levelRutinaInput, linkedBlockDraft, listNames, liveRutinas, moveBlock, newBlockDraft, newKey, newWorkoutDraft, rebased, sharedWhere, skillFromApi, skillFromRevision, skillStructureJson, viewOfBlock, workoutFromApi, type BlockDraft, type LevelDraft, type SkillState, type VariantDraft, type WorkoutDraft } from './model';
import { BlockChain, DayBranch, DayNode, HeadNode, Pill, TOOL_PATHS, VariantPill, fanPos } from './nodes';
import { MoveDialog, applySavedEdits } from './program-builder';
import { BuilderTools, EditorCard, HISTORY_ITEM, versionsCard, type CardSpec } from './builder-tools';
import { BlockList, VariantRow, VariantScreenBody } from './variant-screen';
import type { VersionSource } from './revision-history';
import { STATS_ICON, StatsBody, type StatsTarget } from './stats-dialog';
import { VersionBadge, publishedToast, useLeaveGuard, useVersioning, versionActions } from './use-versioning';
import { useUndoable } from './use-undoable';
import { RutinaConflictsDialog, conflictsOf, resolved, type RutinaChoices } from './rutina-conflicts';
import { SavedBlockPicker } from './saved-block-picker';
import { CanvasFrame, DashedButton, Field, ICONS, Panel, PlusDot, Row, TopBar, Wire, inputClass } from './ui';
import { FEATURED_HINT, StatusFields, SwitchRows, WorkoutMediaPanel } from './workout-panels';
import { stampedName } from '@/lib/utils';

type Sel = { k: 'skill' } | { k: 'level'; l: number } | { k: 'block'; l: number; b: string; /** Opened to write its goal. */ goal?: boolean };

const skillInput = (s: SkillState, catalog: Parameters<typeof blockInput>[1]): SkillDraftInput => ({
  name: s.name,
  description: s.description || null,
  difficulty: s.difficulty,
  status: s.status,
  featured: s.featured,
  thumbnailAssetId: s.thumbnailAssetId,
  posterAssetId: s.posterAssetId,
  thumbnailCrop: s.thumbnailCrop,
  posterCrop: s.posterCrop,
  trailerAssetId: s.trailerAssetId,
  levels: s.levels.map((l) => ({
    id: l.id,
    name: l.name,
    description: l.description || null,
    ...levelRutinaInput(l.workout, `${s.name} · ${l.name}`, catalog),
  })),
});

/** The blocks of a level's rutina, variant by variant. */
const blocksOfLevel = (l: LevelDraft): BlockDraft[] => (l.workout ? allBlocksOf(l.workout) : []);

/** «Nivel 2 · Negativas»; a level still called «Nivel 2» is not said twice. */
const levelTitle = (l: number, name: string) => (!name.trim() || name.trim() === `Nivel ${l + 1}` ? `Nivel ${l + 1}` : `Nivel ${l + 1} · ${name}`);

/** Whether a rutina's variants fan out on the canvas and list in the panel: several, or one with a tag. */
const hasVariants = (wk: WorkoutDraft) => wk.variants.length > 1 || wk.variants[0]!.variantIds.length > 0;

const goalText = (g: SkillGoal) => `${g.exerciseName} · ${g.metric === 'load_kg' ? `${g.reps ?? 1} reps @ ${g.value} kg` : `${g.value} ${g.metric === 'reps' ? 'reps' : g.metric === 'time_seconds' ? 'seg' : 'm'}`}`;

export function SkillBuilder({ skill, draft, revision = null, openSettings = false }: { skill: Skill; /** Opens on the skill's settings card (a skill just created). */ openSettings?: boolean; /** The version in progress on the canvas (`?v=` in the URL), or the live one. */ draft: Draft | null; /** A published version on the canvas (`?r=`): read like the live one, saved only as a new version. */ revision?: RevisionDetail | null }) {
  const draftPayload = (draft?.payload as SkillDraftInput | undefined) ?? null;
  /** What the canvas shows at open: the draft, the published version asked for, or the live one. */
  const initialState = () => (draftPayload ? skillFromApi(skill, draftPayload, draft?.rutinas) : revision ? skillFromRevision(skill, revision) : skillFromApi(skill, null));
  const router = useRouter();
  const qc = useQueryClient();
  const variantList = useVariants();
  const { catalog, exerciseMuscles, exerciseMedia, ready, refetch } = useCatalog();
  const { state: s, setState: setS, reset, undo, redo, canUndo, canRedo } = useUndoable<SkillState>(initialState);
  const [sel, setSel] = useState<Sel | null>(openSettings ? { k: 'skill' } : null);
  const [zoom, setZoom] = useState(0.7);
  // «Usar un bloque guardado» on an empty block of a level: that block becomes a link to the one picked.
  const [pickingSaved, setPickingSaved] = useState<{ l: number; blockKey: string } | null>(null);
  // «Guardar como bloque guardado» on a level's block: which one and the name proposed.
  const [naming, setNaming] = useState<{ l: number; bkey: string; name: string } | null>(null);
  const [moveAsk, setMoveAsk] = useState(false);
  // A save refused because a rutina edited here changed elsewhere: which ones, and what was being sent.
  const [conflict, setConflict] = useState<null | { conflicts: RutinaConflict[]; sent: { moveMembers: boolean; status?: 'published'; choices?: RutinaChoices } }>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  // «Estadísticas» of a level: shown in the card in the editor's place until a node is clicked.
  const [stats, setStats] = useState<StatsTarget | null>(null);
  // The variant of the level's rutina open on the card's second screen, by its key.
  const [openAlt, setOpenAlt] = useState<string | null>(null);
  // «Usar una rutina existente»: the level it is for.
  const [picking, setPicking] = useState<number | null>(null);
  const select = (s: Sel | null) => {
    setOpenAlt(null);
    setVersionsOpen(false);
    setStats(null);
    setSel(s);
  };
  /** A variant's screen, from its pill, its row or a crumb. */
  const openVariant = (l: number, vkey: string) => {
    select({ k: 'level', l });
    setOpenAlt(vkey);
  };
  /** A variant's tags as names («Gym», «Casa»), and as one label. */
  const variantNames = (v: VariantDraft) => v.variantIds.map((id) => variantList.find((x) => x.id === id)?.name).filter((n): n is string => !!n);
  const variantLabel = (v: VariantDraft) => listNames(variantNames(v)) || 'Sin etiqueta';

  // What is live and what the draft holds, to know when there is something to save; see use-versioning.
  const publishedJson = useMemo(() => (ready ? JSON.stringify(skillInput(revision ? skillFromRevision(skill, revision) : skillFromApi(skill, null), catalog)) : null), [skill, revision, catalog, ready]);
  const draftJson = useMemo(() => (ready && draftPayload ? JSON.stringify(skillInput(skillFromApi(skill, draftPayload, draft?.rutinas), catalog)) : null), [skill, draftPayload, draft?.rutinas, catalog, ready]);
  const payload = useMemo(() => (ready ? skillInput(s, catalog) : null), [s, catalog, ready]);
  const payloadJson = payload ? JSON.stringify(payload) : null;
  const draftRef = draft ? { id: draft.id, name: draft.name, createdAt: draft.createdAt, updatedAt: draft.updatedAt, updatedBy: draft.updatedBy } : null;
  const versioning = useVersioning({ kind: 'skill', ownerId: skill.id, status: skill.status, draft: draftRef, payload, payloadJson, publishedJson, draftJson, rutinas: () => liveRutinas(s.levels.flatMap((l) => l.workout ?? [])) });

  useEffect(() => {
    const all = s.levels.flatMap(blocksOfLevel);
    if (!ready || !all.some(isOrphanLinked)) return;
    void hydrateLinkedBlocks(all).then((fixed) => {
      if (fixed.size) setS((x) => ({ ...x, levels: x.levels.map((lv) => ({ ...lv, workout: lv.workout && { ...lv.workout, variants: lv.workout.variants.map((v) => ({ ...v, blocks: v.blocks.map((b) => fixed.get(b.key) ?? b) })) } })) }));
    });
  }, [ready, s]);

  /** Where else a linked rutina is used, or null (one written here is used nowhere else). */
  const usedElsewhere = (w: WorkoutDraft) => (w.createdHere ? null : sharedWhere(w, null, null));

  /** Put what the server has now on the canvas. */
  const show = (fresh: Skill) => {
    qc.setQueryData(['skill', skill.id], fresh);
    reset((cur) => keepSkillKeys(cur, skillFromApi(fresh, null)));
    versioning.reset();
    // Saved or published from a version in progress: it is spent, the live one is what shows now.
    if (draft || revision) versioning.goLive();
  };
  const reload = async () => show(await api.skills.get(skill.id));
  /** A version in progress goes to the bin (the open one, or another from the panel). */
  const deleteDraft = async (draftId: string) => {
    const name = skill.drafts.find((d) => d.id === draftId)?.name ?? 'esta versión';
    if (!(await confirm({ title: `Eliminar ${name}`, message: 'Se pierde esa versión entera. La publicada no cambia.', confirmLabel: 'Eliminar versión' }))) return;
    await versioning.remove(draftId);
  };
  /** «Copiar»: a new version in progress from a draft, the live one or a published version, then opened. */
  const copyFrom = (source: VersionSource) =>
    versioning.createFrom(async () => {
      if (source === 'live') return skillInput(skillFromApi(skill, null), catalog);
      if ('draftId' in source) return (await api.drafts.get('skill', skill.id, source.draftId)).payload;
      const rev = await api.revisions.get('skill', skill.id, source.revisionId);
      return skillInput(skillFromRevision(skill, rev), catalog);
    });

  /** Whether a save of the skill publishes it (and isn't only a draft being written). */
  const publishes = (sent: { status?: 'published' } | undefined) => (sent?.status ?? s.status) === 'published';

  const save = useMutation({
    mutationFn: async ({ moveMembers, status, choices }: { moveMembers: boolean; status?: 'published'; choices?: RutinaChoices }) => {
      if (!payload) throw new Error('Todavía está cargando');
      await applySavedEdits(s, catalog);
      // One left as it is now is only linked.
      const levels = payload.levels.map((l) => (l.workout ? { ...l, workout: resolved(l.workout, choices), workoutId: l.workout.id } : l));
      return api.skills.update(skill.id, { ...payload, levels, ...(status ? { status } : {}), moveMembers, draftId: draft?.id });
    },
    // The answer is the skill as it is now: the bar, the canvas and the toast change together.
    onSuccess: (fresh, sent) => {
      show(fresh);
      toast(publishes(sent) ? publishedToast(fresh.currentRevision) : 'Skill guardado');
      qc.invalidateQueries({ queryKey: ['skills'] });
      qc.invalidateQueries({ queryKey: ['revisions'] });
    },
    onError: (e, sent) => {
      const conflicts = conflictsOf(e);
      if (conflicts) setConflict({ conflicts, sent });
      else toast(e instanceof Error ? e.message : es.app.error, 'error');
    },
  });
  const askAndSave = () => {
    // Only when what they follow changed: else everyone goes on to the new version by themselves.
    if (s.status === 'published' && skill.memberCount > 0 && skillStructureJson(s) !== skillStructureJson(skillFromApi(skill, null))) setMoveAsk(true);
    else save.mutate({ moveMembers: false });
  };

  const publishNow = () => (versioning.mode === 'unpublished' && s.status !== 'published' ? save.mutate({ moveMembers: false, status: 'published' }) : askAndSave());
  const bar = versionActions({ mode: versioning.mode, unsaved: versioning.unsaved, nothingNew: versioning.sameAsLive && !s.levels.flatMap(blocksOfLevel).some((b) => b.editingSaved), busy: save.isPending, publishing: publishes(save.variables), saving: versioning.saving, draft: draftRef, save: versioning.save, onSaveLive: () => save.mutate({ moveMembers: false }), onPublish: publishNow, onDeleteDraft: () => draft && void deleteDraft(draft.id) });
  /** What the canvas says while it is published, saved or copied as another version. */
  const working = save.isPending ? (publishes(save.variables) ? `Publicando${draft ? ` ${draft.name}` : ''}…` : 'Guardando…') : versioning.working;
  const leave = useLeaveGuard({ unsaved: versioning.unsaved, save: () => (versioning.mode === 'unpublished' ? save.mutateAsync({ moveMembers: false }) : versioning.save(false)) });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (versioning.mode !== 'unpublished' && versioning.unsaved) void versioning.save(false);
      else if (versioning.mode === 'unpublished' && versioning.unsaved) save.mutate({ moveMembers: false });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const patch = (p: Partial<SkillState>) => setS((x) => ({ ...x, ...p }));
  const patchLevel = (l: number, p: Partial<LevelDraft>) => setS((x) => ({ ...x, levels: x.levels.map((lv, i) => (i === l ? { ...lv, ...p } : lv)) }));
  /** The blocks of one variant of the level's rutina. A linked rutina is edited as it is: it changes wherever it is used. */
  const patchBlocks = (l: number, vkey: string, fn: (blocks: BlockDraft[]) => BlockDraft[]) =>
    setS((x) => ({ ...x, levels: x.levels.map((lv, i) => (i === l && lv.workout ? { ...lv, workout: { ...lv.workout, variants: lv.workout.variants.map((v) => (v.key === vkey ? { ...v, blocks: fn(v.blocks) } : v)) } } : lv)) }));
  /** The variant holding a block. */
  const variantWith = (l: number, bkey: string) => s.levels[l]?.workout?.variants.find((v) => v.blocks.some((b) => b.key === bkey));
  const replaceBlock = (l: number, bkey: string, fn: (b: BlockDraft) => BlockDraft) => {
    const v = variantWith(l, bkey);
    if (v) patchBlocks(l, v.key, (blocks) => blocks.map((b) => (b.key === bkey ? fn(b) : b)));
  };
  /** The level's rutina, in place of the one it had. */
  const placeRutina = (l: number, workout: WorkoutDraft) => {
    patchLevel(l, { workout });
    select({ k: 'level', l });
  };
  const newRutina = (l: number) => placeRutina(l, newWorkoutDraft(stampedName('Rutina'), s.difficulty ?? 'beginner', s.status));
  const useExisting = async (l: number, picked: WorkoutListItem) => {
    try {
      const w = await api.workouts.get(picked.id);
      placeRutina(l, workoutFromApi({ ...w, usedIn: { ...w.usedIn, skills: w.usedIn.skills.filter((x) => x.id !== skill.id) } }));
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };
  const addLevel = (at: number) => {
    const n = s.levels.length + 1;
    const level: LevelDraft = { key: newKey('lvl'), name: `Nivel ${n}`, description: '', workout: null };
    setS((x) => {
      const levels = [...x.levels];
      levels.splice(at, 0, level);
      return { ...x, levels };
    });
    select({ k: 'level', l: at });
  };
  // «Copiar nivel a…»: a mode (like the program's day copy). The copy — a new level with a copy of the
  // level's rutina (also of a linked one: two levels never share a rutina), its own blocks copied and its
  // saved blocks linked — goes after the level clicked, or
  // at the end through «Copiar aquí». Escape or «Cancelar» leaves the mode.
  const [placing, setPlacing] = useState<number | null>(null);
  useEffect(() => {
    if (placing === null) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPlacing(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [placing]);
  const placeCopy = (after: number | null) => {
    if (placing === null) return;
    const src = s.levels[placing];
    if (!src) return setPlacing(null);
    const at = after === null ? s.levels.length : after + 1;
    const name = `${src.name} (copia)`;
    const level: LevelDraft = {
      key: newKey('lvl'),
      name,
      description: src.description,
      workout: src.workout && copyWorkoutDraft(src.workout),
    };
    setS((x) => {
      const levels = [...x.levels];
      levels.splice(at, 0, level);
      return { ...x, levels };
    });
    setPlacing(null);
  };
  const removeLevel = async (l: number) => {
    const lv = s.levels[l]!;
    const rutina = !lv.workout ? 'El nivel desaparece del skill.' : lv.workout.createdHere ? 'El nivel y su rutina desaparecen del skill.' : `El nivel desaparece del skill. La rutina «${lv.workout.name}» sigue en Rutinas.`;
    if (!(await confirm({ title: `Eliminar ${lv.name}`, message: `${rutina} El progreso de quien lo tenía abierto se conserva.`, confirmLabel: 'Eliminar nivel' }))) return;
    setS((x) => ({ ...x, levels: x.levels.filter((_, i) => i !== l) }));
    if (sel && 'l' in sel && sel.l >= l) select(null);
  };
  const moveLevel = (l: number, dir: -1 | 1) => {
    const to = l + dir;
    if (to < 0 || to >= s.levels.length) return;
    setS((x) => {
      const levels = [...x.levels];
      const [m] = levels.splice(l, 1);
      levels.splice(to, 0, m!);
      return { ...x, levels };
    });
    select({ k: 'level', l: to });
  };
  const addBlock = (l: number, vkey: string, section: BlockDraft['section']) => {
    const b = newBlockDraft(section);
    patchBlocks(l, vkey, (blocks) => insertBlock(blocks, b));
    select({ k: 'block', l, b: b.key });
  };
  const addBlockAfter = (l: number, vkey: string, afterKey: string | null) => {
    const b = newBlockDraft('main');
    patchBlocks(l, vkey, (blocks) => insertBlockAfter(blocks, afterKey, b));
    select({ k: 'block', l, b: b.key });
  };
  const linkSaved = (l: number, bkey: string, sb: SavedBlockListItem) => {
    const b = linkedBlockDraft({ ...sb, usedIn: sb.usedIn.workouts.length + 1 });
    replaceBlock(l, bkey, (x) => ({ ...b, key: bkey, section: x.section }));
  };
  const duplicateBlock = (l: number, vkey: string, bkey: string) =>
    patchBlocks(l, vkey, (blocks) => {
      const at = blocks.findIndex((b) => b.key === bkey);
      return at < 0 ? blocks : [...blocks.slice(0, at + 1), copyBlockDraft(blocks[at]!), ...blocks.slice(at + 1)];
    });
  const removeBlock = async (l: number, bkey: string) => {
    const v = variantWith(l, bkey);
    const b = v?.blocks.find((x) => x.key === bkey);
    if (!v || !b) return;
    if (!(await confirm({ title: 'Eliminar este bloque', message: b.savedBlockId ? 'El bloque guardado deja de estar en este nivel; sigue existiendo en Bloques guardados.' : 'El bloque desaparece de la rutina del nivel.', confirmLabel: 'Eliminar' }))) return;
    patchBlocks(l, v.key, (blocks) => blocks.filter((x) => x.key !== bkey));
    if (sel?.k === 'block' && sel.b === bkey) select(null);
  };
  // «Desvincular»: a copy of the saved block's content, made here. It reaches the server with the draft / on publish, never before.
  const unlink = (l: number, bkey: string) =>
    replaceBlock(l, bkey, (x) => ({ ...x, savedBlockId: null, savedBlock: null, editingSaved: false, currentRevision: null, name: x.name ?? x.savedBlock?.name ?? null }));
  const saveAs = async (l: number, bkey: string, name: string) => {
    const lv = s.levels[l]!;
    const b = blocksOfLevel(lv).find((x) => x.key === bkey)!;
    try {
      if (lv.workout?.id && b.id) {
        const fresh = await api.workouts.saveBlock(lv.workout.id, b.id, name);
        const fb = fresh.variants.flatMap((v) => v.blocks).find((x) => x.id === b.id);
        if (fb) replaceBlock(l, bkey, () => ({ ...blockFromApi(fb), key: bkey }));
        setS((x) => ({ ...x, levels: x.levels.map((y, i) => (i === l && y.workout ? { ...y, workout: rebased(y.workout, fresh) } : y)) }));
      } else {
        const input = blockInput(b, catalog);
        const saved = await api.savedBlocks.create({ name, sourceText: input.sourceText, format: input.format, groups: input.groups, videoAssetId: input.videoAssetId, goals: input.goals });
        replaceBlock(l, bkey, (x) => ({ ...x, savedBlockId: saved.id, savedBlock: { id: saved.id, name: saved.name, usedIn: 1 }, currentRevision: saved.currentRevision }));
      }
      qc.invalidateQueries({ queryKey: ['saved-blocks'] });
      toast(`Bloque guardado «${name}» creado`);
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Eliminar el skill', message: 'Desaparece del portal y de la app, con sus niveles.', confirmLabel: 'Eliminar' }))) return;
    try {
      await api.skills.remove(skill.id);
      qc.invalidateQueries({ queryKey: ['skills'] });
      router.push('/skills');
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };

  if (!ready) return <div className="flex flex-1 items-center justify-center text-[13px] text-muted">Cargando…</div>;

  let card: CardSpec | null = null;
  if (sel?.k === 'skill') {
    card = {
      icon: ICONS.skill,
      title: s.name || 'Skill',
      crumbs: [{ label: s.name || 'Skill' }],
      body: (
        <>
          <Panel>
            <Field label="Nombre" htmlFor="s-name">
              <input id="s-name" value={s.name} onChange={(e) => patch({ name: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Descripción">
              <RichTextField value={s.description} onChange={(description) => patch({ description })} placeholder="Qué se aprende y cómo progresa…" />
            </Field>
          </Panel>
          <Panel title="Multimedia">
            <MediaField kind="video" variant="bar" label="Tráiler" value={s.trailerAssetId} onChange={(trailerAssetId) => patch({ trailerAssetId })} help={es.fields.trailerHint} />
            <MediaField kind="image" variant="bar" label="Horizontal" aspect="16:9" value={s.thumbnailAssetId} onChange={(id) => patch({ thumbnailAssetId: id, thumbnailCrop: id ? s.thumbnailCrop : null })} crop={s.thumbnailCrop} onCropChange={(thumbnailCrop) => patch({ thumbnailCrop })} help={es.fields.thumbnailWideHint} />
            <MediaField kind="image" variant="bar" label="Vertical" aspect="9:16" value={s.posterAssetId} onChange={(id) => patch({ posterAssetId: id, posterCrop: id ? s.posterCrop : null })} crop={s.posterCrop} onCropChange={(posterCrop) => patch({ posterCrop })} />
          </Panel>
          <Panel title="Estado">
            <StatusFields idPrefix="s" status={s.status} onStatus={(status) => patch({ status })} difficulty={s.difficulty} onDifficulty={(difficulty) => patch({ difficulty })} difficultyPlaceholder="Sin dificultad" />
            <SwitchRows>
              <Row label={es.fields.featured} hint={FEATURED_HINT}>
                <Switch checked={s.featured} onChange={(featured) => patch({ featured })} label={es.fields.featured} />
              </Row>
            </SwitchRows>
            {skill.memberCount > 0 && (
              <p className="text-[12px] text-ink-3">
                {skill.memberCount} {skill.memberCount === 1 ? 'persona entrena' : 'personas entrenan'} este skill{skill.onOlderRevision > 0 ? `, ${skill.onOlderRevision} en una versión anterior` : ''}.
              </p>
            )}
          </Panel>
        </>
      ),
      history: { kind: 'skill', ownerId: skill.id },
      menu: [HISTORY_ITEM, { label: 'Eliminar skill', danger: true, onSelect: () => void remove() }],
    };
  } else if ((sel?.k === 'level' || sel?.k === 'block') && s.levels[sel.l]) {
    const l = sel.l;
    const lv = s.levels[l]!;
    const isLast = l === s.levels.length - 1;
    const wk = lv.workout;
    const levelLabel = levelTitle(l, lv.name);
    if (sel.k === 'block') {
      const v = variantWith(l, sel.b);
      const b = v?.blocks.find((x) => x.key === sel.b);
      if (wk && v && b) {
        const title = b.savedBlock?.name || b.name?.trim() || (b.section === 'warmup' ? 'Calentamiento' : b.section === 'cooldown' ? 'Estiramiento' : 'Bloque');
        card = {
          icon: ICONS.block,
          title,
          // Where we are: the level › the variant (when its rutina has any) › this block.
          crumbs: [{ label: levelLabel, onClick: () => select({ k: 'level', l }) }, ...(hasVariants(wk) ? [{ label: variantLabel(v), onClick: () => openVariant(l, v.key) }] : []), { label: title }],
          body: (
            <BlockEditor
              key={b.key}
              block={b}
              onChange={(p) => replaceBlock(l, b.key, (x) => ({ ...x, ...p }))}
              openGoal={sel.goal}
              catalog={catalog}
              exerciseMedia={exerciseMedia}
              goalsKind="level"
              isLastLevel={isLast}
              onRemove={() => void removeBlock(l, b.key)}
              onUnlink={b.savedBlockId ? () => unlink(l, b.key) : undefined}
              onPickSaved={!b.savedBlockId ? () => setPickingSaved({ l, blockKey: b.key }) : undefined}
              onCatalogChanged={() => void refetch()}
            />
          ),
          history: b.savedBlockId ? { kind: 'saved_block', ownerId: b.savedBlockId } : b.id ? { kind: 'block', ownerId: b.id } : null,
          menu: blockMenu(b, { unlink: () => unlink(l, b.key), pickSaved: () => setPickingSaved({ l, blockKey: b.key }), saveAs: () => setNaming({ l, bkey: b.key, name: b.name ?? '' }), remove: () => void removeBlock(l, b.key) }),
        };
      }
    }
    if (!card) {
      const blocks = blocksOfLevel(lv);
      const mains = blocks.filter((b) => b.section === 'main');
      // «Agregar o editar objetivo»: the work blocks, each with the goals it has; one opens on its «Objetivo» tab.
      const goalItems = (wk?.variants ?? []).flatMap((v) =>
        v.blocks
          .filter((b) => b.section === 'main')
          .map((b) => {
            const view = viewOfBlock(b, catalog);
            const empty = !b.text.trim();
            return {
              disabled: empty,
              onSelect: () => select({ k: 'block', l, b: b.key, goal: true }),
              label: (
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-ink">{hasVariants(wk!) ? `${variantLabel(v)} · ${view.title}` : view.title}</span>
                  <span className="truncate text-[12px] font-normal text-ink-3">{b.goals.length ? b.goals.map(goalText).join(', ') : empty ? 'Sin ejercicios todavía' : 'Sin objetivo'}</span>
                </span>
              ),
            };
          }),
      );
      const where = wk && usedElsewhere(wk);
      const vm = wk?.variants.find((v) => v.key === openAlt);
      const choice = (title: string, fn: () => void) => (
        <button type="button" onClick={fn} className="flex items-center rounded-[14px] border border-line bg-surface px-4 py-3.5 text-left hover:border-ink-3">
          <span className="text-[14px] font-semibold text-ink">{title}</span>
        </button>
      );
      const cardButton = 'h-9 self-start rounded-[10px] text-[13px]';
      card = {
        icon: ICONS.level,
        title: lv.name,
        crumbs: [{ label: levelLabel }],
        body: (
          <>
            <Panel>
              <Field label="Nombre del nivel" htmlFor={`l-${lv.key}`}>
                <input id={`l-${lv.key}`} value={lv.name} onChange={(e) => patchLevel(l, { name: e.target.value })} className={inputClass} />
              </Field>
              <Field label="Descripción">
                <RichTextField value={lv.description} onChange={(description) => patchLevel(l, { description })} placeholder="Qué se trabaja en este nivel…" />
              </Field>
            </Panel>
            {wk && <WorkoutMediaPanel w={wk} onChange={(p) => patchLevel(l, { workout: { ...wk, ...p } })} />}
            {!wk ? (
              // The same as an empty day of a program, without the rest day.
              <Panel title="Rutina">
                {choice('Usar una rutina existente', () => setPicking(l))}
                {choice('Crear una rutina nueva', () => newRutina(l))}
              </Panel>
            ) : (
              <Panel
                title={
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate">{wk.createdHere ? 'Rutina' : wk.name}</span>
                    {!hasVariants(wk) && blocks.length > 0 && (
                      <span className="shrink-0 text-[12px] font-normal text-ink-3">
                        {blocks.length === 1 ? '1 bloque' : `${blocks.length} bloques`} · {fmtMinutes(blocksDuration(blocks, catalog))}
                      </span>
                    )}
                  </span>
                }
              >
                {where && <p className="text-[12.5px] leading-relaxed text-ink-3">También se usa en {where}. Lo que cambies aquí cambia allá.</p>}
                {hasVariants(wk) ? (
                  <div className="flex flex-col gap-1.5">
                    {wk.variants.map((v) => (
                      <VariantRow key={v.key} label={variantLabel(v)} blocks={v.blocks} catalog={catalog} onOpen={() => setOpenAlt(v.key)} />
                    ))}
                  </div>
                ) : (
                  <>
                    {blocks.length > 0 && <BlockList blocks={blocks} catalog={catalog} onBlocks={(next) => patchBlocks(l, wk.variants[0]!.key, () => next)} onOpenBlock={(b) => select({ k: 'block', l, b: b.key })} />}
                    <DashedButton label="Agregar bloque" onClick={() => addBlock(l, wk.variants[0]!.key, 'main')} className={cardButton} />
                  </>
                )}
              </Panel>
            )}
            {wk && mains.length > 0 && (
              <Panel title={isLast ? 'Para completar el skill' : `Para pasar al nivel ${l + 2}`}>
                {mains.some((b) => b.goals.length) ? (
                  <ul className="flex flex-col gap-1 text-[13px] text-ink">
                    {wk.variants.flatMap((v) =>
                      v.blocks.flatMap((b) =>
                        b.goals.map((g, i) => (
                          <li key={`${b.key}-${i}`}>
                            <button type="button" onClick={() => select({ k: 'block', l, b: b.key, goal: true })} className="text-left hover:underline">
                              ✓ {goalText(g)}
                              {hasVariants(wk) && <span className="text-ink-3"> · {variantLabel(v)}</span>}
                            </button>
                          </li>
                        )),
                      ),
                    )}
                  </ul>
                ) : (
                  <p className="text-[12.5px] text-ink-3">Sin objetivo todavía: hace falta uno para publicar.</p>
                )}
                <ActionsMenu
                  label={mains.some((b) => b.goals.length) ? 'Agregar o editar objetivo' : 'Agregar objetivo'}
                  items={goalItems}
                  align="left"
                  className="h-9 rounded-[10px] border-[1.5px] border-dashed border-faint-2 bg-white/60 px-4.5 text-[13px] font-normal text-ink-2 hover:border-ink-3"
                  menuClassName="w-80"
                />
              </Panel>
            )}
          </>
        ),
        screen:
          wk && vm
            ? {
                crumbs: [{ label: levelLabel, onClick: () => setOpenAlt(null) }, { label: variantLabel(vm) }],
                onBack: () => setOpenAlt(null),
                body: (
                  <VariantScreenBody
                    v={vm}
                    extraMuscleIds={wk.extraMuscleIds}
                    catalog={catalog}
                    exerciseMuscles={exerciseMuscles}
                    onBlocks={(next) => patchBlocks(l, vm.key, () => next)}
                    onExtraChange={(extraMuscleIds) => patchLevel(l, { workout: { ...wk, extraMuscleIds } })}
                    onOpenBlock={(b) => select({ k: 'block', l, b: b.key })}
                  />
                ),
              }
            : null,
        history: wk?.id && !wk.createdHere ? { kind: 'workout', ownerId: wk.id } : null,
        menu: [
          { label: 'Subir', disabled: l === 0, onSelect: () => moveLevel(l, -1) },
          { label: 'Bajar', disabled: isLast, onSelect: () => moveLevel(l, 1) },
          { label: 'Copiar nivel a…', onSelect: () => setPlacing(l) },
          ...(wk ? [{ label: 'Usar otra rutina', onSelect: () => setPicking(l) }] : []),
          HISTORY_ITEM,
          // A copy for this level alone: from there on, changes stay here.
          ...(wk && !wk.createdHere ? [{ label: 'Desvincular', onSelect: () => placeRutina(l, copyWorkoutDraft(wk)) }] : []),
          { label: 'Eliminar nivel', danger: true, onSelect: () => void removeLevel(l) },
        ],
      };
    }
  }

  const shown = versionsOpen ? versionsCard({
          kind: 'skill',
          ownerId: skill.id,
          catalog,
          drafts: skill.drafts,
          current: skill.status !== 'published' ? null : draft ? { draftId: draft.id } : revision ? { revisionId: revision.id } : 'live',
          onShow: (which) => leave.go(versioning.href(which)),
          onCopy: (source) => void copyFrom(source),
          onDeleteDraft: (id) => void deleteDraft(id),
          onRestored: () => void reload(),
        }) : stats ? { icon: STATS_ICON, title: `Estadísticas · ${stats.title}`, help: stats.help, body: <StatsBody workoutId={stats.workoutId} /> } : card;
  // The name in the top bar carries the version on the canvas: the draft's name, or the live one's number.
  const versionSuffix = draft ? ` – ${draft.name}` : revision ? ` – v${revision.number}` : skill.currentRevision ? ` – v${skill.currentRevision.number}` : '';

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <TopBar
        crumbs={[{ label: 'Skills', href: '/skills' }, { label: `${s.name || 'Skill'}${versionSuffix}`, title: 'Ver las versiones', onClick: () => setVersionsOpen((v) => !v) }]}
        status={<VersionBadge status={skill.status} draft={draft} revision={revision} current={skill.currentRevision} />}
        actions={bar}
        right={<BuilderTools undo={undo} redo={redo} canUndo={canUndo && !working} canRedo={canRedo && !working} onVersions={() => setVersionsOpen(true)} onSettings={() => select({ k: 'skill' })} />}
      />
      {leave.dialog}
      <CanvasFrame
        zoom={zoom}
        setZoom={setZoom}
        cardOpen={!!shown}
        working={working}
        card={shown && <EditorCard card={shown} catalog={catalog} onClose={() => select(null)} onRestored={() => void reload()} />}
        banner={
          placing !== null && (
            <>
              <span className="min-w-0 truncate">
                Copiando <span className="font-semibold">{s.levels[placing]?.name ?? 'el nivel'}</span>: haz clic en el nivel tras el que va, o en Copiar aquí para ponerlo al final
              </span>
              <button type="button" onClick={() => setPlacing(null)} className="shrink-0 rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold hover:bg-white/25">
                Cancelar
              </button>
            </>
          )
        }
      >
        <HeadNode on={sel?.k === 'skill'} onClick={() => select({ k: 'skill' })} name={s.name} meta={`${s.difficulty ? `${es.difficulty[s.difficulty]} · ` : ''}${s.levels.length} ${s.levels.length === 1 ? 'nivel' : 'niveles'}`} cover={s.thumbnailAssetId} coverCrop={s.thumbnailCrop} />
        <Wire />
        {/* «Nuevo nivel» under the skill, like «Nuevo día» under a week: the new one goes at the end. */}
        <DashedButton
          label={placing !== null ? 'Copiar aquí' : 'Nuevo nivel'}
          title={placing !== null ? 'Poner la copia al final' : 'Agregar un nivel al final'}
          onClick={() => (placing !== null ? placeCopy(null) : addLevel(s.levels.length))}
        />
        {s.levels.length > 0 && <Wire />}
        {/* The skill's wire splits into one branch per level. */}
        <div className="flex items-start gap-6">
          {s.levels.map((lv, l) => {
            const wk = lv.workout;
            /** A variant's blocks chained under it (`wired`: a wire before the first slot; a variant branch draws its own). */
            const chain = (v: VariantDraft, wired: boolean) => (
              <BlockChain
                blocks={v.blocks}
                catalog={catalog}
                wired={wired}
                isOn={(b) => sel?.k === 'block' && sel.l === l && sel.b === b.key}
                onOpen={(b) => select({ k: 'block', l, b: b.key })}
                tools={(b) => [
                  ...(b.section === 'main' ? [{ label: 'Duplicar bloque', path: TOOL_PATHS.copy, onClick: () => duplicateBlock(l, v.key, b.key) }] : []),
                  { label: 'Eliminar bloque', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeBlock(l, b.key) },
                ]}
                onAdd={(section) => addBlock(l, v.key, section)}
                onInsertAfter={(key) => addBlockAfter(l, v.key, key)}
                onMove={(key, dir) => patchBlocks(l, v.key, (blocks) => moveBlock(blocks, key, dir))}
              />
            );
            return (
              <DayBranch key={lv.key} fan={fanPos(l, s.levels.length)} pill={<Pill>Nivel {l + 1}</Pill>}>
                <DayNode
                  on={sel?.k === 'level' && sel.l === l && !openAlt}
                  onClick={() => (placing !== null ? placeCopy(l) : select({ k: 'level', l }))}
                  target={placing !== null}
                  // Without a rutina yet it reads like an empty day: a click offers one.
                  kind={wk ? 'rutina' : 'empty'}
                  name={lv.name}
                  meta={wk && !wk.createdHere ? wk.name : ''}
                  cover={wk?.thumbnailAssetId ?? null}
                  coverCrop={wk?.thumbnailCrop ?? null}
                  shared={!!wk && !!usedElsewhere(wk)}
                  // What the level's «···» offers, on the canvas too: the levels run left to right here, so Subir / Bajar are arrows along the row.
                  tools={[
                    ...(l > 0 ? [{ label: 'Mover a la izquierda', path: TOOL_PATHS.left, onClick: () => moveLevel(l, -1) }] : []),
                    ...(l < s.levels.length - 1 ? [{ label: 'Mover a la derecha', path: TOOL_PATHS.right, onClick: () => moveLevel(l, 1) }] : []),
                    ...(wk?.id ? [{ label: 'Estadísticas', path: TOOL_PATHS.stats, onClick: () => setStats({ workoutId: wk.id!, title: lv.name }) }] : []),
                    { label: 'Copiar nivel a…', path: TOOL_PATHS.copy, onClick: () => setPlacing(l) },
                    { label: 'Eliminar nivel', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeLevel(l) },
                  ]}
                />
                {wk && hasVariants(wk) ? (
                  <>
                    <Wire />
                    <div className="flex items-start gap-6">
                      {wk.variants.map((v, i) => (
                        <DayBranch
                          key={v.key}
                          fan={fanPos(i, wk.variants.length)}
                          join
                          pill={<VariantPill names={variantNames(v)} fallback="Sin etiqueta" on={(sel?.k === 'level' && sel.l === l && openAlt === v.key) || (sel?.k === 'block' && sel.l === l && v.blocks.some((b) => b.key === sel.b))} onClick={() => openVariant(l, v.key)} />}
                        >
                          {chain(v, false)}
                        </DayBranch>
                      ))}
                    </div>
                  </>
                ) : (
                  wk && chain(wk.variants[0]!, true)
                )}
              </DayBranch>
            );
          })}
        </div>
      </CanvasFrame>
      <RutinaPicker
        open={picking !== null}
        onClose={() => setPicking(null)}
        onPick={(w) => picking !== null && void useExisting(picking, w)}
        current={picking !== null ? (s.levels[picking]?.workout?.id ?? null) : null}
        excludeIds={s.levels.flatMap((lv, i) => (i !== picking && lv.workout?.id ? [lv.workout.id] : []))}
        title="Rutina del nivel"
        currentLabel="este nivel"
      />
      <SavedBlockPicker open={pickingSaved !== null} onClose={() => setPickingSaved(null)} onPick={(sb) => pickingSaved && linkSaved(pickingSaved.l, pickingSaved.blockKey, sb)} />
      {naming && (
        <SaveBlockDialog
          initial={naming.name}
          onClose={() => setNaming(null)}
          onSave={(name) => {
            void saveAs(naming.l, naming.bkey, name);
            setNaming(null);
          }}
        />
      )}
      {moveAsk && (
        <MoveDialog
          total={skill.memberCount}
          kind="skill"
          version={draft?.name}
          onClose={() => setMoveAsk(false)}
          onPublish={(moveMembers) => {
            setMoveAsk(false);
            save.mutate({ moveMembers });
          }}
        />
      )}
      {conflict && (
        <RutinaConflictsDialog
          conflicts={conflict.conflicts}
          confirmLabel={s.status === 'published' || conflict.sent.status ? 'Publicar' : 'Guardar'}
          onClose={() => setConflict(null)}
          onConfirm={(choices) => {
            setConflict(null);
            save.mutate({ ...conflict.sent, choices: { ...conflict.sent.choices, ...choices } });
          }}
        />
      )}
      <span className="hidden">
        <PlusDot label="" onClick={() => undefined} />
      </span>
    </div>
  );
}

/** «Nuevo skill»: a draft is created on the server and the builder opens on it. */
/** The name offered to a new skill, so two of them tell apart: «Skill 20/12/2026 19:05». */
const defaultSkillName = () => stampedName('Skill');

export function NewSkill() {
  const router = useRouter();
  const [name, setName] = useState(defaultSkillName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) return setError('Escribe un nombre para el skill.');
    setBusy(true);
    setError(null);
    api.skills
      .create({ name: trimmed, status: 'draft', levels: [] })
      .then((sk) => router.replace(`/skills/${sk.id}?nuevo`))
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
              <h1 className="text-[18px] font-bold tracking-tight text-ink">{es.skills.new}</h1>
              <p className="text-[13px] text-ink-3">Puedes cambiar el nombre cuando quieras desde los ajustes del skill.</p>
            </div>
            <div>
              <Label htmlFor="skill-name">Nombre</Label>
              <Input
                id="skill-name"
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
              <Button type="button" variant="outline" onClick={() => router.push('/skills')} disabled={busy}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy} className="bg-ink hover:bg-ink-2 disabled:opacity-40">
                {busy ? 'Creando…' : 'Crear skill'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
