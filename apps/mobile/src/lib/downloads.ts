// Rutinas saved for offline use. The list and the chosen quality live in a
// JSON file in the app's documents; the videos themselves are fetched by the
// hls-downloads module (the OS keeps only the variant that fits the chosen
// height). A rutina may have a class video per block (`block:<block id>`):
// they are its entry's `videos`, fetched one at a time, and the entry is
// «done» when all of them are. One video downloads at a time across the
// whole queue, so several rutinas get through on their own. Each entry keeps
// the rutina as it was when queued, with every variant of it («Gym», «Casa»),
// so its page and its player open offline in any of them.
// A video is on the phone once: its file is named after the video and its
// quality, every entry that has it (an exercise in several rutinas) shares the
// file and its progress, and it goes when no entry is left with it.
// A guided rutina downloads too: its exercises' demos are videos of the entry
// (`demo:<exercise id>`, at 480p), and one without any is done at once (the
// copy of the rutina is all it needs). The covers and the exercises' pictures
// come along too (`offline-images`): an entry is not «done» until they were
// tried, and one that fails does not fail it (the next launch tries again).
// What changes in the portal reaches the downloads on its own (see «Keeping up»).
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { addNetworkStateListener, getNetworkStateAsync, NetworkStateType, type NetworkState } from 'expo-network';
import {
  addDownloadListeners,
  cancelDownload,
  localUri,
  removeDownload,
  restoreDownloads,
  startDownload,
} from '../../modules/hls-downloads/src';
import { api, ApiError } from './api';
import { blockTitle } from './blocks';
import { imagesIn, keepImages, pruneImages, sameImages } from './offline-images';
import { expiresWithin, videoUid } from './stream-url';
import type { BlockGroup, PlayerExercise, ProgramDetail, SkillDetail, WorkoutDetail, WorkoutSummary } from './types';

export type DownloadQuality = 480 | 720 | 1080;
export const QUALITIES: { value: DownloadQuality; label: string; hint: string }[] = [
  // Measured on Stream's encodes: a 9-minute class at 720p took 50 MB.
  { value: 480, label: 'Baja', hint: '480p · unos 100 MB por cada 30 min' },
  { value: 720, label: 'Media', hint: '720p · unos 180 MB por cada 30 min' },
  { value: 1080, label: 'Alta', hint: '1080p · unos 350 MB por cada 30 min' },
];
export type DownloadStatus = 'queued' | 'downloading' | 'done' | 'error';
/** A block's class video (`block:<block id>`) or an exercise's demo (`demo:<exercise id>`). */
export type VideoSection = `block:${string}` | `demo:${string}`;
const sectionLabel = (w: WorkoutDetail, s: VideoSection) => {
  if (!s.startsWith('block:')) return 'Demostración';
  const b = w.blocks.find((x) => x.id === s.slice(6));
  return b ? blockTitle(b) : 'Clase en video';
};
/** The key of a block's class in a download. */
export const blockVideoKey = (blockId: string): VideoSection => `block:${blockId}`;
/** Demos are short loops: the lowest quality is plenty. */
const DEMO_QUALITY: DownloadQuality = 480;

export interface DownloadVideo {
  section: VideoSection;
  /** The file it is, `<video>@<quality>`: the same one in every entry with this video. */
  file: string;
  status: DownloadStatus;
  /** 0..1 while downloading. */
  fraction: number;
  bytes: number | null;
  /** Where the module put it (relative; see `localVideoUri`). */
  location: string | null;
  /** Being fetched without leave to use the mobile data: the system holds it until there is Wi-Fi. */
  wifiOnly?: boolean;
  error?: string;
}

/**
 * Who asked for a download: the member from the rutina's own page (`self`), or
 * a program's / a skill's download button (`program:<id>`, `skill:<id>`, with
 * its name for the messages). A rutina shared by two programs is on the phone
 * once, and goes only when no owner is left.
 */
export interface DownloadOwner {
  key: string;
  name: string | null;
  /** The collection's cover, for the downloads list when offline. */
  thumbnailUrl?: string | null;
}
export const SELF_OWNER: DownloadOwner = { key: 'self', name: null };

export interface Download {
  /** The rutina's id. */
  id: string;
  name: string;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  quality: DownloadQuality;
  /** Who wants it on the phone. */
  owners: DownloadOwner[];
  /** Of the whole entry: done when every video is, error when any failed. */
  status: DownloadStatus;
  fraction: number;
  bytes: number | null;
  error?: string;
  videos: DownloadVideo[];
  /** Its other variants and its pictures are still on their way. */
  preparing?: boolean;
  /** Its other variants could not be fetched. */
  incomplete?: boolean;
  /** The rutina as it was when queued, for offline pages: the variant on screen then. */
  workout: WorkoutDetail;
  /** Its other variants. */
  variants?: WorkoutDetail[];
  /** The rutina as it is now, waiting for its new videos: it takes the copy's place once they are all here. */
  update?: Pick<Download, 'name' | 'thumbnailUrl' | 'durationSeconds' | 'videos' | 'workout' | 'variants' | 'overMobile' | 'askedMobile'>;
  /** It came with its program or skill, which gained it: an update, not something the member asked for. */
  added?: boolean;
  /** The member said yes to fetching this one with the mobile data. */
  overMobile?: boolean;
  /** An update the member was already asked about: it waits for Wi-Fi. */
  askedMobile?: boolean;
  createdAt: string;
}

