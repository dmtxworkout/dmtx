// The member's own data (`/app/me`: user, access, profile), kept on the phone so
// Perfil and «Tus datos» open without network, and the profile changes made
// without network, kept in the same file and sent when the API can be reached
// again (on launch, each time the app comes back to the front, and when `/me`
// next answers). Last write wins: a change sent late replaces what the server had.
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { File, Paths } from 'expo-file-system';
import type { QueryClient } from '@tanstack/react-query';
import type { UpdateProfileInput } from '@dmtx/schemas';
import { ApiError, api } from './api';
import type { Me } from './types';

interface Stored {
  /** The last answer from the API. */
  me: Me | null;
  /** Profile changes the API has not taken yet. */
  pending: UpdateProfileInput | null;
}

let stored: Stored = { me: null, pending: null };
let loaded = false;
let flushing = false;
let initialized = false;
let client: QueryClient | null = null;
const listeners = new Set<() => void>();
const file = () => new File(Paths.document, 'me.json');

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const f = file();
    if (f.exists) {
      const p = JSON.parse(f.textSync()) as Partial<Stored>;
      stored = { me: p.me ?? null, pending: p.pending ?? null };
    }
  } catch {
    // Unreadable file: nothing kept.
  }
}

function set(next: Partial<Stored>) {
  stored = { ...stored, ...next };
  try {
    const f = file();
    if (!f.exists) f.create({ intermediates: true });
    f.write(JSON.stringify(stored));
  } catch {
    // Disk trouble: the copy lives on in memory for this run.
  }
  listeners.forEach((l) => l());
}

/** What the member sees: the server's profile with the changes not yet sent on top. */
const withPending = (me: Me): Me =>
  stored.pending ? { ...me, profile: { ...me.profile, ...stored.pending } } : me;

/**
 * `/me` for the queries: from the API, and kept on the phone; when the API
 * cannot be reached, the kept copy. An answer from the server that refuses
 * (signed out, for one) still throws.
 */
export async function fetchMe(): Promise<Me> {
  load();
  try {
    const me = await api.me();
    set({ me });
    // The API is back: what waited goes now.
    if (stored.pending) void flushPendingProfile();
    return withPending(me);
  } catch (e) {
    if (e instanceof ApiError || !stored.me) throw e;
    return withPending(stored.me);
  }
}

/**
 * Save profile changes. Resolves `{ queued: true }` when the API could not be
 * reached and they were kept on the phone to send later; a refusal still throws.
 */
export async function updateProfile(input: UpdateProfileInput): Promise<{ queued: boolean }> {
  load();
  try {
    const profile = await api.updateProfile(input);
    set({ me: stored.me ? { ...stored.me, profile } : null });
    return { queued: false };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    set({ pending: { ...stored.pending, ...input } });
    return { queued: true };
  }
}

/** Send the profile changes that wait, if the API can be reached now. */
export async function flushPendingProfile() {
  load();
  if (flushing || !stored.pending) return;
  flushing = true;
  const sending = stored.pending;
  try {
    const profile = await api.updateProfile(sending);
    // A change made while this one was on its way stays pending (it already carries both).
    set({
      me: stored.me ? { ...stored.me, profile } : null,
      pending: stored.pending === sending ? null : stored.pending,
    });
    void client?.invalidateQueries({ queryKey: ['me'] });
  } catch (e) {
    // Still offline, or the server is having trouble (or the session ran out): later.
    // Refused for good (bad data): dropping it keeps the copy honest.
    if (e instanceof ApiError && e.status < 500 && e.status !== 401) set({ pending: null });
  } finally {
    flushing = false;
  }
}

/** Read what was kept and send what waits, now and each time the app comes back. Once per launch. */
export function initMeSync(qc: QueryClient) {
  client = qc;
  if (initialized) return;
  initialized = true;
  load();
  void flushPendingProfile();
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void flushPendingProfile();
  });
}

/** Signed out: the copy belongs to whoever left. */
export function clearMe() {
  loaded = true;
  stored = { me: null, pending: null };
  try {
    const f = file();
    if (f.exists) f.delete();
  } catch {
    // Nothing to remove.
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** Whether profile changes wait to be sent. */
export const usePendingProfile = () =>
  useSyncExternalStore(subscribe, () => stored.pending !== null);
