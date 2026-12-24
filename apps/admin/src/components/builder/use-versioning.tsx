'use client';

// How the builders save, with versions like YouSendIt's flow builder:
//
// - Not published yet («unpublished»): «Guardar» writes it; nothing is live.
// - Published, the live version on the canvas («live»): it is NEVER saved onto.
//   «Guardar como versión nueva», its only button, stores what is on screen as a
//   version in progress (a draft) and opens it.
// - A version in progress on the canvas («draft», `?v=<id>` in the URL): «Guardar»
//   writes it (⌘S too); the chevron copies it as another version or deletes it;
//   «Publicar» makes it live, always as a new published version with that same
//   number. The members go on to it by themselves, unless what they follow (a
//   program's days, a skill's levels and goals) changed: then it asks.
//
// Several versions in progress may exist at once, to publish in any order (see
// @dmtx/schemas dto/draft).
// Nothing autosaves: leaving with unsaved edits asks first.
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ContentStatus, Draft, DraftKind, DraftPayload, DraftRef, ProgramWorkout, RevisionDetail, RevisionRef } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { es } from '@/i18n/es';
import type { BarAction } from './ui';
import type { VersionTarget } from './revision-history';

export type VersionMode = 'unpublished' | 'live' | 'draft';

/** The URL of a version of the entity at `pathname`: the live one, a draft (`?v=`) or a published version (`?r=`). */
export const versionHref = (pathname: string, target: VersionTarget | null) => (!target || target === 'live' ? pathname : 'draftId' in target ? `${pathname}?v=${target.draftId}` : `${pathname}?r=${target.revisionId}`);

// The version the canvas is about to become without changing what it shows («Guardar» made a version of it, «Publicar»
// made it the live one): the builder stays mounted — same zoom, scroll, open card — and only the URL moves on.
let sameCanvas: string | null = null;
const LIVE = 'live';

/** Move the URL to a version whose content is already on the canvas. Through the History API: nothing is fetched again. */
function continueAs(href: string, version: string, how: 'push' | 'replace') {
  sameCanvas = version;
  if (how === 'push') window.history.pushState(null, '', href);
  else window.history.replaceState(null, '', href);
}

/**
 * The React key of a builder: another version (picked in the versions card, or with the browser's Back) is a new
 * canvas; one the canvas turned into by saving or publishing is the same one. `version`: a draft's or revision's id,
 * or null for the live one.
 */
export function useCanvasKey(version: string | null): string {
  const now = version ?? LIVE;
  const [canvas, setCanvas] = useState({ version: now, n: 0 });
  if (canvas.version !== now) setCanvas({ version: now, n: sameCanvas === now ? canvas.n : canvas.n + 1 });
  useEffect(() => {
    sameCanvas = null;
  }, [now]);
  return String(canvas.n);
}

