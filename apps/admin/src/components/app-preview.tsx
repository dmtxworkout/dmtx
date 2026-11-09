'use client';

// How a piece's covers and trailer look in the app, drawn as three small
// phones in the app's own colours with the real files: the home's featured
// spot, a row of cards, and the piece's own screen. It follows the app's rules
// (the vertical cover leads the featured spot and the program screen when
// there is one, else the horizontal; a programs row turns into posters only
// with vertical covers), so the admin sees what to upload and why.
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const APP = { bg: '#0d0d0f', surface: '#1e1e25', ink: '#f2f2f4', ink3: '#8b8b93', accent: '#d1502a' };

function useImage(id: string | null, kind: 'image' | 'video') {
  const q = useQuery({
    queryKey: ['media-view', id],
    queryFn: () => api.media.view(id!),
    enabled: !!id,
    staleTime: 5 * 60 * 1000,
  });
  const a = q.data;
  if (!a || a.status !== 'ready') return null;
  return kind === 'video' ? a.thumbnailUrl : a.viewUrl;
}

/** A picture filling its box like the app's (cover), or the app's empty placeholder. */
function Pic({ src, className, children }: { src: string | null; className?: string; children?: ReactNode }) {
  return (
    <div className={cn('relative overflow-hidden', className)} style={{ background: '#1c1c21' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" />}
      {children}
    </div>
  );
}

function Phone({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <figure className="flex w-[196px] flex-none flex-col items-center gap-2">
      <figcaption className="text-center">
        <p className="text-[12.5px] font-semibold text-ink">{title}</p>
        <p className="text-[11px] leading-4 text-muted">{note}</p>
      </figcaption>
      <div className="h-[380px] w-full overflow-hidden rounded-[28px] border-[5px] border-[#2a2a30] shadow-[0_10px_30px_-12px_rgba(0,0,0,0.45)]" style={{ background: APP.bg }}>
        {children}
      </div>
    </figure>
  );
}

const Line = ({ w, h = 6, c = APP.ink }: { w: string; h?: number; c?: string }) => <div className="rounded-full" style={{ width: w, height: h, background: c, opacity: c === APP.ink ? 0.9 : 1 }} />;

export function AppPreview({
  name,
  kind,
  thumbnailAssetId,
  posterAssetId,
  trailerAssetId,
}: {
  name: string;
  kind: 'workout' | 'program' | 'skill';
  thumbnailAssetId: string | null;
  posterAssetId: string | null;
  trailerAssetId?: string | null;
}) {
  const wide = useImage(thumbnailAssetId, 'image');
  const tall = useImage(posterAssetId, 'image');
  const trailerFrame = useImage(trailerAssetId ?? null, 'video');
  const title = name || 'Sin nombre';
  const rowTitle = kind === 'workout' ? 'Rutinas' : kind === 'program' ? 'Programas' : 'Habilidades';
  // Rutinas always show horizontal cards; programs and skills show posters when they have the vertical cover.
  const posters = kind !== 'workout' && !!posterAssetId;

  return (
    <div className="flex gap-5 overflow-x-auto pb-1">
      <Phone title="Destacado en Inicio" note={posterAssetId ? 'Usa la vertical' : 'Sin vertical: usa la horizontal'}>
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between px-3 pb-2 pt-5">
            <span className="text-[9px] font-extrabold italic tracking-tight" style={{ color: APP.ink }}>
              DMTX
            </span>
            <span className="h-4 w-4 rounded-full" style={{ background: APP.accent }} />
          </div>
          {posterAssetId ? (
            <Pic src={tall} className="relative mx-2.5 aspect-[4/5] rounded-xl">
              <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1.5 bg-gradient-to-t from-[#0d0d0f] via-[#0d0d0f]/80 to-transparent px-2.5 pb-2.5 pt-10">
                <span className="self-start rounded-sm px-1 py-px text-[6px] font-bold tracking-wider text-white" style={{ background: APP.accent }}>
                  DESTACADO
                </span>
                <p className="truncate text-[13px] font-extrabold" style={{ color: APP.ink }}>
                  {title}
                </p>
                <div className="h-4 rounded" style={{ background: APP.ink }} />
              </div>
            </Pic>
          ) : (
            <>
              <Pic src={wide} className="aspect-video w-full" />
              <div className="flex flex-col gap-1.5 px-2.5 pt-2">
                <span className="self-start rounded-sm px-1 py-px text-[6px] font-bold tracking-wider text-white" style={{ background: APP.accent }}>
                  DESTACADO
                </span>
                <p className="truncate text-[13px] font-extrabold" style={{ color: APP.ink }}>
                  {title}
                </p>
                <div className="h-4 rounded" style={{ background: APP.ink }} />
              </div>
            </>
          )}
          <div className="mt-auto flex flex-col gap-1.5 px-2.5 pb-4">
            <Line w="40%" h={5} />
            <div className="flex gap-1.5">
              <div className="aspect-video w-1/2 rounded" style={{ background: APP.surface }} />
              <div className="aspect-video w-1/2 rounded" style={{ background: APP.surface }} />
            </div>
          </div>
        </div>
      </Phone>

      <Phone title={`En la fila «${rowTitle}»`} note={posters ? 'Pósters con la vertical' : kind === 'workout' ? 'Tarjetas con la horizontal' : 'Sin vertical: tarjetas horizontales'}>
        <div className="flex h-full flex-col gap-3 px-2.5 pt-6">
          <Line w="45%" h={6} />
          <div className="flex gap-1.5 overflow-hidden">
            {posters ? (
              <>
                <div className="w-[64px] flex-none">
                  <Pic src={tall} className="aspect-[9/16] rounded-md" />
                  <p className="mt-1 truncate text-[8px] font-semibold" style={{ color: APP.ink }}>
                    {title}
                  </p>
                </div>
                <div className="aspect-[9/16] w-[64px] flex-none rounded-md" style={{ background: APP.surface }} />
                <div className="aspect-[9/16] w-[64px] flex-none rounded-md" style={{ background: APP.surface }} />
              </>
            ) : (
              <>
                <div className="w-[110px] flex-none">
                  <Pic src={wide} className="aspect-video rounded-md" />
                  <p className="mt-1 truncate text-[8px] font-semibold" style={{ color: APP.ink }}>
                    {title}
                  </p>
                </div>
                <div className="aspect-video w-[110px] flex-none rounded-md" style={{ background: APP.surface }} />
              </>
            )}
          </div>
          <Line w="35%" h={6} />
          <div className="flex gap-1.5">
            <div className="aspect-video w-[110px] flex-none rounded-md" style={{ background: APP.surface }} />
            <div className="aspect-video w-[110px] flex-none rounded-md" style={{ background: APP.surface }} />
          </div>
        </div>
      </Phone>

      <Phone
        title={kind === 'program' ? 'Pantalla del programa' : kind === 'workout' ? 'Pantalla de la rutina' : 'Pantalla de la habilidad'}
        note={kind === 'program' ? (trailerAssetId ? 'Con ▶ para el tráiler' : 'Sin tráiler') : 'Usa la horizontal'}
      >
        <div className="flex h-full flex-col">
          <Pic src={kind === 'program' && posterAssetId ? tall : (wide ?? (kind === 'program' ? trailerFrame : null))} className={cn('w-full', kind === 'program' && posterAssetId ? 'aspect-square' : 'aspect-video')}>
            {kind === 'program' && trailerAssetId && (
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90">
                  <svg viewBox="0 0 24 24" className="ml-0.5 h-3.5 w-3.5" fill={APP.bg} aria-hidden="true">
                    <path d="M8 5.5v13l11-6.5z" />
                  </svg>
                </span>
              </div>
            )}
          </Pic>
          <div className="flex flex-col gap-2 px-2.5 pt-2">
            <p className="truncate text-[13px] font-extrabold" style={{ color: APP.ink }}>
              {title}
            </p>
            <div className="flex gap-1">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-7 flex-1 rounded-md" style={{ background: APP.surface }} />
              ))}
            </div>
            <Line w="90%" h={4} c={APP.ink3} />
            <Line w="75%" h={4} c={APP.ink3} />
            <Line w="82%" h={4} c={APP.ink3} />
          </div>
          <div className="mx-2.5 mb-4 mt-auto h-5 rounded" style={{ background: APP.accent }} />
        </div>
      </Phone>
    </div>
  );
}
