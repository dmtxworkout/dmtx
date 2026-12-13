'use client';

// How the builders save, in three situations (like YouSendIt's flow builder):
//
// - Not published yet («unpublished»): «Guardar» writes it; nothing is live.
// - Published, with no version in progress («live»): the canvas shows what is
//   live and it is NEVER saved onto. Edits wait in the page; «Guardar como
//   versión nueva» (always there) stores them as the next version, a draft.
// - Published, with a version in progress («draft»): the canvas shows the
//   draft. «Guardar» writes it (⌘S too), «Descartar versión» drops it, and
//   «Publicar» makes it live — asking what to do with the members mid-way.
//
// Nothing autosaves: leaving with unsaved edits asks first.
import { useCallback, useEffect, useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { ContentStatus } from '@dmtx/schemas';
import { toast } from '@/components/ui/toast';
import { es } from '@/i18n/es';
import type { BarAction } from './ui';

export type VersionMode = 'unpublished' | 'live' | 'draft';

export function useVersioning<P>({
  status,
  hasDraft,
  revisionNumber,
  payload,
  payloadJson,
  publishedJson,
  draftJson,
  saveDraft,
}: {
  /** What is live on the server (not what the card's dropdown says). */
  status: ContentStatus;
  hasDraft: boolean;
  revisionNumber: number | null;
  /** What «Guardar» would send, or null while the catalog is loading. */
  payload: P | null;
  payloadJson: string | null;
  /** What is live / saved, as that same JSON. */
  publishedJson: string | null;
  /** The draft on the server as that JSON, if any. */
  draftJson: string | null;
  saveDraft: (p: P) => Promise<unknown>;
}) {
  const mode: VersionMode = status !== 'published' ? 'unpublished' : hasDraft ? 'draft' : 'live';
  const nextNumber = (revisionNumber ?? 0) + 1;

  // The draft as last saved from here (it follows the server until the first save here).
  const saved = useRef(draftJson);
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) saved.current = draftJson;
  }, [draftJson]);

  const reference = mode === 'draft' ? saved.current : publishedJson;
  /** Whether what is on screen differs from what is stored (live, or the saved draft). */
  const unsaved = !!payloadJson && !!reference && payloadJson !== reference;

  const write = useMutation({
    mutationFn: async (asNew: boolean) => {
      if (!payload || !payloadJson) return;
      await saveDraft(payload);
      touched.current = true;
      saved.current = payloadJson;
      return asNew;
    },
    onSuccess: (asNew) => toast(asNew ? `Guardado como versión ${nextNumber} (borrador)` : 'Versión guardada'),
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });

  /** After a reload: the server's draft (or none) is the reference again. */
  const reset = useCallback(() => {
    touched.current = false;
  }, []);

  // Leaving the page with unsaved edits: the browser's own prompt.
  useEffect(() => {
    if (!unsaved) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [unsaved]);

  return { mode, nextNumber, unsaved, saveDraft: write.mutateAsync, savingDraft: write.isPending, reset };
}

/**
 * The top bar's buttons for a mode. `onSaveLive` writes an unpublished entity;
 * `onPublish` makes the draft live; `onDiscard` drops the edits on screen (or
 * the whole draft, in draft mode).
 */
export function versionActions({
  mode,
  unsaved,
  busy,
  savingDraft,
  nextNumber,
  saveDraft,
  onSaveLive,
  onPublish,
  onDiscard,
  saveLiveLabel = 'Guardar',
}: {
  mode: VersionMode;
  unsaved: boolean;
  /** A save or publish of the builder's own in flight. */
  busy: boolean;
  savingDraft: boolean;
  nextNumber: number;
  saveDraft: (asNew: boolean) => Promise<unknown>;
  onSaveLive: () => void;
  onPublish: () => void;
  onDiscard: () => void;
  saveLiveLabel?: string;
}): { note?: string; actions: BarAction[] } {
  const off = busy || savingDraft;
  const discard: BarAction = { label: mode === 'draft' ? 'Descartar versión' : 'Descartar', onClick: onDiscard, variant: 'outline', disabled: off };
  if (mode === 'unpublished') {
    return unsaved ? { note: 'Cambios sin guardar', actions: [discard, { label: saveLiveLabel, onClick: onSaveLive, disabled: off, busy, busyLabel: 'Guardando…' }] } : { actions: [] };
  }
  if (mode === 'live') {
    return {
      note: unsaved ? 'Cambios sin guardar · la versión publicada no se toca' : undefined,
      actions: [...(unsaved ? [discard] : []), { label: `Guardar como versión ${nextNumber}`, onClick: () => void saveDraft(true), disabled: off, busy: savingDraft, busyLabel: 'Guardando…' }],
    };
  }
  return {
    note: unsaved ? 'Cambios sin guardar' : undefined,
    actions: [
      discard,
      ...(unsaved ? [{ label: 'Guardar', onClick: () => void saveDraft(false), variant: 'outline' as const, disabled: off, busy: savingDraft, busyLabel: 'Guardando…' }] : []),
      { label: 'Publicar', onClick: onPublish, disabled: off, busy, busyLabel: 'Publicando…' },
    ],
  };
}
