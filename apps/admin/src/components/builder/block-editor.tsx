'use client';

// The floating card's body for a BLOCK: «Texto | Video | Objetivo», the dark
// text editor (one block at a time) or the block's class video, the live
// preview and the saved-block notices («Editar en todas», «Desvincular»). Its
// secondary actions («Usar un bloque guardado…», «Guardar como bloque guardado»,
// «Eliminar bloque») go in the card's «···» menu: `blockMenu` builds them,
// `SaveBlockDialog` asks the saved block's name.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fold, type Catalog } from '@dmtx/core';
import type { SkillGoal } from '@dmtx/schemas';
import type { ActionItem } from '@/components/ui/actions-menu';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { MediaField } from '@/components/media-field';
import { RutinaTextEditor } from '@/components/rutina-text-editor';
import type { ExerciseMedia } from '@/components/rutina-preview';
import { SkillGoals } from '@/components/skill-goals';
import { ExerciseForm } from '@/components/exercise-form';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { GateLink, Seg, SharedGate, inputClass } from './ui';
import { parseBlock, type BlockDraft } from './model';

/** What opening an exercise from a block's text needs: which one, and what to do when it is saved. */
export interface ExerciseEditRequest {
  id: string;
  /** For the crumb, as the catalog names it. */
  name: string;
  /** The name changed: the block's text is rewritten by whoever owns it. */
  onRenamed: (oldName: string, newName: string) => void;
  onCatalogChanged?: () => void;
}

/**
 * Where the block editor sits in a builder's floating card, the card takes
 * the exercise on its second screen (crumbs «… / Core / Plancha», a way back);
 * without a card (the saved block's page) the editor opens a dialog itself.
 */
export const ExerciseEditContext = createContext<((req: ExerciseEditRequest) => void) | null>(null);

/**
 * The exercise's full form, loaded by id, for the card's second screen or the
 * dialog. Saved: the catalog reloads; renamed: the caller rewrites its text and
 * the old name stays as an alias so other blocks and rutinas keep resolving.
 */
export function ExerciseEditBody({ req, onDone }: { req: ExerciseEditRequest; onDone: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['exercise', req.id], queryFn: () => api.exercises.get(req.id) });
  if (!q.data) return <div className="p-8 text-center text-sm text-ink-3">Cargando…</div>;
  const previous = q.data;
  return (
    <ExerciseForm
      key={previous.id}
      embedded
      exercise={previous}
      onCancel={onDone}
      onSaved={(saved) => {
        onDone();
        qc.invalidateQueries({ queryKey: ['exercises'] });
        req.onCatalogChanged?.();
        if (saved.name.trim() === previous.name.trim()) return;
        req.onRenamed(previous.name, saved.name);
        if (!saved.aliases.map(fold).includes(fold(previous.name))) {
          api.exercises
            .update(saved.id, { aliases: [...saved.aliases, previous.name] })
            .then(() => qc.invalidateQueries({ queryKey: ['exercises'] }))
            .catch(() => undefined);
        }
      }}
    />
  );
}

export interface BlockEditorProps {
  block: BlockDraft;
  onChange: (patch: Partial<BlockDraft>) => void;
  catalog: Catalog;
  exerciseMedia: ExerciseMedia;
  /** A skill level's block: its goals unlock the next level. */
  goalsKind?: 'rutina' | 'level';
  isLastLevel?: boolean;
  /** The block's name is edited here for a main block (the warm-up and the stretch have none). */
  onRemove?: () => void;
  /** For a linked block still read-only: the gate's «Desvincular» (once it is being edited, the card's «···» menu carries it: `blockMenu`). */
  onUnlink?: () => void;
  /** An own block still empty may link a saved block instead of being written: a button beside the tabs (and the same entry in the «···» menu). */
  onPickSaved?: () => void;
  /** The exercise catalog changed (one was created from the editor). */
  onCatalogChanged?: () => void;
  /** The name is edited elsewhere (a saved block's page). */
  hideName?: boolean;
  /** Open on «Objetivo» (from the level's «Agregar objetivo»). */
  openGoal?: boolean;
}

