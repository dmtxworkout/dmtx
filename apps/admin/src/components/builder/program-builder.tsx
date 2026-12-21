'use client';

// The program builder: a flow on a dotted canvas — the program at the top, each
// week with its days as branches, each day's rutina (or the one of its
// alternatives shown: a day may hold one rutina per place it is done, Gym,
// Casa…) with its blocks chained under it — and a floating card where whatever
// is clicked is edited. The settings are live; a new version is made only when
// the structure (days, their rutinas) changes. Saving follows
// use-versioning: the published version is never saved onto — «Guardar como
// versión N» starts a draft, «Guardar» writes it, «Publicar» makes it live (and
// offers to pass the members on older versions to the new one).
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Catalog } from '@dmtx/core';
import { PROGRAM_WEEK_MAX_DAYS } from '@dmtx/schemas';
import type { ContentStatus, Difficulty, Draft, MovePreview, Program, ProgramDraft, ProgramRevisionSnapshot, RevisionDetail, SavedBlockListItem, WorkoutListItem } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { cn, stampedName } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Dropdown } from '@/components/ui/dropdown';
import { Switch } from '@/components/ui/switch';
import { MediaField } from '@/components/media-field';
import { RichTextField } from '@/components/rich-text';
import { RutinaPicker } from '@/components/rutina-picker';
import { useVariants } from '@/components/ui/variant-picker';
import { toast } from '@/components/ui/toast';
import { confirm } from '@/components/ui/confirm';
import { useCatalog } from './catalog';
import { BlockEditor, SaveBlockDialog, blockMenu } from './block-editor';
import { previewLines } from '@/components/rutina-preview';
import { blockFromApi, copyWorkoutDraft, fmtMinutes, linkedBlockDraft, newBlockDraft, newKey, newWorkoutDraft, hydrateLinkedBlocks, isOrphanLinked, programFromApi, programFromRevision, programInput, programStructureJson, sharedWhere, viewOfBlock, workoutDuration, workoutFromApi, type BlockDraft, type DayDraft, type ProgramState, type WorkoutDraft, copyBlockDraft } from './model';
import { AddBlockMenu, BlockNode, DayBranch, DayNode, HeadNode, NewVariantMenu, Pill, SECTION_TONE, TOOL_PATHS, WeekNode, fanPos } from './nodes';
import { useUndoable } from './use-undoable';
import { useLeaveGuard, useVersioning, versionActions } from './use-versioning';
import { BuilderTools, EditorCard, versionsCard, type CardSpec, HISTORY_ITEM } from './builder-tools';
import type { VersionSource } from './revision-history';
import { STATS_ICON, StatsBody, type StatsTarget } from './stats-dialog';
import { SavedBlockPicker } from './saved-block-picker';
import { CanvasFrame, DashedButton, Field, ICONS, Panel, Row, TopBar, Wire, inputClass } from './ui';
import { WorkoutAppPanel, WorkoutDetailsPanel, WorkoutMediaPanel, WorkoutMusclesPanel, difficultyOptions, statusOptions } from './workout-panels';

type Sel = { k: 'program' } | { k: 'week'; w: number } | { k: 'day'; w: number; d: number } | { k: 'block'; w: number; d: number; b: string };

const dayLabel = (w: number, d: number) => `Semana ${w + 1} · Día ${d + 1}`;

/** Blocks in the order the day plays them: warm-up, main blocks, stretch. */
const orderBlocks = (blocks: BlockDraft[]) => [...blocks.filter((b) => b.section === 'warmup'), ...blocks.filter((b) => b.section === 'main'), ...blocks.filter((b) => b.section === 'cooldown')];

/** Where a new block of a section goes: a warm-up first, a stretch last, a main block before the stretch. */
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

