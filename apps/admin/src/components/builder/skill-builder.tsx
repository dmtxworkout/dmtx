'use client';

// The skill page: the skill at the top, its levels as branches (each one a
// rutina) and their blocks under them; levels and goals are pinned by the skill's
// revision when published. Saving follows use-versioning: a published skill is
// never saved onto — its changes go to a new version, published apart.
import { useRouter } from 'next/navigation';
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ContentStatus, Difficulty, Draft, MovePreview, RevisionDetail, SavedBlockListItem, Skill, SkillDraftInput, SkillRevisionSnapshot } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dropdown } from '@/components/ui/dropdown';
import { Switch } from '@/components/ui/switch';
import { MediaField } from '@/components/media-field';
import { RichTextField } from '@/components/rich-text';
import { toast } from '@/components/ui/toast';
import { confirm } from '@/components/ui/confirm';
import { useCatalog } from './catalog';
import { BlockEditor, SaveBlockDialog, blockMenu } from './block-editor';
import { blockFromApi, blockInput, copyBlockDraft, copyVariantDraft, hydrateLinkedBlocks, insertBlock, insertBlockAfter, isOrphanLinked, linkedBlockDraft, moveBlock, newBlockDraft, newKey, newWorkoutDraft, skillFromApi, skillFromRevision, type BlockDraft, type LevelDraft, type SkillState } from './model';
import { BlockChain, DayBranch, DayNode, HeadNode, Pill, TOOL_PATHS, fanPos } from './nodes';
import { MoveDialog, applySavedEdits } from './program-builder';
import { BuilderTools, EditorCard, HISTORY_ITEM, versionsCard, type CardSpec } from './builder-tools';
import { VariantRow, VariantScreenBody } from './variant-screen';
import type { VersionSource } from './revision-history';
import { STATS_ICON, StatsBody, type StatsTarget } from './stats-dialog';
import { useLeaveGuard, useVersioning, versionActions } from './use-versioning';
import { useUndoable } from './use-undoable';
import { SavedBlockPicker } from './saved-block-picker';
import { CanvasFrame, DashedButton, Field, ICONS, Panel, PlusDot, Row, TopBar, Wire, inputClass } from './ui';
import { difficultyOptions, statusOptions } from './workout-panels';
import { stampedName } from '@/lib/utils';

type Sel = { k: 'skill' } | { k: 'level'; l: number } | { k: 'block'; l: number; b: string };

const skillInput = (s: SkillState, catalog: Parameters<typeof blockInput>[1]) => ({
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
  levels: s.levels.map((l) => ({ id: l.id, name: l.name, description: l.description || null, blocks: blocksOfLevel(l).map((b) => blockInput(b, catalog)) })),
});

/** A level's rutina has one variant: its blocks are the level's. */
const blocksOfLevel = (l: LevelDraft): BlockDraft[] => l.workout.variants[0]?.blocks ?? [];

