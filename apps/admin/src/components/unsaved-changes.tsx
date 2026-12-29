'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { es } from '@/i18n/es';

/**
 * Shopify-style unsaved changes: a floating "Cambios sin guardar · Descartar ·
 * Guardar" bar at the bottom while `dirty`, ⌘S to save, the browser prompt on
 * reload/close, and in-app navigation blocked with a shake of the bar. The host
 * renders `bar` inside a `relative` container, puts `spacer` at the end of its
 * scrolling content (so the bar covers nothing once scrolled to the bottom)
 * and routes its own back actions through `guardNav`.
 */
export function useUnsavedChanges({
  dirty,
  saving,
  onSave,
  onDiscard,
  canSave = true,
  labels,
  note,
  blockNavigation = true,
}: {
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  canSave?: boolean;
  /** The bar's words, when they aren't «Cambios sin guardar · Descartar · Guardar» (e.g. publishing an autosaved draft). */
  labels?: { title?: string; discard?: string; save?: string; saving?: string };
  /** A quiet line after the title (e.g. «borrador guardado hace 5 s»). */
  note?: ReactNode;
  /** Off when leaving loses nothing (the work is autosaved elsewhere): no link blocking, no reload prompt. */
  blockNavigation?: boolean;
}): { bar: ReactNode; /** The same without a place of its own: for a page's header (`center`). */ pill: ReactNode; spacer: ReactNode; guardNav: (go: () => void) => void; shake: () => void } {
  const [shake, setShake] = useState(0);
  const hold = dirty && blockNavigation;
  const dirtyRef = useRef(hold);
  dirtyRef.current = hold;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  const guardNav = (go: () => void) => {
    if (dirtyRef.current) setShake((n) => n + 1);
    else go();
  };
  // Clicks on the app's own links are intercepted while dirty.
  useEffect(() => {
    if (!hold) return;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setShake((n) => n + 1);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [hold]);
  useEffect(() => {
    if (!shake) return;
    const t = window.setTimeout(() => setShake(0), 600);
    return () => window.clearTimeout(t);
  }, [shake]);
  // ⌘S / Ctrl+S saves when there is something to save.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (dirtyRef.current) onSaveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // Reload/close with unsaved changes asks first (the browser's own prompt).
  useEffect(() => {
    if (!hold) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [hold]);

  const pill = dirty ? (
    <div
      key={shake}
      className={cn(
        'pointer-events-auto flex items-center gap-1 rounded-full bg-ink p-1 pl-4 text-white',
        shake > 0 && 'animate-shake',
      )}
    >
      <span className="mr-2 text-[13px] font-semibold">{labels?.title ?? 'Cambios sin guardar'}</span>
      {note && <span className="mr-2 text-[11.5px] text-white/60">{note}</span>}
      <button
        type="button"
        onClick={onDiscard}
        disabled={saving}
        className="rounded-full px-3 py-1.5 text-[13px] font-semibold text-white/85 hover:bg-white/15 hover:text-white disabled:opacity-50"
      >
        {labels?.discard ?? 'Descartar'}
      </button>
      <button
        type="button"
        onClick={onSave}
        disabled={saving || !canSave}
        className="rounded-full bg-white px-3.5 py-1.5 text-[13px] font-bold text-ink hover:bg-white/90 disabled:opacity-60"
      >
        {saving ? (labels?.saving ?? es.app.saving) : (labels?.save ?? es.app.save)}
      </button>
    </div>
  ) : null;
  const bar = pill && <div className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center [&>div]:shadow-[0_12px_32px_-8px_rgba(0,0,0,0.45)]">{pill}</div>;

  // The bar's height plus its margin, so the last of the content scrolls clear of it.
  const spacer = dirty ? <div aria-hidden className="h-[72px] shrink-0" /> : null;

  return { bar, pill, spacer, guardNav, shake: () => setShake((n) => n + 1) };
}