/** What may use the mobile data without asking; off, it waits for Wi-Fi. */
export interface MobileData {
  downloads: boolean;
  updates: boolean;
}

interface Persisted {
  quality: DownloadQuality;
  mobileData: MobileData;
  items: Download[];
}

let quality: DownloadQuality = 720;
let mobileData: MobileData = { downloads: false, updates: false };
let items: Download[] = [];
let initialized = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const file = () => new File(Paths.document, 'downloads.json');

/** A rutina's copy on the phone, in every variant. */
const copies = (d: Pick<Download, 'workout' | 'variants'>): WorkoutDetail[] => [d.workout, ...(d.variants ?? [])];
/** Its videos and those of the update on its way. */
const allVideos = (d: Download): DownloadVideo[] => [...d.videos, ...(d.update?.videos ?? [])];

/** The copy to show without network: of the variant asked for, or the one that was on screen when it was downloaded. */
export const savedCopy = (d: Download | undefined, variantId?: string | null): WorkoutDetail | undefined =>
  d?.status !== 'done' ? undefined : variantId ? copies(d).find((w) => w.variantId === variantId) : d.workout;

/** The class videos a rutina's blocks have, with their (signed) manifests. */
export function sectionVideos(w: WorkoutDetail): { section: VideoSection; url: string }[] {
  const out: { section: VideoSection; url: string }[] = [];
  for (const b of w.blocks ?? []) if (b.video?.url) out.push({ section: blockVideoKey(b.id), url: b.video.url });
  return out;
}

/** Every exercise in the rutina's blocks (parts included), each once. */
function exercisesOf(w: WorkoutDetail): PlayerExercise[] {
  const out = new Map<string, PlayerExercise>();
  const walk = (groups: BlockGroup[]) => {
    for (const g of groups) {
      for (const it of g.items) if (it.exercise) out.set(it.exercise.id, it.exercise);
      walk(g.groups ?? []);
    }
  };
  for (const b of w.blocks ?? []) walk(b.groups ?? []);
  return [...out.values()];
}

/** What a download fetches: the section videos and every exercise's demo. */
function downloadableVideos(w: WorkoutDetail): { section: VideoSection; url: string }[] {
  const demos = exercisesOf(w)
    .filter((e) => e.demoVideoUrl)
    .map((e) => ({ section: `demo:${e.id}` as const, url: e.demoVideoUrl! }));
  return [...sectionVideos(w), ...demos];
}

const heightOf = (section: VideoSection, q: DownloadQuality) => (section.startsWith('demo:') ? Math.min(q, DEMO_QUALITY) : q);
const fileOf = (id: string, section: VideoSection, url: string, q: DownloadQuality) => `${videoUid(url) ?? `${id}-${section.replace(':', '-')}`}@${heightOf(section, q)}`;

/** These copies' videos, each section once; one whose file is already here (or on its way) for another rutina starts as that one is. */
function videosOf(id: string, workouts: WorkoutDetail[], q: DownloadQuality): DownloadVideo[] {
  const out = new Map<string, DownloadVideo>();
  for (const { section, url } of workouts.flatMap(downloadableVideos)) {
    if (out.has(section)) continue;
    const name = fileOf(id, section, url, q);
    const same = items.flatMap(allVideos).find((v) => v.file === name && v.status !== 'error');
    out.set(section, same ? { ...same, section } : { section, file: name, status: 'queued', fraction: 0, bytes: null, location: null });
  }
  return [...out.values()];
}

/** A rutina can be saved for offline use: some block has a video, or the app guides it. */
export const canDownload = (w: WorkoutDetail): boolean => !w.locked && (sectionVideos(w).length > 0 || (w.blocks ?? []).some((b) => b.groups.length > 0));

/**
 * The rutina with its demos pointing at the downloaded copies (the others
 * stream as before), for the player.
 */
export function withLocalDemos(w: WorkoutDetail, d: Download | undefined): WorkoutDetail {
  if (!d) return w;
  const local = (e: PlayerExercise | null): PlayerExercise | null => {
    const uri = e ? localVideoUri(d, `demo:${e.id}`, e.demoVideoUrl) : null;
    return e && uri ? { ...e, demoVideoUrl: uri } : e;
  };
  const walk = (groups: BlockGroup[]): BlockGroup[] =>
    groups.map((g) => ({ ...g, items: g.items.map((it) => ({ ...it, exercise: local(it.exercise) })), groups: walk(g.groups ?? []) }));
  return { ...w, blocks: (w.blocks ?? []).map((b) => ({ ...b, groups: walk(b.groups ?? []) })) };
}

