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
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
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
 * The top bar's buttons, like YouSendIt's: «Guardar» always there and disabled
 * with nothing to save, a chevron with the alternatives, and «Publicar».
 * - unpublished: «Guardar» writes it; «Publicar» writes it published.
 * - live: «Guardar» stores the edits as the next version (the published one is
 *   never saved onto); the chevron offers that even with no edits.
 * - draft: «Guardar» writes the draft; the chevron can delete the version;
 *   «Publicar» makes it live.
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
  onDiscardDraft,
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
  /** Draft mode: drop the whole version. */
  onDiscardDraft: () => void;
}): BarAction[] {
  const off = busy || savingDraft;
  const publish: BarAction = { label: 'Publicar', onClick: onPublish, disabled: off, busy, busyLabel: 'Publicando…' };
  if (mode === 'unpublished') {
    return [{ label: 'Guardar', onClick: onSaveLive, variant: 'outline', disabled: off || !unsaved, title: unsaved ? undefined : 'Nada que guardar', busy, busyLabel: 'Guardando…' }, publish];
  }
  if (mode === 'live') {
    return [
      {
        label: 'Guardar',
        onClick: () => void saveDraft(true),
        variant: 'outline',
        disabled: off || !unsaved,
        title: unsaved ? `Se guarda como versión ${nextNumber}: la publicada no se toca` : 'Nada que guardar',
        busy: savingDraft,
        busyLabel: 'Guardando…',
        menu: [{ label: `Guardar como versión ${nextNumber}`, onSelect: () => void saveDraft(true) }],
      },
    ];
  }
  return [
    {
      label: 'Guardar',
      onClick: () => void saveDraft(false),
      variant: 'outline',
      disabled: off || !unsaved,
      title: unsaved ? undefined : 'Nada que guardar',
      busy: savingDraft,
      busyLabel: 'Guardando…',
      menu: [
        { label: 'Guardar como versión nueva', onSelect: () => undefined, disabled: true, title: `Ya hay una versión en curso (la ${nextNumber}): publícala o elimínala para empezar otra` },
        { label: `Eliminar versión ${nextNumber}`, onSelect: onDiscardDraft, danger: true },
      ],
    },
    publish,
  ];
}

/**
 * Leaving the page (a link in the app) with unsaved edits asks first: «Descartar
 * cambios», «Seguir editando» or «Guardar» (then it goes). Reloading or closing
 * the tab gets the browser's own prompt from useVersioning.
 */
export function useLeaveGuard({ unsaved, save }: { unsaved: boolean; save: () => Promise<unknown> }) {
  const router = useRouter();
  const [leaving, setLeaving] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const unsavedRef = useRef(unsaved);
  unsavedRef.current = unsaved;
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!unsavedRef.current) return;
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaving(url.pathname + url.search);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
  const go = (href: string) => {
    unsavedRef.current = false;
    setLeaving(null);
    router.push(href);
  };
  const dialog = leaving ? (
    <Dialog open onClose={() => setLeaving(null)} title="Cambios sin guardar" className="max-w-md">
      <div className="flex flex-col gap-5 px-5 py-4">
        <p className="text-[14px] text-ink-2">¿Guardar los cambios antes de salir?</p>
        <div className="flex items-center justify-between gap-2">
          <button type="button" onClick={() => go(leaving)} className="text-[13px] font-semibold text-accent-dark underline-offset-2 hover:underline">
            Descartar cambios
          </button>
          <span className="flex gap-2">
            <Button variant="outline" onClick={() => setLeaving(null)}>
              Seguir editando
            </Button>
            <Button
              disabled={saving}
              className="bg-ink hover:bg-ink-2"
              onClick={async () => {
                setSaving(true);
                try {
                  await save();
                  go(leaving);
                } catch {
                  // The save's own toast says what went wrong; the person stays.
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving ? 'Guardando…' : 'Guardar'}
            </Button>
          </span>
        </div>
      </div>
    </Dialog>
  ) : null;
  return { dialog };
}
