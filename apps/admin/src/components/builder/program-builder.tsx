'use client';

// The program builder: a flow on a dotted canvas — the program at the top, each
// week with its days as branches, each day's rutina with its variants (one per
// place it is done, Gym, Casa…) and their blocks chained under it — and a
// floating card where whatever is clicked is edited. The settings are live; a new version is made only when
// the structure (days, their rutinas) changes. Saving follows
// use-versioning: the published version is never saved onto — «Guardar como
// versión N» starts a draft, «Guardar» writes it, «Publicar» makes it live (and
// offers to pass the members on older versions to the new one).
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Catalog } from '@dmtx/core';
import { PROGRAM_WEEK_MAX_DAYS } from '@dmtx/schemas';
import type { Draft, MovePreview, Program, ProgramDraft, ProgramRevisionSnapshot, RevisionDetail, RutinaConflict, SavedBlockListItem, WorkoutListItem } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { cn, stampedName } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { MediaField } from '@/components/media-field';
import { RichTextField } from '@/components/rich-text';
import { RutinaPicker } from '@/components/rutina-picker';
import { useVariants } from '@/components/ui/variant-picker';
import { toast } from '@/components/ui/toast';
import { confirm } from '@/components/ui/confirm';
import { useCatalog } from './catalog';
import { BlockEditor, SaveBlockDialog, blockMenu } from './block-editor';
import { allBlocksOf, blockFromApi, copyVariantDraft, copyWorkoutDraft, fmtMinutes, insertBlock, insertBlockAfter, linkedBlockDraft, listNames, moveBlock, newBlockDraft, newKey, newWorkoutDraft, hydrateLinkedBlocks, isOrphanLinked, keepProgramKeys, liveRutinas, programFromApi, programFromRevision, programInput, programStructureJson, rebased, sharedWhere, workoutDuration, workoutFromApi, type BlockDraft, type DayDraft, type ProgramState, type VariantDraft, type WorkoutDraft, copyBlockDraft } from './model';
import { BlockChain, DayBranch, DayNode, HeadNode, NewVariantMenu, Pill, TOOL_PATHS, VariantPill, WeekNode, fanPos } from './nodes';
import { VariantRow, VariantScreenBody } from './variant-screen';
import { VariantDialog } from './variant-dialog';
import { useUndoable } from './use-undoable';
import { VersionBadge, useLeaveGuard, useVersioning, versionActions } from './use-versioning';
import { BuilderTools, EditorCard, versionsCard, type CardSpec, HISTORY_ITEM } from './builder-tools';
import type { VersionSource } from './revision-history';
import { STATS_ICON, StatsBody, type StatsTarget } from './stats-dialog';
import { RutinaConflictsDialog, conflictsOf, resolved, type RutinaChoices } from './rutina-conflicts';
import { SavedBlockPicker } from './saved-block-picker';
import { CanvasFrame, DashedButton, Field, ICONS, Panel, Row, TopBar, Wire, inputClass } from './ui';
import { FEATURED_HINT, StatusFields, SwitchRows, WorkoutAppPanel, WorkoutDetailsPanel, WorkoutMediaPanel } from './workout-panels';

type Sel = { k: 'program' } | { k: 'week'; w: number } | { k: 'day'; w: number; d: number } | { k: 'block'; w: number; d: number; v: string; b: string };

const dayLabel = (w: number, d: number) => `Semana ${w + 1} · Día ${d + 1}`;

