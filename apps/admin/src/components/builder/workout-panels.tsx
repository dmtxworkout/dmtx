'use client';

// The floating card's panels for a rutina (a program's day, the rutina page):
// Detalles, Multimedia, «En la app» (listed → status, difficulty), Variantes,
// Duración, Músculos and Zonas. Shared by the program builder and the rutina page.
import type { Catalog } from '@dmtx/core';
import { CONTENT_STATUS, DIFFICULTY } from '@dmtx/schemas';
import type { ContentStatus, Difficulty } from '@dmtx/schemas';
import { es } from '@/i18n/es';
import { Dropdown } from '@/components/ui/dropdown';
import { Switch } from '@/components/ui/switch';
import { MediaField } from '@/components/media-field';
import { RichTextField } from '@/components/rich-text';
import { WorkoutMuscles, WorkoutZones } from '@/components/workout-muscles';
import { VariantPicker } from '@/components/ui/variant-picker';
import { Field, Panel, Row, inputClass } from './ui';
import { fmtMinutes, mainTextOf, workoutDuration, type WorkoutDraft } from './model';

export const statusOptions = CONTENT_STATUS.map((s) => ({ value: s, label: es.status[s] }));
export const difficultyOptions = DIFFICULTY.map((d) => ({ value: d, label: es.difficulty[d] }));

export function WorkoutDetailsPanel({ w, onChange, idPrefix = 'w' }: { w: WorkoutDraft; onChange: (patch: Partial<WorkoutDraft>) => void; idPrefix?: string }) {
  return (
    <Panel title="Detalles">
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
  return (
    <Panel title="Multimedia">
      <MediaField kind="image" variant="bar" label="Horizontal" aspect="16:9" value={w.thumbnailAssetId} onChange={(id) => onChange({ thumbnailAssetId: id, thumbnailCrop: id ? w.thumbnailCrop : null })} crop={w.thumbnailCrop} onCropChange={(thumbnailCrop) => onChange({ thumbnailCrop })} help={es.fields.thumbnailWide} />
      <MediaField kind="image" variant="bar" label="Vertical" aspect="9:16" value={w.posterAssetId} onChange={(id) => onChange({ posterAssetId: id, posterCrop: id ? w.posterCrop : null })} crop={w.posterCrop} onCropChange={(posterCrop) => onChange({ posterCrop })} help={es.fields.thumbnailTallHint} />
    </Panel>
  );
}

/**
 * «En la app»: whether the rutina also stands on its own in the catalog (then
 * its status and difficulty are its own), its variants, and its length.
 */
export function WorkoutAppPanel({ w, onChange, catalog, inProgram }: { w: WorkoutDraft; onChange: (patch: Partial<WorkoutDraft>) => void; catalog: Catalog; inProgram: boolean }) {
  return (
    <Panel title={inProgram ? 'En la app' : 'Estado'}>
      {inProgram ? (
        <Row label="Mostrar también como rutina suelta" hint="Apagado, el alumno solo la encuentra dentro del programa.">
          <Switch checked={w.listed} onChange={(listed) => onChange({ listed })} label="Mostrar también como rutina suelta" />
        </Row>
      ) : (
        <>
          <Row label="Estado">
            <Dropdown value={w.status} options={statusOptions} onChange={(status: ContentStatus) => onChange({ status })} aria-label="Estado" className="w-40" />
          </Row>
          <Row label={es.fields.featured} hint={es.fields.featuredHint}>
            <Switch checked={w.featured} onChange={(featured) => onChange({ featured })} label={es.fields.featured} />
          </Row>
          <Row label="Mostrar en la app como rutina suelta" hint="Apagado, solo se llega a ella desde los programas que la usan.">
            <Switch checked={w.listed} onChange={(listed) => onChange({ listed })} label="Mostrar en la app como rutina suelta" />
          </Row>
        </>
      )}
      {(!inProgram || w.listed) && (
        <>
          {inProgram && (
            <Row label="Estado">
              <Dropdown value={w.status} options={statusOptions} onChange={(status: ContentStatus) => onChange({ status })} aria-label="Estado de la rutina" className="w-40" />
            </Row>
          )}
          <Row label="Dificultad">
            <Dropdown value={w.difficulty} options={difficultyOptions} onChange={(difficulty: Difficulty) => onChange({ difficulty })} aria-label="Dificultad de la rutina" className="w-40" />
          </Row>
        </>
      )}
      {/* In a program the variant is set when the rutina is added as an alternative of a day; here only on the rutina's own page. */}
      {!inProgram && (
        <Row label="Variantes" hint="Dónde o cómo se hace (Gym, Casa…): filtra el catálogo y distingue las alternativas de un día de programa.">
          <VariantPicker size="sm" value={w.variantIds} onChange={(variantIds) => onChange({ variantIds })} />
        </Row>
      )}
      {/* The length (like the muscles) belongs to a variant: nothing to say until the rutina has one; in a program it is on the variant's own screen. */}
      {!inProgram && w.variantIds.length > 0 && (
      <Row label="Duración estimada">
        <span className="font-mono text-[13px] text-ink-2">{fmtMinutes(workoutDuration(w, catalog))}</span>
      </Row>
      )}
    </Panel>
  );
}

export function WorkoutMusclesPanel({ w, onChange, catalog, exerciseMuscles }: { w: WorkoutDraft; onChange: (patch: Partial<WorkoutDraft>) => void; catalog: Catalog; exerciseMuscles: Map<string, string[]> }) {
  const props = { mainText: mainTextOf(w), catalog, exerciseMuscles, extra: w.extraMuscleIds };
  return (
    <Panel title="Músculos que trabaja">
      <WorkoutMuscles {...props} hideTitle onExtraChange={(extraMuscleIds) => onChange({ extraMuscleIds })} />
      <h4 className="mt-1 text-[14px] font-semibold text-ink">Zonas que trabaja</h4>
      <WorkoutZones {...props} hideTitle />
    </Panel>
  );
}
