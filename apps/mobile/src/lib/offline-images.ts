// The pictures of what is downloaded (covers, exercises), kept as files so its
// pages look whole without network; the image cache alone may let them go.
// A file is named after the picture, not its address: a video's frame has a
// signed address that changes and expires.
import { Directory, File, Paths } from 'expo-file-system';
import { videoUid } from './stream-url';

const folder = () => new Directory(Paths.document, 'offline-images');
/** A picture still arriving: it takes its name once whole. */
const PARTIAL = '.part';
const AT_ONCE = 4;
const TIMEOUT_MS = 20_000;

/** What names the picture behind an address: the image's id, or the video's and the moment of the frame. */
function imageKey(url: string): string | null {
  const image = /imagedelivery\.net\/[^/]+\/([\w-]+)\//.exec(url);
  if (image) return image[1]!;
  const query = /\/thumbnails\/[^?]*(?:\?(.*))?$/.exec(url);
  const uid = query && videoUid(url);
  return uid ? `${uid}-${/(?:^|&)time=([\w.]+)/.exec(query[1] ?? '')?.[1] ?? '0s'}` : null;
}

let known: Set<string> | null = null;
/** The names of the pictures on the phone, read from the folder once. */
function kept(): Set<string> {
  if (known) return known;
  known = new Set();
  try {
    const dir = folder();
    if (dir.exists) for (const f of dir.list()) if (!f.name.endsWith(PARTIAL)) known.add(f.name);
  } catch {
    // Unreadable: as if there were none.
  }
  return known;
}

/** The `file://` address of a picture kept on the phone. */
export function localImage(url: string): string | null {
  if (!kept().size) return null;
  const key = imageKey(url);
  return key && kept().has(key) ? new File(folder(), key).uri : null;
}

/** Every cover and picture named anywhere in a rutina, a program or a skill. */
export function imagesIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(imagesIn);
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => ((k === 'thumbnailUrl' || k === 'posterUrl') && typeof v === 'string' ? [v] : imagesIn(v)));
}

async function fetchImage(key: string, url: string): Promise<void> {
  const partial = new File(folder(), key + PARTIAL);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      File.downloadFileAsync(url, partial, { idempotent: true }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
      }),
    ]);
    // Asked for twice at once: the first one in stays.
    if (kept().has(key)) return;
    partial.rename(key);
    kept().add(key);
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch the pictures not on the phone yet; false when some could not be. */
export async function keepImages(urls: string[]): Promise<boolean> {
  const missing = new Map<string, string>();
  for (const url of urls) {
    const key = imageKey(url);
    if (key && !kept().has(key)) missing.set(key, url);
  }
  if (!missing.size) return true;
  try {
    const dir = folder();
    if (!dir.exists) dir.create({ intermediates: true });
  } catch {
    return false;
  }
  const queue = [...missing];
  let whole = true;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        try {
          await fetchImage(...next);
        } catch {
          whole = false;
        }
      }
    }),
  );
  return whole;
}

/** Of `urls`, those of the same pictures as `wanted` (the same ones, with fresh addresses). */
export function sameImages(urls: string[], wanted: string[]): string[] {
  const keys = new Set(wanted.map(imageKey));
  return urls.filter((u) => keys.has(imageKey(u)));
}

/** Delete the pictures nothing downloaded uses any more. */
export function pruneImages(urls: string[]) {
  const wanted = new Set(urls.map(imageKey));
  for (const key of [...kept()]) {
    if (wanted.has(key)) continue;
    try {
      new File(folder(), key).delete();
    } catch {
      // Gone already, or it goes next time.
    }
    kept().delete(key);
  }
}