/** Blocks in the order the day plays them: warm-up, main blocks, stretch. */
export function ProgramBuilder({ program, draft, revision = null, openSettings = false }: { program: Program; /** Open on the program's settings (a program just created: `?nuevo`). */ openSettings?: boolean; /** The version in progress on the canvas (`?v=` in the URL), or the live one. */ draft: Draft | null; /** A published version on the canvas (`?r=`): read like the live one, saved only as a new version. */ revision?: RevisionDetail | null }) {
  const draftPayload = (draft?.payload as ProgramDraft | undefined) ?? null;
  const revisionSnapshot = (revision?.snapshot as ProgramRevisionSnapshot | undefined) ?? null;
  /** What the canvas shows at open: the draft, the published version asked for, or the live one. */
  const initialState = () => (draftPayload ? programFromApi(program, draftPayload, draft?.rutinas) : revisionSnapshot ? programFromRevision(program, revisionSnapshot) : programFromApi(program, null));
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
  /** A variant's tags as names («Gym», «Casa»), to tell a rutina's variants apart. */
  const variantNamesOf = (v: VariantDraft | null) => (v?.variantIds ?? []).map((id) => variantList.find((x) => x.id === id)?.name).filter((n): n is string => !!n);
  /** The tags as a sentence («Gym y Casa»), for titles, crumbs, confirms and the Variantes rows; only the canvas pills draw them as chips (`VariantPill`). */
  const variantsLabel = (v: VariantDraft | null, fallback: string) => listNames(variantNamesOf(v)) || fallback;
  const [zoom, setZoom] = useState(0.7);
  // The rutina picker: for a day, in place of its rutina.
  const [picking, setPicking] = useState<null | { w: number; d: number }>(null);
  // «Usar un bloque guardado» on an empty block: that block becomes a link to the one picked.
  const [pickingSaved, setPickingSaved] = useState<null | { w: number; d: number; vkey: string; blockKey: string }>(null);
  // «Guardar como bloque guardado» on a block: its rutina, variant and key, and the name proposed.
  const [naming, setNaming] = useState<{ wkey: string; vkey: string; bkey: string; name: string } | null>(null);
  // The variant open on the card's second screen (its length, muscles and blocks): by its day and its key.
  const [openAlt, setOpenAlt] = useState<{ day: string; v: string } | null>(null);
  // «Duplicar variante…»: the day and the variant being copied for another tag.
  const [duplicating, setDuplicating] = useState<{ w: number; d: number; v: string } | null>(null);
  // «¿Publicar Versión 3?», open at once; what moving everyone would do arrives after (null until then).
  const [moveAsk, setMoveAsk] = useState<null | { preview: MovePreview | null }>(null);
  // A save refused because a rutina edited here changed elsewhere: which ones, and what was being sent.
  const [conflict, setConflict] = useState<null | { conflicts: RutinaConflict[]; sent: { moveMembers: boolean; status?: 'published'; choices?: RutinaChoices } }>(null);

  // What is live and what the open draft holds, to know when there is something to save; see use-versioning.
  const publishedJson = useMemo(() => (ready ? JSON.stringify(programInput(revisionSnapshot ? programFromRevision(program, revisionSnapshot) : programFromApi(program, null), catalog)) : null), [program, revisionSnapshot, catalog, ready]);
  const draftJson = useMemo(() => (ready && draftPayload ? JSON.stringify(programInput(programFromApi(program, draftPayload, draft?.rutinas), catalog)) : null), [program, draftPayload, draft?.rutinas, catalog, ready]);
  const payload = useMemo(() => (ready ? programInput(state, catalog) : null), [state, catalog, ready]);
  const payloadJson = payload ? JSON.stringify(payload) : null;
  // On a published program, a change to the settings alone (no day or rutina touched) is saved live: the API makes no version for it.
  const settingsOnly = useMemo(() => program.status === 'published' && !!payload && !!publishedJson && !draft && !revision && programStructureJson(payload) === programStructureJson(JSON.parse(publishedJson) as ProgramDraft), [program.status, payload, publishedJson, draft, revision]);
  const versioning = useVersioning({ kind: 'program', ownerId: program.id, status: program.status, draft: draft ? { id: draft.id, name: draft.name, createdAt: draft.createdAt, updatedAt: draft.updatedAt, updatedBy: draft.updatedBy } : null, payload, payloadJson, publishedJson, draftJson, rutinas: () => liveRutinas(Object.values(state.workouts)) });

  // A linked block the draft could not fill in (see hydrateLinkedBlocks): fetched once the page is up.
  useEffect(() => {
    if (!ready) return;
    const all = Object.values(state.workouts).flatMap(allBlocksOf);
    if (!all.some(isOrphanLinked)) return;
    void hydrateLinkedBlocks(all).then((fixed) => {
      if (!fixed.size) return;
      setState((s) => ({ ...s, workouts: Object.fromEntries(Object.entries(s.workouts).map(([k, w]) => [k, { ...w, variants: w.variants.map((v) => ({ ...v, blocks: v.blocks.map((b) => fixed.get(b.key) ?? b) })) }])) }));
    });
    // Whenever the state is rebuilt (open, reload, a version switch); it fetches only while an orphan is left.
  }, [ready, state]);

  /** Put what the server has now on the canvas. */
  const show = (fresh: Program) => {
    qc.setQueryData(['program', program.id], fresh);
    reset((cur) => keepProgramKeys(cur, programFromApi(fresh, null)));
    versioning.reset();
    // Published from a version in progress: it is spent, the live one is what shows now.
    if (draft || revision) versioning.goLive();
  };
  const reload = async () => show(await api.programs.get(program.id));

  /** Whether a save of the program publishes it (and isn't only its settings, or a draft being written). */
  const publishes = (sent: { status?: 'published' } | undefined) => (sent?.status ?? state.status) === 'published' && !settingsOnly;
  // --- Publish: apply everything (the saved-block edits first), then pass members along when asked.
  const publish = useMutation({
    mutationFn: async ({ moveMembers, status, choices }: { moveMembers: boolean; status?: 'published'; choices?: RutinaChoices }) => {
      if (!payload) throw new Error('Todavía está cargando');
      await applySavedEdits(state, catalog);
      return api.programs.update(program.id, { ...payload, workouts: payload.workouts.flatMap((w) => resolved(w, choices) ?? []), ...(status ? { status } : {}), moveMembers, draftId: draft?.id });
    },
    // The answer is the program as it is now: the bar, the canvas and the toast change together.
    onSuccess: (fresh, sent) => {
      show(fresh);
      toast(publishes(sent) ? 'Programa publicado' : 'Programa guardado');
      qc.invalidateQueries({ queryKey: ['programs'] });
      qc.invalidateQueries({ queryKey: ['revisions'] });
    },
    onError: (e, sent) => {
      const conflicts = conflictsOf(e);
      if (conflicts) setConflict({ conflicts, sent });
      else toast(e instanceof Error ? e.message : es.app.error, 'error');
    },
  });
  const askAndPublish = async () => {
    if (state.status === 'published' && program.onOlderRevision > 0) {
      setMoveAsk({ preview: null });
      // Everyone on an older version: what moving them would do, summed over the versions. Without it the dialog keeps its general words.
      try {
        const list = await api.revisions.list('program', program.id);
        const each = await Promise.all(list.revisions.filter((r) => !r.live && !r.deletedAt && r.members > 0).map((r) => api.revisions.movePreview('program', program.id, r.id)));
        const sum = each.reduce((a, p) => ({ total: a.total + p.total, same: a.same + p.same, advance: a.advance + p.advance, finish: a.finish + p.finish }), { total: 0, same: 0, advance: 0, finish: 0 });
        setMoveAsk((cur) => cur && { preview: sum });
      } catch {
        // Only a detail of the dialog.
      }
      return;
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
  const bar = versionActions({ mode: versioning.mode, unsaved: versioning.unsaved, settingsOnly, busy: publish.isPending, publishing: publishes(publish.variables), saving: versioning.saving, draft: draft ? { id: draft.id, name: draft.name, createdAt: draft.createdAt, updatedAt: draft.updatedAt, updatedBy: draft.updatedBy } : null, save: versioning.save, onSaveLive: () => publish.mutate({ moveMembers: false }), onPublish: publishNow, onDeleteDraft: () => draft && void deleteDraft(draft.id) });
  /** What the canvas says while it is published, saved or copied as another version. */
  const working = publish.isPending ? (publishes(publish.variables) ? `Publicando${draft ? ` ${draft.name}` : ''}…` : 'Guardando…') : versioning.working;
  const leave = useLeaveGuard({ unsaved: versioning.unsaved, save: () => (versioning.mode === 'unpublished' || settingsOnly ? publish.mutateAsync({ moveMembers: false }) : versioning.save(false)) });
  /** «Copiar»: a new version in progress from a draft, the live program or a published version, then opened. */
  const copyFrom = (source: VersionSource) =>
    versioning.createFrom(async () => {
      if (source === 'live') return programInput(programFromApi(program, null), catalog);
      if ('draftId' in source) return (await api.drafts.get('program', program.id, source.draftId)).payload;
      const rev = await api.revisions.get('program', program.id, source.revisionId);
      return programInput(programFromRevision(program, rev.snapshot as ProgramRevisionSnapshot), catalog);
    });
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
  const patchVariant = (wkey: string, vkey: string, p: Partial<VariantDraft>) => setState((s) => ({ ...s, workouts: { ...s.workouts, [wkey]: { ...s.workouts[wkey]!, variants: s.workouts[wkey]!.variants.map((v) => (v.key === vkey ? { ...v, ...p } : v)) } } }));
  const patchBlocks = (wkey: string, vkey: string, fn: (blocks: BlockDraft[]) => BlockDraft[]) => setState((s) => ({ ...s, workouts: { ...s.workouts, [wkey]: { ...s.workouts[wkey]!, variants: s.workouts[wkey]!.variants.map((v) => (v.key === vkey ? { ...v, blocks: fn(v.blocks) } : v)) } } }));
  const patchBlock = (wkey: string, vkey: string, bkey: string, p: Partial<BlockDraft>) =>
    setState((s) => {
      const target = s.workouts[wkey]?.variants.find((v) => v.key === vkey)?.blocks.find((b) => b.key === bkey);
      // An edit on a saved block («Editar en todas») shows in every block linking it, in every rutina and variant.
      const shared = !!target?.savedBlockId && (p.text !== undefined || p.goals !== undefined || p.videoAssetId !== undefined);
      const workouts = Object.fromEntries(
        Object.entries(s.workouts).map(([k, w]) => [
          k,
          {
            ...w,
            variants: w.variants.map((v) => ({
              ...v,
              blocks: v.blocks.map((b) =>
                k === wkey && v.key === vkey && b.key === bkey
                  ? { ...b, ...p }
                  : shared && b.savedBlockId === target!.savedBlockId
                    ? { ...b, text: p.text ?? b.text, goals: p.goals ?? b.goals, videoAssetId: p.videoAssetId !== undefined ? p.videoAssetId : b.videoAssetId, editingSaved: true }
                    : b,
              ),
            })),
          },
        ]),
      );
      return { ...s, workouts };
    });
  const patchDay = (w: number, d: number, p: Partial<DayDraft>) => setWeeks((weeks) => weeks.map((week, wi) => (wi === w ? week.map((day, di) => (di === d ? { ...day, ...p } : day)) : week)));
  const dayOf = (w: number, d: number) => weeks[w]?.[d] ?? null;
  /** The day's rutina. */
  const workoutOf = (day: DayDraft | null) => (day?.workoutKey ? (state.workouts[day.workoutKey] ?? null) : null);
  /** Whether a rutina's variants fan out on the canvas and list in the panel: several, or one with a tag. */
  const hasVariants = (wk: WorkoutDraft) => wk.variants.length > 1 || wk.variants[0]!.variantIds.length > 0;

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
    setWeeks((weeks) => weeks.map((week, wi) => (wi === w ? [...week, { key: newKey('day'), isRestDay: false, workoutKey: null }] : week)));
    select({ k: 'day', w, d: n });
  };
  const removeDay = async (w: number, d: number) => {
    const day = dayOf(w, d);
    // Every delete asks (there is «Deshacer» too, but a click on the bin should never surprise).
    if (!(await confirm({ title: `Eliminar el día ${d + 1} de la semana ${w + 1}`, message: day?.workoutKey ? 'El día desaparece del programa. Su rutina sigue existiendo en Rutinas si está en el catálogo; si solo era de aquí se retira al publicar.' : 'El día desaparece del programa.', confirmLabel: 'Eliminar día' }))) return;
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
      week.splice(at, 0, { key: newKey('day'), isRestDay: src.isRestDay, workoutKey: src.workoutKey });
      return weeks.map((wk, wi) => (wi === w ? week : wk));
    });
    setPlacing(null);
  };
  const duplicateBlock = (wkey: string, vkey: string, bkey: string) => {
    patchBlocks(wkey, vkey, (blocks) => {
      const at = blocks.findIndex((b) => b.key === bkey);
      return at < 0 ? blocks : [...blocks.slice(0, at + 1), copyBlockDraft(blocks[at]!), ...blocks.slice(at + 1)];
    });
  };
  const removeWeek = async (w: number) => {
    const week = weeks[w]!;
    if (!(await confirm({ title: `Eliminar la semana ${w + 1}`, message: week.some((d) => d.workoutKey) ? `Sus ${week.length} días y sus rutinas desaparecen del programa.` : 'La semana desaparece del programa.', confirmLabel: 'Eliminar semana' }))) return;
    setWeeks((weeks) => weeks.filter((_, wi) => wi !== w));
    if (sel && 'w' in sel && sel.w >= w) select(null);
  };
  const duplicateWeek = (w: number) => {
    setWeeks((weeks) => {
      const next = [...weeks];
      next.splice(w + 1, 0, weeks[w]!.map((d) => ({ key: newKey('day'), isRestDay: d.isRestDay, workoutKey: d.workoutKey })));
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
  /** A day gets a rutina (new in the state, or fetched), in place of the one it had. */
  const placeWorkout = (w: number, d: number, draft: WorkoutDraft) => {
    setState((s) => ({
      ...s,
      workouts: { ...s.workouts, [draft.key]: draft },
      weeks: s.weeks.map((week, wi) => (wi === w ? week.map((x, di) => (di === d ? { ...x, isRestDay: false, workoutKey: draft.key } : x)) : week)),
    }));
  };
  const newRutinaForDay = (w: number, d: number) => placeWorkout(w, d, newWorkoutDraft(stampedName('Rutina'), state.difficulty, state.status));
  const useExisting = async (w: number, d: number, picked: WorkoutListItem) => {
    const full = await api.workouts.get(picked.id);
    placeWorkout(w, d, workoutFromApi(full));
  };
  /** «Desvincular y editar independientemente»: a copy of the day's rutina for this day alone (same saved blocks, copies of its own blocks). */
  const editOnlyHere = (w: number, d: number, src: WorkoutDraft) => placeWorkout(w, d, copyWorkoutDraft(src));
  /**
   * «Nueva variante» / «Duplicar variante» on a day's rutina: another variant for
   * that tag, at once — a copy of `from` (the first variant unless told otherwise:
   * the same saved blocks, copies of its own blocks) — and its screen opens. A lone
   * variant without a tag is simply given it.
   */
  const addVersion = (w: number, d: number, variantId: string, from?: VariantDraft) => {
    const day = dayOf(w, d);
    const wk = workoutOf(day);
    if (!day || !wk) return;
    const first = wk.variants[0]!;
    if (!from && wk.variants.length === 1 && !first.variantIds.length) {
      patchVariant(wk.key, first.key, { variantIds: [variantId] });
      if (sel?.k !== 'day' || sel.w !== w || sel.d !== d) select({ k: 'day', w, d });
      return;
    }
    const copy = copyVariantDraft(from ?? first, [variantId]);
    patchWorkout(wk.key, { variants: [...wk.variants, copy] });
    setVersionsOpen(false);
    setStats(null);
    setSel({ k: 'day', w, d });
    setOpenAlt({ day: day.key, v: copy.key });
  };
  const addVersionForNew = async (w: number, d: number, name: string, from?: VariantDraft) => {
    try {
      const created = await api.taxonomy.createVariant({ name });
      qc.invalidateQueries({ queryKey: ['taxonomy'] });
      addVersion(w, d, created.id, from);
    } catch (e) {
      toast(e instanceof Error ? e.message : es.app.error, 'error');
    }
  };
  /** «Eliminar variante» (a row's link, the variant screen's menu or its pill): it leaves the rutina at save (the sessions done on it keep their place); never the last one. */
  const removeVariant = async (w: number, d: number, vkey: string) => {
    const wk = workoutOf(dayOf(w, d));
    const v = wk?.variants.find((x) => x.key === vkey);
    if (!wk || !v || wk.variants.length < 2) return;
    const ok = v.id
      ? await confirm({
          title: `Eliminar la variante ${variantsLabel(v, 'sin etiqueta')}`,
          message: `Al guardar, la variante desaparece de «${wk.name || 'la rutina'}» con sus bloques, aquí y donde más se use. Las sesiones ya hechas conservan su versión.`,
          confirmLabel: 'Eliminar variante',
        })
      : true;
    if (!ok) return;
    patchWorkout(wk.key, { variants: wk.variants.filter((x) => x.key !== vkey) });
    if (openAlt?.v === vkey) setOpenAlt(null);
    if (sel?.k === 'block' && sel.v === vkey) select({ k: 'day', w, d });
  };
  const addBlock = (wkey: string, vkey: string, section: BlockDraft['section'], w: number, d: number) => {
    const b = newBlockDraft(section);
    patchBlocks(wkey, vkey, (blocks) => insertBlock(blocks, b));
    select({ k: 'block', w, d, v: vkey, b: b.key });
  };
  /** «+» between two blocks: a new main block there. */
  const addBlockAfter = (wkey: string, vkey: string, afterKey: string | null, w: number, d: number) => {
    const b = newBlockDraft('main');
    patchBlocks(wkey, vkey, (blocks) => insertBlockAfter(blocks, afterKey, b));
    select({ k: 'block', w, d, v: vkey, b: b.key });
  };
  const linkSavedBlock = (wkey: string, vkey: string, bkey: string, s: SavedBlockListItem) => {
    const b = linkedBlockDraft({ ...s, usedIn: s.usedIn.workouts.length + 1 });
    patchBlocks(wkey, vkey, (blocks) => blocks.map((x) => (x.key === bkey ? { ...b, key: bkey, section: x.section } : x)));
  };
  const removeBlock = async (wkey: string, vkey: string, bkey: string) => {
    const b = state.workouts[wkey]?.variants.find((v) => v.key === vkey)?.blocks.find((x) => x.key === bkey);
    if (!(await confirm({ title: 'Eliminar este bloque', message: b?.savedBlockId ? 'El bloque guardado deja de estar en esta rutina; sigue existiendo en Bloques guardados.' : 'El bloque desaparece de la rutina. Las sesiones ya hechas conservan su versión.', confirmLabel: 'Eliminar' }))) return;
    patchBlocks(wkey, vkey, (blocks) => blocks.filter((x) => x.key !== bkey));
    if (sel?.k === 'block' && sel.b === bkey) select(null);
  };
  // «Desvincular»: a copy of the saved block's content, made here. It reaches the server with the draft / on publish, never before.
  const unlinkBlock = (wkey: string, vkey: string, bkey: string) => {
    patchBlocks(wkey, vkey, (blocks) => blocks.map((x) => (x.key === bkey ? { ...x, savedBlockId: null, savedBlock: null, editingSaved: false, currentRevision: null, name: x.name ?? x.savedBlock?.name ?? null } : x)));
  };
  const saveAsBlock = async (wkey: string, vkey: string, bkey: string, name: string) => {
    const w = state.workouts[wkey]!;
    const b = w.variants.find((v) => v.key === vkey)!.blocks.find((x) => x.key === bkey)!;
    try {
      if (w.id && b.id) {
        const fresh = await api.workouts.saveBlock(w.id, b.id, name);
        const fb = fresh.variants.flatMap((v) => v.blocks).find((x) => x.id === b.id);
        if (fb) patchBlocks(wkey, vkey, (blocks) => blocks.map((x) => (x.key === bkey ? { ...blockFromApi(fb), key: bkey } : x)));
        setState((s) => ({ ...s, workouts: { ...s.workouts, [wkey]: rebased(s.workouts[wkey]!, fresh) } }));
      } else {
        const { blockInput } = await import('./model');
        const input = blockInput(b, catalog);
        const saved = await api.savedBlocks.create({ name, sourceText: input.sourceText, format: input.format, groups: input.groups, videoAssetId: input.videoAssetId, goals: input.goals });
        patchBlocks(wkey, vkey, (blocks) => blocks.map((x) => (x.key === bkey ? { ...x, savedBlockId: saved.id, savedBlock: { id: saved.id, name: saved.name, usedIn: 1 }, currentRevision: saved.currentRevision } : x)));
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
    const rut = week.filter((d) => !d.isRestDay && d.workoutKey).length;
    const rest = week.filter((d) => d.isRestDay).length;
    // A rutina with several variants counts by its first.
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
            <MediaField kind="image" variant="bar" label="Horizontal" aspect="16:9" value={state.thumbnailAssetId} onChange={(id) => patch({ thumbnailAssetId: id, thumbnailCrop: id ? state.thumbnailCrop : null })} crop={state.thumbnailCrop} onCropChange={(thumbnailCrop) => patch({ thumbnailCrop })} />
            <MediaField kind="image" variant="bar" label="Vertical" aspect="9:16" value={state.posterAssetId} onChange={(id) => patch({ posterAssetId: id, posterCrop: id ? state.posterCrop : null })} crop={state.posterCrop} onCropChange={(posterCrop) => patch({ posterCrop })} help={es.fields.thumbnailTallHint} />
          </Panel>
          <Panel title="Estado">
            <StatusFields idPrefix="p" status={state.status} onStatus={(status) => patch({ status })} difficulty={state.difficulty} onDifficulty={(difficulty) => patch({ difficulty })} />
            <SwitchRows>
              <Row label={es.fields.featured} hint={FEATURED_HINT}>
                <Switch checked={state.featured} onChange={(featured) => patch({ featured })} label={es.fields.featured} />
              </Row>
              <Row label={es.fields.startAnyDay} hint={es.fields.startAnyDayHint}>
                <Switch checked={state.startAnyDay} onChange={(startAnyDay) => patch({ startAnyDay })} label={es.fields.startAnyDay} />
              </Row>
            </SwitchRows>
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
              {week.length < PROGRAM_WEEK_MAX_DAYS ? 'Agregar día' : 'Semana completa (7 días)'}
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
    const dl = dayLabel(w, d);
    if (sel.k === 'block' && wk) {
      const bv = wk.variants.find((v) => v.key === sel.v);
      const b = bv?.blocks.find((x) => x.key === sel.b);
      if (bv && b) {
        const title = b.savedBlock?.name || b.name?.trim() || (b.section === 'warmup' ? 'Calentamiento' : b.section === 'cooldown' ? 'Estiramiento' : 'Bloque');
        const toDay = () => select({ k: 'day', w, d });
        card = {
          icon: ICONS.block,
          title,
          // Where we are: the day › its rutina › the variant (when the rutina has any) › this block.
          crumbs: [
            { label: `Semana ${w + 1}`, onClick: () => select({ k: 'week', w }) },
            { label: `Día ${d + 1} · ${wk.name || 'Rutina'}`, onClick: toDay },
            ...(hasVariants(wk)
              ? [
                  {
                    label: variantsLabel(bv, 'Sin etiqueta'),
                    onClick: () => {
                      toDay();
                      setOpenAlt({ day: day.key, v: bv.key });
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
                onChange={(p) => patchBlock(wk.key, bv.key, b.key, p)}
                catalog={catalog}
                exerciseMedia={exerciseMedia}
                onRemove={() => void removeBlock(wk.key, bv.key, b.key)}
                onUnlink={b.savedBlockId ? () => unlinkBlock(wk.key, bv.key, b.key) : undefined}
                onPickSaved={!b.savedBlockId ? () => setPickingSaved({ w, d, vkey: bv.key, blockKey: b.key }) : undefined}
                onCatalogChanged={() => void refetch()}
              />
            </>
          ),
          history: b.savedBlockId ? { kind: 'saved_block', ownerId: b.savedBlockId } : b.id ? { kind: 'block', ownerId: b.id } : null,
          menu: blockMenu(b, { unlink: () => unlinkBlock(wk.key, bv.key, b.key), pickSaved: () => setPickingSaved({ w, d, vkey: bv.key, blockKey: b.key }), saveAs: () => setNaming({ wkey: wk.key, vkey: bv.key, bkey: b.key, name: b.name ?? '' }), remove: () => void removeBlock(wk.key, bv.key, b.key) }),
        };
      }
    }
    if (!card) {
      if (wk) {
        const shared = sharedWhere(wk, state, day.key);
        const vm = openAlt?.day === day.key ? wk.variants.find((v) => v.key === openAlt.v) : undefined;
        // The rutina's variants (one per place it is done): a click opens that variant (length, muscles, blocks) on the card's second screen.
        const altPanel = (
          <Panel title="Variantes">
            {hasVariants(wk) && (
              <div className="flex flex-col gap-1.5">
                {wk.variants.map((v) => (
                  <VariantRow
                    key={v.key}
                    label={variantsLabel(v, 'Sin etiqueta')}
                    blocks={v.blocks}
                    catalog={catalog}
                    onOpen={() => setOpenAlt({ day: day.key, v: v.key })}
                    action={wk.variants.length > 1 ? { label: v.id ? 'Eliminar' : 'Quitar', onClick: () => void removeVariant(w, d, v.key) } : undefined}
                  />
                ))}
              </div>
            )}
            <NewVariantMenu align="start" options={variantList.filter((t) => !wk.variants.some((v) => v.variantIds.includes(t.id)))} onPick={(id) => addVersion(w, d, id)} onCreate={(name) => addVersionForNew(w, d, name)} />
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
              <WorkoutAppPanel w={wk} onChange={(p) => patchWorkout(wk.key, p)} inProgram />
            </>
          ),
          // A variant opened from the panel: what is its own (its length, the muscles it works, its blocks), with a way back.
          screen: vm
            ? {
                crumbs: [{ label: `Semana ${w + 1}`, onClick: () => select({ k: 'week', w }) }, { label: `Día ${d + 1} · ${wk.name || 'Rutina'}`, onClick: () => setOpenAlt(null) }, { label: variantsLabel(vm, 'Sin etiqueta') }],
                onBack: () => setOpenAlt(null),
                menu: [
                  { label: 'Duplicar variante', onSelect: () => setDuplicating({ w, d, v: vm.key }) },
                  { label: vm.id ? 'Eliminar variante' : 'Quitar variante', danger: true, disabled: wk.variants.length < 2, onSelect: () => void removeVariant(w, d, vm.key) },
                ],
                body: <VariantScreenBody v={vm} extraMuscleIds={wk.extraMuscleIds} catalog={catalog} exerciseMuscles={exerciseMuscles} onBlocks={(blocks) => patchVariant(wk.key, vm.key, { blocks })} onExtraChange={(extraMuscleIds) => patchWorkout(wk.key, { extraMuscleIds })} onOpenBlock={(b) => select({ k: 'block', w, d, v: vm.key, b: b.key })} />,
              }
            : null,
          history: wk.id ? { kind: 'workout', ownerId: wk.id } : null,
          // A rutina used elsewhere is edited globally by default: what changes here changes there too; «Desvincular» makes this day its own copy.
          menu: [
            { label: 'Marcar como descanso', onSelect: () => patchDay(w, d, { isRestDay: true, workoutKey: null }) },
            { label: 'Usar otra rutina', onSelect: () => setPicking({ w, d }) },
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
              {choice('Usar una rutina existente', () => setPicking({ w, d }))}
              {choice('Crear una rutina nueva', () => newRutinaForDay(w, d))}
              {choice('Día de descanso', () => patchDay(w, d, { isRestDay: true, workoutKey: null }))}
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
        status={<VersionBadge status={program.status} draft={draft} revision={revision} current={program.currentRevision} />}
        actions={bar}
        right={<BuilderTools undo={undo} redo={redo} canUndo={canUndo && !working} canRedo={canRedo && !working} onVersions={() => setVersionsOpen(true)} onSettings={() => select({ k: 'program' })} />}
      />
      {leave.dialog}
      <CanvasFrame
        zoom={zoom}
        setZoom={setZoom}
        cardOpen={!!shown}
        working={working}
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
        <HeadNode on={sel?.k === 'program'} onClick={() => select({ k: 'program' })} name={state.name} meta={`${es.difficulty[state.difficulty]} · ${weeks.length} semanas · ${dayCount} días`} cover={state.thumbnailAssetId} coverCrop={state.thumbnailCrop} />
        {weeks.map((week, w) => {
          const f = weekFacts(w);
          return (
            <div key={w} className="flex flex-col items-center">
              <Wire />
              <DashedButton label="Nueva semana" title="Insertar una semana aquí" onClick={() => addWeekAt(w)} />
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
              {/* «Nuevo día» at the end of the week; off once it has its 7 days. */}
              <DashedButton
                label="Nuevo día"
                title={week.length < PROGRAM_WEEK_MAX_DAYS ? 'Agregar un día al final de la semana' : `Una semana tiene como mucho ${PROGRAM_WEEK_MAX_DAYS} días`}
                disabled={week.length >= PROGRAM_WEEK_MAX_DAYS}
                onClick={() => addDay(w)}
              />
              <Wire />
              {/* The week's wire splits into one branch per day: its rutina's node and, under it, its blocks — or, when the rutina has variants (one per place), a fan with one branch per variant («Gym», «Casa»), each with its blocks. */}
              <div className="flex items-start gap-6">
                {week.map((day, d) => {
                  const wk = workoutOf(day);
                  const daySel = sel?.k === 'day' && sel.w === w && sel.d === d;
                  const kind = wk ? 'rutina' : day.isRestDay ? 'rest' : 'empty';
                  // A variant's pill opens that variant itself on the card (its blocks, length and muscles), not the day.
                  const openVariant = (vkey: string) => {
                    setVersionsOpen(false);
                    setStats(null);
                    setSel({ k: 'day', w, d });
                    setOpenAlt({ day: day.key, v: vkey });
                  };
                  /** A variant's blocks chained under it (`wired`: a wire before the first slot; a variant branch draws its own). */
                  const blocksOf = (a: WorkoutDraft, v: VariantDraft, wired: boolean) => (
                    <BlockChain
                      blocks={v.blocks}
                      catalog={catalog}
                      wired={wired}
                      isOn={(b) => sel?.k === 'block' && sel.b === b.key && sel.v === v.key && sel.w === w && sel.d === d}
                      onOpen={(b) => select({ k: 'block', w, d, v: v.key, b: b.key })}
                      tools={(b) => [
                        ...(b.section === 'main' ? [{ label: 'Duplicar bloque', path: TOOL_PATHS.copy, onClick: () => duplicateBlock(a.key, v.key, b.key) }] : []),
                        { label: 'Eliminar bloque', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeBlock(a.key, v.key, b.key) },
                      ]}
                      onAdd={(section) => addBlock(a.key, v.key, section, w, d)}
                      onInsertAfter={(key) => addBlockAfter(a.key, v.key, key, w, d)}
                      onMove={(key, dir) => patchBlocks(a.key, v.key, (blocks) => moveBlock(blocks, key, dir))}
                    />
                  );
                  return (
                    <DayBranch key={day.key} fan={fanPos(d, week.length)} join pill={<Pill>Día {d + 1}</Pill>}>
                      <DayNode
                        on={daySel && !openAlt}
                        onClick={() => (placing ? placeCopy(w, d) : select({ k: 'day', w, d }))}
                        target={!!placing}
                        kind={kind}
                        name={wk ? wk.name || 'Sin nombre' : day.isRestDay ? 'Descanso' : 'Día vacío'}
                        meta=""
                        cover={wk?.thumbnailAssetId ?? null}
                        coverCrop={wk?.thumbnailCrop ?? null}
                        shared={!!wk && !!sharedWhere(wk, state, day.key)}
                        tools={[
                          ...(wk?.id ? [{ label: 'Estadísticas', path: TOOL_PATHS.stats, onClick: () => setStats({ workoutId: wk.id!, programDayId: day.id, title: wk.name || 'Rutina', help: `${dayLabel(w, d)}${day.id ? '' : ' (día sin publicar: se cuenta la rutina entera)'}` }) }] : []),
                          { label: 'Copiar día a…', path: TOOL_PATHS.copy, onClick: () => setPlacing({ w, d }) },
                          { label: 'Eliminar día', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeDay(w, d) },
                        ]}
                      />
                      {/* «Nueva variante» under the rutina, like «Nuevo día» under the week: the same rutina for another place. */}
                      {wk && (
                        <>
                          <Wire />
                          <NewVariantMenu
                            options={variantList.filter((t) => !wk.variants.some((v) => v.variantIds.includes(t.id)))}
                            onPick={(id) => addVersion(w, d, id)}
                            onCreate={(name) => addVersionForNew(w, d, name)}
                          />
                        </>
                      )}
                      {/* With variants, a branch per variant; a lone variant without a tag chains its blocks straight under the button. */}
                      {wk && hasVariants(wk) ? (
                        <>
                          <Wire />
                          <div className="flex items-start gap-6">
                            {wk.variants.map((v, i) => (
                              <DayBranch
                                key={v.key}
                                fan={fanPos(i, wk.variants.length)}
                                join
                                pill={
                                  <VariantPill
                                    names={variantNamesOf(v)}
                                    fallback="Sin etiqueta"
                                    on={(daySel && openAlt?.v === v.key) || (sel?.k === 'block' && sel.w === w && sel.d === d && sel.v === v.key)}
                                    onClick={() => openVariant(v.key)}
                                    // What the variant's screen offers under «···», on the canvas too; the last variant has no bin (a rutina always has one).
                                    tools={[
                                      { label: 'Duplicar variante', path: TOOL_PATHS.copy, onClick: () => setDuplicating({ w, d, v: v.key }) },
                                      ...(wk.variants.length > 1 ? [{ label: v.id ? 'Eliminar variante' : 'Quitar variante', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeVariant(w, d, v.key) }] : []),
                                    ]}
                                  />
                                }
                              >
                                {blocksOf(wk, v, false)}
                              </DayBranch>
                            ))}
                          </div>
                        </>
                      ) : wk ? (
                        blocksOf(wk, wk.variants[0]!, true)
                      ) : null}
                    </DayBranch>
                  );
                })}
              </div>
            </div>
          );
        })}
        <Wire />
        <DashedButton label="Nueva semana" onClick={() => addWeekAt(weeks.length)} />
      </CanvasFrame>

      <RutinaPicker open={!!picking} onClose={() => setPicking(null)} onPick={(wl) => picking && void useExisting(picking.w, picking.d, wl)} current={picking ? (workoutOf(dayOf(picking.w, picking.d))?.id ?? null) : null} />
      <SavedBlockPicker
        open={!!pickingSaved}
        onClose={() => setPickingSaved(null)}
        onPick={(s) => {
          if (!pickingSaved) return;
          const wk = workoutOf(dayOf(pickingSaved.w, pickingSaved.d));
          if (wk) linkSavedBlock(wk.key, pickingSaved.vkey, pickingSaved.blockKey, s);
        }}
        exclude={pickingSaved ? (workoutOf(dayOf(pickingSaved.w, pickingSaved.d))?.variants.find((v) => v.key === pickingSaved.vkey)?.blocks.map((b) => b.savedBlockId).filter((x): x is string => !!x) ?? []) : []}
      />
      {duplicating && (() => {
        const wk = workoutOf(dayOf(duplicating.w, duplicating.d));
        const src = wk?.variants.find((v) => v.key === duplicating.v);
        if (!wk || !src) return null;
        const taken = wk.variants.flatMap((v) => v.variantIds);
        return (
          <VariantDialog
            title={`Duplicar ${variantsLabel(src, 'la variante')}`}
            intro="La copia nace con los mismos bloques. Elige para qué variante es."
            options={variantList.filter((t) => !taken.includes(t.id))}
            onClose={() => setDuplicating(null)}
            onPick={(id) => {
              setDuplicating(null);
              addVersion(duplicating.w, duplicating.d, id, src);
            }}
            onCreate={async (name) => {
              await addVersionForNew(duplicating.w, duplicating.d, name, src);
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
            void saveAsBlock(naming.wkey, naming.vkey, naming.bkey, name);
            setNaming(null);
          }}
        />
      )}
      {moveAsk && (
        <MoveDialog
          total={program.onOlderRevision}
          preview={moveAsk.preview}
          kind="program"
          version={draft?.name}
          onClose={() => setMoveAsk(null)}
          onPublish={(moveMembers) => {
            setMoveAsk(null);
            publish.mutate({ moveMembers });
          }}
        />
      )}
      {conflict && (
        <RutinaConflictsDialog
          conflicts={conflict.conflicts}
          confirmLabel={state.status === 'published' || conflict.sent.status ? 'Publicar' : 'Guardar'}
          onClose={() => setConflict(null)}
          onConfirm={(choices) => {
            setConflict(null);
            publish.mutate({ ...conflict.sent, choices: { ...conflict.sent.choices, ...choices } });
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
        const wk = day.workoutKey ? (state.workouts[day.workoutKey] ?? null) : null;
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
            <span className={cn('flex-1 truncate text-[13px]', wk ? 'font-semibold text-ink' : day.isRestDay ? 'text-ink-3' : 'font-semibold text-accent-dark')}>{wk ? wk.name || 'Sin nombre' : day.isRestDay ? 'Descanso' : 'Vacío'}</span>
            {wk && wk.variants.length > 1 && <span className="text-[12px] text-ink-3">{wk.variants.length} variantes</span>}
            <span className="font-mono text-[12px] text-ink-3">{wk ? fmtMinutes(workoutDuration(wk, catalog)) : ''}</span>
          </button>
        );
      })}
      <span className="sr-only">Semana {w + 1}</span>
    </div>
  );
}

/** Publishing with members on older versions: leave them, or pass them to the new one. */
export function MoveDialog({ total: n, preview = null, kind, version, onClose, onPublish }: { /** How many people are on older versions. */ total: number; /** What moving a program's members would do, once known. */ preview?: MovePreview | null; kind: 'program' | 'skill'; /** The name of the version being published. */ version?: string; onClose: () => void; onPublish: (moveMembers: boolean) => void }) {
  const [choice, setChoice] = useState<'leave' | 'move'>('leave');
  return (
    <Dialog open onClose={onClose} title={version ? `¿Publicar ${version}?` : '¿Publicar esta versión?'} className="max-w-lg">
      <div className="flex flex-col gap-4 px-5 py-4 text-[13.5px] text-ink-2">
        <p>
          Quienes empiecen a partir de ahora harán esta versión. {n} {n === 1 ? 'persona está' : 'personas están'} haciendo {kind === 'program' ? 'el programa' : 'el skill'} en este momento.
        </p>
        {(
          [
            ['leave', 'Mantener la versión en curso', 'Se termina como se empezó. Es lo más seguro, y el cambio se puede hacer después desde la app.'],
            [
              'move',
              'Mover a esta versión',
              kind === 'program'
                ? !preview
                  ? 'Lo hecho se conserva y se continúa con los días de esta versión.'
                  : `${preview.same} en el mismo día · ${preview.advance} ${preview.advance === 1 ? 'avanza' : 'avanzan'} al siguiente día · ${preview.finish} ${preview.finish === 1 ? 'termina' : 'terminan'} el programa`
                : 'Los niveles ya abiertos se conservan y se continúa con los de esta versión.',
            ],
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
export async function applySavedEdits(state: { workouts: Record<string, WorkoutDraft> } | { levels: { workout: WorkoutDraft | null }[] }, catalog: Catalog) {
  const { blockInput } = await import('./model');
  const drafts = 'workouts' in state ? Object.values(state.workouts) : state.levels.flatMap((l) => l.workout ?? []);
  const done = new Set<string>();
  for (const w of drafts) {
    for (const b of allBlocksOf(w)) {
      if (!b.savedBlockId || !b.editingSaved || done.has(b.savedBlockId)) continue;
      done.add(b.savedBlockId);
      const input = blockInput({ ...b, savedBlockId: null }, catalog);
      await api.savedBlocks.update(b.savedBlockId, { sourceText: input.sourceText, format: input.format, groups: input.groups, videoAssetId: input.videoAssetId, goals: input.goals });
    }
  }
}
