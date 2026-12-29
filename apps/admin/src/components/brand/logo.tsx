'use client';

// The app's logo as the phone shows it: the uploaded picture, else the one the
// app ships with; one flat color or as it is.
import { useQuery } from '@tanstack/react-query';
import type { Brand } from '@dmtx/schemas';
import { api } from '@/lib/api';

export function useMediaUrl(id: string | null) {
  // The same key as the media field, which reads it too.
  const q = useQuery({ queryKey: ['media-view', id], queryFn: () => api.media.view(id!), enabled: !!id, staleTime: 5 * 60_000, retry: false, refetchInterval: (s) => (s.state.data && !s.state.data.viewUrl ? 3000 : false) });
  return id ? (q.data ?? null) : null;
}

export function BrandLogo({ brand, height, color, dark }: { brand: Brand; height: number; /** The page's text, for a flat logo. */ color: string; /** On a dark background. */ dark: boolean }) {
  const { logoAssetId: light, logoDarkAssetId: night, logoTint: tint } = brand;
  const asset = useMediaUrl(!tint && dark && night ? night : light);
  const src = light ? asset?.viewUrl : '/logo.png';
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