export function BlockEditor({ block, onChange, catalog, exerciseMedia: _exerciseMedia, goalsKind = 'rutina', isLastLevel = false, onRemove, onUnlink, onPickSaved, onCatalogChanged, hideName = false, openGoal = false }: BlockEditorProps) {
  const [tab, setTab] = useState<'text' | 'video' | 'goal'>(openGoal ? 'goal' : block.mode === 'video' && !block.text.trim() ? 'video' : 'text');
  const [creating, setCreating] = useState<string | null>(null);
  // A recognised exercise is edited from the text (a click on its name) with the full form:
  // on the card's second screen when there is one, else in a dialog here.
  const openInCard = useContext(ExerciseEditContext);
  const [editing, setEditing] = useState<ExerciseEditRequest | null>(null);
  const latest = useRef({ block, onChange, onCatalogChanged });
  useEffect(() => {
    latest.current = { block, onChange, onCatalogChanged };
  });
  const editExercise = (id: string) => {
    const req: ExerciseEditRequest = {
      id,
      name: catalog.byId(id)?.name ?? 'Ejercicio',
      onCatalogChanged: () => latest.current.onCatalogChanged?.(),
      onRenamed: (oldName, newName) => {
        // The block still says the old name: rewrite it here (the alias covers everywhere else).
        const n = renameInText(latest.current.block.text, oldName, newName);
        if (n.changed) latest.current.onChange({ text: n.text });
        toast(
          <>
            Renombrado{n.changed ? ` en ${n.changed} línea${n.changed === 1 ? '' : 's'}` : ''} · <strong>{oldName}</strong> queda como alias
          </>,
        );
      },
    };
    if (openInCard) openInCard(req);
    else setEditing(req);
  };
  const parsed = useMemo(() => parseBlock(block, catalog), [block, catalog]);
  const linked = !!block.savedBlockId;
  const readOnly = linked && !block.editingSaved;

  // A linked block opens on a gate (like YouSendIt's universal content): edit it everywhere, or unlink this copy.
  if (readOnly && block.savedBlock) {
    const others = Math.max(0, block.savedBlock.usedIn - 1);
    return (
      <SharedGate
        where={
          <>
            <strong className="font-semibold text-ink">{others === 0 ? 'Ninguna otra rutina' : others === 1 ? '1 rutina más' : `${others} rutinas más`}</strong> {others === 1 ? 'usa' : 'usan'} este bloque guardado.
          </>
        }
        primary={{ label: 'Editar en todas las rutinas', onClick: () => onChange({ editingSaved: true }) }}
        secondary={onUnlink ? { label: 'Desvincular y editar independientemente', onClick: onUnlink } : undefined}
        explain="Editar el bloque guardado cambia todas las rutinas, programas y skills que lo usan, al guardar. Desvincular hace una copia propia de esta rutina. Las sesiones ya hechas no cambian."
      >
        {onRemove && (
          <GateLink danger onClick={onRemove}>
            Eliminar este bloque de la rutina
          </GateLink>
        )}
      </SharedGate>
    );
  }

  return (
    <>
      {block.section === 'main' && !linked && !hideName && (
        <input aria-label="Nombre del bloque" placeholder="Nombre del bloque (opcional): Fuerza, Metcon…" value={block.name ?? ''} onChange={(e) => onChange({ name: e.target.value || null })} className={inputClass} />
      )}

      <div className="flex items-center justify-between gap-3">
        <Seg
          label="Qué editar"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'text', label: 'Texto' },
            { value: 'video', label: 'Video' },
            {
              value: 'goal',
              label: block.goals.length ? (
                <span className="inline-flex items-center gap-1.5">
                  Objetivo
                  <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold leading-none text-white">{block.goals.length}</span>
                </span>
              ) : (
                'Objetivo'
              ),
            },
          ]}
        />
        {parsed.diagnostics.some((d) => d.severity === 'error') && <span className="text-[12px] font-medium text-accent-dark">Hay errores en el texto</span>}
        {/* Nothing written yet: the block may be a saved one instead. */}
        {!linked && onPickSaved && !block.text.trim() && !block.videoAssetId && !block.goals.length && (
          <Button variant="outline" size="sm" onClick={onPickSaved}>
            Usar un bloque guardado…
          </Button>
        )}
      </div>

      {tab === 'text' && (
        <div className={readOnly ? 'pointer-events-none opacity-70' : undefined}>
          <RutinaTextEditor
            value={block.text}
            onChange={(text) => onChange({ text })}
            catalog={catalog}
            parsed={parsed}
            onCreateExercise={(name) => setCreating(name)}
            onEditExercise={editExercise}
            placeholder="Escribe el bloque como en papel: un formato (AMRAP 12 min), rondas, un ejercicio por línea…"
            className="min-h-[320px] overflow-hidden rounded-[14px]"
          />
        </div>
      )}
      {tab === 'video' && (
        <div className={readOnly ? 'pointer-events-none opacity-70' : undefined}>
          <MediaField
            kind="video"
            label={`${block.name?.trim() || (block.section === 'warmup' ? 'Calentamiento' : block.section === 'cooldown' ? 'Estiramiento' : 'Bloque')} en video`}
            help="Opcional: una clase que el alumno puede seguir en vez de la guía. Con texto y video, elige al empezar."
            value={block.videoAssetId}
            onChange={(id) => onChange({ videoAssetId: id, videoSeconds: id ? block.videoSeconds : null, mode: id ? 'video' : 'text' })}
            onDuration={(s) => onChange({ videoSeconds: s })}
          />
        </div>
      )}
      {tab === 'goal' && (
        <div className={readOnly ? 'pointer-events-none opacity-70' : undefined}>
          <SkillGoals parsed={parsed} goals={block.goals} onChange={(goals: SkillGoal[]) => onChange({ goals })} kind={goalsKind} isLast={isLastLevel} />
        </div>
      )}

      {editing !== null && (
        <Dialog open onClose={() => setEditing(null)} title="Editar ejercicio" className="max-w-3xl">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ExerciseEditBody req={editing} onDone={() => setEditing(null)} />
          </div>
        </Dialog>
      )}
      {creating !== null && (
        <Dialog open onClose={() => setCreating(null)} title="Nuevo ejercicio" className="max-w-3xl">
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <ExerciseForm
              initialName={creating}
              embedded
              onCancel={() => setCreating(null)}
              onSaved={() => {
                setCreating(null);
                onCatalogChanged?.();
              }}
            />
          </div>
        </Dialog>
      )}
    </>
  );
}

