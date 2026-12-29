'use client';

// What is edited of a picture among the welcome screen's blocks, and the big
// thumbnail to choose one, which the background uses too.
import { useState, type ReactNode } from 'react';
import { WELCOME_IMAGE_RADIUS, WELCOME_IMAGE_WIDTH, type WelcomeImageBlock } from '@dmtx/schemas';
import { cn } from '@/lib/utils';
import { useMediaUrl } from '@/components/brand/logo';
import { CoverFrameDialog, type FrameShape } from '@/components/cover-crop';
import { Field } from '@/components/builder/ui';
import { AlignField } from '@/components/ui/align-field';
import { MediaPicker } from '@/components/media-picker';
import { SameAsLight } from '@/components/ui/color-field';
import { CornersField } from '@/components/ui/corners-field';
import { Dropdown } from '@/components/ui/dropdown';
import { SliderField } from '@/components/ui/number-field';
import { Section } from '@/components/ui/section';

/** For something the dark mode has of its own, how to go back to the light one's; none if it is as in the light one. */
export type BackToLight = (...keys: string[]) => (() => void) | undefined;

/** The picture chosen, big; a click chooses another. */
export function PictureButton({ assetId, label, whole = false, onClick, children }: { assetId: string | null; label: string; /** Shown whole rather than filling the box. */ whole?: boolean; onClick: () => void; /** Over the picture. */ children?: ReactNode }) {
  const picture = useMediaUrl(assetId);
  const frame = 'relative block aspect-[2/1] w-full overflow-hidden rounded-[12px] border focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30';
  if (!assetId)
    return (
      <button type="button" onClick={onClick} className={cn(frame, 'border-dashed border-line-2 bg-surface text-[13px] font-semibold text-ink-2 hover:border-ink-3 hover:text-ink')}>
        Elegir imagen
      </button>
    );
  return (
    <button type="button" onClick={onClick} aria-label={`Reemplazar ${label}`} className={cn(frame, 'group border-line-2 bg-surface-2')}>
      {picture?.viewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={picture.viewUrl} alt="" className={cn('h-full w-full', whole ? 'object-contain' : 'object-cover')} />
      ) : (
        <span className="flex h-full animate-pulse items-center justify-center bg-line-2/60 text-[12.5px] text-ink-3">{picture ? 'Procesando…' : ''}</span>
      )}
      {children}
      <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-[13px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">Reemplazar</span>
    </button>
  );
}

const RATIOS: { value: WelcomeImageBlock['ratio']; label: string }[] = [
  { value: 'original', label: 'La de la imagen' },
  { value: 'wide', label: 'Horizontal (16:9)' },
  { value: 'square', label: 'Cuadrada' },
  { value: 'tall', label: 'Vertical (3:4)' },
];
/** The shapes that crop it. */
const SHAPE: Record<Exclude<WelcomeImageBlock['ratio'], 'original'>, FrameShape> = { wide: '16:9', square: '1:1', tall: '3:4' };

export function ImageSettings({ b, padding, back, onChange }: { b: WelcomeImageBlock; back: BackToLight; /** The field of the room around it. */ padding: ReactNode; onChange: (b: WelcomeImageBlock) => void }) {
  const set = (patch: Partial<WelcomeImageBlock>) => onChange({ ...b, ...patch });
  // One just added has its picture still to choose.
  const [picking, setPicking] = useState(b.assetId === null);
  const [framing, setFraming] = useState(false);
  const asset = useMediaUrl(b.assetId);
  const onBack = back('assetId', 'crop');
  return (
    <>
      <Section aside={onBack && <SameAsLight onClick={onBack} />}>
        <PictureButton assetId={b.assetId} label="la imagen" whole onClick={() => setPicking(true)} />
        <SliderField label="Ancho" value={b.width} min={WELCOME_IMAGE_WIDTH[0]} max={WELCOME_IMAGE_WIDTH[1]} onChange={(width) => set({ width })} />
        <Field label="Forma">
          <Dropdown className="h-[38px] rounded-[10px]" aria-label="Forma" value={b.ratio} onChange={(ratio) => set({ ratio, crop: null })} options={RATIOS} />
        </Field>
        <CornersField value={b.radius} max={WELCOME_IMAGE_RADIUS} onChange={(radius) => radius !== null && set({ radius })} />
        {b.ratio !== 'original' && asset?.viewUrl && (
          <>
            <button type="button" onClick={() => setFraming(true)} className="h-9 rounded-[10px] border border-line-2 bg-surface px-3.5 text-[13px] font-semibold text-ink hover:bg-surface-2">
              Elegir qué parte se ve
            </button>
            <CoverFrameDialog key={asset.id} asset={asset} aspect={SHAPE[b.ratio]} crop={b.crop} open={framing} onClose={() => setFraming(false)} onSave={(crop) => set({ crop })} />
          </>
        )}
      </Section>
      {b.width < 100 && (
        <Section title="Alineación">
          <AlignField hideLabel value={b.align} onChange={(align) => set({ align })} />
        </Section>
      )}
      <Section title="Espacio">{padding}</Section>
      <MediaPicker kind="image" open={picking} current={b.assetId} onClose={() => setPicking(false)} onPick={(assetId) => (set(assetId === b.assetId ? {} : { assetId, crop: null }), setPicking(false))} />
    </>
  );
}
