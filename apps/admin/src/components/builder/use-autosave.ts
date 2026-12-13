'use client';

// The builders' autosave: a moment after each change, the whole thing as the
// admin left it goes to the server as a draft (never seen by the app) until
// «Guardar» / «Publicar». Reports what the top bar shows next to the name: a
// spinner while something is still to be saved, a check once the draft is.
import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';

const DELAY_MS = 1500;

export function useAutosave<P>({
  payload,
  payloadJson,
  dirty,
  savedJson,
  savedAt,
  save,
}: {
  /** What «Guardar» would send, or null while the catalog is loading. */
  payload: P | null;
  payloadJson: string | null;
  /** Whether it differs from what is saved / published. */
  dirty: boolean;
  /** The draft on the server when the page opened (its JSON and when), if any. */
  savedJson: string | null;
  savedAt: string | null;
  save: (p: P) => Promise<{ draftUpdatedAt: string }>;
}) {
  const saved = useRef<string | null>(savedJson);
  // Until the first save here, the draft's JSON follows the caller (it settles once the catalog loads).
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) saved.current = savedJson;
  }, [savedJson]);
  const [at, setAt] = useState<string | null>(savedAt);
  const m = useMutation({ mutationFn: save, onSuccess: (r) => setAt(r.draftUpdatedAt) });

  useEffect(() => {
    if (!payload || !payloadJson || !dirty || payloadJson === saved.current) return;
    const t = window.setTimeout(() => {
      touched.current = true;
      saved.current = payloadJson;
      m.mutate(payload);
    }, DELAY_MS);
    return () => window.clearTimeout(t);
  }, [payload, payloadJson, dirty, m]);

  /** After a reload (saved, discarded, restored): what the server has now. */
  const reset = (json: string | null, when: string | null) => {
    touched.current = true;
    saved.current = json;
    setAt(when);
  };

  const status: 'saving' | 'saved' | null = !dirty ? null : m.isPending || payloadJson !== saved.current ? 'saving' : at ? 'saved' : null;
  return { status, reset };
}
