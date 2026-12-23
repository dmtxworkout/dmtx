'use client';

// A piece of state with undo / redo: every change the admin makes is a step
// back (changes within a short moment, such as typing, merge into one step);
// `reset` replaces it without a step (a reload, «Descartar», a restore).
import { useCallback, useEffect, useState, type SetStateAction } from 'react';

const MAX_STEPS = 100;
/** Changes closer than this merge into one step, so typing a word is one undo. */
const MERGE_MS = 700;

interface History<T> {
  past: T[];
  present: T;
  future: T[];
  at: number;
}

export function useUndoable<T>(initial: () => T) {
  const [h, setH] = useState<History<T>>(() => ({ past: [], present: initial(), future: [], at: 0 }));

  const setState = useCallback((update: SetStateAction<T>) => {
    setH((cur) => {
      const next = typeof update === 'function' ? (update as (s: T) => T)(cur.present) : update;
      if (next === cur.present) return cur;
      const now = Date.now();
      if (now - cur.at < MERGE_MS) return { ...cur, present: next, future: [], at: now };
      return { past: [...cur.past.slice(-(MAX_STEPS - 1)), cur.present], present: next, future: [], at: now };
    });
  }, []);

  const reset = useCallback((value: SetStateAction<T>) => setH((cur) => ({ past: [], present: typeof value === 'function' ? (value as (s: T) => T)(cur.present) : value, future: [], at: 0 })), []);

  const undo = useCallback(() => {
    setH((cur) => {
      const prev = cur.past[cur.past.length - 1];
      if (prev === undefined) return cur;
      return { past: cur.past.slice(0, -1), present: prev, future: [cur.present, ...cur.future], at: 0 };
    });
  }, []);

  const redo = useCallback(() => {
    setH((cur) => {
      const next = cur.future[0];
      if (next === undefined) return cur;
      return { past: [...cur.past, cur.present], present: next, future: cur.future.slice(1), at: 0 };
    });
  }, []);

  // ⌘Z / ⇧⌘Z outside a text field (a field keeps its own undo).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input, textarea, select, [contenteditable="true"]') || t.isContentEditable)) return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  return { state: h.present, setState, reset, undo, redo, canUndo: h.past.length > 0, canRedo: h.future.length > 0 };
}
