'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { CoverCrop } from '@dmtx/schemas';
import { FramedImage } from '@/components/cover-crop';

/**
 * Fetches and renders a media asset's preview by id. With `crop` (a cover's framing), an image is drawn
 * from the WHOLE picture, framed as the app shows it: the small thumbnail is a square cut from the
 * middle, which would lose a wide cover's sides.
 */
export function MediaThumb({ assetId, className, crop }: { assetId: string; className?: string; crop?: CoverCrop | null }) {
  const { data } = useQuery({
    queryKey: ['media-view', assetId],
    queryFn: () => api.media.view(assetId),
    staleTime: 5 * 60 * 1000,
    // A video Stream is still encoding: ask again until it is ready.
    refetchInterval: (q) => (q.state.data?.status === 'processing' ? 5000 : false),
  });
  const cls = cn('bg-surface-2 object-cover', className);
  if (!data) return <div className={cls} />;
  if (data.status !== 'ready' || !data.thumbnailUrl) {
    return (
      <div
        className={cn(cls, 'flex items-center justify-center font-mono text-[9px] uppercase tracking-wider text-muted-2')}
        title={data.status === 'failed' ? 'Error al procesar' : data.status === 'processing' ? 'Procesando…' : 'Subiendo…'}
      >
        {data.status === 'failed' ? '!' : '…'}
      </div>
    );
  }
  if (crop !== undefined && data.kind === 'image' && data.viewUrl) {
    // A cover: the whole image, framed (or, without a framing yet, filling the box from its centre).
    return (
      <div className={cn('relative overflow-hidden bg-surface-2', className)}>
        {crop ? (
          <FramedImage src={data.viewUrl} crop={crop} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={data.viewUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
        )}
      </div>
    );
  }
  // Images are resized by Cloudflare; a video shows Stream's poster frame.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={data.thumbnailUrl} alt="" className={cls} />;
}