function save() {
  try {
    const f = file();
    if (!f.exists) f.create({ intermediates: true });
    f.write(JSON.stringify({ quality, mobileData, items } satisfies Persisted));
  } catch {
    // Disk trouble: the list lives on in memory for this session.
  }
}

function load() {
  try {
    const f = file();
    if (!f.exists) return;
    const p = JSON.parse(f.textSync()) as Partial<Persisted>;
    if (p.quality === 480 || p.quality === 720 || p.quality === 1080) quality = p.quality;
    if (p.mobileData) mobileData = p.mobileData;
    if (Array.isArray(p.items)) items = p.items.filter((d) => Array.isArray(d.videos));
  } catch {
    // Unreadable file: start empty.
  }
}

/** The entry's status, progress and size follow its videos. */
function rollup(d: Download): Download {
  const failed = d.videos.find((v) => v.status === 'error');
  const status: DownloadStatus = failed || d.incomplete
    ? 'error'
    : d.videos.every((v) => v.status === 'done')
      ? d.preparing
        ? 'downloading'
        : 'done'
      : d.videos.some((v) => v.status === 'downloading')
        ? 'downloading'
        : 'queued';
  const fraction = d.videos.length ? d.videos.reduce((n, v) => n + (v.status === 'done' ? 1 : v.fraction), 0) / d.videos.length : d.preparing ? 0 : 1;
  const bytes = d.videos.some((v) => v.bytes != null) ? sizeOf([d]) : null;
  return { ...d, status, fraction, bytes, error: failed?.error ?? (d.incomplete ? 'No se pudieron descargar todas sus variantes' : undefined) };
}

/** A file's state, in every entry that has it. */
const patchFile = (name: string, p: Partial<DownloadVideo>) => {
  const patched = (videos: DownloadVideo[]) => videos.map((v) => (v.file === name ? { ...v, ...p } : v));
  items = items.map((d) =>
    allVideos(d).some((v) => v.file === name) ? rollup({ ...d, videos: patched(d.videos), update: d.update && { ...d.update, videos: patched(d.update.videos) } }) : d,
  );
  emit();
  if (p.status === 'done') settle();
};
const patchItem = (id: string, p: Partial<Download>) => {
  items = items.map((d) => (d.id === id ? rollup({ ...d, ...p }) : d));
  emit();
};

/** The skill a copy was opened from: its variants say the level's name and goals too. */
const skillOf = (w: WorkoutDetail) => (w.partOf?.kind === 'skill' ? w.partOf.id : null);

/** The rutina's variants the entry does not have yet, with their videos. */
async function fetchVariants(id: string) {
  const d = items.find((x) => x.id === id);
  const missing = d?.workout.variants?.filter((v) => !copies(d).some((w) => w.variantId === v.id)) ?? [];
  if (!d || !missing.length) return;
  const got = await Promise.all(missing.map((v) => api.workout(id, v.id, null, skillOf(d.workout))));
  const now = items.find((x) => x.id === id);
  if (!now) return;
  const variants = [...(now.variants ?? []), ...got];
  const has = new Set(now.videos.map((v) => v.section));
  patchItem(id, { variants, videos: [...now.videos, ...videosOf(id, variants, now.quality).filter((v) => !has.has(v.section))] });
  save();
  void pump();
}

/** Bring a download's pictures; an address that expired since is asked for again. */
async function fetchImages(id: string) {
  const d = items.find((x) => x.id === id);
  if (!d) return;
  const wanted = imagesIn(d);
  if (await keepImages(wanted)) return;
  try {
    const fresh = await Promise.all(copies(d).map((w) => api.workout(id, w.variantId, null, skillOf(w))));
    await keepImages(sameImages(imagesIn(fresh), wanted));
  } catch {
    // Offline or the API is down: the next launch tries again.
  }
}

/** What an entry needs besides the videos of the variant it was asked with: the other variants and the pictures. */
async function prepare(id: string) {
  let incomplete = false;
  try {
    await fetchVariants(id);
  } catch {
    incomplete = true;
  }
  await fetchImages(id);
  const d = items.find((x) => x.id === id);
  if (!d?.preparing && !d?.incomplete) return;
  patchItem(id, { preparing: false, incomplete });
  save();
}

/** Every picture of the downloads and of the programs and skills behind them. */
function neededImages(): string[] {
  loadCollections();
  return imagesIn([items, collections]);
}

// --- Mobile data -----------------------------------------------------------------
// Downloads and updates wait for Wi-Fi unless their setting, or the member when
// asked about these ones, says otherwise. The module is told with each video
// (the system holds it when the Wi-Fi goes, also with the app closed).