export function SkillBuilder({ skill, draft, revision = null, openSettings = false }: { skill: Skill; /** Opens on the skill's settings card (a skill just created). */ openSettings?: boolean; /** The version in progress on the canvas (`?v=` in the URL), or the live one. */ draft: Draft | null; /** A published version on the canvas (`?r=`): read like the live one, saved only as a new version. */ revision?: RevisionDetail | null }) {
  const draftPayload = (draft?.payload as SkillDraftInput | undefined) ?? null;
  const revisionSnapshot = (revision?.snapshot as SkillRevisionSnapshot | undefined) ?? null;
  /** What the canvas shows at open: the draft, the published version asked for, or the live one. */
  const initialState = () => (draftPayload ? skillFromApi(skill, draftPayload) : revisionSnapshot ? skillFromRevision(skill, revisionSnapshot) : skillFromApi(skill, null));
  const router = useRouter();
  const qc = useQueryClient();
  const { catalog, exerciseMuscles, exerciseMedia, ready, refetch } = useCatalog();
  const { state: s, setState: setS, reset, undo, redo, canUndo, canRedo } = useUndoable<SkillState>(initialState);
  const [sel, setSel] = useState<Sel | null>(openSettings ? { k: 'skill' } : null);
  const [zoom, setZoom] = useState(0.7);
  // «Usar un bloque guardado» on an empty block of a level: that block becomes a link to the one picked.
  const [pickingSaved, setPickingSaved] = useState<{ l: number; blockKey: string } | null>(null);
  // «Guardar como bloque guardado» on a level's block: which one and the name proposed.
  const [naming, setNaming] = useState<{ l: number; bkey: string; name: string } | null>(null);
  const [moveAsk, setMoveAsk] = useState<MovePreview | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  // «Estadísticas» of a level: shown in the card in the editor's place until a node is clicked.
  const [stats, setStats] = useState<StatsTarget | null>(null);
  // The level's rutina open on the card's second screen (its blocks and length).
  const [openAlt, setOpenAlt] = useState(false);
  const select = (s: Sel | null) => {
    setOpenAlt(false);
    setVersionsOpen(false);
    setStats(null);
    setSel(s);
  };
  /** The rutina screen of level `l`, from the panel's row or a crumb. */
  const openRutina = (l: number) => {
    setVersionsOpen(false);
    setStats(null);
    setSel({ k: 'level', l });
    setOpenAlt(true);
  };

  // What is live and what the draft holds, to know when there is something to save; see use-versioning.
  const publishedJson = useMemo(() => (ready ? JSON.stringify(skillInput(revisionSnapshot ? skillFromRevision(skill, revisionSnapshot) : skillFromApi(skill, null), catalog)) : null), [skill, revisionSnapshot, catalog, ready]);
  const draftJson = useMemo(() => (ready && draftPayload ? JSON.stringify(skillInput(skillFromApi(skill, draftPayload), catalog)) : null), [skill, draftPayload, catalog, ready]);
  const payload = useMemo(() => (ready ? skillInput(s, catalog) : null), [s, catalog, ready]);
  const payloadJson = payload ? JSON.stringify(payload) : null;
  const draftRef = draft ? { id: draft.id, name: draft.name, createdAt: draft.createdAt, updatedAt: draft.updatedAt, updatedBy: draft.updatedBy } : null;
  const versioning = useVersioning({ kind: 'skill', ownerId: skill.id, status: skill.status, draft: draftRef, payload, payloadJson, publishedJson, draftJson });

  useEffect(() => {
    const all = s.levels.flatMap(blocksOfLevel);
    if (!ready || !all.some(isOrphanLinked)) return;
    void hydrateLinkedBlocks(all).then((fixed) => {
      if (fixed.size) setS((x) => ({ ...x, levels: x.levels.map((lv) => ({ ...lv, workout: { ...lv.workout, variants: lv.workout.variants.map((v) => ({ ...v, blocks: v.blocks.map((b) => fixed.get(b.key) ?? b) })) } })) }));
    });
  }, [ready, s]);

  const reload = useCallback(async () => {
    const fresh = await api.skills.get(skill.id);
    qc.setQueryData(['skill', skill.id], fresh);
    reset(skillFromApi(fresh, null));
    versioning.reset();
    // Saved or published from a version in progress: it is spent, the live one is what shows now.
    if (draft || revision) router.replace(versioning.href(null));
  }, [skill.id, qc, reset, versioning, draft, revision, router]);
  /** A version in progress goes to the bin (the open one, or another from the panel). */
  const deleteDraft = async (draftId: string) => {
    const name = skill.drafts.find((d) => d.id === draftId)?.name ?? 'esta versión';
    if (!(await confirm({ title: `Eliminar ${name}`, message: 'Se pierde esa versión entera. La publicada no cambia.', confirmLabel: 'Eliminar versión' }))) return;
    await versioning.remove(draftId);
  };
  /** «Copiar»: a new version in progress from a draft, the live one or a published version, then opened. */
  const copyFrom = async (source: VersionSource) => {
    if (source === 'live') return versioning.createFrom(skillInput(skillFromApi(skill, null), catalog));
    if ('draftId' in source) return versioning.createFrom((await api.drafts.get('skill', skill.id, source.draftId)).payload);
    const rev = await api.revisions.get('skill', skill.id, source.revisionId);
    return versioning.createFrom(skillInput(skillFromRevision(skill, rev.snapshot as SkillRevisionSnapshot), catalog));
  };

  const save = useMutation({
    mutationFn: async ({ moveMembers, status }: { moveMembers: boolean; status?: 'published' }) => {
      if (!payload) return;
      await applySavedEdits(s, catalog);
      await api.skills.update(skill.id, { ...payload, ...(status ? { status } : {}), moveMembers, draftId: draft?.id });
    },
    onSuccess: async () => {
      toast(s.status === 'published' ? 'Skill publicado' : 'Skill guardado');
      await reload();
      qc.invalidateQueries({ queryKey: ['skills'] });
      qc.invalidateQueries({ queryKey: ['revisions'] });
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });
  const askAndSave = async () => {
    if (s.status === 'published' && skill.onOlderRevision > 0) {
      const list = await api.revisions.list('skill', skill.id);
      const older = list.revisions.filter((r) => !r.live && !r.deletedAt && r.members > 0);
      const total = older.reduce((n, r) => n + r.members, 0);
      if (total > 0) {
        setMoveAsk({ total, same: total, advance: 0, finish: 0 });
        return;
      }
    }
    save.mutate({ moveMembers: false });
  };

  const publishNow = () => (versioning.mode === 'unpublished' && s.status !== 'published' ? save.mutate({ moveMembers: false, status: 'published' }) : void askAndSave());
  const bar = versionActions({ mode: versioning.mode, unsaved: versioning.unsaved, busy: save.isPending, saving: versioning.saving, draft: draftRef, save: versioning.save, onSaveLive: () => save.mutate({ moveMembers: false }), onPublish: publishNow, onDeleteDraft: () => draft && void deleteDraft(draft.id) });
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
  const patchBlocks = (l: number, fn: (blocks: BlockDraft[]) => BlockDraft[]) => setS((x) => ({ ...x, levels: x.levels.map((lv, i) => (i === l ? { ...lv, workout: { ...lv.workout, variants: lv.workout.variants.map((v, vi) => (vi === 0 ? { ...v, blocks: fn(v.blocks) } : v)) } } : lv)) }));
  const patchBlock = (l: number, bkey: string, p: Partial<BlockDraft>) => patchBlocks(l, (blocks) => blocks.map((b) => (b.key === bkey ? { ...b, ...p } : b)));
  const addLevel = (at: number) => {
    const n = s.levels.length + 1;
    const level: LevelDraft = { key: newKey('lvl'), name: `Nivel ${n}`, description: '', workout: newWorkoutDraft(stampedName('Rutina'), s.difficulty ?? 'beginner', s.status) };
    setS((x) => {
      const levels = [...x.levels];
      levels.splice(at, 0, level);
      return { ...x, levels };
    });
    select({ k: 'level', l: at });
  };
  // «Copiar nivel a…»: a mode (like the program's day copy). The copy — a new level with a copy of the
  // level's rutina, its own blocks copied and its saved blocks linked — goes after the level clicked, or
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
      workout: { ...src.workout, key: newKey('new'), id: undefined, name: `${s.name} · ${name}`, createdHere: true, usedIn: { programs: [], skills: [] }, currentRevision: null, variants: src.workout.variants.map((v) => copyVariantDraft(v, v.variantIds)) },
    };
    setS((x) => {
      const levels = [...x.levels];
      levels.splice(at, 0, level);
      return { ...x, levels };
    });
    setPlacing(null);
  };
  const removeLevel = async (l: number) => {
    if (!(await confirm({ title: `Eliminar «${s.levels[l]!.name}»`, message: 'El nivel y su rutina desaparecen del skill. El progreso de quien lo tenía abierto se conserva por id.', confirmLabel: 'Eliminar nivel' }))) return;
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
  const addBlock = (l: number, section: BlockDraft['section']) => {
    const b = newBlockDraft(section);
    patchBlocks(l, (blocks) => insertBlock(blocks, b));
    select({ k: 'block', l, b: b.key });
  };
  const addBlockAfter = (l: number, afterKey: string | null) => {
    const b = newBlockDraft('main');
    patchBlocks(l, (blocks) => insertBlockAfter(blocks, afterKey, b));
    select({ k: 'block', l, b: b.key });
  };
  const linkSaved = (l: number, bkey: string, sb: SavedBlockListItem) => {
    const b = linkedBlockDraft({ ...sb, usedIn: sb.usedIn.workouts.length + 1 });
    patchBlocks(l, (blocks) => blocks.map((x) => (x.key === bkey ? { ...b, key: bkey, section: x.section } : x)));
  };
  const duplicateBlock = (l: number, bkey: string) => {
    const blocks = blocksOfLevel(s.levels[l]!);
    const at = blocks.findIndex((b) => b.key === bkey);
    if (at < 0) return;
    const copy = copyBlockDraft(blocks[at]!);
    patchBlocks(l, (bs) => [...bs.slice(0, at + 1), copy, ...bs.slice(at + 1)]);
  };
  const removeBlock = async (l: number, bkey: string) => {
    const b = blocksOfLevel(s.levels[l]!).find((x) => x.key === bkey);
    if (!(await confirm({ title: 'Eliminar este bloque', message: b?.savedBlockId ? 'El bloque guardado deja de estar en este nivel; sigue existiendo en Bloques guardados.' : 'El bloque desaparece del nivel.', confirmLabel: 'Eliminar' }))) return;
    patchBlocks(l, (blocks) => blocks.filter((x) => x.key !== bkey));
    if (sel?.k === 'block' && sel.b === bkey) select(null);
  };
  // «Desvincular»: a copy of the saved block's content, made here. It reaches the server with the draft / on publish, never before.
  const unlink = (l: number, bkey: string) => {
    patchBlocks(l, (blocks) => blocks.map((x) => (x.key === bkey ? { ...x, savedBlockId: null, savedBlock: null, editingSaved: false, currentRevision: null, name: x.name ?? x.savedBlock?.name ?? null } : x)));
  };
  const saveAs = async (l: number, bkey: string, name: string) => {
    const lv = s.levels[l]!;
    const b = blocksOfLevel(lv).find((x) => x.key === bkey)!;
    try {
      if (lv.workout.id && b.id) {
        const fresh = await api.workouts.saveBlock(lv.workout.id, b.id, name);
        const fb = fresh.variants.flatMap((v) => v.blocks).find((x) => x.id === b.id);
        if (fb) patchBlocks(l, (blocks) => blocks.map((x) => (x.key === bkey ? { ...blockFromApi(fb), key: bkey } : x)));
      } else {
        const input = blockInput(b, catalog);
        const saved = await api.savedBlocks.create({ name, sourceText: input.sourceText, format: input.format, groups: input.groups, videoAssetId: input.videoAssetId, goals: input.goals });
        patchBlocks(l, (blocks) => blocks.map((x) => (x.key === bkey ? { ...x, savedBlockId: saved.id, savedBlock: { id: saved.id, name: saved.name, usedIn: 1 }, currentRevision: saved.currentRevision } : x)));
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
            <MediaField kind="image" variant="bar" label="Horizontal" aspect="16:9" value={s.thumbnailAssetId} onChange={(id) => patch({ thumbnailAssetId: id, thumbnailCrop: id ? s.thumbnailCrop : null })} crop={s.thumbnailCrop} onCropChange={(thumbnailCrop) => patch({ thumbnailCrop })} />
            <MediaField kind="image" variant="bar" label="Vertical" aspect="9:16" value={s.posterAssetId} onChange={(id) => patch({ posterAssetId: id, posterCrop: id ? s.posterCrop : null })} crop={s.posterCrop} onCropChange={(posterCrop) => patch({ posterCrop })} />
          </Panel>
          <Panel title="Estado">
            <Dropdown value={s.status} options={statusOptions} onChange={(status: ContentStatus) => patch({ status })} aria-label="Estado" />
            <Row label={es.fields.featured} hint={es.fields.featuredHint}>
              <Switch checked={s.featured} onChange={(featured) => patch({ featured })} label={es.fields.featured} />
            </Row>
            <Row label="Dificultad">
              <Dropdown value={s.difficulty} options={difficultyOptions} onChange={(difficulty: Difficulty) => patch({ difficulty })} aria-label="Dificultad" className="w-40" placeholder="Sin dificultad" />
            </Row>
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
    const lvBlocks = blocksOfLevel(lv);
    if (sel.k === 'block') {
      const b = lvBlocks.find((x) => x.key === sel.b);
      if (b) {
        const title = b.savedBlock?.name || b.name?.trim() || (b.section === 'warmup' ? 'Calentamiento' : b.section === 'cooldown' ? 'Estiramiento' : 'Bloque');
        card = {
          icon: ICONS.block,
          title,
          // Where we are: the level › its rutina › this block.
          crumbs: [{ label: `Nivel ${l + 1} · ${lv.name}`, onClick: () => select({ k: 'level', l }) }, { label: 'Rutina', onClick: () => openRutina(l) }, { label: title }],
          body: (
            <BlockEditor
              key={b.key}
              block={b}
              onChange={(p) => patchBlock(l, b.key, p)}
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
      const goals = lvBlocks.flatMap((b) => b.goals);
      const levelLabel = `Nivel ${l + 1} · ${lv.name}`;
      card = {
        icon: ICONS.level,
        title: lv.name,
        crumbs: [{ label: levelLabel }],
        body: (
          <>
            <Panel>
              <Field label="Nombre del nivel" htmlFor={`l-${lv.key}`}>
                <input id={`l-${lv.key}`} value={lv.name} onChange={(e) => patchLevel(l, { name: e.target.value, workout: { ...lv.workout, name: `${s.name} · ${e.target.value}` } })} className={inputClass} />
              </Field>
              <Field label="Descripción">
                <RichTextField value={lv.description} onChange={(description) => patchLevel(l, { description })} placeholder="Qué se trabaja en este nivel…" />
              </Field>
            </Panel>
            {/* The level's rutina: its blocks and length on the card's second screen, like a variant on the program's day. */}
            <Panel>
              <VariantRow label="Rutina" blocks={lvBlocks} catalog={catalog} onOpen={() => setOpenAlt(true)} />
            </Panel>
            <Panel title={isLast ? 'Meta final del skill' : 'Para pasar al siguiente nivel'}>
              {goals.length ? (
                <ul className="flex flex-col gap-1 text-[13px] text-ink">
                  {goals.map((g, i) => (
                    <li key={i}>
                      ✓ {g.exerciseName} · {g.metric === 'load_kg' ? `${g.reps ?? 1} reps @ ${g.value} kg` : `${g.value} ${g.metric === 'reps' ? 'reps' : g.metric === 'time_seconds' ? 'seg' : 'm'}`}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[12.5px] text-ink-3">{isLast ? 'Opcional: el último nivel no desbloquea otro.' : 'Sin objetivo todavía: ábrelo en un bloque, pestaña «Objetivo». Un nivel sin objetivo no deja publicar.'}</p>
              )}
            </Panel>
          </>
        ),
        screen: openAlt
          ? {
              crumbs: [{ label: levelLabel, onClick: () => setOpenAlt(false) }, { label: 'Rutina' }],
              onBack: () => setOpenAlt(false),
              body: <VariantScreenBody v={lv.workout.variants[0]!} catalog={catalog} exerciseMuscles={exerciseMuscles} muscles={false} onBlocks={(blocks) => patchBlocks(l, () => blocks)} onOpenBlock={(b) => select({ k: 'block', l, b: b.key })} />,
            }
          : null,
        menu: [
          { label: 'Subir', disabled: l === 0, onSelect: () => moveLevel(l, -1) },
          { label: 'Bajar', disabled: isLast, onSelect: () => moveLevel(l, 1) },
          { label: 'Copiar nivel a…', onSelect: () => setPlacing(l) },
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
        actions={bar}
        right={<BuilderTools undo={undo} redo={redo} canUndo={canUndo} canRedo={canRedo} onVersions={() => setVersionsOpen(true)} onSettings={() => select({ k: 'skill' })} />}
      />
      {leave.dialog}
      <CanvasFrame
        zoom={zoom}
        setZoom={setZoom}
        cardOpen={!!shown}
        card={shown && <EditorCard card={shown} catalog={catalog} onClose={() => select(null)} onRestored={() => void reload()} />}
        banner={
          placing !== null && (
            <>
              <span className="min-w-0 truncate">
                Copiando <span className="font-semibold">{s.levels[placing]?.name ?? 'el nivel'}</span>: haz clic en el nivel tras el que va, o en «Copiar aquí» para ponerlo al final
              </span>
              <button type="button" onClick={() => setPlacing(null)} className="shrink-0 rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold hover:bg-white/25">
                Cancelar
              </button>
            </>
          )
        }
      >
        <HeadNode on={sel?.k === 'skill'} onClick={() => select({ k: 'skill' })} name={s.name} meta={`${s.difficulty ? `${es.difficulty[s.difficulty]} · ` : ''}${s.levels.length} ${s.levels.length === 1 ? 'nivel' : 'niveles'}`} cover={s.thumbnailAssetId} />
        <Wire />
        {/* The skill's wire splits into one branch per level, plus a dashed one to «Nuevo nivel». */}
        <div className="flex items-start gap-6">
          {s.levels.map((lv, l) => (
            <DayBranch key={lv.key} fan={fanPos(l, s.levels.length + 1)} pill={<Pill>Nivel {l + 1}</Pill>}>
              <DayNode
                on={sel?.k === 'level' && sel.l === l}
                onClick={() => (placing !== null ? placeCopy(l) : select({ k: 'level', l }))}
                target={placing !== null}
                kind="rutina"
                name={lv.name}
                meta={blocksOfLevel(lv).length ? '' : 'Sin bloques'}
                cover={null}
                // What the level's «···» offers, on the canvas too: the levels run left to right here, so Subir / Bajar are arrows along the row.
                tools={[
                  ...(l > 0 ? [{ label: 'Mover a la izquierda', path: TOOL_PATHS.left, onClick: () => moveLevel(l, -1) }] : []),
                  ...(l < s.levels.length - 1 ? [{ label: 'Mover a la derecha', path: TOOL_PATHS.right, onClick: () => moveLevel(l, 1) }] : []),
                  ...(lv.workout.id ? [{ label: 'Estadísticas', path: TOOL_PATHS.stats, onClick: () => setStats({ workoutId: lv.workout.id!, title: lv.name }) }] : []),
                  { label: 'Copiar nivel a…', path: TOOL_PATHS.copy, onClick: () => setPlacing(l) },
                  { label: 'Eliminar nivel', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeLevel(l) },
                ]}
              />
              <BlockChain
                blocks={blocksOfLevel(lv)}
                catalog={catalog}
                isOn={(b) => sel?.k === 'block' && sel.l === l && sel.b === b.key}
                onOpen={(b) => select({ k: 'block', l, b: b.key })}
                tools={(b) => [
                  ...(b.section === 'main' ? [{ label: 'Duplicar bloque', path: TOOL_PATHS.copy, onClick: () => duplicateBlock(l, b.key) }] : []),
                  { label: 'Eliminar bloque', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeBlock(l, b.key) },
                ]}
                onAdd={(section) => addBlock(l, section)}
                onInsertAfter={(key) => addBlockAfter(l, key)}
                onMove={(key, dir) => patchBlocks(l, (blocks) => moveBlock(blocks, key, dir))}
              />
            </DayBranch>
          ))}
          <DayBranch
            fan={fanPos(s.levels.length, s.levels.length + 1)}
            dashed
            pill={
              // An unseen pill keeps the button level with the levels' nodes.
              <span className="invisible" aria-hidden>
                <Pill>Nivel</Pill>
              </span>
            }
          >
            <DashedButton label={placing !== null ? 'Copiar aquí' : 'Nuevo nivel'} onClick={() => (placing !== null ? placeCopy(null) : addLevel(s.levels.length))} />
          </DayBranch>
        </div>
      </CanvasFrame>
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
          preview={moveAsk}
          kind="skill"
          onClose={() => setMoveAsk(null)}
          onPublish={(moveMembers) => {
            setMoveAsk(null);
            save.mutate({ moveMembers });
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
            {error && <p className="text-[13px] text-red-600">{error}</p>}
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
