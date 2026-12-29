'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/** Whether a list shows only what is published without a cover (`?falta=portada`, where the notifications lead). */
export const useNoCover = () => useSearchParams().get('falta') === 'portada';

/** The filter on, beside the search, to take it off; nothing without it. */
export function NoCoverFilter() {
  const on = useNoCover();
  const router = useRouter();
  const pathname = usePathname();
  if (!on) return null;
  return (
    <button
      type="button"
      onClick={() => router.replace(pathname)}
      aria-label="Quitar el filtro: publicado sin portada"
      className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-ink px-3.5 text-[13px] font-semibold text-white outline-none hover:bg-ink-2 focus-visible:ring-2 focus-visible:ring-accent/40"
    >
      Sin portada
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
    </button>
  );
}