/** The phone is on its mobile data right now. */
let onMobile = false;

/** This file may be fetched with the mobile data: some entry that needs it may. */
const overMobile = (name: string) =>
  items.some(
    (d) =>
      (d.videos.some((v) => v.file === name) && (d.overMobile || (d.added ? mobileData.updates : mobileData.downloads))) ||
      (d.update?.videos.some((v) => v.file === name) && (d.update.overMobile || mobileData.updates)),
  );
const heldForWifi = (v: DownloadVideo) => onMobile && (v.status === 'queued' || v.status === 'downloading') && !overMobile(v.file);

/** It is not going on until there is Wi-Fi. */
export const waitsForWifi = (d: Download): boolean => {
  const left = d.videos.filter((v) => v.status === 'queued' || v.status === 'downloading');
  return left.length > 0 && left.every(heldForWifi);
};

/** Downloading right now takes the member's word: they are on mobile data and the setting is off. */
export const asksForMobile = () => onMobile && !mobileData.downloads;

/** A rutina that brings some video: one without any takes no data to speak of. */
export const bringsVideo = (w: WorkoutDetail) => downloadableVideos(w).length > 0 || !!w.variants?.some((v) => v.hasVideo);

/** Roughly what a rutina's classes take at the current quality; null when it has none. */
export function estimatedSize(w: WorkoutDetail): number | null {
  const videos = new Map((w.blocks ?? []).flatMap((b) => (b.video?.url ? [[videoUid(b.video.url) ?? b.id, b.video.durationSeconds ?? 0] as const] : [])));
  const seconds = [...videos.values()].reduce((n, x) => n + x, 0);
  return seconds ? (seconds / 1800) * RATE[quality] * 1048576 : null;
}

/** Yes to fetching these (or their updates) with the mobile data. */
export function allowMobile(ids: string[]) {
  items = items.map((d) => (!ids.includes(d.id) ? d : d.update && d.status === 'done' ? { ...d, update: { ...d.update, overMobile: true } } : { ...d, overMobile: true }));
  emit();
  save();
  void pump();
}

/** The updates waiting for a word on the mobile data, once they are all known and nobody is training. */
const updatesToAsk = (): Download[] =>
  !onMobile || mobileData.updates || refreshing || held
    ? []
    : items.filter((d) => (d.update?.videos.some(heldForWifi) && !d.update.askedMobile) || (d.added && !d.askedMobile && waitsForWifi(d)));

/** No for now: they come with the next Wi-Fi, and are not asked about again. */
export function leaveForWifi(ids: string[]) {
  items = items.map((d) => (ids.includes(d.id) ? { ...d, askedMobile: true, update: d.update && { ...d.update, askedMobile: true } } : d));
  emit();
  save();
}

export function setMobileData(next: MobileData) {
  mobileData = next;
  emit();
  save();
  void pump();
}

function networkChanged({ type }: Pick<NetworkState, 'type'>) {
  const now = type === NetworkStateType.CELLULAR;
  if (now === onMobile) return;
  onMobile = now;
  emit();
  void pump();
}

/**
 * Start the next queued video, if nothing is downloading: what the member asked
 * for, then the updates. One held for Wi-Fi gives way to one that may go on.
 */
async function pump() {
  const ready = (v: DownloadVideo) => v.status === 'queued' && !heldForWifi(v);
  const next = items.find((d) => d.videos.some(ready)) ?? items.find((d) => d.update?.videos.some(ready));
  const running = items.flatMap(allVideos).find((v) => v.status === 'downloading');
  if (running) {
    const mayNow = overMobile(running.file);
    if (!onMobile || (running.wifiOnly ? !mayNow && !next : mayNow)) return;
    // It started under the other rule: it goes back to the queue, to start under this one or to let another pass.
    patchFile(running.file, { status: 'queued', fraction: 0, wifiOnly: undefined });
    await cancelDownload(running.file).catch(() => undefined);
    return void pump();
  }
  const video = next && allVideos(next).find(ready);
  if (!next || !video) return;
  const { file: name, section } = video;
  const wifiOnly = !overMobile(name);
  patchFile(name, { status: 'downloading', fraction: 0, error: undefined, wifiOnly });
  const fail = (error: string) => {
    patchFile(name, { status: 'error', error });
    save();
    void pump();
  };
  const urlIn = (w: WorkoutDetail | undefined) => (w ? downloadableVideos(w).find((v) => fileOf(next.id, v.section, v.url, next.quality) === name)?.url : undefined);
  const copy = [...copies(next), ...(next.update ? copies(next.update) : [])].find(urlIn);
  let url = urlIn(copy);
  // The addresses are signed for a day: one about to expire is asked for again.
  if (copy && url && expiresWithin(url, 10 * 60_000)) {
    try {
      // None when another video took its place since: this copy is of the one before.
      url = urlIn(await api.workout(next.id, copy.variantId));
    } catch {
      // Offline or the API is down: try with what we have.
    }
  }
  // Cancelled meanwhile.
  if (!usesFile(name)) return void pump();
  if (!url) return fail('El video ya no está disponible');
  try {
    await startDownload(name, url, heightOf(section, next.quality), `${copy!.name} · ${sectionLabel(copy!, section)}`, !wifiOnly);
  } catch (e) {
    fail(e instanceof Error ? e.message : 'No se pudo empezar la descarga');
  }
}

