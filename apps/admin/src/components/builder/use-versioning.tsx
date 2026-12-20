'use client';

// How the builders save, with versions like YouSendIt's flow builder:
//
// - Not published yet («unpublished»): «Guardar» writes it; nothing is live.
// - Published, the live version on the canvas («live»): it is NEVER saved onto.
//   «Guardar» stores the edits as a new version in progress (a draft) and opens it.
// - A version in progress on the canvas («draft», `?v=<id>` in the URL): «Guardar»
//   writes it (⌘S too); the chevron copies it as another version or deletes it;
//   «Publicar» makes it live — asking what to do with the members mid-way.
//
// Several versions in progress may exist at once (see @dmtx/schemas dto/draft).
// Nothing autosaves: leaving with unsaved edits asks first.
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ContentStatus, DraftKind, DraftPayload, DraftRef } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { es } from '@/i18n/es';
import type { BarAction } from './ui';
import type { VersionTarget } from './revision-history';

export type VersionMode = 'unpublished' | 'live' | 'draft';

/** The URL of a version of the entity at `pathname`: the live one, a draft (`?v=`) or a published version (`?r=`). */
export const versionHref = (pathname: string, target: VersionTarget | null) => (!target || target === 'live' ? pathname : 'draftId' in target ? `${pathname}?v=${target.draftId}` : `${pathname}?r=${target.revisionId}`);

