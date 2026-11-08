'use client';

// Subtitles being written by Stream, followed from anywhere in the portal: the
// uploads tray lists them and asks the API every few seconds until they are
// ready (then says so and lets the row go). Stream does the work, so leaving
// the page — or reloading it — loses nothing; the list is kept in
// localStorage so a reload keeps following.
import { useSyncExternalStore } from 'react';

export interface CaptionJob {
  assetId: string;
  name: string;
  status: 'working' | 'done' | 'error';
}

const KEY = 'dmtx.caption-jobs.v1';
let jobs: CaptionJob[] = [];
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    jobs = (JSON.parse(window.localStorage.getItem(KEY) ?? '[]') as CaptionJob[]).filter((j) => j.status === 'working');
  } catch {
    jobs = [];
  }
}

function set(next: CaptionJob[]) {
  jobs = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(jobs.filter((j) => j.status === 'working')));
  } catch {
    // Storage blocked: followed until the tab closes.
  }
  listeners.forEach((l) => l());
}

export function addCaptionJob(assetId: string, name: string) {
  load();
  set([...jobs.filter((j) => j.assetId !== assetId), { assetId, name, status: 'working' }]);
}

export function finishCaptionJob(assetId: string, status: 'done' | 'error') {
  set(jobs.map((j) => (j.assetId === assetId ? { ...j, status } : j)));
  // A finished row stays a moment, then goes; a failed one waits to be closed.
  if (status === 'done') setTimeout(() => dismissCaptionJob(assetId), 8000);
}

export function dismissCaptionJob(assetId: string) {
  set(jobs.filter((j) => j.assetId !== assetId));
}

const EMPTY: CaptionJob[] = [];
export function useCaptionJobs(): CaptionJob[] {
  return useSyncExternalStore(
    (l) => {
      load();
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => (loaded ? jobs : EMPTY),
    () => EMPTY,
  );
}