/** Some entry has this file. */
const usesFile = (name: string) => items.some((d) => allVideos(d).some((v) => v.file === name));

/** Delete a video's file (or stop fetching it) unless some entry still has it. */
async function dropFile(v: DownloadVideo) {
  if (items.some((d) => allVideos(d).some((x) => x.file === v.file && x.location === v.location))) return;
  try {
    if (v.location) await removeDownload(v.location);
    else await cancelDownload(v.file);
  } catch {
    // Best effort: nothing names it either way.
  }
}

/** Read the saved list, re-attach to downloads the OS kept going, and resume the queue. Once per launch. */
export async function initDownloads() {
  if (initialized) return;
  initialized = true;
  load();
  addNetworkStateListener(networkChanged);
  await getNetworkStateAsync().then(networkChanged, () => undefined);
  // Listeners first: a download that finished while the app was away is reported as soon as the session wakes up.
  addDownloadListeners({
    onProgress: (e) => patchFile(e.id, { fraction: e.fraction, bytes: e.bytes }),
    onComplete: (e) => {
      patchFile(e.id, { status: 'done', fraction: 1, bytes: e.bytes, location: e.location });
      if (!usesFile(e.id)) void removeDownload(e.location).catch(() => {});
      save();
      void pump();
    },
    onError: (e) => {
      patchFile(e.id, { status: 'error', error: e.message });
      save();
      void pump();
    },
  });
  let active: string[] = [];
  try {
    active = await restoreDownloads();
  } catch {
    // Module missing (web, or an old build): downloads just do not run.
  }
  // A video that was downloading when the app died either carries on (iOS) or starts again.
  const resumed = (videos: DownloadVideo[]): DownloadVideo[] =>
    videos.map((v) => (v.status === 'downloading' && !active.includes(v.file) ? { ...v, status: 'queued', fraction: 0 } : v));
  items = items.map((d) => rollup({ ...d, videos: resumed(d.videos), update: d.update && { ...d.update, videos: resumed(d.update.videos) } }));
  emit();
  settle();
  void pump();
  pruneImages(neededImages());
  for (const d of items) await prepare(d.id);
  void keepImages(imagesIn(collections));
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void refreshDownloads();
  });
  void refreshDownloads();
}

/** The owners of a download other than `key`: who else keeps it on the phone. */
export const otherOwners = (d: Download, key: string): DownloadOwner[] => d.owners.filter((o) => o.key !== key);

function addOwner(id: string, owner: DownloadOwner) {
  const d = items.find((x) => x.id === id);
  if (!d || d.owners.some((o) => o.key === owner.key)) return;
  patchItem(id, { owners: [...d.owners, owner] });
  save();
}

/**
 * Queue a rutina (its videos and its exercises' demos) for offline use at the
 * current quality, for `owner`. Already on the phone (or on its way), it just
 * gains the owner. `overMobile`: also with the mobile data; `added`: its
 * program or skill gained it, nobody asked for it.
 */
export function enqueueDownload(workout: WorkoutDetail, owner: DownloadOwner = SELF_OWNER, { overMobile, added }: Pick<Download, 'overMobile' | 'added'> = {}) {
  if (items.some((d) => d.id === workout.id)) {
    addOwner(workout.id, owner);
    if (overMobile) allowMobile([workout.id]);
    return;
  }
  if (!canDownload(workout)) return;
  const videos = videosOf(workout.id, [workout], quality);
  items = [
    ...items,
    rollup({
      id: workout.id,
      name: workout.name,
      thumbnailUrl: workout.thumbnailUrl,
      durationSeconds: workout.estimatedDurationSeconds,
      quality,
      owners: [owner],
      status: 'queued',
      fraction: 0,
      bytes: null,
      videos,
      preparing: true,
      overMobile,
      added,
      workout,
      createdAt: new Date().toISOString(),
    }),
  ];
  emit();
  save();
  void pump();
  void prepare(workout.id);
}

/** Try again what failed. */
export function retryDownload(id: string, overMobile = false) {
  const d = items.find((x) => x.id === id);
  if (!d || d.status !== 'error') return;
  for (const v of d.videos) if (v.status === 'error') patchFile(v.file, { status: 'queued', fraction: 0, error: undefined });
  patchItem(id, { preparing: true, incomplete: false, ...(overMobile && { overMobile }) });
  save();
  void pump();
  void prepare(id);
}