/** Replace an exercise name in a block's text (as a whole word, accents and case ignored); how many lines changed. */
function renameInText(text: string, oldName: string, newName: string): { text: string; changed: number } {
  let changed = 0;
  const target = [...fold(oldName.trim())];
  const isWord = (ch: string | undefined) => !!ch && /[\p{L}\p{N}]/u.test(ch);
  const renameLine = (line: string): string => {
    // Walk the folded line for the name; splice the raw line at the same offsets
    // (folding keeps the length, since it only strips combining marks per char).
    const raw = [...line];
    const folded = raw.map((ch) => fold(ch) || ch);
    let out = '';
    let i = 0;
    let hit = false;
    while (i < raw.length) {
      const slice = folded.slice(i, i + target.length).join('');
      if (slice === target.join('') && !isWord(folded[i - 1]) && !isWord(folded[i + target.length])) {
        out += newName;
        i += target.length;
        hit = true;
      } else {
        out += raw[i];
        i += 1;
      }
    }
    if (hit) changed += 1;
    return out;
  };
  return { text: text.split('\n').map(renameLine).join('\n'), changed };
}

/**
 * The block's secondary actions, for the card's «···» menu: a linked block being edited may be unlinked, an own
 * block still empty may link a saved block instead of being written, an own block may become a saved one, and
 * any block may be removed.
 */
export function blockMenu(block: BlockDraft, on: { unlink?: () => void; pickSaved?: () => void; saveAs?: () => void; remove: () => void }): ActionItem[] {
  const linked = !!block.savedBlockId;
  const empty = !block.text.trim() && !block.videoAssetId && !block.goals.length;
  const items: ActionItem[] = [];
  // A linked saved block being edited: a copy of its own instead (the gate has its own «Desvincular» before that).
  if (linked && block.editingSaved && on.unlink) items.push({ label: 'Desvincular', onSelect: on.unlink });
  if (!linked && on.pickSaved && empty) items.push({ label: 'Usar un bloque guardado…', onSelect: on.pickSaved });
  if (!linked && on.saveAs) items.push({ label: 'Guardar como bloque guardado', onSelect: on.saveAs });
  items.push({ label: 'Eliminar bloque', danger: true, onSelect: on.remove });
  return items;
}

/** «Guardar como bloque guardado»: asks the saved block's name (the block's own name to start). */
export function SaveBlockDialog({ initial, onClose, onSave }: { initial: string; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(initial);
  return (
    <Dialog open onClose={onClose} title="Guardar como bloque guardado" className="max-w-md">
      <form
        className="flex flex-col gap-3 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave(name.trim());
        }}
      >
        <p className="text-[13px] text-ink-3">El bloque pasa a ser uno compartido: otras rutinas podrán enlazarlo y un cambio llega a todas.</p>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre del bloque guardado" className={inputClass} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!name.trim()}>
            Guardar
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
