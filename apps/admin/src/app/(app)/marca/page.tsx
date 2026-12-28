'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BUTTON_LIMITS, brandButton, brandPalette, readableOn, type Brand, type BrandFont, type Mode } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { BrandFontFaces, drawnWeight, familyOptions, useBrand, useBrandFonts, weightOptions } from '@/components/brand/fonts';
import { BrandLogo } from '@/components/brand/logo';
import { FontUploads } from '@/components/brand/font-uploads';
import { BrandPreview } from '@/components/brand/preview';
import { DashedButton, Field, IconButton, Panel, Row, Seg, inputClass } from '@/components/builder/ui';
import { useUndoable } from '@/components/builder/use-undoable';
import { MediaField } from '@/components/media-field';
import { isOneColor } from '@/lib/one-color';
import { useUnsavedChanges } from '@/components/unsaved-changes';
import { ColorField } from '@/components/ui/color-field';
import { Dropdown } from '@/components/ui/dropdown';
import { Loader } from '@/components/ui/gorilla-loader';
import { NumberField } from '@/components/ui/number-field';
import { PageHeader } from '@/components/ui/page-header';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/components/ui/toast';

/** «Marca»: the colors, typefaces, buttons and logos the whole app is drawn with. */
export default function BrandPage() {
  const saved = useBrand();
  const fonts = useBrandFonts();
  if (saved.isError) return <p className="p-8 text-[13px] text-ink-3">{saved.error instanceof Error ? saved.error.message : es.app.error}</p>;
  if (!saved.data) return <Loader className="flex-1" />;
  return (
    <>
      <BrandFontFaces fonts={fonts} />
      <Editor saved={saved.data} fonts={fonts} />
    </>
  );
}

const THREE = 'grid grid-cols-2 gap-3 md:grid-cols-3';

