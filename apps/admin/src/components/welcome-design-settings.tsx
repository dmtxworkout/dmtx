'use client';

// The welcome screen's own settings («Diseño»): what is behind the blocks, laid
// out like the backgrounds of YouSendIt's email builder, the logo and where the
// blocks sit.
import { useState, type ReactNode } from 'react';
import { WELCOME_PCT, welcomeLayerCss, type Welcome, type WelcomeBackground } from '@dmtx/schemas';
import { cn } from '@/lib/utils';
import { Field, Seg } from '@/components/builder/ui';
import { MediaPicker } from '@/components/media-picker';
import { AlignField, PlaceField } from '@/components/ui/align-field';
import { ColorField, SameAsLight } from '@/components/ui/color-field';
import { Dropdown } from '@/components/ui/dropdown';
import { SliderField } from '@/components/ui/number-field';
import { Section, SectionToggle } from '@/components/ui/section';
import { PictureButton } from '@/components/welcome-image-settings';
import { type WelcomeScreen } from '@/components/welcome-phone';

const PLACES = [0, 50, 100].flatMap((y) => [0, 50, 100].map((x) => ({ x, y, label: [{ 0: 'arriba', 50: 'centro', 100: 'abajo' }[y], { 0: 'izquierda', 50: 'centro', 100: 'derecha' }[x]].filter((v, i, a) => a.indexOf(v) === i).join(', ') })));
const SIZES: { value: WelcomeBackground['size']; label: string }[] = [
  { value: 'cover', label: 'Llenar la pantalla' },
  { value: 'contain', label: 'Completa' },
  { value: 'custom', label: 'A medida' },
];
const REPEATS: { value: WelcomeBackground['repeat']; label: string }[] = [
  { value: 'none', label: 'No repetir' },
  { value: 'both', label: 'En mosaico' },
  { value: 'x', label: 'A lo ancho' },
  { value: 'y', label: 'A lo alto' },
];
const LAYERS: { value: WelcomeBackground['layer']['kind']; label: string }[] = [
  { value: 'shade', label: 'Sombra detrás de los bloques' },
  { value: 'flat', label: 'Un color' },
  { value: 'gradient', label: 'Degradado' },
];
/** What suits a shade would hide the picture as an even color, or as the start of a gradient. */
const SOFT = { flat: 45, gradient: 20 };

/** Where a gradient goes, clockwise from the top. */
const DIRECTIONS = ['Hacia arriba', 'Hacia arriba a la derecha', 'Hacia la derecha', 'Hacia abajo a la derecha', 'Hacia abajo', 'Hacia abajo a la izquierda', 'Hacia la izquierda', 'Hacia arriba a la izquierda'].map((label, i) => ({ label, angle: i * 45 }));

function Direction({ angle, onChange }: { angle: number; onChange: (angle: number) => void }) {
  return (
    <Field label="Dirección">
      <div role="radiogroup" aria-label="Dirección" className="grid grid-cols-8 gap-1 rounded-[10px] bg-line-3 p-1">
        {DIRECTIONS.map((d) => (
          <button key={d.angle} type="button" role="radio" aria-checked={d.angle === angle} title={d.label} aria-label={d.label} onClick={() => onChange(d.angle)} className={cn('flex h-7 items-center justify-center rounded-md', d.angle === angle ? 'bg-surface text-accent shadow-[0_1px_2px_rgba(26,26,26,0.12)]' : 'text-ink-3 hover:bg-surface/60 hover:text-ink')}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: `rotate(${d.angle}deg)` }}>
              <path d="M12 19V5M6 11l6-6 6 6" />
            </svg>
          </button>
        ))}
      </div>
    </Field>
  );
}

const Aside = ({ children }: { children: ReactNode }) => <span className="flex items-center gap-1">{children}</span>;
const COLOR_KEYS = ['color', 'gradient'] as const;
const PICTURE_KEYS = ['imageAssetId', 'layer', 'size', 'pct', 'repeat', 'x', 'y'] as const;

