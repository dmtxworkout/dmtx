'use client';

// The floating card's panels for a rutina (a program's day, the rutina page):
// Detalles, Multimedia, the status card (listed → status, difficulty), Variantes,
// Duración, Músculos and Zonas. Shared by the program builder and the rutina page.
import type { ReactNode } from 'react';
import type { Catalog } from '@dmtx/core';
import { CONTENT_STATUS, DIFFICULTY } from '@dmtx/schemas';
import type { ContentStatus, Difficulty } from '@dmtx/schemas';
import { es } from '@/i18n/es';
import { Dropdown } from '@/components/ui/dropdown';
import { Switch } from '@/components/ui/switch';
import { MediaField } from '@/components/media-field';
import { RichTextField } from '@/components/rich-text';
import { WorkoutMuscles, WorkoutZones } from '@/components/workout-muscles';
import { Field, Panel, Row, inputClass } from './ui';
import { mainTextOf, type BlockDraft, type WorkoutDraft } from './model';

export const statusOptions = CONTENT_STATUS.map((s) => ({ value: s, label: es.status[s] }));
export const difficultyOptions = DIFFICULTY.map((d) => ({ value: d, label: es.difficulty[d] }));

/** Short, one-line hints for the switches of an Estado panel (the long ones wrap under the card's width). */
export const FEATURED_HINT = 'Arriba en la app; manda el último que destaques.';
const LISTED_HINT = 'Apagado, solo se llega desde los programas que la usan.';

/**
 * «Estado» and «Dificultad» side by side, each with its label above: the first
 * rows of an Estado panel (a rutina's, a program's, a skill's).
 */
export function StatusFields({ status, onStatus, difficulty, onDifficulty, difficultyPlaceholder, idPrefix = 'st' }: { status: ContentStatus; onStatus: (s: ContentStatus) => void; difficulty: Difficulty | null; onDifficulty: (d: Difficulty) => void; /** A skill may have none. */ difficultyPlaceholder?: string; idPrefix?: string }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Estado" htmlFor={`${idPrefix}-status`}>
        <Dropdown value={status} options={statusOptions} onChange={onStatus} aria-label="Estado" className="w-full" />
      </Field>
      <Field label="Dificultad" htmlFor={`${idPrefix}-difficulty`}>
        <Dropdown value={difficulty} options={difficultyOptions} onChange={onDifficulty} aria-label="Dificultad" className="w-full" placeholder={difficultyPlaceholder} />
      </Field>
    </div>
  );
}

/** The switches of an Estado panel, under the fields, each on its own line with a thin rule between them. */
export function SwitchRows({ children }: { children: ReactNode }) {
  return <div className="flex flex-col divide-y divide-line-3 border-t border-line-3 [&>*]:py-3 [&>*:last-child]:pb-0">{children}</div>;
}

export function WorkoutDetailsPanel({ w, onChange, idPrefix = 'w' }: { w: WorkoutDraft; onChange: (patch: Partial<WorkoutDraft>) => void; idPrefix?: string }) {
  return (
    <Panel>
      <Field label="Nombre" htmlFor={`${idPrefix}-name`}>
        <input id={`${idPrefix}-name`} value={w.name} onChange={(e) => onChange({ name: e.target.value })} className={inputClass} placeholder="Nombre de la rutina" />
      </Field>
      <Field label="Descripción">
        <RichTextField value={w.description} onChange={(description) => onChange({ description })} placeholder="Qué se trabaja hoy y qué necesita…" />
      </Field>
    </Panel>
  );
}

export function WorkoutMediaPanel({ w, onChange }: { w: WorkoutDraft; onChange: (patch: Partial<WorkoutDraft>) => void }) {
  // Without a horizontal cover the app shows a frame of the rutina's first class video (`workoutCovers` in the API).
  const hasVideo = w.variants.some((v) => v.blocks.some((b) => b.videoAssetId));
  return (
    <Panel title="Multimedia">
      <MediaField kind="image" variant="bar" label="Horizontal" aspect="16:9" value={w.thumbnailAssetId} onChange={(id) => onChange({ thumbnailAssetId: id, thumbnailCrop: id ? w.thumbnailCrop : null })} crop={w.thumbnailCrop} onCropChange={(thumbnailCrop) => onChange({ thumbnailCrop })} help={hasVideo ? es.fields.thumbnailFromVideoHint : undefined} />
      <MediaField kind="image" variant="bar" label="Vertical" aspect="9:16" value={w.posterAssetId} onChange={(id) => onChange({ posterAssetId: id, posterCrop: id ? w.posterCrop : null })} crop={w.posterCrop} onCropChange={(posterCrop) => onChange({ posterCrop })} help={es.fields.thumbnailTallHint} />
    </Panel>
  );
}

/**
 * The status card on the rutina's page (no title, first in the card: the
 * fields name themselves): status and difficulty side by side, then
 * «Destacar en Inicio» and «Mostrar en la app como rutina suelta». On a
 * program's day it is the listing switch (no title either) and, once listed, the
 * rutina's own status and difficulty. Its variants and length live in the
 * «Variantes» panel and the variant's screen.
 */
export function WorkoutAppPanel({ w, onChange, inProgram }: { w: WorkoutDraft; onChange: (patch: Partial<WorkoutDraft>) => void; inProgram: boolean }) {
  const fields = <StatusFields idPrefix={`w-${w.key}`} status={w.status} onStatus={(status) => onChange({ status })} difficulty={w.difficulty} onDifficulty={(difficulty) => onChange({ difficulty })} />;
  if (inProgram) {
    return (
      <Panel>
        <Row label="Mostrar también como rutina suelta" hint="Apagado, el alumno solo la encuentra dentro del programa.">
          <Switch checked={w.listed} onChange={(listed) => onChange({ listed })} label="Mostrar también como rutina suelta" />
        </Row>
        {w.listed && fields}
      </Panel>
    );
  }
  return (
    <Panel>
      {fields}
      <SwitchRows>
        <Row label={es.fields.featured} hint={FEATURED_HINT}>
          <Switch checked={w.featured} onChange={(featured) => onChange({ featured })} label={es.fields.featured} />
        </Row>
        <Row label="Mostrar en la app como rutina suelta" hint={LISTED_HINT}>
          <Switch checked={w.listed} onChange={(listed) => onChange({ listed })} label="Mostrar en la app como rutina suelta" />
        </Row>
      </SwitchRows>
    </Panel>
  );
}

/** «Músculos que trabaja» of some blocks (a variant's), plus the rutina's hand-picked ones (shared by its variants). */
export function WorkoutMusclesPanel({ blocks, extraMuscleIds, onExtraChange, catalog, exerciseMuscles }: { blocks: BlockDraft[]; extraMuscleIds: string[]; onExtraChange: (extraMuscleIds: string[]) => void; catalog: Catalog; exerciseMuscles: Map<string, string[]> }) {
  const props = { mainText: mainTextOf(blocks), catalog, exerciseMuscles, extra: extraMuscleIds };
  return (
    <Panel title="Músculos que trabaja">
      <WorkoutMuscles {...props} hideTitle onExtraChange={onExtraChange} />
      <h4 className="mt-1 text-[14px] font-semibold text-ink">Zonas que trabaja</h4>
      <WorkoutZones {...props} hideTitle />
    </Panel>
  );
}