export function useVersioning<P extends DraftPayload>({
  kind,
  ownerId,
  status,
  draft,
  payload,
  payloadJson,
  publishedJson,
  draftJson,
  rutinas,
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
  /** The rutinas on the canvas as the server has them (a program's, a skill's), for a version saved from it to be opened with. */
  rutinas?: () => ProgramWorkout[];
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
  /** On a version in progress: it says the same as what is live, so there is nothing to publish. */
  const sameAsLive = mode === 'draft' && !!payloadJson && payloadJson === publishedJson;
  const invalidate = () => qc.invalidateQueries({ queryKey: [kind, ownerId] });
  /** What a draft holds now, for whoever opens it next (the builder page reads it from here instead of loading it). */
  const remember = (ref: DraftRef, p: DraftPayload) => qc.setQueryData<Draft>(['draft', kind, ownerId, ref.id], { ...ref, kind, payload: p, rutinas: rutinas?.() ?? [] });

  /** «Guardar» on the open draft. */
  const write = useMutation({
    mutationFn: async () => {
      if (!payload || !payloadJson || !draft) return;
      const ref = await api.drafts.update(kind, ownerId, draft.id, { payload });
      touched.current = true;
      saved.current = payloadJson;
      remember(ref, payload);
    },
    onSuccess: () => {
      toast('Versión guardada');
      void invalidate();
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });
  /** «Guardar como versión nueva» / «Copiar»: a new draft from a payload (what is on screen by default), then opened. */
  const create = useMutation({
    mutationFn: async (from?: () => Promise<DraftPayload>) => {
      const p = from ? await from() : payload;
      if (!p) throw new Error('Todavía está cargando');
      const ref = await api.drafts.create(kind, ownerId, { payload: p });
      return { ref, payload: p, json: payloadJson };
    },
    onSuccess: ({ ref, payload: sent, json }, from) => {
      toast(`Guardado como ${ref.name}`);
      void invalidate();
      const href = versionHref(pathname, { draftId: ref.id });
      if (from) return router.push(href);
      remember(ref, sent);
      // A new version of what is on screen: the canvas goes on as that version (what was typed meanwhile is still to save).
      touched.current = true;
      saved.current = json;
      continueAs(href, ref.id, 'push');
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
  /** Published from a version, with the live one already on the canvas: the URL drops the version. */
  const goLive = useCallback(() => continueAs(pathname, LIVE, 'replace'), [pathname]);

  return {
    mode,
    unsaved,
    sameAsLive,
    /** «Guardar» on the open draft, or (anywhere) as a new version. */
    save: (asNew: boolean) => (asNew || mode !== 'draft' ? create.mutateAsync(undefined) : write.mutateAsync()),
    /** A new version from any payload (a copy of another draft, or of a published version), fetched as part of it. */
    createFrom: (from: () => Promise<DraftPayload>) => create.mutateAsync(from),
    remove: remove.mutateAsync,
    saving: write.isPending || create.isPending,
    /** What the canvas says meanwhile: a new version takes it over; saving the open one leaves it free to go on editing. */
    working: create.isPending ? (create.variables ? 'Copiando la versión…' : 'Guardando como versión nueva…') : null,
    reset,
    goLive,
    /** The URL of a version, to switch through the leave guard. */
    href: (target: VersionTarget | null) => versionHref(pathname, target),
  };
}

/** «Versión 3 publicada», for the toast. */
export const publishedToast = (current: RevisionRef | null) => (current ? `Versión ${current.number} publicada` : 'Publicado');

/** Beside the name in the top bar: whether what is on the canvas is a draft or what is published. */
export function VersionBadge({ status, draft, revision, current }: { status: ContentStatus; draft: DraftRef | Draft | null; revision: RevisionDetail | null; current: RevisionRef | null }) {
  if (status === 'published' && !draft && revision && revision.id !== current?.id) return <Badge>Versión anterior</Badge>;
  const shown = status === 'published' && draft ? 'draft' : status;
  return (
    <Badge tone={shown} className="shrink-0">
      {es.status[shown]}
    </Badge>
  );
}

/**
 * The top bar's buttons. On a draft (or before the first publish) «Guardar» is
 * always there, disabled with nothing to save, and «Publicar» beside it; a
 * draft's has a chevron with the alternatives. The published version has a
 * single one: «Guardar como versión nueva».
 */
export function versionActions({
  mode,
  unsaved,
  nothingNew = false,
  settingsOnly = false,
  busy,
  publishing,
  saving,
  draft,
  save,
  onSaveLive,
  onPublish,
  onDeleteDraft,
}: {
  mode: VersionMode;
  unsaved: boolean;
  /** A version in progress equal to the published one: «Publicar» is off. */
  nothingNew?: boolean;
  /** On the live version: only the settings changed (nothing that makes a new version), so «Guardar» writes them live through `onSaveLive`. */
  settingsOnly?: boolean;
  /** A save or publish of the builder's own in flight. */
  busy: boolean;
  /** That one publishes (it is «Publicar» that says so, not «Guardar»). */
  publishing: boolean;
  saving: boolean;
  draft: DraftRef | null;
  save: (asNew: boolean) => Promise<unknown>;
  onSaveLive: () => void;
  onPublish: () => void;
  onDeleteDraft: () => void;
}): BarAction[] {
  const off = busy || saving;
  const publish: BarAction = { label: 'Publicar', onClick: onPublish, disabled: off || nothingNew, title: nothingNew ? 'Es igual a la publicada' : undefined, busy: busy && publishing, busyLabel: 'Publicando…' };
  if (mode === 'unpublished') {
    return [{ label: 'Guardar', onClick: onSaveLive, variant: 'outline', disabled: off || !unsaved, title: unsaved ? undefined : 'Nada que guardar', busy: busy && !publishing, busyLabel: 'Guardando…' }, publish];
  }
  if (mode === 'live') {
    if (settingsOnly && unsaved) {
      return [{ label: 'Guardar ajustes', onClick: onSaveLive, variant: 'outline', disabled: off, title: 'Solo cambian los ajustes: se publican tal cual, sin una versión nueva', busy, busyLabel: 'Guardando…' }];
    }
    return [{ label: 'Guardar como versión nueva', onClick: () => void save(true), variant: 'outline', disabled: off, title: 'La publicada no se toca', busy: saving, busyLabel: 'Guardando…' }];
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
      menu: [{ label: 'Guardar como versión nueva', onSelect: () => void save(true) }, { label: `Eliminar ${draft?.name ?? 'esta versión'}`, onSelect: onDeleteDraft, danger: true }],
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
