'use client';

// The floating card's body for a BLOCK: «Texto | Video | Objetivo», the dark
// text editor (one block at a time) or the block's class video, the live
// preview, the saved-block notices («Editar en todas», «Desvincular»), «Guardar
// como bloque guardado», «Quitar este bloque» and its version history.
import { useMemo, useState } from 'react';
import type { Catalog } from '@dmtx/core';
import type { SkillGoal } from '@dmtx/schemas';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { MediaField } from '@/components/media-field';
import { RutinaTextEditor } from '@/components/rutina-text-editor';
import type { ExerciseMedia } from '@/components/rutina-preview';
import { SkillGoals } from '@/components/skill-goals';
import { ExerciseForm } from '@/components/exercise-form';
import { GateLink, Notice, NoticeAction, Seg, SharedGate, inputClass } from './ui';
import { parseBlock, type BlockDraft } from './model';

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
  /** For a linked block: «Editar en todas» (edits the saved block) and «Desvincular». */
  onUnlink?: () => void;
  /** For an own block: «Guardar como bloque guardado». */
  onSaveAsBlock?: (name: string) => void;
  /** For an own block still empty: «Usar un bloque guardado» (it becomes a link to one). */
  onPickSaved?: () => void;
  /** The exercise catalog changed (one was created from the editor). */
  onCatalogChanged?: () => void;
  /** The name is edited elsewhere (a saved block's page). */
  hideName?: boolean;
}

export function BlockEditor({ block, onChange, catalog, exerciseMedia: _exerciseMedia, goalsKind = 'rutina', isLastLevel = false, onRemove, onUnlink, onSaveAsBlock, onPickSaved, onCatalogChanged, hideName = false }: BlockEditorProps) {
  const [tab, setTab] = useState<'text' | 'video' | 'goal'>(block.mode === 'video' && !block.text.trim() ? 'video' : 'text');
  const [creating, setCreating] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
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
        secondary={onUnlink ? { label: 'Desvincular y editar independientemente solo aquí', onClick: onUnlink } : undefined}
        explain="Editar el bloque guardado cambia todas las rutinas, programas y skills que lo usan, al guardar. Desvincular hace una copia propia de esta rutina. Las sesiones ya hechas no cambian."
      >
        {onRemove && (
          <GateLink danger onClick={onRemove}>
            Quitar este bloque de la rutina
          </GateLink>
        )}
      </SharedGate>
    );
  }

  return (
    <>
      {linked && block.savedBlock && (
        <Notice>
          Editando el bloque guardado <strong className="font-semibold text-ink">«{block.savedBlock.name}»</strong>: cambia en {block.savedBlock.usedIn === 1 ? 'su única rutina' : `las ${block.savedBlock.usedIn} rutinas`} al guardar
          {onUnlink && <NoticeAction onClick={onUnlink}>Desvincular</NoticeAction>}
        </Notice>
      )}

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
            { value: 'goal', label: block.goals.length ? `Objetivo · ${block.goals.length}` : 'Objetivo' },
          ]}
        />
        {parsed.diagnostics.some((d) => d.severity === 'error') && <span className="text-[12px] font-medium text-accent-dark">Hay errores en el texto</span>}
      </div>

      {tab === 'text' && (
        <div className={readOnly ? 'pointer-events-none opacity-70' : undefined}>
          <RutinaTextEditor
            value={block.text}
            onChange={(text) => onChange({ text })}
            catalog={catalog}
            parsed={parsed}
            onCreateExercise={(name) => setCreating(name)}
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

      <div className="flex flex-wrap gap-2">
        {/* A block just added, nothing in it yet: it may link a saved block instead of being written. */}
        {!linked && onPickSaved && !block.text.trim() && !block.videoAssetId && !block.goals.length && (
          <Button variant="outline" onClick={onPickSaved}>
            Usar un bloque guardado…
          </Button>
        )}
        {!linked && onSaveAsBlock && (
          <Button variant="outline" onClick={() => setNaming(block.name ?? '')}>
            Guardar como bloque guardado
          </Button>
        )}
        {onRemove && (
          <Button variant="outline" className="text-accent-dark" onClick={onRemove}>
            Quitar este bloque
          </Button>
        )}
      </div>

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
      {naming !== null && (
        <Dialog open onClose={() => setNaming(null)} title="Guardar como bloque guardado" className="max-w-md">
          <form
            className="flex flex-col gap-3 px-5 py-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (naming.trim()) {
                onSaveAsBlock?.(naming.trim());
                setNaming(null);
              }
            }}
          >
            <p className="text-[13px] text-ink-3">El bloque pasa a ser uno compartido: otras rutinas podrán enlazarlo y un cambio llega a todas.</p>
            <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} placeholder="Nombre del bloque guardado" className={inputClass} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setNaming(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={!naming.trim()}>
                Guardar
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