/** Stop and forget a download at any stage (the files go too). */
export async function removeDownloadEntry(id: string) {
  const d = items.find((x) => x.id === id);
  if (!d) return;
  items = items.filter((x) => x.id !== id);
  emit();
  save();
  pruneCollections();
  // One another rutina has too stays.
  for (const v of allVideos(d)) await dropFile(v);
  pruneImages(neededImages());
  void pump();
}

export async function removeAllDownloads() {
  for (const d of [...items]) await removeDownloadEntry(d.id);
}

/**
 * `owner` no longer wants this download: it is removed when nobody else does,
 * and only loses that owner otherwise (a rutina shared with another program,
 * or one the member also downloaded on their own, stays).
 */
export async function releaseDownload(id: string, ownerKey: string) {
  const d = items.find((x) => x.id === id);
  if (!d) return;
  const left = otherOwners(d, ownerKey);
  if (!left.length) await removeDownloadEntry(id);
  else {
    patchItem(id, { owners: left });
    save();
    pruneCollections();
  }
}

/** The quality for the next downloads; a rutina still waiting in the queue takes it too. */
export function setDownloadQuality(q: DownloadQuality) {
  quality = q;
  items = items.map((d) =>
    d.videos.every((v) => v.status === 'queued')
      ? { ...d, quality: q, videos: d.videos.map((v) => ({ ...v, file: `${v.file.slice(0, v.file.lastIndexOf('@'))}@${heightOf(v.section, q)}` })) }
      : d,
  );
  emit();
  save();
}

/**
 * The finished downloads that would come out different at `q`. Demos are
 * always fetched at the lowest quality, so a rutina with only demos is not one.
 */
export const downloadsToRedo = (q: DownloadQuality): Download[] =>
  items.filter((d) => d.status === 'done' && d.quality !== q && d.videos.some((v) => !v.section.startsWith('demo:')));

/** Fetch these rutinas again at the current quality: the old copies go and they join the queue, with the same owners. */
export async function redownload(ids: string[], overMobile = false) {
  const again = items.filter((d) => ids.includes(d.id));
  // All out before any goes back in: two that share a video would keep its old file.
  for (const d of again) await removeDownloadEntry(d.id);
  for (const d of again) {
    const [first, ...rest] = d.owners;
    enqueueDownload((d.update ?? d).workout, first, { overMobile });
    rest.forEach((o) => addOwner(d.id, o));
  }
}

// --- The collections behind the downloads --------------------------------------
// A program or skill downloaded from its page is kept whole (its weeks, days,
// levels, covers: a few KB in `collections.json`), so its screen opens without
// network and shows which of its rutinas are on the phone. Refreshed whenever
// the screen loads online; dropped when no download names the collection.

type Collection = ProgramDetail | SkillDetail;
let collections: Record<string, Collection> = {};
let collectionsLoaded = false;
const collectionsFile = () => new File(Paths.document, 'collections.json');

function loadCollections() {
  if (collectionsLoaded) return;
  collectionsLoaded = true;
  try {
    const f = collectionsFile();
    if (f.exists) collections = JSON.parse(f.textSync()) as Record<string, Collection>;
  } catch {
    // Unreadable: start empty.
  }
}
function saveCollections() {
  try {
    const f = collectionsFile();
    if (!f.exists) f.create({ intermediates: true });
    f.write(JSON.stringify(collections));
  } catch {
    // Disk trouble: the cache lives on in memory for this session.
  }
}
/** Any download names this owner. */
export const hasDownloadsFor = (key: string) => items.some((d) => d.owners.some((o) => o.key === key));

/**
 * Keep (or refresh) a collection's detail for offline use — only while some
 * download is its. Its downloads follow what changed in it since the last time.
 */
export async function rememberCollection(key: string, detail: Collection) {
  loadCollections();
  // Without a subscription the copy stays as it was, for when there is one again.
  if (detail.locked || following.has(key) || !hasDownloadsFor(key)) return;
  const before = collections[key];
  if (before) {
    following.add(key);
    try {
      // Not now: the copy stays, so the change is still seen the next time.
      if (!(await followCollection(key, before, detail))) return;
    } catch {
      return;
    } finally {
      following.delete(key);
    }
  }
  if (!hasDownloadsFor(key)) return;
  collections = { ...collections, [key]: detail };
  saveCollections();
  const owner: DownloadOwner = { key, name: detail.name, thumbnailUrl: detail.thumbnailUrl };
  items = items.map((d) => (d.owners.some((o) => o.key === key) ? { ...d, owners: d.owners.map((o) => (o.key === key ? owner : o)) } : d));
  save();
  emit();
  void keepImages(imagesIn(detail));
}
/** Forget the collections no download names any more. */
function pruneCollections() {
  loadCollections();
  const keep = Object.fromEntries(Object.entries(collections).filter(([key]) => hasDownloadsFor(key)));
  if (Object.keys(keep).length === Object.keys(collections).length) return;
  collections = keep;
  saveCollections();
  emit();
}
/** The collection as last seen online, for its screen when the API cannot be reached. */
export const useCachedCollection = <T extends Collection>(key: string): T | undefined =>
  useStore(() => {
    loadCollections();
    return collections[key] as T | undefined;
  });

