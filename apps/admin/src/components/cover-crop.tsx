'use client';

import { useQueryClient } from '@tanstack/react-query';
import type { MediaAsset } from '@dmtx/api-client';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { useImageEditor } from '@/components/image-editor';

/** The two shapes the app shows covers in. */
export type CoverAspect = '16:9' | '9:16';
export const COVER_RATIO: Record<CoverAspect, number> = { '16:9': 16 / 9, '9:16': 9 / 16 };

/** Whether an image already has the shape (within 2%, so a 1920×1081 passes). */
export function fitsAspect(asset: Pick<MediaAsset, 'width' | 'height'>, aspect: CoverAspect) {
  if (!asset.width || !asset.height) return true;
  return Math.abs(asset.width / asset.height / COVER_RATIO[aspect] - 1) <= 0.02;
}

/**
 * Crops an image to a cover's shape: the box is held to 16:9 or 9:16 and the
 * admin moves or resizes it. The crop is saved as a new image beside the
 * original (which may be used elsewhere), and the field takes the new one.
 */
export function CoverCropDialog({
  asset,
  aspect,
  open,
  onClose,
  onCropped,
}: {
  asset: MediaAsset;
  aspect: CoverAspect;
  open: boolean;
  onClose: () => void;
  onCropped: (assetId: string) => void;
}) {
  const qc = useQueryClient();
  const editor = useImageEditor({ asset: open ? asset : null, onSaved: () => {}, lockedRatio: COVER_RATIO[aspect] });

  async function use() {
    const dot = asset.name.lastIndexOf('.');
    const tag = aspect === '16:9' ? '16x9' : '9x16';
    const name = dot > 0 ? `${asset.name.slice(0, dot)} (${tag})${asset.name.slice(dot)}` : `${asset.name} (${tag})`;
    try {
      const id = await editor.saveAsNew(name, asset.altText ?? null, { cropped: true });
      qc.invalidateQueries({ queryKey: ['media'] });
      onCropped(id);
      onClose();
    } catch {
      // Already shown by the editor (or the admin declined a duplicate name).
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={`Recortar a ${aspect === '16:9' ? 'horizontal · 16:9' : 'vertical · 9:16'}`} className="max-w-4xl md:h-[min(85vh,44rem)]">
      <div className="flex min-h-0 flex-1 flex-col gap-3 px-5 pb-5 pt-4">
        <p className="text-[13px] text-ink-3">
          Esta imagen no tiene la forma de la portada. Mueve o agranda el recuadro para elegir qué parte se ve en la app; la original queda como estaba en la biblioteca.
        </p>
        {editor.stage}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Ahora no
          </Button>
          <Button type="button" size="sm" onClick={() => void use()} disabled={!!editor.savingLabel}>
            {editor.savingLabel ?? 'Usar recorte'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
