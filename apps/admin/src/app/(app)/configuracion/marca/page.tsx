'use client';

import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BUTTON_LIMITS, brandAccent, brandButton, brandButtonColors, brandPalette, putInMode, readableOn, type Brand, type BrandFont, type ButtonKind, type ButtonStyle, type Mode } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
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
import { CornersField } from '@/components/ui/corners-field';
import { Dropdown } from '@/components/ui/dropdown';
import { Loader } from '@/components/ui/gorilla-loader';
import { NumberField } from '@/components/ui/number-field';
import { PageHeader } from '@/components/ui/page-header';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/components/ui/toast';

/** «Marca»: the colors, typefaces, buttons and logo the whole app is drawn with. */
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

/** A panel whose colors are those of the mode the phone shows. */
const InMode = ({ mode, children }: { mode: Mode; children: ReactNode }) => (
  <span className="flex items-center justify-between gap-2">
    {children}
    <span className={cn('rounded-full px-2 py-0.5 text-[11.5px] font-semibold', mode === 'dark' ? 'bg-ink text-surface' : 'bg-line-3 text-ink-2')}>{mode === 'dark' ? 'Modo oscuro' : 'Modo claro'}</span>
  </span>
);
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
  const { pill } = useUnsavedChanges({ dirty, saving: save.isPending, onSave: () => save.mutate(b), onDiscard: () => reset(baseline) });

  const set = (patch: Partial<Brand>) => setState((x) => ({ ...x, ...patch }));
  const setAccent = (accent: string) => set(mode === 'light' ? { accent } : { dark: { ...b.dark, accent: accent === b.accent ? undefined : accent } });
  const setFont = (role: 'heading' | 'body' | 'detail', family: string) => setState((x) => ({ ...x, fonts: { ...x.fonts, [role]: { ...x.fonts[role], family } } }));
  const options = familyOptions(fonts);
  const palette = brandPalette(b, mode);
  const { heading, body, detail } = b.fonts;

  const buttonPanel = (kind: ButtonKind, title: string) => {
    const c = brandButtonColors(b, mode, kind);
    const own = b.button[kind];
    const { bg, color, border } = own;
    const base = { bg, color, border };
    const setButton = (patch: Partial<ButtonStyle>) => setState((x) => ({ ...x, button: { ...x.button, [kind]: { ...x.button[kind], ...patch } } }));
    // In the dark mode, only the colors it has of its own are kept, over the light one's.
    const put = (patch: Partial<typeof c>) => {
      if (mode === 'light') return setButton(patch);
      const { dark } = putInMode({ ...base, dark: b.dark[kind] }, mode, Object.keys(base), patch);
      set({ dark: { ...b.dark, [kind]: dark } });
    };
    const back = (key: keyof typeof c) => (mode === 'dark' && b.dark[kind] && key in b.dark[kind] ? () => put({ [key]: base[key] }) : undefined);
    const auto = brandButton(b, palette, kind, false, { bg: null, color: null, border: null });
    const bordered = brandButton(b, palette, kind).border !== 'transparent';
    const size = (label: string, key: 'height' | 'size' | 'borderWidth') => <NumberField label={label} value={own[key]} min={BUTTON_LIMITS[key][0]} max={BUTTON_LIMITS[key][1]} unit="px" onChange={(v) => v !== null && setButton({ [key]: v })} />;
    const family = own.family ?? body.family;
    return (
      <Panel title={<InMode mode={mode}>{title}</InMode>}>
        <div className={THREE}>
          <ColorField label="Fondo" value={c.bg} auto={auto.bg} autoLabel={kind === 'primary' ? 'Color principal' : 'Sin fondo'} onBack={back('bg')} onChange={(v) => put({ bg: v })} />
          <ColorField label="Texto" value={c.color} auto={c.bg ? readableOn(c.bg) : auto.color} onBack={back('color')} onChange={(v) => put({ color: v })} />
          <ColorField label="Borde" value={c.border} auto={auto.border} autoLabel={kind === 'primary' ? 'Sin borde' : 'Automático'} onBack={back('border')} onChange={(v) => put({ border: v })} />
        </div>
        <CornersField value={own.radius} max={BUTTON_LIMITS.radius[1]} onChange={(radius) => radius !== null && setButton({ radius })} />
        <div className={THREE}>
          {size('Alto', 'height')}
          {size('Tamaño de letra', 'size')}
          {bordered && size('Grosor del borde', 'borderWidth')}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Tipografía">
            <Dropdown aria-label={`Tipografía, ${title.toLowerCase()}`} value={own.family ?? ''} onChange={(v) => setButton({ family: v || null })} options={[{ value: '', label: 'La del texto' }, ...options]} search="Buscar tipografía…" />
          </Field>
          <Field label="Grosor de letra">
            <Dropdown aria-label={`Grosor de letra, ${title.toLowerCase()}`} value={drawnWeight(family, own.weight, fonts)} onChange={(w) => setButton({ weight: Number(w) })} options={weightOptions(family, fonts)} />
          </Field>
        </div>
      </Panel>
    );
  };
  const toggle = (className?: string) => (
    <div className={className}>
      <Seg label="Modo del teléfono" size="sm" value={mode} onChange={setMode} options={[{ value: 'light', label: 'Claro' }, { value: 'dark', label: 'Oscuro' }]} />
    </div>
  );
  // Repainted from the start only if it is a drawing of one color: a photo would be a black box.
  const putLogo = async (v: string | null) => {
    if (!v) return set({ logoAssetId: null, logoDarkAssetId: null, logoTint: true });
    const { viewUrl } = await api.media.view(v).catch(() => ({ viewUrl: null }));
    set({ logoAssetId: v, logoTint: !!viewUrl && (await isOneColor(viewUrl)) });
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader
        title="Marca"
        center={pill}
        actions={
          <>
            <IconButton label="Deshacer (⌘Z)" onClick={undo} disabled={!canUndo} path="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
            <IconButton label="Rehacer (⇧⌘Z)" onClick={redo} disabled={!canRedo} path="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
          </>
        }
      />
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-[760px] flex-col gap-4 px-6 pb-8 pt-6 [&>section]:bg-surface">
            {toggle('xl:hidden')}
            <Panel title="Logo">
              <MediaField
                kind="image"
                variant="bar"
                hideLabel
                label={b.logoAssetId ? 'Logo' : 'El de la app'}
                help={b.logoAssetId ? undefined : 'Haz clic para reemplazarlo'}
                inPlace={<BrandLogo brand={b} height={28} color="#1a1a17" dark={false} />}
                value={b.logoAssetId}
                onChange={(v) => void putLogo(v)}
              />
              {b.logoAssetId && (
                <>
                  <Row label="De un solo color" hint="Toma el color del texto: oscuro en modo claro, claro en modo oscuro.">
                    <Switch label="Logo de un solo color" checked={b.logoTint} onChange={(logoTint) => set({ logoTint })} />
                  </Row>
                  {mode === 'dark' && !b.logoTint && <MediaField kind="image" variant="bar" label="Para fondo oscuro (opcional)" value={b.logoDarkAssetId} onChange={(logoDarkAssetId) => set({ logoDarkAssetId })} />}
                </>
              )}
            </Panel>

            <Panel title={<InMode mode={mode}>Colores</InMode>}>
              <div className={THREE}>
                <ColorField label="Color principal" value={brandAccent(b, mode)} onBack={mode === 'dark' && b.dark.accent ? () => setAccent(b.accent) : undefined} onChange={(accent) => accent && setAccent(accent)} />
                <ColorField label="Fondo" value={b[mode].bg} onChange={(bg) => bg && set({ [mode]: { ...b[mode], bg } })} />
                <ColorField label="Texto" value={b[mode].ink} onChange={(ink) => ink && set({ [mode]: { ...b[mode], ink } })} />
              </div>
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
                  <Dropdown aria-label="Tipografía de los títulos" value={heading.family} onChange={(v) => setFont('heading', v)} options={options} search="Buscar tipografía…" />
                </Field>
                <Field label="Grosor de los títulos">
                  <Dropdown aria-label="Grosor de los títulos" value={drawnWeight(heading.family, heading.weight, fonts)} onChange={(w) => setState((x) => ({ ...x, fonts: { ...x.fonts, heading: { ...x.fonts.heading, weight: Number(w) } } }))} options={weightOptions(heading.family, fonts)} />
                </Field>
                <Field label="Texto">
                  <Dropdown aria-label="Tipografía del texto" value={body.family} onChange={(v) => setFont('body', v)} options={options} search="Buscar tipografía…" />
                </Field>
                <Field label="Datos y etiquetas">
                  <Dropdown aria-label="Tipografía de los datos y etiquetas" value={detail.family} onChange={(v) => setFont('detail', v)} options={options} search="Buscar tipografía…" />
                </Field>
              </div>
              <div className="mt-1 flex flex-col gap-3 border-t border-line-3 pt-4">
                <h4 className="text-[13px] font-semibold text-ink">Tus tipografías</h4>
                <FontUploads fonts={fonts} />
              </div>
            </Panel>

            {buttonPanel('primary', 'Botón principal')}
            {buttonPanel('secondary', 'Botón secundario')}
          </div>
        </div>
        <aside className="hidden w-[420px] shrink-0 flex-col items-center gap-4 overflow-y-auto border-l border-line px-6 pb-8 pt-6 xl:flex">
          {toggle()}
          <BrandPreview brand={b} fonts={fonts} mode={mode} />
        </aside>
      </div>
    </div>
  );
}