/** The rutinas of a program or a skill that can be on the phone, each once (a program may repeat one on several days). */
export const downloadableRutinas = (workouts: (WorkoutSummary | null | undefined)[]): WorkoutSummary[] => [
  ...new Map(workouts.filter((w): w is WorkoutSummary => !!w && (w.hasVideo || w.isGuided)).map((w) => [w.id, w])).values(),
];
const rutinasOf = (c: Collection) => downloadableRutinas('days' in c ? c.days.map((d) => d.workout) : c.levels.map((l) => l.workout));

// --- Keeping up with the portal ------------------------------------------------
// A download follows its rutina, with nothing asked or said: on launch, when the
// app comes back after a while, and when its screen opens online, the rutina is
// asked for again. The new copy waits in `update` until its new videos are here,
// so there is always a whole one to train with offline, and takes the old one's
// place then, never in the middle of a session. A program's or skill's downloads
// gain the rutinas added to it and lose the ones taken off (one the member had
// deleted on their own does not come back). What no longer exists stays as it
// was. On mobile data the new videos wait for Wi-Fi unless the member said yes,
// in the settings or when asked (see «Mobile data»).

const REFRESH_EVERY_MS = 60 * 60_000;
/** A rutina just asked for is not asked for again within this. */
const JUST_CHECKED_MS = 60_000;
let refreshedAt = 0;
let refreshing = false;
const checkedAt = new Map<string, number>();
/** The collections whose changes are being followed right now. */
const following = new Set<string>();
/** Training screens open: what they play must not change or go. */
let held = 0;

/** While a session is open the downloads stay as they are; returns what ends it. */
export function holdUpdates(): () => void {
  held++;
  return () => {
    held--;
    settle();
    emit();
  };
}

/** The updates that are whole take their copy's place, and the videos nobody has any more go. */
function settle() {
  if (held) return;
  const ready = items.filter((d) => d.update?.videos.every((v) => v.status === 'done'));
  if (!ready.length) return;
  items = items.map((d) => (ready.includes(d) ? rollup({ ...d, ...d.update, update: undefined, incomplete: undefined, overMobile: undefined, askedMobile: undefined }) : d));
  emit();
  save();
  for (const v of ready.flatMap((d) => d.videos)) void dropFile(v);
  pruneImages(neededImages());
}

/** Ask for a downloaded rutina again and take what changed. Throws when the API cannot be reached or no longer has it. */
async function updateDownload(id: string) {
  const settled = (d: Download | undefined) => (d && !d.preparing && (d.status === 'done' || d.status === 'error') ? d : undefined);
  const before = settled(items.find((x) => x.id === id));
  if (!before || Date.now() - (checkedAt.get(id) ?? 0) < JUST_CHECKED_MS) return;
  checkedAt.set(id, Date.now());
  const skill = skillOf(before.workout);
  const workout = await api.workout(id, before.workout.variantId, null, skill);
  const variants = await Promise.all((workout.variants ?? []).filter((v) => v.id !== workout.variantId).map((v) => api.workout(id, v.id, null, skill)));
  const fresh = [workout, ...variants];
  // Without a subscription it comes without its content; a class still being prepared has no video to bring yet.
  if (fresh.some((w) => w.locked || w.videoPending)) return;
  const d = settled(items.find((x) => x.id === id));
  if (!d) return;
  const videos = videosOf(id, fresh, d.quality);
  // The same videos still to come: what the member said about them stands.
  const files = (list: DownloadVideo[] = []) => list.map((v) => v.file).sort().join();
  const { overMobile, askedMobile } = d.update && files(d.update.videos) === files(videos) ? d.update : {};
  patchItem(id, { update: { overMobile, askedMobile, name: workout.name, thumbnailUrl: workout.thumbnailUrl, durationSeconds: workout.estimatedDurationSeconds, videos, workout, variants } });
  // An earlier update that never got to finish.
  for (const v of d.update?.videos ?? []) void dropFile(v);
  save();
  settle();
  void pump();
  await keepImages(imagesIn(fresh));
}

/** A downloaded rutina's screen opened online: its copy keeps up. */
export const refreshDownload = (id: string) => updateDownload(id).catch(() => undefined);