export function useVersioning<P extends DraftPayload>({
  kind,
  ownerId,
  status,
  draft,
  payload,
  payloadJson,
  publishedJson,
  draftJson,
}: {
  kind: DraftKind;
  ownerId: string;
  /** What is live on the server (not what the card's dropdown says). */
  status: ContentStatus;
  /** The version in progress on the canvas, if the URL names one. */
  draft: DraftRef | null;
  /** What «Guardar» would send, or null while the catalog is loading. */
  payload: P | null;
  payloadJson: string | null;
  /** What is live, as that same JSON. */
  publishedJson: string | null;
  /** The open draft as loaded, as that JSON. */
  draftJson: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const mode: VersionMode = status !== 'published' ? 'unpublished' : draft ? 'draft' : 'live';

  // The draft as last saved from here (it follows what was loaded until the first save here).
  const saved = useRef(draftJson);
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) saved.current = draftJson;
  }, [draftJson]);

  const reference = mode === 'draft' ? saved.current : publishedJson;
  /** Whether what is on screen differs from what is stored (live, or the saved draft). */
  const unsaved = !!payloadJson && !!reference && payloadJson !== reference;
  const invalidate = () => qc.invalidateQueries({ queryKey: [kind, ownerId] });

  /** «Guardar» on the open draft. */
  const write = useMutation({
    mutationFn: async () => {
      if (!payload || !payloadJson || !draft) return;
      await api.drafts.update(kind, ownerId, draft.id, { payload });
      touched.current = true;
      saved.current = payloadJson;
    },
    onSuccess: () => {
      toast('Versión guardada');
      void invalidate();
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });
  /** «Guardar como versión nueva» / «Copiar»: a new draft from a payload (what is on screen by default), then opened. */
  const create = useMutation({
    mutationFn: async (from?: DraftPayload) => {
      const p = from ?? payload;
      if (!p) throw new Error('Todavía está cargando');
      return api.drafts.create(kind, ownerId, { payload: p });
    },
    onSuccess: (ref, from) => {
      toast(`Guardado como ${ref.name}`);
      // A new version of what was on screen holds it all: opening it loses nothing.
      if (!from) {
        touched.current = true;
        saved.current = payloadJson;
      }
      void invalidate();
      router.push(versionHref(pathname, { draftId: ref.id }));
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });
  /** «Eliminar versión»: the draft goes; if it was the one open, the live version shows. */
  const remove = useMutation({
    mutationFn: (draftId: string) => api.drafts.remove(kind, ownerId, draftId),
    onSuccess: (_r, draftId) => {
      toast('Versión eliminada');
      void invalidate();
      if (draft?.id === draftId) {
        touched.current = true;
        saved.current = null;
        router.replace(pathname);
      }
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });

  // Leaving the page with unsaved edits: the browser's own prompt.
  useEffect(() => {
    if (!unsaved) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [unsaved]);

  /** After the entity reloads (a publish): what the server has is the reference again. */
  const reset = useCallback(() => {
    touched.current = false;
  }, []);

  return {
    mode,
    unsaved,
    /** «Guardar» on the open draft, or (anywhere) as a new version. */
    save: (asNew: boolean) => (asNew || mode !== 'draft' ? create.mutateAsync(undefined) : write.mutateAsync()),
    /** A new version from any payload (a copy of another draft, or of a published version). */
    createFrom: (p: DraftPayload) => create.mutateAsync(p),
    remove: remove.mutateAsync,
    saving: write.isPending || create.isPending,
    reset,
    /** The URL of a version, to switch through the leave guard. */
    href: (target: VersionTarget | null) => versionHref(pathname, target),
  };
}

/**
 * The top bar's buttons, like YouSendIt's: «Guardar» always there and disabled
 * with nothing to save, a chevron with the alternatives, and «Publicar».
 */
export function versionActions({
  mode,
  unsaved,
  settingsOnly = false,
  busy,
  saving,
  draft,
  save,
  onSaveLive,
  onPublish,
  onDeleteDraft,
}: {
  mode: VersionMode;
  unsaved: boolean;
  /** On the live version: only the settings changed (nothing that makes a new version), so «Guardar» writes them live through `onSaveLive`. */
  settingsOnly?: boolean;
  /** A save or publish of the builder's own in flight. */
  busy: boolean;
  saving: boolean;
  draft: DraftRef | null;
  save: (asNew: boolean) => Promise<unknown>;
  onSaveLive: () => void;
  onPublish: () => void;
  onDeleteDraft: () => void;
}): BarAction[] {
  const off = busy || saving;
  const publish: BarAction = { label: 'Publicar', onClick: onPublish, disabled: off, busy, busyLabel: 'Publicando…' };
  const asNew = { label: 'Guardar como versión nueva', onSelect: () => void save(true) };
  if (mode === 'unpublished') {
    return [{ label: 'Guardar', onClick: onSaveLive, variant: 'outline', disabled: off || !unsaved, title: unsaved ? undefined : 'Nada que guardar', busy, busyLabel: 'Guardando…' }, publish];
  }
  if (mode === 'live') {
    if (settingsOnly && unsaved) {
      return [{ label: 'Guardar', onClick: onSaveLive, variant: 'outline', disabled: off, title: 'Solo cambian los ajustes: se publican tal cual, sin una versión nueva', busy, busyLabel: 'Guardando…', menu: [asNew] }];
    }
    return [
      {
        label: 'Guardar',
        onClick: () => void save(true),
        variant: 'outline',
        disabled: off || !unsaved,
        title: unsaved ? 'Se guarda como una versión nueva: la publicada no se toca' : 'Nada que guardar',
        busy: saving,
        busyLabel: 'Guardando…',
        menu: [asNew],
      },
    ];
  }
  return [
    {
      label: 'Guardar',
      onClick: () => void save(false),
      variant: 'outline',
      disabled: off || !unsaved,
      title: unsaved ? undefined : 'Nada que guardar',
      busy: saving,
      busyLabel: 'Guardando…',
      menu: [asNew, { label: `Eliminar ${draft?.name ?? 'esta versión'}`, onSelect: onDeleteDraft, danger: true }],
    },
    publish,
  ];
}

/**
 * Leaving the page (a link in the app, or a version switch) with unsaved edits
 * asks first: «Descartar cambios», «Seguir editando» or «Guardar» (then it goes).
 * Reloading or closing the tab gets the browser's own prompt from useVersioning.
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
  /** Navigate, asking first when there are unsaved edits (version switches use this). */
  const guardedGo = (href: string) => {
    if (unsavedRef.current) setLeaving(href);
    else router.push(href);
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
  return { dialog, go: guardedGo };
}
