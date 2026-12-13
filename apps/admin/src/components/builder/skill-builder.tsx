'use client';

// The skill page: the skill at the top, its levels as branches (each one a
// rutina) and their blocks under them; levels and goals are pinned by the skill's
// revision when published. Saving follows use-versioning: a published skill is
// never saved onto — its changes go to a new version, published apart.
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ContentStatus, Difficulty, MovePreview, SavedBlockListItem, Skill } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { Button } from '@/components/ui/button';
import { Dropdown } from '@/components/ui/dropdown';
import { Switch } from '@/components/ui/switch';
import { MediaField } from '@/components/media-field';
import { RichTextField } from '@/components/rich-text';
import { toast } from '@/components/ui/toast';
import { confirm } from '@/components/ui/confirm';
import { useCatalog } from './catalog';
import { BlockEditor } from './block-editor';
import { blockFromApi, blockInput, copyBlockDraft, fmtMinutes, hydrateLinkedBlocks, isOrphanLinked, linkedBlockDraft, newBlockDraft, newKey, newWorkoutDraft, skillFromApi, workoutDuration, type BlockDraft, type LevelDraft, type SkillState } from './model';
import { AddBlockMenu, BlockNode, DayBranch, DayNode, HeadNode, Pill, TOOL_PATHS, fanPos } from './nodes';
import { MoveDialog, applySavedEdits } from './program-builder';
import { BuilderTools, EditorCard, versionsCard, type CardSpec } from './builder-tools';
import { STATS_ICON, StatsBody, type StatsTarget } from './stats-dialog';
import { useLeaveGuard, useVersioning, versionActions } from './use-versioning';
import { useUndoable } from './use-undoable';
import { SavedBlockPicker } from './saved-block-picker';
import { CanvasFrame, DashedButton, Field, ICONS, Panel, PlusDot, Row, TopBar, Wire, inputClass } from './ui';
import { difficultyOptions, statusOptions } from './workout-panels';

type Sel = { k: 'skill' } | { k: 'level'; l: number } | { k: 'block'; l: number; b: string };

const orderBlocks = (blocks: BlockDraft[]) => [...blocks.filter((b) => b.section === 'warmup'), ...blocks.filter((b) => b.section === 'main'), ...blocks.filter((b) => b.section === 'cooldown')];
function insertBlock(blocks: BlockDraft[], b: BlockDraft): BlockDraft[] {
  if (b.section === 'warmup') return [b, ...blocks];
  if (b.section === 'cooldown') return [...blocks, b];
  const at = blocks.findIndex((x) => x.section === 'cooldown');
  return at < 0 ? [...blocks, b] : [...blocks.slice(0, at), b, ...blocks.slice(at)];
}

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
  levels: s.levels.map((l) => ({ id: l.id, name: l.name, description: l.description || null, blocks: l.workout.blocks.map((b) => blockInput(b, catalog)) })),
});

