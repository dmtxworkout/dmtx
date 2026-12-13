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
import { Notice, NoticeAction, Seg, inputClass } from './ui';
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
  /** The exercise catalog changed (one was created from the editor). */
  onCatalogChanged?: () => void;
  /** The name is edited elsewhere (a saved block's page). */
  hideName?: boolean;
}

export function BlockEditor({ block, onChange, catalog, exerciseMedia: _exerciseMedia, goalsKind = 'rutina', isLastLevel = false, onRemove, onUnlink, onSaveAsBlock, onCatalogChanged, hideName = false }: BlockEditorProps) {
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
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-[15px] font-bold text-ink">{block.savedBlock.name}</span>
          <p className="text-[13.5px] leading-snug text-ink-2">
            <strong className="font-semibold text-ink">{others === 0 ? 'Ninguna otra rutina' : others === 1 ? '1 rutina más' : `${others} rutinas más`}</strong> {others === 1 ? 'usa' : 'usan'} este bloque guardado.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Button className="h-11 justify-center bg-ink text-[14px] hover:bg-ink-2" onClick={() => onChange({ editingSaved: true })}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mr-2">
              <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z" />
            </svg>
            Editar en todas las rutinas
          </Button>
          {onUnlink && (
            <Button variant="outline" className="h-11 justify-center text-[14px]" onClick={onUnlink}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mr-2">
                <path d="M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 1 1 0 10h-2M8 12h8" />
              </svg>
              Desvincular y editar solo aquí
            </Button>
          )}
        </div>
        <p className="text-[12.5px] leading-relaxed text-ink-3">Editar el bloque guardado cambia todas las rutinas, programas y skills que lo usan, al guardar. Desvincular hace una copia propia de esta rutina. Las sesiones ya hechas no cambian.</p>
        {onRemove && (
          <button type="button" onClick={onRemove} className="self-start text-[13px] font-medium text-accent-dark underline-offset-2 hover:underline">
            Quitar este bloque de la rutina
          </button>
        )}
      </div>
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