export function ProgramBuilder({ program, draft, revision = null, openSettings = false }: { program: Program; /** Open on the program's settings (a program just created: `?nuevo`). */ openSettings?: boolean; /** The version in progress on the canvas (`?v=` in the URL), or the live one. */ draft: Draft | null; /** A published version on the canvas (`?r=`): read like the live one, saved only as a new version. */ revision?: RevisionDetail | null }) {
  const draftPayload = (draft?.payload as ProgramDraft | undefined) ?? null;
  const revisionSnapshot = (revision?.snapshot as ProgramRevisionSnapshot | undefined) ?? null;
  /** What the canvas shows at open: the draft, the published version asked for, or the live one. */
  const initialState = () => (draftPayload ? programFromApi(program, draftPayload) : revisionSnapshot ? programFromRevision(program, revisionSnapshot) : programFromApi(program, null));
  const router = useRouter();
  const qc = useQueryClient();
  const { catalog, exerciseMuscles, exerciseMedia, ready, refetch } = useCatalog();
  const { state, setState, reset, undo, redo, canUndo, canRedo } = useUndoable<ProgramState>(initialState);
  const [versionsOpen, setVersionsOpen] = useState(false);
  // «Estadísticas» of a day's rutina: shown in the card in the editor's place until a node is clicked.
  const [stats, setStats] = useState<StatsTarget | null>(null);
  const select = (s: Sel | null) => {
    setVersionsOpen(false);
    setStats(null);
    setOpenAlt(null);
    setSel(s);
  };
  // Nothing selected on open: the flow shows whole; the card opens on a click. A program just created opens on its settings.
  const [sel, setSel] = useState<Sel | null>(openSettings ? { k: 'program' } : null);
  const weeks = state.weeks;
  const variantList = useVariants();
  /** The variants of a rutina as a short label («Gym · Casa»), to tell a day's alternatives apart. */
  const variantNamesOf = (wk: WorkoutDraft | null) => (wk?.variantIds ?? []).map((id) => variantList.find((v) => v.id === id)?.name).filter((n): n is string => !!n);
  const variantsLabel = (wk: WorkoutDraft | null, fallback: string) => variantNamesOf(wk).join(' · ') || fallback;
  // Which of a day's alternatives is on the canvas (by the day's key; the first by default).
  const [shownAlt, setShownAlt] = useState<Record<string, number>>({});
  const [zoom, setZoom] = useState(0.7);
  // The rutina picker: for a day, replacing the alternative shown or adding one.
  const [picking, setPicking] = useState<null | { w: number; d: number; mode: 'replace' | 'add'; variantId?: string }>(null);
  // «Usar un bloque guardado» on an empty block: that block becomes a link to the one picked.
  const [pickingSaved, setPickingSaved] = useState<null | { w: number; d: number; blockKey: string }>(null);
  // «Guardar como bloque guardado» on a block: its rutina and key, and the name proposed.
  const [naming, setNaming] = useState<{ wkey: string; bkey: string; name: string } | null>(null);
  // The day whose shown variant is open on the card's second screen (its length, muscles and blocks).
  const [openAlt, setOpenAlt] = useState<string | null>(null);
  // «Duplicar variante…» on that screen: the day whose shown variant is being copied for another variant.
  const [duplicating, setDuplicating] = useState<{ w: number; d: number } | null>(null);
  const [moveAsk, setMoveAsk] = useState<null | { preview: MovePreview; onlyOnce: boolean }>(null);

  // What is live and what the open draft holds, to know when there is something to save; see use-versioning.
  const publishedJson = useMemo(() => (ready ? JSON.stringify(programInput(revisionSnapshot ? programFromRevision(program, revisionSnapshot) : programFromApi(program, null), catalog)) : null), [program, revisionSnapshot, catalog, ready]);
  const draftJson = useMemo(() => (ready && draftPayload ? JSON.stringify(programInput(programFromApi(program, draftPayload), catalog)) : null), [program, draftPayload, catalog, ready]);
  const payload = useMemo(() => (ready ? programInput(state, catalog) : null), [state, catalog, ready]);
  const payloadJson = payload ? JSON.stringify(payload) : null;
  // On a published program, a change to the settings alone (no day or rutina touched) is saved live: the API makes no version for it.
  const settingsOnly = useMemo(() => !!payload && !!publishedJson && !draft && !revision && programStructureJson(payload) === programStructureJson(JSON.parse(publishedJson) as ProgramDraft), [payload, publishedJson, draft, revision]);
  const versioning = useVersioning({ kind: 'program', ownerId: program.id, status: program.status, draft: draft ? { id: draft.id, name: draft.name, createdAt: draft.createdAt, updatedAt: draft.updatedAt, updatedBy: draft.updatedBy } : null, payload, payloadJson, publishedJson, draftJson });

  // A linked block the draft could not fill in (see hydrateLinkedBlocks): fetched once the page is up.
  useEffect(() => {
    if (!ready) return;
    const all = Object.values(state.workouts).flatMap((w) => w.blocks);
    if (!all.some(isOrphanLinked)) return;
    void hydrateLinkedBlocks(all).then((fixed) => {
      if (!fixed.size) return;
      setState((s) => ({ ...s, workouts: Object.fromEntries(Object.entries(s.workouts).map(([k, w]) => [k, { ...w, blocks: w.blocks.map((b) => fixed.get(b.key) ?? b) }])) }));
    });
    // Whenever the state is rebuilt (open, reload, a version switch); it fetches only while an orphan is left.
  }, [ready, state]);

  const reload = useCallback(async () => {
    const fresh = await api.programs.get(program.id);
    qc.setQueryData(['program', program.id], fresh);
    reset(programFromApi(fresh, null));
    versioning.reset();
    // Published from a version in progress: it is spent, the live one is what shows now.
    if (draft || revision) router.replace(versioning.href(null));
  }, [program.id, qc, reset, versioning, draft, revision, router]);

  // --- Publish: apply everything (the saved-block edits first), then pass members along when asked.
  const publish = useMutation({
    mutationFn: async ({ moveMembers, status }: { moveMembers: boolean; status?: 'published' }) => {
      if (!payload) return;
      await applySavedEdits(state, catalog);
      await api.programs.update(program.id, { ...payload, ...(status ? { status } : {}), moveMembers, draftId: draft?.id });
    },
    onSuccess: async () => {
      toast(state.status === 'published' ? 'Programa publicado' : 'Programa guardado');
      await reload();
      qc.invalidateQueries({ queryKey: ['programs'] });
      qc.invalidateQueries({ queryKey: ['revisions'] });
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });
  const askAndPublish = async () => {
    if (state.status === 'published' && program.onOlderRevision > 0) {
      // Everyone on an older version: what moving them would do, summed over the versions.
      const list = await api.revisions.list('program', program.id);
      const older = list.revisions.filter((r) => !r.live && !r.deletedAt && r.members > 0);
      const sum: MovePreview = { total: 0, same: 0, advance: 0, finish: 0 };
      for (const r of older) {
        const p = await api.revisions.movePreview('program', program.id, r.id);
        sum.total += p.total;
        sum.same += p.same;
        sum.advance += p.advance;
        sum.finish += p.finish;
      }
      if (sum.total > 0) {
        setMoveAsk({ preview: sum, onlyOnce: false });
        return;
      }
    }
    publish.mutate({ moveMembers: false });
  };
  /** A version in progress goes to the bin (the open one, or another from the panel). */
  const deleteDraft = async (draftId: string) => {
    const name = program.drafts.find((d) => d.id === draftId)?.name ?? 'esta versión';
    if (!(await confirm({ title: `Eliminar ${name}`, message: 'Se pierde esa versión entera. La publicada no cambia.', confirmLabel: 'Eliminar versión' }))) return;
    await versioning.remove(draftId);
  };
  // «Publicar» on a never-published program: written as published, whatever the card's dropdown says.
  const publishNow = () => (versioning.mode === 'unpublished' && state.status !== 'published' ? publish.mutate({ moveMembers: false, status: 'published' }) : void askAndPublish());
  const bar = versionActions({ mode: versioning.mode, unsaved: versioning.unsaved, settingsOnly, busy: publish.isPending, saving: versioning.saving, draft: draft ? { id: draft.id, name: draft.name, createdAt: draft.createdAt, updatedAt: draft.updatedAt, updatedBy: draft.updatedBy } : null, save: versioning.save, onSaveLive: () => publish.mutate({ moveMembers: false }), onPublish: publishNow, onDeleteDraft: () => draft && void deleteDraft(draft.id) });
  const leave = useLeaveGuard({ unsaved: versioning.unsaved, save: () => (versioning.mode === 'unpublished' || settingsOnly ? publish.mutateAsync({ moveMembers: false }) : versioning.save(false)) });
  /** «Copiar»: a new version in progress from a draft, the live program or a published version, then opened. */
  const copyFrom = async (source: VersionSource) => {
    if (source === 'live') return versioning.createFrom(programInput(programFromApi(program, null), catalog));
    if ('draftId' in source) return versioning.createFrom((await api.drafts.get('program', program.id, source.draftId)).payload);
    const rev = await api.revisions.get('program', program.id, source.revisionId);
    return versioning.createFrom(programInput(programFromRevision(program, rev.snapshot as ProgramRevisionSnapshot), catalog));
  };
  // ⌘S: save the draft (or the unpublished program).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (!versioning.unsaved) return;
      if (versioning.mode === 'unpublished' || settingsOnly) publish.mutate({ moveMembers: false });
      else void versioning.save(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // --- State helpers.
  const patch = (p: Partial<ProgramState>) => setState((s) => ({ ...s, ...p }));
  const setWeeks = (fn: (weeks: DayDraft[][]) => DayDraft[][]) => setState((s) => ({ ...s, weeks: fn(s.weeks) }));
  const patchWorkout = (key: string, p: Partial<WorkoutDraft>) => setState((s) => ({ ...s, workouts: { ...s.workouts, [key]: { ...s.workouts[key]!, ...p } } }));
  const patchBlock = (wkey: string, bkey: string, p: Partial<BlockDraft>) =>
    setState((s) => {
      const w = s.workouts[wkey]!;
      const target = w.blocks.find((b) => b.key === bkey);
      const workouts = { ...s.workouts, [wkey]: { ...w, blocks: w.blocks.map((b) => (b.key === bkey ? { ...b, ...p } : b)) } };
      // An edit on a saved block («Editar en todas») shows in every block linking it.
      if (target?.savedBlockId && (p.text !== undefined || p.goals !== undefined || p.videoAssetId !== undefined)) {
        for (const k of Object.keys(workouts)) {
          workouts[k] = { ...workouts[k]!, blocks: workouts[k]!.blocks.map((b) => (b.savedBlockId === target.savedBlockId && b.key !== bkey ? { ...b, text: p.text ?? b.text, goals: p.goals ?? b.goals, videoAssetId: p.videoAssetId !== undefined ? p.videoAssetId : b.videoAssetId, editingSaved: true } : b)) };
        }
      }
      return { ...s, workouts };
    });
  const patchDay = (w: number, d: number, p: Partial<DayDraft>) => setWeeks((weeks) => weeks.map((week, wi) => (wi === w ? week.map((day, di) => (di === d ? { ...day, ...p } : day)) : week)));
  const dayOf = (w: number, d: number) => weeks[w]?.[d] ?? null;
  /** Which alternative of a day is shown (an index into its rutinas). */
  const altOf = (day: DayDraft) => Math.min(shownAlt[day.key] ?? 0, Math.max(0, day.workoutKeys.length - 1));
  /** The day's rutina on the canvas: the alternative shown. */
  const workoutOf = (day: DayDraft | null) => (day?.workoutKeys.length ? (state.workouts[day.workoutKeys[altOf(day)]!] ?? null) : null);
  const workoutsOf = (day: DayDraft) => day.workoutKeys.map((k) => state.workouts[k]).filter((w): w is WorkoutDraft => !!w);

  // A new week starts empty: the admin adds its days. An empty week lives only in the editor (weeks are
  // the days' numbering), so one left empty is gone after a reload.
  const addWeekAt = (at: number) => {
    setWeeks((weeks) => {
      const next = [...weeks];
      next.splice(at, 0, []);
      return next;
    });
    select({ k: 'week', w: at });
  };
  const addDay = (w: number) => {
    const n = weeks[w]?.length ?? 0;
    if (n >= PROGRAM_WEEK_MAX_DAYS) return;
    setWeeks((weeks) => weeks.map((week, wi) => (wi === w ? [...week, { key: newKey('day'), isRestDay: false, workoutKeys: [] }] : week)));
    select({ k: 'day', w, d: n });
  };
  const removeDay = async (w: number, d: number) => {
    const day = dayOf(w, d);
    // Every delete asks (there is «Deshacer» too, but a click on the bin should never surprise).
    if (!(await confirm({ title: `Eliminar el día ${d + 1} de la semana ${w + 1}`, message: day?.workoutKeys.length ? 'El día desaparece del programa. Sus rutinas siguen existiendo en Rutinas si están en el catálogo; las que solo eran de aquí se retiran al publicar.' : 'El día desaparece del programa.', confirmLabel: 'Eliminar día' }))) return;
    setWeeks((weeks) => weeks.map((week, wi) => (wi === w ? week.filter((_, di) => di !== d) : week)));
    // The card closes only if it showed that day (or a later one of the week, whose index just moved).
    if (sel && 'd' in sel && sel.w === w && sel.d >= d) select(null);
  };
  /** A copy of the day right after it, linking the same rutina (shared, like a repeated day). */
  // «Copiar día»: a mode (like YouSendIt's move). The copy goes where the next click lands: after a
  // day, or at the end of a week. Escape or «Cancelar» leaves the mode.
  const [placing, setPlacing] = useState<{ w: number; d: number } | null>(null);
  useEffect(() => {
    if (!placing) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPlacing(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [placing]);
  const placeCopy = (w: number, after: number | null) => {
    if (!placing) return;
    const src = weeks[placing.w]?.[placing.d];
    if (!src) return setPlacing(null);
    if ((weeks[w]?.length ?? 0) >= PROGRAM_WEEK_MAX_DAYS) return toast(`La semana ${w + 1} ya tiene ${PROGRAM_WEEK_MAX_DAYS} días`, 'error');
    const at = after === null ? weeks[w]!.length : after + 1;
    setWeeks((weeks) => {
      const week = [...weeks[w]!];
      week.splice(at, 0, { key: newKey('day'), isRestDay: src.isRestDay, workoutKeys: [...src.workoutKeys] });
      return weeks.map((wk, wi) => (wi === w ? week : wk));
    });
    setPlacing(null);
  };
  const duplicateBlock = (wkey: string, bkey: string) => {
    const blocks = state.workouts[wkey]!.blocks;
    const at = blocks.findIndex((b) => b.key === bkey);
    if (at < 0) return;
    const copy = copyBlockDraft(blocks[at]!);
    patchWorkout(wkey, { blocks: [...blocks.slice(0, at + 1), copy, ...blocks.slice(at + 1)] });
  };
  const removeWeek = async (w: number) => {
    const week = weeks[w]!;
    if (!(await confirm({ title: `Eliminar la semana ${w + 1}`, message: week.some((d) => d.workoutKeys.length) ? `Sus ${week.length} días y sus rutinas desaparecen del programa.` : 'La semana desaparece del programa.', confirmLabel: 'Eliminar semana' }))) return;
    setWeeks((weeks) => weeks.filter((_, wi) => wi !== w));
    if (sel && 'w' in sel && sel.w >= w) select(null);
  };
  const duplicateWeek = (w: number) => {
    setWeeks((weeks) => {
      const next = [...weeks];
      next.splice(w + 1, 0, weeks[w]!.map((d) => ({ key: newKey('day'), isRestDay: d.isRestDay, workoutKeys: [...d.workoutKeys] })));
      return next;
    });
  };
  const moveDay = (w: number, from: number, to: number) => {
    if (from === to) return;
    setWeeks((weeks) =>
      weeks.map((week, wi) => {
        if (wi !== w) return week;
        const next = [...week];
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved!);
        return next;
      }),
    );
  };
  /**
   * A day gets a rutina (new in the state, or fetched): in place of the alternative
   * shown (`replace`), or as one more alternative (`add`), then shown.
   */
  const placeWorkout = (w: number, d: number, draft: WorkoutDraft, mode: 'replace' | 'add' = 'replace') => {
    const day = dayOf(w, d);
    if (!day) return;
    const at = mode === 'add' || !day.workoutKeys.length ? day.workoutKeys.length : altOf(day);
    const keys = mode === 'add' || !day.workoutKeys.length ? [...day.workoutKeys.filter((k) => k !== draft.key), draft.key] : day.workoutKeys.map((k, i) => (i === at ? draft.key : k));
    setState((s) => ({
      ...s,
      workouts: { ...s.workouts, [draft.key]: draft },
      weeks: s.weeks.map((week, wi) => (wi === w ? week.map((x, di) => (di === d ? { ...x, isRestDay: false, workoutKeys: [...new Set(keys)] } : x)) : week)),
    }));
    setShownAlt((m) => ({ ...m, [day.key]: Math.min(at, [...new Set(keys)].length - 1) }));
  };
  /** A rutina with a variant added to the ones it carries (an alternative is placed for a variant). */
  const withVariant = (draft: WorkoutDraft, variantId?: string): WorkoutDraft => (variantId && !draft.variantIds.includes(variantId) ? { ...draft, variantIds: [...draft.variantIds, variantId] } : draft);
  const newRutinaForDay = (w: number, d: number, mode: 'replace' | 'add' = 'replace', variantId?: string) => placeWorkout(w, d, withVariant(newWorkoutDraft(stampedName('Rutina'), state.difficulty, state.status), variantId), mode);
  const useExisting = async (w: number, d: number, picked: WorkoutListItem, mode: 'replace' | 'add' = 'replace', variantId?: string) => {
    const full = await api.workouts.get(picked.id);
    placeWorkout(w, d, withVariant(workoutFromApi(full), variantId), mode);
  };
  /** «Desvincular y editar independientemente»: a copy of the day's rutina for this day alone (same saved blocks, copies of its own blocks). */
  const editOnlyHere = (w: number, d: number, src: WorkoutDraft) => placeWorkout(w, d, copyWorkoutDraft(src));
  /**
   * «+ Nueva variante» on the canvas. A rutina with no variant yet simply takes it
   * (blocks hang from a variant: that opens its branch). Otherwise a version for
   * that variant is added at once — a copy of the day's rutina (edit it, or «Usar
   * otra rutina» from its card).
   */
  /** Another version of the day for `variantId`: a copy of `from` (the day's first rutina unless told otherwise); a lone rutina without variants is just given it. */
  const addVersion = (w: number, d: number, variantId: string, from?: WorkoutDraft) => {
    const day = dayOf(w, d);
    const alts = workoutsOf(day ?? { key: '', isRestDay: false, workoutKeys: [] });
    const src = from ?? alts[0];
    if (!src || !day) return;
    if (alts.length === 1 && !src.variantIds.length) patchWorkout(src.key, { variantIds: [variantId] });
    else {
      placeWorkout(w, d, { ...copyWorkoutDraft(src), variantIds: [variantId] }, 'add');
      setShownAlt((m) => ({ ...m, [day.key]: alts.length }));
    }
    if (sel?.k !== 'day' || sel.w !== w || sel.d !== d) select({ k: 'day', w, d });
  };
  const addVersionForNew = async (w: number, d: number, name: string, from?: WorkoutDraft) => {
    try {
      const created = await api.taxonomy.createVariant({ name });
      qc.invalidateQueries({ queryKey: ['taxonomy'] });
      addVersion(w, d, created.id, from);
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };
  /** «Archivar variante» (a row's link or the variant screen's menu): the version leaves the day after a confirm; nothing is destroyed (a rutina written only here is retired at publish). */
  const archiveVariant = async (w: number, d: number, which?: number) => {
    const day = dayOf(w, d);
    const at = which ?? altOf(day ?? { key: '', isRestDay: false, workoutKeys: [] });
    const wk = day ? workoutsOf(day)[at] : undefined;
    if (!day || !wk || day.workoutKeys.length < 2) return;
    const ok = await confirm({
      title: `Archivar la variante ${variantsLabel(wk, 'sin nombre')}`,
      message: 'La versión deja de estar en este día. Nada se borra: la rutina sigue existiendo si está en otro sitio y, si solo era de aquí, se retira al publicar; las sesiones ya hechas conservan su versión.',
      confirmLabel: 'Archivar variante',
    });
    if (!ok) return;
    removeAlternative(w, d, at);
    setOpenAlt(null);
  };
  /** Take the alternative shown off the day (the rutina stays if it is elsewhere; written only here, it is retired at publish). */
  const removeAlternative = (w: number, d: number, which?: number) => {
    const day = dayOf(w, d);
    if (!day || day.workoutKeys.length < 2) return;
    const at = which ?? altOf(day);
    setWeeks((weeks) => weeks.map((week, wi) => (wi === w ? week.map((x, di) => (di === d ? { ...x, workoutKeys: x.workoutKeys.filter((_, i) => i !== at) } : x)) : week)));
    setShownAlt((m) => ({ ...m, [day.key]: Math.max(0, at - 1) }));
  };
  const showAlternative = (day: DayDraft, i: number) => {
    setShownAlt((m) => ({ ...m, [day.key]: i }));
    if (sel?.k === 'block') select({ k: 'day', w: sel.w, d: sel.d });
  };
  const addBlock = (wkey: string, section: BlockDraft['section'], w: number, d: number) => {
    const b = newBlockDraft(section);
    patchWorkout(wkey, { blocks: insertBlock(state.workouts[wkey]!.blocks, b) });
    select({ k: 'block', w, d, b: b.key });
  };
  /** «+» between two blocks: a new main block there. */
  const addBlockAfter = (wkey: string, afterKey: string, w: number, d: number) => {
    const b = newBlockDraft('main');
    patchWorkout(wkey, { blocks: insertBlockAfter(state.workouts[wkey]!.blocks, afterKey, b) });
    select({ k: 'block', w, d, b: b.key });
  };
  const linkSavedBlock = (wkey: string, bkey: string, s: SavedBlockListItem) => {
    const b = linkedBlockDraft({ ...s, usedIn: s.usedIn.workouts.length + 1 });
    patchWorkout(wkey, { blocks: state.workouts[wkey]!.blocks.map((x) => (x.key === bkey ? { ...b, key: bkey, section: x.section } : x)) });
  };
  const removeBlock = async (wkey: string, bkey: string) => {
    const b = state.workouts[wkey]!.blocks.find((x) => x.key === bkey);
    if (!(await confirm({ title: 'Eliminar este bloque', message: b?.savedBlockId ? 'El bloque guardado deja de estar en esta rutina; sigue existiendo en Bloques guardados.' : 'El bloque desaparece de la rutina. Las sesiones ya hechas conservan su versión.', confirmLabel: 'Eliminar' }))) return;
    patchWorkout(wkey, { blocks: state.workouts[wkey]!.blocks.filter((x) => x.key !== bkey) });
    if (sel?.k === 'block' && sel.b === bkey) select(null);
  };
  // «Desvincular»: a copy of the saved block's content, made here. It reaches the server with the draft / on publish, never before.
  const unlinkBlock = (wkey: string, bkey: string) => {
    const w = state.workouts[wkey]!;
    patchWorkout(wkey, { blocks: w.blocks.map((x) => (x.key === bkey ? { ...x, savedBlockId: null, savedBlock: null, editingSaved: false, currentRevision: null, name: x.name ?? x.savedBlock?.name ?? null } : x)) });
  };
  const saveAsBlock = async (wkey: string, bkey: string, name: string) => {
    const w = state.workouts[wkey]!;
    const b = w.blocks.find((x) => x.key === bkey)!;
    try {
      if (w.id && b.id) {
        const fresh = await api.workouts.saveBlock(w.id, b.id, name);
        const fb = fresh.blocks.find((x) => x.id === b.id);
        if (fb) patchWorkout(wkey, { blocks: w.blocks.map((x) => (x.key === bkey ? { ...blockFromApi(fb), key: bkey } : x)) });
      } else {
        const { blockInput } = await import('./model');
        const input = blockInput(b, catalog);
        const saved = await api.savedBlocks.create({ name, sourceText: input.sourceText, format: input.format, groups: input.groups, videoAssetId: input.videoAssetId, goals: input.goals });
        patchWorkout(wkey, { blocks: w.blocks.map((x) => (x.key === bkey ? { ...x, savedBlockId: saved.id, savedBlock: { id: saved.id, name: saved.name, usedIn: 1 }, currentRevision: saved.currentRevision } : x)) });
      }
      qc.invalidateQueries({ queryKey: ['saved-blocks'] });
      toast(`Bloque guardado «${name}» creado`);
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };
  // --- Facts for the nodes.
  const weekFacts = (w: number) => {
    const week = weeks[w]!;
    const rut = week.filter((d) => !d.isRestDay && d.workoutKeys.length).length;
    const rest = week.filter((d) => d.isRestDay).length;
    // A day with alternatives counts by the one shown.
    const total = week.reduce((s, d) => {
      const wk = d.isRestDay ? null : workoutOf(d);
      return s + (wk ? workoutDuration(wk, catalog) : 0);
    }, 0);
    return { rut, rest, total };
  };
  const dayCount = weeks.reduce((s, w) => s + w.length, 0);

  if (!ready) return <div className="flex flex-1 items-center justify-center text-[13px] text-muted">Cargando…</div>;

  // --- The card.
  let card: CardSpec | null = null;
  if (sel?.k === 'program') {
    card = {
      icon: ICONS.program,
      title: state.name || 'Programa',
      help: 'Ajustes del programa',
      body: (
        <>
          <Panel title="Detalles">
            <Field label="Nombre" htmlFor="p-name">
              <input id="p-name" value={state.name} onChange={(e) => patch({ name: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Descripción">
              <RichTextField value={state.description} onChange={(description) => patch({ description })} placeholder="Para quién es y qué consigue…" />
            </Field>
          </Panel>
          <Panel title="Multimedia">
            <MediaField kind="video" variant="bar" label="Tráiler" value={state.trailerAssetId} onChange={(trailerAssetId) => patch({ trailerAssetId })} help={es.fields.trailerHint} />
            <MediaField kind="image" variant="bar" label="Horizontal" aspect="16:9" value={state.thumbnailAssetId} onChange={(id) => patch({ thumbnailAssetId: id, thumbnailCrop: id ? state.thumbnailCrop : null })} crop={state.thumbnailCrop} onCropChange={(thumbnailCrop) => patch({ thumbnailCrop })} help={es.fields.thumbnailWide} />
            <MediaField kind="image" variant="bar" label="Vertical" aspect="9:16" value={state.posterAssetId} onChange={(id) => patch({ posterAssetId: id, posterCrop: id ? state.posterCrop : null })} crop={state.posterCrop} onCropChange={(posterCrop) => patch({ posterCrop })} help={es.fields.thumbnailTallHint} />
          </Panel>
          <Panel title="Estado">
            <Dropdown value={state.status} options={statusOptions} onChange={(status: ContentStatus) => patch({ status })} aria-label="Estado" />
            <Row label={es.fields.featured} hint={es.fields.featuredHint}>
              <Switch checked={state.featured} onChange={(featured) => patch({ featured })} label={es.fields.featured} />
            </Row>
            <Row label={es.fields.startAnyDay} hint={es.fields.startAnyDayHint}>
              <Switch checked={state.startAnyDay} onChange={(startAnyDay) => patch({ startAnyDay })} label={es.fields.startAnyDay} />
            </Row>
            <Row label="Dificultad">
              <Dropdown value={state.difficulty} options={difficultyOptions} onChange={(difficulty: Difficulty) => patch({ difficulty })} aria-label="Dificultad" className="w-40" />
            </Row>
            {program.enrolledCount > 0 && (
              <p className="text-[12px] text-ink-3">
                {program.enrolledCount} {program.enrolledCount === 1 ? 'persona sigue' : 'personas siguen'} el programa{program.onOlderRevision > 0 ? `, ${program.onOlderRevision} en una versión anterior` : ''}.
              </p>
            )}
          </Panel>
        </>
      ),
    };
  } else if (sel?.k === 'week' && weeks[sel.w]) {
    const w = sel.w;
    const week = weeks[w]!;
    const f = weekFacts(w);
    card = {
      icon: ICONS.week,
      title: `Semana ${w + 1}`,
      // The name alone in the header, like the day's cards: no icon, no help line.
      crumbs: [{ label: `Semana ${w + 1}` }],
      body: (
        <>
          <div className="grid grid-cols-3 gap-2">
            {[
              ['Días', `${week.length}`, ' / 7'],
              ['Rutinas', `${f.rut}`, ''],
              ['Duración', fmtMinutes(f.total), ''],
            ].map(([k, v, suffix]) => (
              <div key={k} className="rounded-[14px] border border-line p-3">
                <div className="text-[12px] text-ink-3">{k}</div>
                <div className="mt-0.5 text-[20px] font-bold text-ink">
                  {v}
                  {suffix && <span className="text-[13px] font-medium text-ink-3">{suffix}</span>}
                </div>
              </div>
            ))}
          </div>
          <WeekDays week={week} w={w} state={state} catalog={catalog} onPick={(d) => select({ k: 'day', w, d })} onMove={(from, to) => moveDay(w, from, to)} />
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => addDay(w)} disabled={week.length >= PROGRAM_WEEK_MAX_DAYS} className="bg-ink hover:bg-ink-2">
              {week.length < PROGRAM_WEEK_MAX_DAYS ? '+ Agregar día' : 'Semana completa (7 días)'}
            </Button>
          </div>
        </>
      ),
      // The week's secondary actions live in the header's «···», like a day's.
      menu: [
        { label: 'Duplicar semana', onSelect: () => duplicateWeek(w) },
        { label: 'Eliminar semana', danger: true, onSelect: () => void removeWeek(w) },
      ],
    };
  } else if ((sel?.k === 'day' || sel?.k === 'block') && dayOf(sel.w, sel.d)) {
    const { w, d } = sel;
    const day = dayOf(w, d)!;
    const wk = workoutOf(day);
    const alts = workoutsOf(day);
    const dl = dayLabel(w, d);
    if (sel.k === 'block' && wk) {
      const b = wk.blocks.find((x) => x.key === sel.b);
      if (b) {
        const title = b.savedBlock?.name || b.name?.trim() || (b.section === 'warmup' ? 'Calentamiento' : b.section === 'cooldown' ? 'Estiramiento' : 'Bloque');
        const toDay = () => select({ k: 'day', w, d });
        card = {
          icon: ICONS.block,
          title,
          // Where we are: the day › its rutina › the variant (when it has one) › this block.
          crumbs: [
            { label: `Semana ${w + 1}`, onClick: () => select({ k: 'week', w }) },
            { label: `Día ${d + 1} · ${wk.name || 'Rutina'}`, onClick: toDay },
            ...(wk.variantIds.length
              ? [
                  {
                    label: variantsLabel(wk, 'Sin variante'),
                    onClick: () => {
                      toDay();
                      setOpenAlt(day.key);
                    },
                  },
                ]
              : []),
            { label: title },
          ],
          body: (
            <>
              <BlockEditor
                key={b.key}
                block={b}
                onChange={(p) => patchBlock(wk.key, b.key, p)}
                catalog={catalog}
                exerciseMedia={exerciseMedia}
                onRemove={() => void removeBlock(wk.key, b.key)}
                onUnlink={b.savedBlockId ? () => unlinkBlock(wk.key, b.key) : undefined}
                onCatalogChanged={() => void refetch()}
              />
            </>
          ),
          history: b.savedBlockId ? { kind: 'saved_block', ownerId: b.savedBlockId } : b.id ? { kind: 'block', ownerId: b.id } : null,
          menu: blockMenu(b, { unlink: () => unlinkBlock(wk.key, b.key), pickSaved: () => setPickingSaved({ w, d, blockKey: b.key }), saveAs: () => setNaming({ wkey: wk.key, bkey: b.key, name: b.name ?? '' }), remove: () => void removeBlock(wk.key, b.key) }),
        };
      }
    }
    if (!card) {
      if (wk) {
        const shared = sharedWhere(wk, state, day.key);
        // The day's alternatives (the rutina's versions for other places): behind the shared-rutina gate, like the rest of the rutina.
        const altPanel = (
          <Panel title="Variantes">
            {/* The versions of the day, when there is something to pick between; a click opens that version (length, muscles, blocks) on the card's second screen. */}
            {(alts.length > 1 || alts.some((a) => a.variantIds.length > 0)) && (
            <div className="flex flex-col gap-1.5">
              {alts.map((a, i) => (
                // One row per variant: its name, what it holds, «Archivar» when there are two or more, and a way in.
                <div key={a.key} className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 hover:border-ink-3">
                  <button
                    type="button"
                    onClick={() => {
                      showAlternative(day, i);
                      setOpenAlt(day.key);
                    }}
                    className="flex min-w-0 flex-1 flex-col text-left"
                  >
                    <span className="truncate text-[14px] font-semibold text-ink">{variantsLabel(a, 'Sin variante')}</span>
                    <span className="truncate text-[12px] text-ink-3">
                      {a.blocks.length === 0 ? 'Sin bloques' : a.blocks.length === 1 ? '1 bloque' : `${a.blocks.length} bloques`}
                      {a.blocks.length > 0 && ` · ${fmtMinutes(workoutDuration(a, catalog))}`}
                    </span>
                  </button>
                  {alts.length > 1 && (
                    <button type="button" onClick={() => void archiveVariant(w, d, i)} className="shrink-0 text-[12px] font-medium text-ink-3 hover:text-accent-dark">
                      Archivar
                    </button>
                  )}
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-ink-3">
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </div>
              ))}
            </div>
            )}
            <NewVariantMenu align="start" options={variantList.filter((v) => !alts.some((a) => a.variantIds.includes(v.id)))} onPick={(id) => addVersion(w, d, id)} onCreate={(name) => void addVersionForNew(w, d, name)} />
          </Panel>
        );
        card = {
          icon: ICONS.day,
          title: wk.name || 'Rutina',
          // Where we are: the week (a way to its card) › this day with its rutina.
          crumbs: [{ label: `Semana ${w + 1}`, onClick: () => select({ k: 'week', w }) }, { label: `Día ${d + 1} · ${wk.name || 'Rutina'}` }],
          body: (
            <>
              <WorkoutDetailsPanel w={wk} onChange={(p) => patchWorkout(wk.key, p)} idPrefix={`d-${day.key}`} />
              <WorkoutMediaPanel w={wk} onChange={(p) => patchWorkout(wk.key, p)} />
              {altPanel}
              <WorkoutAppPanel w={wk} onChange={(p) => patchWorkout(wk.key, p)} catalog={catalog} inProgram />
            </>
          ),
          // A variant opened from the panel: what is its own (its length, the muscles it works, its blocks), with a way back.
          screen:
            openAlt === day.key
              ? {
                  crumbs: [{ label: `Semana ${w + 1}`, onClick: () => select({ k: 'week', w }) }, { label: `Día ${d + 1} · ${wk.name || 'Rutina'}`, onClick: () => setOpenAlt(null) }, { label: variantsLabel(wk, 'Sin variante') }],
                  onBack: () => setOpenAlt(null),
                  menu: [
                    { label: 'Duplicar variante', onSelect: () => setDuplicating({ w, d }) },
                    { label: 'Archivar variante', danger: true, disabled: alts.length < 2, onSelect: () => void archiveVariant(w, d) },
                  ],
                  body: (
                    <>
                      <Panel title="Bloques">
                        {wk.blocks.length === 0 ? (
                          <p className="text-[13px] text-ink-3">Agrega bloques desde el lienzo con «+ Nuevo bloque».</p>
                        ) : (
                          <div className="flex flex-col gap-1">
                            {wk.blocks.map((b) => {
                              const view = viewOfBlock(b, catalog);
                              const summary = previewLines(view.parsed, 3).lines.map((l) => `${l.reps} ${l.name}`.trim()).join(' · ');
                              return (
                                <button key={b.key} type="button" onClick={() => select({ k: 'block', w, d, b: b.key })} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-line-4">
                                  <span className="h-8 w-1 shrink-0 self-stretch rounded-full" style={{ backgroundColor: SECTION_TONE[b.section].swatch }} aria-hidden="true" />
                                  <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="truncate text-[13px] font-semibold text-ink">{view.title}</span>
                                    {summary && <span className="truncate text-[12px] text-ink-3">{summary}</span>}
                                  </span>
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-ink-3">
                                    <path d="m9 18 6-6-6-6" />
                                  </svg>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </Panel>
                      <Panel title="En la app">
                        <Row label="Duración estimada">
                          <span className="font-mono text-[13px] text-ink-2">{fmtMinutes(workoutDuration(wk, catalog))}</span>
                        </Row>
                      </Panel>
                      <WorkoutMusclesPanel w={wk} onChange={(p) => patchWorkout(wk.key, p)} catalog={catalog} exerciseMuscles={exerciseMuscles} />
                    </>
                  ),
                }
              : null,
          history: wk.id ? { kind: 'workout', ownerId: wk.id } : null,
          // A rutina used elsewhere is edited globally by default: what changes here changes there too; «Desvincular» makes this day its own copy.
          menu: [
            { label: 'Marcar como descanso', onSelect: () => patchDay(w, d, { isRestDay: true, workoutKeys: [] }) },
            { label: 'Usar otra rutina', onSelect: () => setPicking({ w, d, mode: 'replace' }) },
            HISTORY_ITEM,
            ...(shared ? [{ label: 'Desvincular', onSelect: () => editOnlyHere(w, d, wk) }] : []),
            { label: 'Eliminar día', danger: true, onSelect: () => void removeDay(w, d) },
          ],
        };
      } else if (day.isRestDay) {
        card = {
          icon: ICONS.rest,
          title: 'Descanso',
          help: dl,
          body: (
            <>
              <div className="flex flex-col items-center gap-3.5 rounded-[14px] border border-line px-5 py-7 text-center">
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-line-4">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#1a1a17" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
                  </svg>
                </span>
                <span className="text-[16px] font-bold">Día de descanso</span>
                <Button className="bg-ink hover:bg-ink-2" onClick={() => patchDay(w, d, { isRestDay: false })}>
                  Agregar rutina
                </Button>
              </div>
            </>
          ),
          menu: [{ label: 'Eliminar día', danger: true, onSelect: () => void removeDay(w, d) }],
        };
      } else {
        const choice = (title: string, fn: () => void) => (
          <button type="button" onClick={fn} className="flex items-center rounded-[14px] border border-line bg-surface px-4 py-3.5 text-left hover:border-ink-3">
            <span className="text-[14px] font-semibold text-ink">{title}</span>
          </button>
        );
        card = {
          icon: ICONS.day,
          title: 'Día vacío',
          help: dl,
          body: (
            <>
              <p className="text-[13px] leading-relaxed text-ink-2">Ponle una rutina o márcalo como descanso: un día vacío no deja publicar el programa.</p>
              {choice('Usar una rutina existente', () => setPicking({ w, d, mode: 'replace' }))}
              {choice('Crear una rutina nueva', () => newRutinaForDay(w, d))}
              {choice('Día de descanso', () => patchDay(w, d, { isRestDay: true, workoutKeys: [] }))}
            </>
          ),
          menu: [{ label: 'Eliminar día', danger: true, onSelect: () => void removeDay(w, d) }],
        };
      }
    }
  }

  const shown = versionsOpen ? versionsCard({
          kind: 'program',
          ownerId: program.id,
          catalog,
          drafts: program.drafts,
          current: program.status !== 'published' ? null : draft ? { draftId: draft.id } : revision ? { revisionId: revision.id } : 'live',
          onShow: (which) => leave.go(versioning.href(which)),
          onCopy: (source) => void copyFrom(source),
          onDeleteDraft: (id) => void deleteDraft(id),
          onRestored: () => void reload(),
        }) : stats ? { icon: STATS_ICON, title: `Estadísticas · ${stats.title}`, help: stats.help, body: <StatsBody workoutId={stats.workoutId} programDayId={stats.programDayId} /> } : card;
  // The name in the top bar carries the version on the canvas: the draft's name, or the live one's number.
  const versionSuffix = draft ? ` – ${draft.name}` : revision ? ` – v${revision.number}` : program.currentRevision ? ` – v${program.currentRevision.number}` : '';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TopBar
        crumbs={[{ label: 'Programas', href: '/programas' }, { label: `${state.name || 'Programa'}${versionSuffix}`, title: 'Ver las versiones', onClick: () => setVersionsOpen((v) => !v) }]}
        actions={bar}
        right={<BuilderTools undo={undo} redo={redo} canUndo={canUndo} canRedo={canRedo} onVersions={() => setVersionsOpen(true)} onSettings={() => select({ k: 'program' })} />}
      />
      {leave.dialog}
      <CanvasFrame
        zoom={zoom}
        setZoom={setZoom}
        cardOpen={!!shown}
        card={shown && <EditorCard card={shown} catalog={catalog} onClose={() => select(null)} onRestored={() => void reload()} />}
        banner={
          placing && (
            <>
              <span className="min-w-0 truncate">
                Copiando <span className="font-semibold">{workoutOf(dayOf(placing.w, placing.d))?.name || (dayOf(placing.w, placing.d)?.isRestDay ? 'el descanso' : 'el día')}</span>: haz clic en el día tras el que va, o en una semana para ponerlo al final
              </span>
              <button type="button" onClick={() => setPlacing(null)} className="shrink-0 rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold hover:bg-white/25">
                Cancelar
              </button>
            </>
          )
        }
      >
        <HeadNode on={sel?.k === 'program'} onClick={() => select({ k: 'program' })} name={state.name} meta={`${es.difficulty[state.difficulty]} · ${weeks.length} semanas · ${dayCount} días`} cover={state.thumbnailAssetId} />
        {weeks.map((week, w) => {
          const f = weekFacts(w);
          return (
            <div key={w} className="flex flex-col items-center">
              <Wire />
              <DashedButton label="+ Nueva semana" title="Insertar una semana aquí" onClick={() => addWeekAt(w)} />
              <Wire />
              <WeekNode on={sel?.k === 'week' && sel.w === w} onClick={() => (placing ? placeCopy(w, null) : select({ k: 'week', w }))} target={!!placing} label={`Semana ${w + 1}`}
                counts={`${week.length} días · ${f.rut} rutinas · ${f.rest} descansos`}
                total={fmtMinutes(f.total)}
                tools={[
                  { label: 'Duplicar semana', path: TOOL_PATHS.copy, onClick: () => duplicateWeek(w) },
                  { label: 'Eliminar semana', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeWeek(w) },
                ]}
              />
              <Wire />
              {/* «+ Nuevo día» at the end of the week; off once it has its 7 days. */}
              <DashedButton
                label="+ Nuevo día"
                title={week.length < PROGRAM_WEEK_MAX_DAYS ? 'Agregar un día al final de la semana' : `Una semana tiene como mucho ${PROGRAM_WEEK_MAX_DAYS} días`}
                disabled={week.length >= PROGRAM_WEEK_MAX_DAYS}
                onClick={() => addDay(w)}
              />
              <Wire />
              {/* The week's wire splits into one branch per day: its rutina's node and, under it, its blocks — or, when the day has several versions (one rutina per place), a fan with one branch per version («Gym», «Casa»), each with its blocks. */}
              <div className="flex items-start gap-6">
                {week.map((day, d) => {
                  const alts = workoutsOf(day);
                  const wk = alts[0] ?? null;
                  const several = alts.length > 1;
                  const daySel = sel?.k === 'day' && sel.w === w && sel.d === d;
                  const kind = wk ? 'rutina' : day.isRestDay ? 'rest' : 'empty';
                  const openAlt = (i: number) => {
                    if (several) showAlternative(day, i);
                    select({ k: 'day', w, d });
                  };
                  // A version's pill opens that variant itself on the card (its blocks, length and muscles), not the day.
                  const openVariant = (i: number) => {
                    openAlt(i);
                    setOpenAlt(day.key);
                  };
  /** A version's blocks chained under it, and the «+» to add one (`wired`: a wire before the first block; a version branch draws its own). */
                  const blocksOf = (a: WorkoutDraft, i: number, wired: boolean) => {
                    const hasCooldown = a.blocks.some((b) => b.section === 'cooldown');
                    // Nothing goes after the stretch: with one, the full «+ Nuevo bloque» menu sits right before it instead of at the end.
                    const addMenu = (
                      <AddBlockMenu
                        onAdd={(section) => {
                          if (several) showAlternative(day, i);
                          addBlock(a.key, section, w, d);
                        }}
                        hasWarmup={a.blocks.some((b) => b.section === 'warmup')}
                        hasCooldown={hasCooldown}
                      />
                    );
                    return (
                    <>
                      {orderBlocks(a.blocks).map((b, k, all) => (
                        <div key={b.key} className="flex flex-col items-center">
                          {(wired || k > 0 || b.section === 'cooldown') && <Wire />}
                          {/* Between two blocks, a «+» to slot one in there; before the stretch, the menu itself. */}
                          {b.section === 'cooldown' ? (
                            <>
                              {addMenu}
                              <Wire />
                            </>
                          ) : k > 0 ? (
                            <>
                              <DashedButton label="+ Nuevo bloque" title="Insertar un bloque aquí"
                                onClick={() => {
                                  if (several) showAlternative(day, i);
                                  addBlockAfter(a.key, all[k - 1]!.key, w, d);
                                }}
                              />
                              <Wire />
                            </>
                          ) : null}
                          <BlockNode
                            block={b}
                            catalog={catalog}
                            on={sel?.k === 'block' && sel.b === b.key && sel.w === w && sel.d === d}
                            onClick={() => {
                              if (several) showAlternative(day, i);
                              select({ k: 'block', w, d, b: b.key });
                            }}
                            tools={[
                              ...(b.section === 'main' ? [{ label: 'Duplicar bloque', path: TOOL_PATHS.copy, onClick: () => duplicateBlock(a.key, b.key) }] : []),
                              { label: 'Eliminar bloque', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeBlock(a.key, b.key) },
                            ]}
                          />
                        </div>
                      ))}
                      {!hasCooldown && (
                        <>
                          {(wired || a.blocks.length > 0) && <Wire />}
                          {addMenu}
                        </>
                      )}
                    </>
                    );
                  };
                  return (
                    <DayBranch key={day.key} fan={fanPos(d, week.length)} join pill={<Pill>Día {d + 1}</Pill>}>
                      <DayNode
                        on={daySel && (!several || altOf(day) === 0)}
                        onClick={() => (placing ? placeCopy(w, d) : openAlt(0))}
                        target={!!placing}
                        kind={kind}
                        name={wk ? wk.name || 'Sin nombre' : day.isRestDay ? 'Descanso' : 'Día vacío'}
                        meta=""
                        cover={wk?.thumbnailAssetId ?? null}
                        shared={!!wk && !!sharedWhere(wk, state, day.key)}
                        tools={[
                          ...(wk?.id ? [{ label: 'Estadísticas', path: TOOL_PATHS.stats, onClick: () => setStats({ workoutId: wk.id!, programDayId: day.id, title: wk.name || 'Rutina', help: `${dayLabel(w, d)}${day.id ? '' : ' (día sin publicar: se cuenta la rutina entera)'}` }) }] : []),
                          { label: 'Copiar día a…', path: TOOL_PATHS.copy, onClick: () => setPlacing({ w, d }) },
                          { label: 'Eliminar día', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeDay(w, d) },
                        ]}
                      />
                      {/* «+ Nueva variante» under the rutina, like «+ Nuevo día» under the week: another version of this day for another place. */}
                      {wk && (
                        <>
                          <Wire />
                          <NewVariantMenu
                            options={variantList.filter((v) => !alts.some((a) => a.variantIds.includes(v.id)))}
                            onPick={(id) => addVersion(w, d, id)}
                            onCreate={(name) => void addVersionForNew(w, d, name)}
                          />
                        </>
                      )}
                      {/* Blocks hang from a variant: a rutina with none yet shows only «+ Nueva variante»; with one or more, a branch per version. */}
                      {wk && alts.some((a) => a.variantIds.length > 0) && (
                        <>
                          <Wire />
                          <div className="flex items-start gap-6">
                            {alts.map((a, i) => {
                              const active = daySel && altOf(day) === i;
                              return (
                                <DayBranch
                                  key={a.key}
                                  fan={fanPos(i, alts.length)}
                                  join
                                  pill={
                                    <button type="button" onClick={() => openVariant(i)} title={a.name || 'Sin nombre'} className={cn('rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors', active ? 'border-ink bg-ink text-white' : 'border-line bg-surface text-ink-2 hover:border-ink-3')}>
                                    {variantsLabel(a, 'Sin variante')}
                                  </button>
                                  }
                                >
                                  {blocksOf(a, i, false)}
                                </DayBranch>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </DayBranch>
                  );
                })}
              </div>
            </div>
          );
        })}
        <Wire />
        <DashedButton label="+ Nueva semana" onClick={() => addWeekAt(weeks.length)} />
      </CanvasFrame>

      <RutinaPicker open={!!picking} onClose={() => setPicking(null)} onPick={(wl) => picking && void useExisting(picking.w, picking.d, wl, picking.mode, picking.variantId)} current={picking ? (workoutOf(dayOf(picking.w, picking.d))?.id ?? null) : null} />
      <SavedBlockPicker
        open={!!pickingSaved}
        onClose={() => setPickingSaved(null)}
        onPick={(s) => {
          if (!pickingSaved) return;
          const wk = workoutOf(dayOf(pickingSaved.w, pickingSaved.d));
          if (wk) linkSavedBlock(wk.key, pickingSaved.blockKey, s);
        }}
        exclude={pickingSaved ? (workoutOf(dayOf(pickingSaved.w, pickingSaved.d))?.blocks.map((b) => b.savedBlockId).filter((x): x is string => !!x) ?? []) : []}
      />
      {duplicating && (() => {
        const day = dayOf(duplicating.w, duplicating.d);
        const wk = workoutOf(day);
        if (!day || !wk) return null;
        const taken = workoutsOf(day).flatMap((a) => a.variantIds);
        return (
          <DuplicateVariantDialog
            source={variantsLabel(wk, wk.name || 'Rutina')}
            options={variantList.filter((v) => !taken.includes(v.id))}
            onClose={() => setDuplicating(null)}
            onPick={(id) => {
              addVersion(duplicating.w, duplicating.d, id, wk);
              setDuplicating(null);
            }}
            onCreate={(name) => {
              void addVersionForNew(duplicating.w, duplicating.d, name, wk);
              setDuplicating(null);
            }}
          />
        );
      })()}
      {naming && (
        <SaveBlockDialog
          initial={naming.name}
          onClose={() => setNaming(null)}
          onSave={(name) => {
            void saveAsBlock(naming.wkey, naming.bkey, name);
            setNaming(null);
          }}
        />
      )}
      {moveAsk && (
        <MoveDialog
          preview={moveAsk.preview}
          kind="program"
          onClose={() => setMoveAsk(null)}
          onPublish={(moveMembers) => {
            setMoveAsk(null);
            publish.mutate({ moveMembers });
          }}
        />
      )}
    </div>
  );
}

/** The week card's day list: drag a row onto another to reorder. */
function WeekDays({ week, w, state, catalog, onPick, onMove }: { week: DayDraft[]; w: number; state: ProgramState; catalog: Catalog; onPick: (d: number) => void; onMove: (from: number, to: number) => void }) {
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  return (
    <div className="flex flex-col gap-0.5 rounded-[14px] border border-line p-2">
      <span className="px-2 pb-1 pt-1.5 text-[14px] font-semibold">Días de la semana</span>
      {week.map((day, d) => {
        const wks = day.workoutKeys.map((k) => state.workouts[k]).filter((x): x is WorkoutDraft => !!x);
        const wk = wks[0] ?? null;
        return (
          <button
            key={day.key}
            type="button"
            draggable
            onDragStart={() => setDrag(d)}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(d);
            }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => {
              e.preventDefault();
              if (drag != null) onMove(drag, d);
              setDrag(null);
              setOver(null);
            }}
            onDragEnd={() => {
              setDrag(null);
              setOver(null);
            }}
            onClick={() => onPick(d)}
            className={cn('flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-line-4', over === d && drag !== d && 'bg-accent-tint/50')}
          >
            <svg width="10" height="14" viewBox="0 0 10 14" fill="#b8b4aa" aria-hidden="true">
              <circle cx="3" cy="3" r="1.2" />
              <circle cx="7" cy="3" r="1.2" />
              <circle cx="3" cy="7" r="1.2" />
              <circle cx="7" cy="7" r="1.2" />
              <circle cx="3" cy="11" r="1.2" />
              <circle cx="7" cy="11" r="1.2" />
            </svg>
            <span className="w-11 text-[13px] text-ink-3">Día {d + 1}</span>
            <span className={cn('flex-1 truncate text-[13px]', wk ? 'font-semibold text-ink' : day.isRestDay ? 'text-ink-3' : 'font-semibold text-accent-dark')}>{wk ? wks.map((x) => x.name || 'Sin nombre').join(' / ') : day.isRestDay ? 'Descanso' : 'Vacío'}</span>
            <span className="font-mono text-[12px] text-ink-3">{wk ? fmtMinutes(workoutDuration(wk, catalog)) : ''}</span>
          </button>
        );
      })}
      <span className="sr-only">Semana {w + 1}</span>
    </div>
  );
}

/** Publishing with members on older versions: leave them, or pass them to the new one. */
export function MoveDialog({ preview, kind, onClose, onPublish }: { preview: MovePreview; kind: 'program' | 'skill'; onClose: () => void; onPublish: (moveMembers: boolean) => void }) {
  const [choice, setChoice] = useState<'leave' | 'move'>('leave');
  const n = preview.total;
  return (
    <Dialog open onClose={onClose} title={`${n} ${n === 1 ? 'persona sigue' : 'personas siguen'} la versión anterior`} className="max-w-lg">
      <div className="flex flex-col gap-4 px-5 py-4 text-[13.5px] text-ink-2">
        {(
          [
            ['leave', n === 1 ? 'Dejarla en su versión' : 'Dejarlas en su versión', 'Siguen lo que empezaron. Podrán cambiarse desde la app, o tú desde el historial.'],
            ['move', n === 1 ? 'Pasarla a la nueva' : 'Pasarlas a la nueva', kind === 'program' ? `${preview.same} siguen en el mismo día · ${preview.advance} avanzan · ${preview.finish} terminan` : 'Los niveles que ya tienen abiertos se conservan.'],
          ] as const
        ).map(([v, label, hint]) => (
          <label key={v} className={cn('flex cursor-pointer items-start gap-2.5 rounded-[10px] border px-3 py-2.5', choice === v ? 'border-ink' : 'border-line-2')}>
            <input type="radio" name="move" className="mt-1" checked={choice === v} onChange={() => setChoice(v)} />
            <span className="flex flex-col gap-0.5">
              <span className="font-semibold text-ink">{label}</span>
              <span className="text-[12px] text-ink-3">{hint}</span>
            </span>
          </label>
        ))}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => onPublish(choice === 'move')} className="bg-ink hover:bg-ink-2">
            Publicar
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * «Editar en todas»: the saved blocks edited in this session are saved before
 * the program (one write each; the rutinas read them through the link).
 */
export async function applySavedEdits(state: { workouts: Record<string, WorkoutDraft> } | { levels: { workout: WorkoutDraft }[] }, catalog: Catalog) {
  const { blockInput } = await import('./model');
  const drafts = 'workouts' in state ? Object.values(state.workouts) : state.levels.map((l) => l.workout);
  const done = new Set<string>();
  for (const w of drafts) {
    for (const b of w.blocks) {
      if (!b.savedBlockId || !b.editingSaved || done.has(b.savedBlockId)) continue;
      done.add(b.savedBlockId);
      const input = blockInput({ ...b, savedBlockId: null }, catalog);
      await api.savedBlocks.update(b.savedBlockId, { sourceText: input.sourceText, format: input.format, groups: input.groups, videoAssetId: input.videoAssetId, goals: input.goals });
    }
  }
}

/** «Duplicar variante»: a copy of the variant shown for another variant — one of the taxonomy the day lacks, or a new one by name. */
function DuplicateVariantDialog({ source, options, onClose, onPick, onCreate }: { source: string; options: { id: string; name: string }[]; onClose: () => void; onPick: (variantId: string) => void; onCreate: (name: string) => void }) {
  const [name, setName] = useState('');
  return (
    <Dialog open onClose={onClose} title={`Duplicar ${source}`} className="max-w-md">
      <div className="flex flex-col gap-4 px-5 py-4">
        <p className="text-[13px] text-ink-3">La copia nace con los mismos bloques. Elige para qué variante es.</p>
        {options.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {options.map((v) => (
              <button key={v.id} type="button" onClick={() => onPick(v.id)} className="flex items-center justify-between rounded-xl border border-line bg-surface px-3.5 py-2.5 text-left text-[14px] font-semibold text-ink hover:border-ink-3">
                {v.name}
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-ink-3">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
            ))}
          </div>
        )}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onCreate(name.trim());
          }}
        >
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={options.length ? 'O una variante nueva…' : 'Nombre de la variante nueva'} className={inputClass} aria-label="Nombre de la variante nueva" />
          <Button type="submit" disabled={!name.trim()}>
            Crear
          </Button>
        </form>
      </div>
    </Dialog>
  );
}