export function SkillBuilder({ skill }: { skill: Skill }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { catalog, exerciseMedia, ready, refetch } = useCatalog();
  const { state: s, setState: setS, reset, undo, redo, canUndo, canRedo } = useUndoable<SkillState>(() => skillFromApi(skill));
  const [sel, setSel] = useState<Sel | null>(null);
  const [zoom, setZoom] = useState(0.7);
  const [pickingSaved, setPickingSaved] = useState<number | null>(null);
  const [moveAsk, setMoveAsk] = useState<MovePreview | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  // The versions card can put the published version on the canvas while a draft exists.
  const [showLive, setShowLive] = useState(false);
  // «Estadísticas» of a level: shown in the card in the editor's place until a node is clicked.
  const [stats, setStats] = useState<StatsTarget | null>(null);
  const select = (s: Sel | null) => {
    setVersionsOpen(false);
    setStats(null);
    setSel(s);
  };

  // What is live and what the draft holds, to know when there is something to save; see use-versioning.
  const publishedJson = useMemo(() => (ready ? JSON.stringify(skillInput(skillFromApi({ ...skill, draft: null }), catalog)) : null), [skill, catalog, ready]);
  const draftJson = useMemo(() => (ready && skill.draft ? JSON.stringify(skillInput(skillFromApi(skill), catalog)) : null), [skill, catalog, ready]);
  const payload = useMemo(() => (ready ? skillInput(s, catalog) : null), [s, catalog, ready]);
  const payloadJson = payload ? JSON.stringify(payload) : null;
  const versioning = useVersioning({ status: skill.status, hasDraft: !!skill.draft && !showLive, revisionNumber: skill.currentRevision?.number ?? null, payload, payloadJson, publishedJson, draftJson, saveDraft: (p) => api.skills.saveDraft(skill.id, p) });

  useEffect(() => {
    const all = s.levels.flatMap((lv) => lv.workout.blocks);
    if (!ready || !all.some(isOrphanLinked)) return;
    void hydrateLinkedBlocks(all).then((fixed) => {
      if (fixed.size) setS((x) => ({ ...x, levels: x.levels.map((lv) => ({ ...lv, workout: { ...lv.workout, blocks: lv.workout.blocks.map((b) => fixed.get(b.key) ?? b) } })) }));
    });
  }, [ready, s]);

  const reload = useCallback(async () => {
    const fresh = await api.skills.get(skill.id);
    qc.setQueryData(['skill', skill.id], fresh);
    reset(skillFromApi(fresh));
    versioning.reset();
    setShowLive(false);
  }, [skill.id, qc, reset, versioning]);
  /** The draft's bin: the whole version in progress goes, the published one shows again. */
  const deleteDraft = async () => {
      if (!(await confirm({ title: `Descartar la versión ${versioning.nextNumber}`, message: 'Se pierde el borrador entero y el skill vuelve a su versión publicada.', confirmLabel: 'Descartar versión' }))) return;
      await api.skills.discardDraft(skill.id);
      await reload();
  };
  const discard = async () => {
    if (versioning.mode === 'draft') return deleteDraft();
    if (!(await confirm({ title: 'Descartar los cambios', message: 'Se pierde lo que no está guardado.', confirmLabel: 'Descartar' }))) return;
    reset(skillFromApi(skill));
  };
  const saveDraft = async (asNew: boolean) => {
    if (asNew && skill.draft && !(await confirm({ title: `Reemplazar la versión ${versioning.nextNumber}`, message: 'Ya hay una versión en borrador. Lo que ves en el lienzo la reemplaza.', confirmLabel: 'Reemplazar' }))) return;
    await versioning.saveDraft(asNew);
    setShowLive(false);
    const fresh = await api.skills.get(skill.id);
    qc.setQueryData(['skill', skill.id], fresh);
  };

  const save = useMutation({
    mutationFn: async ({ moveMembers, status }: { moveMembers: boolean; status?: 'published' }) => {
      if (!payload) return;
      await applySavedEdits(s, catalog);
      await api.skills.update(skill.id, { ...payload, ...(status ? { status } : {}), moveMembers });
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
  const bar = versionActions({ mode: versioning.mode, unsaved: versioning.unsaved, busy: save.isPending, savingDraft: versioning.savingDraft, nextNumber: versioning.nextNumber, saveDraft, onSaveLive: () => save.mutate({ moveMembers: false }), onPublish: publishNow, onDiscardDraft: () => void discard() });
  const leave = useLeaveGuard({ unsaved: versioning.unsaved, save: () => (versioning.mode === 'unpublished' ? save.mutateAsync({ moveMembers: false }) : saveDraft(versioning.mode === 'live')) });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (versioning.mode === 'draft' && versioning.unsaved) void saveDraft(false);
      else if (versioning.mode === 'live' && versioning.unsaved) void saveDraft(true);
      else if (versioning.mode === 'unpublished' && versioning.unsaved) save.mutate({ moveMembers: false });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const patch = (p: Partial<SkillState>) => setS((x) => ({ ...x, ...p }));
  const patchLevel = (l: number, p: Partial<LevelDraft>) => setS((x) => ({ ...x, levels: x.levels.map((lv, i) => (i === l ? { ...lv, ...p } : lv)) }));
  const patchBlocks = (l: number, fn: (blocks: BlockDraft[]) => BlockDraft[]) => setS((x) => ({ ...x, levels: x.levels.map((lv, i) => (i === l ? { ...lv, workout: { ...lv.workout, blocks: fn(lv.workout.blocks) } } : lv)) }));
  const patchBlock = (l: number, bkey: string, p: Partial<BlockDraft>) => patchBlocks(l, (blocks) => blocks.map((b) => (b.key === bkey ? { ...b, ...p } : b)));
  const addLevel = (at: number) => {
    const n = s.levels.length + 1;
    const level: LevelDraft = { key: newKey('lvl'), name: `Nivel ${n}`, description: '', workout: newWorkoutDraft(`${s.name} · Nivel ${n}`, 'gym', s.difficulty ?? 'beginner', s.status) };
    setS((x) => {
      const levels = [...x.levels];
      levels.splice(at, 0, level);
      return { ...x, levels };
    });
    select({ k: 'level', l: at });
  };
  const removeLevel = async (l: number) => {
    if (!(await confirm({ title: `Eliminar «${s.levels[l]!.name}»`, message: 'El nivel y su rutina desaparecen del skill. El progreso de quien lo tenía abierto se conserva por id.', confirmLabel: 'Eliminar nivel' }))) return;
    setS((x) => ({ ...x, levels: x.levels.filter((_, i) => i !== l) }));
    select({ k: 'skill' });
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
  const addSaved = (l: number, sb: SavedBlockListItem) => {
    const b = linkedBlockDraft({ ...sb, usedIn: sb.usedIn.workouts.length + 1 });
    patchBlocks(l, (blocks) => insertBlock(blocks, b));
    select({ k: 'block', l, b: b.key });
  };
  const duplicateBlock = (l: number, bkey: string) => {
    const blocks = s.levels[l]!.workout.blocks;
    const at = blocks.findIndex((b) => b.key === bkey);
    if (at < 0) return;
    const copy = copyBlockDraft(blocks[at]!);
    patchBlocks(l, (bs) => [...bs.slice(0, at + 1), copy, ...bs.slice(at + 1)]);
    select({ k: 'block', l, b: copy.key });
  };
  const removeBlock = async (l: number, bkey: string) => {
    const b = s.levels[l]!.workout.blocks.find((x) => x.key === bkey);
    if (!(await confirm({ title: 'Quitar este bloque', message: b?.savedBlockId ? 'El bloque guardado deja de estar en este nivel; sigue existiendo en Bloques guardados.' : 'El bloque desaparece del nivel.', confirmLabel: 'Quitar' }))) return;
    patchBlocks(l, (blocks) => blocks.filter((x) => x.key !== bkey));
    select({ k: 'level', l });
  };
  // «Desvincular»: a copy of the saved block's content, made here. It reaches the server with the draft / on publish, never before.
  const unlink = (l: number, bkey: string) => {
    patchBlocks(l, (blocks) => blocks.map((x) => (x.key === bkey ? { ...x, savedBlockId: null, savedBlock: null, editingSaved: false, currentRevision: null, name: x.name ?? x.savedBlock?.name ?? null } : x)));
  };
  const saveAs = async (l: number, bkey: string, name: string) => {
    const lv = s.levels[l]!;
    const b = lv.workout.blocks.find((x) => x.key === bkey)!;
    try {
      if (lv.workout.id && b.id) {
        const fresh = await api.workouts.saveBlock(lv.workout.id, b.id, name);
        const fb = fresh.blocks.find((x) => x.id === b.id);
        if (fb) patchBlocks(l, (blocks) => blocks.map((x) => (x.key === bkey ? { ...blockFromApi(fb), key: bkey } : x)));
      } else {
        const input = blockInput(b, catalog);
        const saved = await api.savedBlocks.create({ name, section: b.section, sourceText: input.sourceText, format: input.format, groups: input.groups, videoAssetId: input.videoAssetId, goals: input.goals });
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
      help: 'Ajustes del skill',
      body: (
        <>
          <Panel title="Detalles">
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
          <Button variant="outline" className="self-start text-accent-dark" onClick={() => void remove()}>
            Eliminar skill
          </Button>
        </>
      ),
    };
  } else if ((sel?.k === 'level' || sel?.k === 'block') && s.levels[sel.l]) {
    const l = sel.l;
    const lv = s.levels[l]!;
    const isLast = l === s.levels.length - 1;
    if (sel.k === 'block') {
      const b = lv.workout.blocks.find((x) => x.key === sel.b);
      if (b) {
        card = {
          icon: ICONS.block,
          title: b.savedBlock?.name || b.name?.trim() || (b.section === 'warmup' ? 'Calentamiento' : b.section === 'cooldown' ? 'Estiramiento' : 'Bloque'),
          help: `Nivel ${l + 1} · ${lv.name}`,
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
              onSaveAsBlock={!b.savedBlockId ? (name) => void saveAs(l, b.key, name) : undefined}
              onCatalogChanged={() => void refetch()}
            />
          ),
          history: b.savedBlockId ? { kind: 'saved_block', ownerId: b.savedBlockId } : b.id ? { kind: 'block', ownerId: b.id } : null,
        };
      }
    }
    if (!card) {
      const goals = lv.workout.blocks.flatMap((b) => b.goals);
      card = {
        icon: ICONS.level,
        title: lv.name,
        help: `Nivel ${l + 1} de ${s.levels.length}`,
        body: (
          <>
            <Panel title="Detalles">
              <Field label="Nombre del nivel" htmlFor={`l-${lv.key}`}>
                <input id={`l-${lv.key}`} value={lv.name} onChange={(e) => patchLevel(l, { name: e.target.value, workout: { ...lv.workout, name: `${s.name} · ${e.target.value}` } })} className={inputClass} />
              </Field>
              <Field label="Descripción">
                <RichTextField value={lv.description} onChange={(description) => patchLevel(l, { description })} placeholder="Qué se trabaja en este nivel…" />
              </Field>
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
            <Row label="Duración estimada">
              <span className="font-mono text-[13px] text-ink-2">{fmtMinutes(workoutDuration(lv.workout, catalog))}</span>
            </Row>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => moveLevel(l, -1)} disabled={l === 0}>
                Subir
              </Button>
              <Button variant="outline" onClick={() => moveLevel(l, 1)} disabled={isLast}>
                Bajar
              </Button>
              <Button variant="outline" className="text-accent-dark" onClick={() => void removeLevel(l)}>
                Eliminar nivel
              </Button>
            </div>
          </>
        ),
      };
    }
  }

  const shown = versionsOpen ? versionsCard({
          kind: 'skill',
          ownerId: skill.id,
          catalog,
          draft: skill.draft ? { number: (skill.currentRevision?.number ?? 0) + 1, savedAt: skill.draftUpdatedAt, unsaved: !showLive && versioning.unsaved } : null,
          current: skill.status !== 'published' ? null : showLive || !skill.draft ? 'live' : 'draft',
          onShow: (which) => {
            setShowLive(which === 'live');
            reset(skillFromApi(which === 'live' ? { ...skill, draft: null } : skill));
            setSel(null);
          },
          onCopyLive: skill.status === 'published' && !skill.draft ? () => void saveDraft(true) : undefined,
          onDeleteDraft: skill.draft ? () => void deleteDraft() : undefined,
          onRestored: () => void reload(),
        }) : stats ? { icon: STATS_ICON, title: `Estadísticas · ${stats.title}`, help: stats.help, body: <StatsBody workoutId={stats.workoutId} /> } : card;
  // The name in the top bar carries the version on the canvas: the draft's, or the live one's.
  const shownNumber = versioning.mode === 'draft' && !showLive ? versioning.nextNumber : skill.currentRevision?.number ?? null;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <TopBar
        crumbs={[{ label: 'Skills', href: '/skills' }, { label: `${s.name || 'Skill'}${shownNumber ? ` – v${shownNumber}` : ''}`, title: 'Ver las versiones', onClick: () => setVersionsOpen((v) => !v) }]}
        actions={bar}
        right={<BuilderTools undo={undo} redo={redo} canUndo={canUndo} canRedo={canRedo} onVersions={() => setVersionsOpen(true)} />}
      />
      {leave.dialog}
      <CanvasFrame zoom={zoom} setZoom={setZoom} cardOpen={!!shown} card={shown && <EditorCard card={shown} catalog={catalog} onClose={() => select(null)} onRestored={() => void reload()} />}>
        <HeadNode on={sel?.k === 'skill'} onClick={() => select({ k: 'skill' })} name={s.name} meta={`${s.difficulty ? `${es.difficulty[s.difficulty]} · ` : ''}${s.levels.length} ${s.levels.length === 1 ? 'nivel' : 'niveles'}`} cover={s.thumbnailAssetId} />
        <Wire />
        {/* The skill's wire splits into one branch per level, plus a dashed one to «+ Nuevo nivel». */}
        <div className="flex items-start gap-6">
          {s.levels.map((lv, l) => (
            <DayBranch key={lv.key} fan={fanPos(l, s.levels.length + 1)} pill={<Pill>Nivel {l + 1}</Pill>}>
              <DayNode
                on={sel?.k === 'level' && sel.l === l}
                onClick={() => select({ k: 'level', l })}
                kind="rutina"
                name={lv.name}
                meta={lv.workout.blocks.length ? '' : 'Sin bloques'}
                cover={null}
                tools={[
                  ...(lv.workout.id ? [{ label: 'Estadísticas', path: TOOL_PATHS.stats, onClick: () => setStats({ workoutId: lv.workout.id!, title: lv.name }) }] : []),
                  { label: 'Eliminar nivel', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeLevel(l) },
                ]}
              />
              {orderBlocks(lv.workout.blocks).map((b) => (
                <div key={b.key} className="flex flex-col items-center">
                  <Wire />
                  <BlockNode
                    block={b}
                    catalog={catalog}
                    on={sel?.k === 'block' && sel.l === l && sel.b === b.key}
                    onClick={() => select({ k: 'block', l, b: b.key })}
                    tools={[
                      { label: 'Duplicar bloque', path: TOOL_PATHS.copy, onClick: () => duplicateBlock(l, b.key) },
                      { label: 'Quitar bloque', path: TOOL_PATHS.trash, danger: true, onClick: () => void removeBlock(l, b.key) },
                    ]}
                  />
                </div>
              ))}
              <Wire />
              <AddBlockMenu onAdd={(section) => addBlock(l, section)} onPickSaved={() => setPickingSaved(l)} hasWarmup={lv.workout.blocks.some((b) => b.section === 'warmup')} hasCooldown={lv.workout.blocks.some((b) => b.section === 'cooldown')} />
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
            <DashedButton label="+ Nuevo nivel" onClick={() => addLevel(s.levels.length)} />
          </DayBranch>
        </div>
      </CanvasFrame>
      <SavedBlockPicker open={pickingSaved !== null} onClose={() => setPickingSaved(null)} onPick={(sb) => pickingSaved !== null && addSaved(pickingSaved, sb)} />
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
export function NewSkill() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const create = useMutation({
    mutationFn: () => api.skills.create({ name: 'Nuevo skill', status: 'draft', levels: [] }),
    onSuccess: (sk) => router.replace(`/skills/${sk.id}`),
    onError: () => setFailed(true),
  });
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    create.mutate();
  }, [create]);
  return <div className="flex flex-1 items-center justify-center text-[13px] text-muted">{failed ? es.app.error : 'Creando el skill…'}</div>;
}