export function DesignSettings({ w, look, set, setBackground }: { w: Welcome; look: WelcomeScreen; set: (patch: Partial<Welcome>) => void; setBackground: (patch: Partial<WelcomeBackground>) => void }) {
  const { mode } = look;
  const b = look.scene.background;
  /** For what the dark mode has of its own. */
  const back = (keys: readonly (keyof WelcomeBackground)[]) => mode === 'dark' && keys.some((k) => k in (w.background.dark ?? {})) && <SameAsLight onClick={() => setBackground(Object.fromEntries(keys.map((k) => [k, w.background[k]])))} />;
  const layer = (patch: Partial<WelcomeBackground['layer']>) => setBackground({ layer: { ...b.layer, ...patch } });
  const gradient = (patch: Partial<NonNullable<WelcomeBackground['gradient']>>) => b.gradient && setBackground({ gradient: { ...b.gradient, ...patch } });
  const [picking, setPicking] = useState(false);
  return (
    <>
      <Section title="Logo" aside={<SectionToggle on={w.logo !== 'none'} label={w.logo !== 'none' ? 'Quitar el logo' : 'Agregar el logo'} onClick={() => set({ logo: w.logo !== 'none' ? 'none' : 'left' })} />}>
        {w.logo !== 'none' && (
          <>
            <SliderField label="Alto" value={w.logoHeight} min={16} max={160} unit=" px" onChange={(logoHeight) => set({ logoHeight })} />
            <AlignField value={w.logo} onChange={(logo) => set({ logo })} />
          </>
        )}
      </Section>
      <Section title="Color de fondo" aside={<Aside>{back(COLOR_KEYS)}<SectionToggle on={b.color !== null} label={b.color !== null ? 'Quitar el color de fondo' : 'Agregar un color de fondo'} onClick={() => setBackground(b.color !== null ? { color: null, gradient: null } : { color: look.brand[mode].bg.toLowerCase() })} /></Aside>}>
        {b.color !== null ? (
          <>
            <div>
              <Seg
                label="Tipo de fondo"
                size="sm"
                value={b.gradient ? 'gradient' : 'flat'}
                // Upwards: the main button is of the brand's color too, and would be lost on it.
                onChange={(v) => setBackground({ gradient: v === 'flat' ? null : (b.gradient ?? { to: look.palette.accent.toLowerCase(), angle: 0 }) })}
                options={[{ value: 'flat', label: 'Un color' }, { value: 'gradient', label: 'Degradado' }]}
              />
            </div>
            {b.gradient ? (
              <>
                <div className="grid grid-cols-2 gap-x-2.5">
                  <ColorField label="Desde" value={b.color} onChange={(color) => setBackground({ color })} />
                  <ColorField label="Hasta" value={b.gradient.to} onChange={(to) => to && gradient({ to })} />
                </div>
                <Direction angle={b.gradient.angle} onChange={(angle) => gradient({ angle })} />
              </>
            ) : (
              <ColorField hideLabel label="Color de fondo" value={b.color} onChange={(color) => setBackground({ color })} />
            )}
          </>
        ) : <p className="-mt-2 text-[12.5px] text-ink-3">{b.imageAssetId ? 'Negro, detrás de la imagen.' : `El ${mode === 'light' ? 'claro' : 'oscuro'} de la marca.`}</p>}
      </Section>
      <Section title="Imagen de fondo" aside={<Aside>{back(PICTURE_KEYS)}<SectionToggle on={!!b.imageAssetId} label={b.imageAssetId ? 'Quitar la imagen de fondo' : 'Agregar una imagen de fondo'} onClick={() => (b.imageAssetId ? setBackground({ imageAssetId: null }) : setPicking(true))} /></Aside>}>
        {b.imageAssetId && (
          <>
            <PictureButton assetId={b.imageAssetId} label="la imagen de fondo" onClick={() => setPicking(true)}>
              <span aria-hidden className="absolute inset-0" style={{ background: welcomeLayerCss(look.scene) }} />
            </PictureButton>
            <Field label="Capa sobre la imagen">
              <Dropdown className="h-[38px] rounded-[10px]" aria-label="Capa sobre la imagen" value={b.layer.kind} onChange={(kind) => layer({ kind, opacity: kind !== 'shade' && b.layer.opacity > 70 ? SOFT[kind] : b.layer.opacity })} options={LAYERS} />
            </Field>
            {b.layer.kind === 'gradient' ? (
              <>
                <div className="grid grid-cols-2 gap-x-2.5 gap-y-3">
                  <ColorField label="Desde" value={b.layer.color} onChange={(color) => color && layer({ color })} />
                  <ColorField label="Hasta" value={b.layer.to} onChange={(to) => to && layer({ to })} />
                  <SliderField label="Opacidad" value={b.layer.opacity} min={0} max={100} onChange={(opacity) => layer({ opacity })} />
                  <SliderField label="Opacidad" value={b.layer.toOpacity} min={0} max={100} onChange={(toOpacity) => layer({ toOpacity })} />
                </div>
                <Direction angle={b.layer.angle} onChange={(angle) => layer({ angle })} />
              </>
            ) : (
              <>
                <ColorField label="Color de la capa" value={b.layer.color} onChange={(color) => color && layer({ color })} />
                <SliderField label="Opacidad de la capa" value={b.layer.opacity} min={0} max={100} onChange={(opacity) => layer({ opacity })} />
              </>
            )}
            <Field label="Tamaño">
              <Dropdown className="h-[38px] rounded-[10px]" aria-label="Tamaño" value={b.size} onChange={(size) => setBackground({ size })} options={SIZES} />
            </Field>
            {b.size === 'custom' && <SliderField label="Ancho de la imagen" value={b.pct} min={WELCOME_PCT[0]} max={WELCOME_PCT[1]} onChange={(pct) => setBackground({ pct })} />}
            {b.size !== 'cover' && (
              <Field label="Repetir">
                <Dropdown className="h-[38px] rounded-[10px]" aria-label="Repetir" value={b.repeat} onChange={(repeat) => setBackground({ repeat })} options={REPEATS} />
              </Field>
            )}
            <Field label="Posición">
              <div className="flex items-center gap-4">
                <div role="radiogroup" aria-label="Posición" className="grid w-[96px] shrink-0 grid-cols-3 gap-1 rounded-[10px] bg-line-3 p-1">
                  {PLACES.map((p) => {
                    const on = p.x === b.x && p.y === b.y;
                    return (
                      <button key={p.label} type="button" role="radio" aria-checked={on} title={p.label} aria-label={p.label} onClick={() => setBackground({ x: p.x, y: p.y })} className={cn('flex h-6 items-center justify-center rounded-md', on ? 'bg-surface shadow-[0_1px_2px_rgba(26,26,26,0.12)]' : 'hover:bg-surface/60')}>
                        <span className={cn('h-1.5 w-1.5 rounded-full', on ? 'bg-accent' : 'bg-faint')} />
                      </button>
                    );
                  })}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <SliderField label="Horizontal" value={b.x} min={0} max={100} onChange={(x) => setBackground({ x })} />
                  <SliderField label="Vertical" value={b.y} min={0} max={100} onChange={(y) => setBackground({ y })} />
                </div>
              </div>
            </Field>
          </>
        )}
      </Section>
      <Section title="Alineación del contenido">
        <PlaceField label="Alineación del contenido" value={w.position} onChange={(position) => set({ position })} />
      </Section>
      <MediaPicker kind="image" open={picking} current={b.imageAssetId} onClose={() => setPicking(false)} onPick={(imageAssetId) => (setBackground({ imageAssetId }), setPicking(false))} />
    </>
  );
}