function Editor({ saved, fonts }: { saved: Brand; fonts: BrandFont[] }) {
  const qc = useQueryClient();
  const { state: b, setState, reset, undo, redo, canUndo, canRedo } = useUndoable<Brand>(() => saved);
  const [baseline, setBaseline] = useState(saved);
  const [mode, setMode] = useState<Mode>('light');
  const dirty = b !== baseline && JSON.stringify(b) !== JSON.stringify(baseline);
  const save = useMutation({
    mutationFn: (next: Brand) => api.brand.save(next),
    onSuccess: (next) => {
      qc.setQueryData(['brand'], next);
      setBaseline(next);
      reset(next);
      toast('Marca guardada');
    },
    onError: (e) => toast(e instanceof Error ? e.message : 'No se pudo guardar', 'error'),
  });
  const { bar } = useUnsavedChanges({ dirty, saving: save.isPending, onSave: () => save.mutate(b), onDiscard: () => reset(baseline) });

  const set = (patch: Partial<Brand>) => setState((x) => ({ ...x, ...patch }));
  const setFont = (role: 'heading' | 'body' | 'detail', family: string) => setState((x) => ({ ...x, fonts: { ...x.fonts, [role]: { ...x.fonts[role], family } } }));
  const setButton = (patch: Partial<Brand['button']>) => setState((x) => ({ ...x, button: { ...x.button, ...patch } }));
  const options = familyOptions(fonts);
  const palette = brandPalette(b, mode);
  const { heading, body, detail } = b.fonts;

  const look = (kind: 'primary' | 'secondary', title: string) => {
    const c = b.button[kind];
    const put = (patch: Partial<typeof c>) => setButton({ [kind]: { ...c, ...patch } });
    const auto = brandButton({ ...b, button: { ...b.button, [kind]: { bg: null, color: null, border: null } } }, palette, kind);
    return (
      <div className="flex flex-col gap-2">
        <h4 className="text-[13px] font-semibold text-ink-2">{title}</h4>
        <div className={THREE}>
          <ColorField label="Fondo" value={c.bg} auto={auto.bg} autoLabel={kind === 'primary' ? 'Color principal' : 'Sin fondo'} onChange={(bg) => put({ bg })} />
          <ColorField label="Texto" value={c.color} auto={c.bg ? readableOn(c.bg) : auto.color} onChange={(color) => put({ color })} />
          <ColorField label="Borde" value={c.border} auto={auto.border} autoLabel={kind === 'primary' ? 'Sin borde' : 'Automático'} onChange={(border) => put({ border })} />
        </div>
      </div>
    );
  };
  const image = (which: 'logo' | 'mark', title: string, hint: string) => {
    const [id, darkId, tint] = [`${which}AssetId`, `${which}DarkAssetId`, `${which}Tint`] as const;
    // Repainted from the start only if it is a drawing of one color: a photo would be a black box.
    const put = async (v: string | null) => {
      if (!v) return set({ [id]: null, [darkId]: null, [tint]: true });
      const { viewUrl } = await api.media.view(v).catch(() => ({ viewUrl: null }));
      set({ [id]: v, [tint]: !!viewUrl && (await isOneColor(viewUrl)) });
    };
    return (
      <div className="flex flex-col gap-3">
        <div>
          <h4 className="text-[13px] font-semibold text-ink">{title}</h4>
          <p className="text-[12.5px] text-ink-3">{hint}</p>
        </div>
        <MediaField kind="image" variant="bar" hideLabel label={b[id] ? title : 'El de la app'} help={b[id] ? undefined : 'Haz clic para reemplazarlo'} inPlace={<BrandLogo brand={b} which={which} height={28} color="#1a1a17" dark={false} />} value={b[id]} onChange={(v) => void put(v)} />
        {b[id] && (
          <>
            <Row label="De un solo color" hint="Toma el color del texto: oscuro en modo claro, claro en modo oscuro.">
              <Switch label={`${title} de un solo color`} checked={b[tint]} onChange={(v) => set({ [tint]: v })} />
            </Row>
            {!b[tint] && <MediaField kind="image" variant="bar" label="Para fondo oscuro (opcional)" value={b[darkId]} onChange={(v) => set({ [darkId]: v })} />}
          </>
        )}
      </div>
    );
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader
        title="Marca"
        subtitle="Colores, tipografías, botones y logos de toda la app"
        actions={
          <>
            <IconButton label="Deshacer (⌘Z)" onClick={undo} disabled={!canUndo} path="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
            <IconButton label="Rehacer (⇧⌘Z)" onClick={redo} disabled={!canRedo} path="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
          </>
        }
      />
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-[760px] flex-col gap-4 px-6 pb-[92px] pt-6 [&>section]:bg-surface">
            <Panel title="Logos">
              <div className="grid gap-6 md:grid-cols-2">
                {image('logo', 'Logo', 'En la bienvenida. PNG con fondo transparente.')}
                {image('mark', 'Ícono', 'En Inicio y al completar una meta o un nivel.')}
              </div>
            </Panel>

            <Panel title="Colores">
              <div className={THREE}>
                <ColorField label="Color principal" value={b.accent} onChange={(accent) => accent && set({ accent })} />
              </div>
              {(['light', 'dark'] as const).map((m) => (
                <div key={m} className="flex flex-col gap-2">
                  <h4 className="text-[13px] font-semibold text-ink-2">{m === 'light' ? 'Modo claro' : 'Modo oscuro'}</h4>
                  <div className={THREE}>
                    <ColorField label="Fondo" value={b[m].bg} onChange={(bg) => bg && set({ [m]: { ...b[m], bg } })} />
                    <ColorField label="Texto" value={b[m].ink} onChange={(ink) => ink && set({ [m]: { ...b[m], ink } })} />
                  </div>
                </div>
              ))}
              <div className="mt-1 flex flex-col gap-2 border-t border-line-3 pt-4">
                <h4 className="text-[13px] font-semibold text-ink">Paleta</h4>
                <p className="-mt-1.5 text-[12.5px] text-ink-3">Aparecen primero al elegir un color en el portal.</p>
                {b.colors.map((c, i) => {
                  const put = (patch: Partial<typeof c>) => set({ colors: b.colors.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                  return (
                    <div key={i} className="grid grid-cols-[1fr_170px_auto] items-center gap-2">
                      <input aria-label={`Nombre del color ${i + 1}`} value={c.name} maxLength={40} placeholder="Nombre" onChange={(e) => put({ name: e.target.value })} className={inputClass} />
                      <div className="[&>div>span:first-child]:hidden">
                        <ColorField label={c.name || `Color ${i + 1}`} value={c.hex} onChange={(hex) => hex && put({ hex })} />
                      </div>
                      <IconButton size="sm" label={`Quitar ${c.name || `el color ${i + 1}`}`} path="M18 6 6 18M6 6l12 12" onClick={() => set({ colors: b.colors.filter((_, j) => j !== i) })} />
                    </div>
                  );
                })}
                <DashedButton label="Agregar color" disabled={b.colors.length >= 16} onClick={() => set({ colors: [...b.colors, { name: '', hex: b.accent }] })} />
              </div>
            </Panel>

            <Panel title="Tipografías">
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="Títulos">
                  <Dropdown aria-label="Tipografía de los títulos" value={heading.family} onChange={(v) => setFont('heading', v)} options={options} />
                </Field>
                <Field label="Grosor de los títulos">
                  <Dropdown aria-label="Grosor de los títulos" value={drawnWeight(heading.family, heading.weight, fonts)} onChange={(w) => setState((x) => ({ ...x, fonts: { ...x.fonts, heading: { ...x.fonts.heading, weight: Number(w) } } }))} options={weightOptions(heading.family, fonts)} />
                </Field>
                <Field label="Texto">
                  <Dropdown aria-label="Tipografía del texto" value={body.family} onChange={(v) => setFont('body', v)} options={options} />
                </Field>
                <Field label="Datos y etiquetas">
                  <Dropdown aria-label="Tipografía de los datos y etiquetas" value={detail.family} onChange={(v) => setFont('detail', v)} options={options} />
                </Field>
              </div>
              <div className="mt-1 flex flex-col gap-3 border-t border-line-3 pt-4">
                <h4 className="text-[13px] font-semibold text-ink">Tus tipografías</h4>
                <FontUploads fonts={fonts} />
              </div>
            </Panel>

            <Panel title="Botones">
              {look('primary', 'Principal')}
              {look('secondary', 'Secundario')}
              <div className="mt-1 flex flex-col gap-3 border-t border-line-3 pt-4">
                <h4 className="text-[13px] font-semibold text-ink-2">Los dos</h4>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  {(
                    [
                      ['radius', 'Esquinas'],
                      ['height', 'Alto'],
                      ['size', 'Tamaño de letra'],
                      ['borderWidth', 'Grosor del borde'],
                    ] as const
                  ).map(([key, label]) => (
                    <NumberField key={key} label={label} value={b.button[key]} min={BUTTON_LIMITS[key][0]} max={BUTTON_LIMITS[key][1]} unit="px" onChange={(v) => v !== null && setButton({ [key]: v })} />
                  ))}
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <Field label="Tipografía">
                    <Dropdown aria-label="Tipografía de los botones" value={b.button.family ?? ''} onChange={(v) => setButton({ family: v || null })} options={[{ value: '', label: 'La del texto' }, ...options]} />
                  </Field>
                  <Field label="Grosor de letra">
                    <Dropdown aria-label="Grosor de letra de los botones" value={drawnWeight(b.button.family ?? body.family, b.button.weight, fonts)} onChange={(w) => setButton({ weight: Number(w) })} options={weightOptions(b.button.family ?? body.family, fonts)} />
                  </Field>
                </div>
              </div>
            </Panel>
          </div>
        </div>
        <aside className="hidden w-[420px] shrink-0 flex-col items-center gap-4 overflow-y-auto border-l border-line px-6 pb-[92px] pt-6 lg:flex">
          <Seg label="Modo de la vista previa" size="sm" value={mode} onChange={setMode} options={[{ value: 'light', label: 'Claro' }, { value: 'dark', label: 'Oscuro' }]} />
          <BrandPreview brand={b} fonts={fonts} mode={mode} />
        </aside>
      </div>
      {bar}
    </div>
  );
}
