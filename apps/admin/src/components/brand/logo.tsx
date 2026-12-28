'use client';

// The app's logo (with its name) and its icon, as the phone shows them: the
// uploaded picture, else the ones the app ships with; one flat color or as it is.
import { useQuery } from '@tanstack/react-query';
import type { Brand } from '@dmtx/schemas';
import { api } from '@/lib/api';

const SHIPPED = { logo: '/logo.png', mark: '/logo-mark.png' };

export function useMediaUrl(id: string | null) {
  // The same key as the media field, which reads it too.
  const q = useQuery({ queryKey: ['media-view', id], queryFn: () => api.media.view(id!), enabled: !!id, staleTime: 5 * 60_000, retry: false });
  return id ? (q.data ?? null) : null;
}

export function BrandLogo({ brand, which, height, color, dark }: { brand: Brand; which: 'logo' | 'mark'; height: number; /** The page's text, for a flat logo. */ color: string; /** On a dark background. */ dark: boolean }) {
  const [light, night] = which === 'logo' ? [brand.logoAssetId, brand.logoDarkAssetId] : [brand.markAssetId, brand.markDarkAssetId];
  const tint = which === 'logo' ? brand.logoTint : brand.markTint;
  const asset = useMediaUrl(!tint && dark && night ? night : light);
  const src = light ? asset?.viewUrl : SHIPPED[which];
  if (!src) return <span style={{ height }} />;
  if (light && !tint)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className="w-auto max-w-full object-contain" style={{ height }} />;
  return (
    <span className="inline-block" style={{ background: color, mask: `url('${src}') center / contain no-repeat` }}>
      {/* Unseen: it gives the logo its width. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className="w-auto opacity-0" style={{ height }} />
    </span>
  );
}