/** A program's or skill's downloads take what was added to it and let go of what was taken off; false when it is not the moment. */
async function followCollection(key: string, before: Collection, now: Collection): Promise<boolean> {
  const had = new Set(rutinasOf(before).map((w) => w.id));
  const has = new Set(rutinasOf(now).map((w) => w.id));
  const added = [...has].filter((id) => !had.has(id));
  const skill = key.startsWith('skill:') ? key.slice('skill:'.length) : null;
  const fetched = await Promise.all(added.map((id) => api.workout(id, null, null, skill)));
  // Deleted meanwhile, or a session started.
  if (held || !hasDownloadsFor(key)) return false;
  for (const w of fetched) enqueueDownload(w, { key, name: now.name, thumbnailUrl: now.thumbnailUrl }, { added: true });
  for (const d of items.filter((x) => !has.has(x.id) && x.owners.some((o) => o.key === key))) await releaseDownload(d.id, key);
  return true;
}

/** Bring every download up to date, at most once in a while. */
async function refreshDownloads() {
  if (refreshing || held || Date.now() - refreshedAt < REFRESH_EVERY_MS) return;
  refreshing = true;
  // One the API answers it no longer has stays as it is; without the API there is nothing more to ask.
  const each = async (go: () => Promise<void>) => {
    try {
      await go();
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
    }
  };
  try {
    const keys = new Set(items.flatMap((d) => d.owners.map((o) => o.key)).filter((k) => k !== SELF_OWNER.key));
    for (const key of keys) {
      const [kind, id] = key.split(':') as [string, string];
      await each(async () => rememberCollection(key, await (kind === 'program' ? api.program(id) : api.skill(id))));
    }
    for (const { id } of [...items]) await each(() => updateDownload(id));
    refreshedAt = Date.now();
  } catch {
    // Offline: the next time the app comes back.
  } finally {
    refreshing = false;
    emit();
  }
}

// MB per 30 minutes at each quality, measured on Stream's encodes (see `QUALITIES`).
const RATE: Record<DownloadQuality, number> = { 480: 100, 720: 180, 1080: 350 };

/**
 * Roughly what these downloads would take at `q`: each one's real size scaled
 * by the ratio of the rates (a download with no size yet counts from its length).
 */
export const estimateBytesAt = (downloads: Download[], q: DownloadQuality): number =>
  downloads.reduce((n, d) => {
    if (d.bytes != null) return n + (d.bytes * RATE[q]) / RATE[d.quality];
    return n + ((d.durationSeconds ?? 0) / 1800) * RATE[q] * 1048576;
  }, 0);

/**
 * The `file://` URI of a block's (or demo's) finished download, for expo-video.
 * `url` is the video the rutina has now: a copy of the one before it is no use.
 */
export const localVideoUri = (d: Download | undefined, section: VideoSection, url: string | null | undefined): string | null => {
  const v = d?.videos.find((x) => x.section === section);
  return d && url && v?.status === 'done' && v.location && v.file === fileOf(d.id, section, url, d.quality) ? localUri(v.location) : null;
};

/** What these downloads take on the phone: a video several of them share counts once. */
export const sizeOf = (downloads: Download[]): number =>
  [...new Map(downloads.flatMap((d) => d.videos).map((v) => [v.location ?? v.file, v.bytes ?? 0])).values()].reduce((n, b) => n + b, 0);

/** What deleting these would free: not the videos another download keeps. */
export function freedBytes(downloads: Download[]): number {
  const stay = new Set(items.filter((d) => !downloads.some((x) => x.id === d.id)).flatMap((d) => allVideos(d).map((v) => v.location)));
  return sizeOf(downloads.map((d) => ({ ...d, videos: d.videos.filter((v) => !v.location || !stay.has(v.location)) })));
}

export const formatBytes = (n: number | null | undefined): string =>
  n == null ? '' : n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1048576))} MB`;

function useStore<T>(select: () => T): T {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return select();
}

export const useDownloads = () => useStore(() => items);
export const useDownload = (id: string | null | undefined) => useStore(() => (id ? items.find((d) => d.id === id) : undefined));
export const useDownloadQuality = () => useStore(() => quality);
export const useMobileData = () => useStore(() => mobileData);
export const useUpdatesToAsk = () => useStore(updatesToAsk);

// Debugging aid: the store is reachable from the Hermes debugger in a dev
// build (`__dmtxDownloads.list()` and so on), so a download can be driven
// without tapping through the UI.
declare const __DEV__: boolean;
if (typeof __DEV__ !== 'undefined' && __DEV__) {
  (globalThis as unknown as { __dmtxDownloads: unknown }).__dmtxDownloads = {
    list: () => items,
    quality: () => quality,
    setQuality: setDownloadQuality,
    enqueue: enqueueDownload,
    retry: retryDownload,
    remove: removeDownloadEntry,
    removeAll: removeAllDownloads,
    localUri: (id: string, section: VideoSection, url: string) => localVideoUri(items.find((d) => d.id === id), section, url),
    network: (type: 'WIFI' | 'CELLULAR') => networkChanged({ type: NetworkStateType[type] }),
    refresh: () => {
      refreshedAt = 0;
      checkedAt.clear();
      return refreshDownloads();
    },
  };
}
