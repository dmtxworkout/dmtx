import type { Http } from './http';
import type { Paginated } from './exercises';

export type MediaKind = 'video' | 'image';
export type MediaStatus = 'uploading' | 'processing' | 'ready' | 'failed';

export interface MediaAsset {
  id: string;
  kind: MediaKind;
  name: string;
  /** Images: the alt text for the app. */
  altText: string | null;
  /** The folder it is filed under; null = the library's root. */
  folderId: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  /** `uploading` until the bytes are in, `processing` while Stream encodes; only `ready` assets reach the app. */
  status: MediaStatus;
  /** Image: delivery URL (1600 px); video: HLS manifest. Null until ready. */
  viewUrl: string | null;
  /** A 400 px square (image) or the video's poster frame. Null until ready. */
  thumbnailUrl: string | null;
  /** Video only: Stream's player, for an iframe. */
  embedUrl: string | null;
  /** Video: the second its poster frame is taken from (null: one second in); `thumbnailUrl` already points at it. */
  posterSeconds: number | null;
  /** What the public link names the file by (see `publicUrl`). */
  shareKey: string;
  createdAt: string;
  /** The content that references the asset (present in lists and `view`). */
  usage?: MediaUsageItem[];
}

export interface CreateUploadInput {
  filename: string;
  contentType: string;
  kind: MediaKind;
  sizeBytes: number;
  /** Filed under this folder from the start. */
  folderId?: string | null;
}

export interface MediaFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
}

export interface CreateUploadResult {
  asset: MediaAsset;
  uploadUrl: string;
  /** `form`: one multipart POST with the file (images); `tus`: resumable PATCHes (videos). */
  protocol: 'form' | 'tus';
}

export interface MediaUsageItem {
  type: 'exercise' | 'workout' | 'program' | 'skill' | 'skillLevel' | 'savedBlock' | 'welcome' | 'brand';
  id: string;
  name: string;
  field: 'video' | 'thumbnail' | 'background' | 'image' | 'logo';
}

/** A subtitle: from `start` to `end` (seconds), what is said. */
export interface CaptionCue {
  start: number;
  end: number;
  text: string;
}

/** A video's Spanish subtitles: none yet, being written by Stream, ready (generated or corrected), or failed; `enabled`: the app shows them. */
export interface MediaCaptions {
  status: 'none' | 'inprogress' | 'ready' | 'error';
  generated: boolean;
  enabled: boolean;
  cues: CaptionCue[];
}

export interface MediaListQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  kind?: MediaKind;
  /** A folder id, or `root` for the files in none. Ignored while searching. */
  folder?: string;
}

export interface UploadHooks {
  /** The record exists: the caller can reference its id and move on. */
  onStarted?: (asset: MediaAsset) => void;
  onProgress?: (loaded: number, total: number) => void;
  /** The bytes are in; Stream is encoding (videos only). */
  onProcessing?: (asset: MediaAsset) => void;
  /** File the upload under this folder. */
  folderId?: string | null;
  /** Abort it: the transfer stops (or the encoding is dropped) and the file is deleted at Cloudflare. Rejects with an `AbortError`. */
  signal?: AbortSignal;
}

/** Whether `upload` failed because its signal was aborted (not a real error). */
export const isUploadCancelled = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';
const cancelled = () => new DOMException('Subida cancelada', 'AbortError');
/** Wait, unless the signal fires first. */
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(cancelled());
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(t);
      reject(cancelled());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });

// Stream wants tus chunks that are a multiple of 256 KiB and at least 5 MiB;
// bigger chunks mean fewer round trips, smaller ones finer progress.
const TUS_CHUNK = 32 * 1024 * 1024;
const TUS_ATTEMPTS = 5;
const POLL_MS = 3000;
const POLL_LIMIT_MS = 2 * 3600 * 1000;

/** An image's pixel size, read in the browser (Cloudflare Images does not report it). */
async function imageDims(file: File): Promise<{ width: number; height: number } | undefined> {
  if (typeof createImageBitmap !== 'function') return undefined;
  try {
    const bmp = await createImageBitmap(file);
    const dims = { width: bmp.width, height: bmp.height };
    bmp.close();
    return dims;
  } catch {
    return undefined;
  }
}

/** One XHR with upload progress (fetch has none). Resolves with the response. */
function xhr(
  method: string,
  url: string,
  headers: Record<string, string>,
  body: XMLHttpRequestBodyInit | null,
  onProgress?: (loaded: number) => void,
  signal?: AbortSignal,
): Promise<XMLHttpRequest> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(cancelled());
    const req = new XMLHttpRequest();
    const onAbort = () => req.abort();
    const settle = () => signal?.removeEventListener('abort', onAbort);
    req.open(method, url);
    for (const [k, v] of Object.entries(headers)) req.setRequestHeader(k, v);
    req.upload.onprogress = (e) => onProgress?.(e.loaded);
    req.onload = () => {
      settle();
      if (req.status >= 200 && req.status < 300) resolve(req);
      else reject(new Error(`Cloudflare rechazó la subida (${req.status})`));
    };
    req.onerror = () => {
      settle();
      reject(new Error('Error de red subiendo el archivo'));
    };
    req.onabort = () => {
      settle();
      reject(cancelled());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    req.send(body);
  });
}

/** Where a tus upload stands, straight from the server. */
async function tusOffset(url: string): Promise<number> {
  const res = await fetch(url, { method: 'HEAD', headers: { 'tus-resumable': '1.0.0' } });
  const offset = Number(res.headers.get('upload-offset'));
  if (!res.ok || !Number.isFinite(offset)) throw new Error('No se pudo retomar la subida');
  return offset;
}

/** PATCH the file in chunks; a failed chunk is retried from the offset the server reports. */
async function tusUpload(url: string, file: File, onProgress?: (loaded: number, total: number) => void, signal?: AbortSignal) {
  let offset = 0;
  let attempts = 0;
  while (offset < file.size) {
    if (signal?.aborted) throw cancelled();
    const chunk = file.slice(offset, Math.min(file.size, offset + TUS_CHUNK));
    const start = offset;
    try {
      const res = await xhr(
        'PATCH',
        url,
        { 'tus-resumable': '1.0.0', 'upload-offset': String(offset), 'content-type': 'application/offset+octet-stream' },
        chunk,
        (loaded) => onProgress?.(start + loaded, file.size),
        signal,
      );
      const next = Number(res.getResponseHeader('upload-offset'));
      offset = Number.isFinite(next) && next > offset ? next : offset + chunk.size;
      attempts = 0;
      onProgress?.(offset, file.size);
    } catch (err) {
      if (isUploadCancelled(err)) throw err;
      attempts += 1;
      if (attempts >= TUS_ATTEMPTS) throw err;
      await sleep(1000 * attempts, signal);
      offset = await tusOffset(url).catch(() => offset);
    }
  }
}

export function mediaApi(http: Http) {
  return {
    list(query?: MediaListQuery): Promise<Paginated<MediaAsset>> {
      const params = new URLSearchParams();
      if (query?.page) params.set('page', String(query.page));
      if (query?.pageSize) params.set('pageSize', String(query.pageSize));
      if (query?.search) params.set('search', query.search);
      if (query?.kind) params.set('kind', query.kind);
      if (query?.folder) params.set('folder', query.folder);
      const qs = params.toString();
      return http.request(`/api/media${qs ? `?${qs}` : ''}`);
    },
    createUpload(input: CreateUploadInput): Promise<CreateUploadResult> {
      return http.request('/api/media/uploads', { method: 'POST', body: JSON.stringify(input) });
    },
    complete(id: string, dims?: { width: number; height: number }): Promise<MediaAsset> {
      return http.request(`/api/media/${id}/complete`, { method: 'POST', body: JSON.stringify(dims ?? {}) });
    },
    abort(id: string): Promise<void> {
      return http.request(`/api/media/${id}/abort`, { method: 'POST' });
    },
    view(id: string): Promise<MediaAsset> {
      return http.request(`/api/media/${id}`);
    },
    folders(): Promise<{ items: MediaFolder[] }> {
      return http.request('/api/media/folders');
    },
    createFolder(input: { name: string; parentId?: string | null }): Promise<MediaFolder> {
      return http.request('/api/media/folders', { method: 'POST', body: JSON.stringify(input) });
    },
    updateFolder(id: string, input: { name?: string; parentId?: string | null }): Promise<MediaFolder> {
      return http.request(`/api/media/folders/${id}`, { method: 'PATCH', body: JSON.stringify(input) });
    },
    /** Deletes the folder; its files and subfolders move up to its parent. */
    removeFolder(id: string): Promise<void> {
      return http.request(`/api/media/folders/${id}`, { method: 'DELETE' });
    },
    /** File several assets under a folder (null = the root). */
    move(ids: string[], folderId: string | null): Promise<{ moved: number }> {
      return http.request('/api/media/move', { method: 'POST', body: JSON.stringify({ ids, folderId }) });
    },
    update(id: string, input: { name?: string; altText?: string | null; folderId?: string | null; posterSeconds?: number | null }): Promise<MediaAsset> {
      return http.request(`/api/media/${id}`, { method: 'PATCH', body: JSON.stringify(input) });
    },
    /** A frame of a video kept as an image of its own, beside the video in the library (to use as a cover). */
    frame(id: string, seconds: number): Promise<MediaAsset> {
      return http.request(`/api/media/${id}/frame`, { method: 'POST', body: JSON.stringify({ seconds }) });
    },
    usage(id: string): Promise<{ items: MediaUsageItem[] }> {
      return http.request(`/api/media/${id}/usage`);
    },
    captions(id: string): Promise<MediaCaptions> {
      return http.request(`/api/media/${id}/captions`);
    },
    /** Replaces the video's subtitles with these (Stream's own are overwritten). */
    saveCaptions(id: string, cues: CaptionCue[]): Promise<MediaCaptions> {
      return http.request(`/api/media/${id}/captions`, { method: 'PUT', body: JSON.stringify({ cues }) });
    },
    /** Shows the subtitles in the app, or stops showing them (they are kept). */
    setCaptionsEnabled(id: string, enabled: boolean): Promise<MediaCaptions> {
      return http.request(`/api/media/${id}/captions`, { method: 'PATCH', body: JSON.stringify({ enabled }) });
    },
    /** Has Stream write the subtitles from the speech (throwing away any there were) and turns them on. */
    generateCaptions(id: string): Promise<MediaCaptions> {
      return http.request(`/api/media/${id}/captions/generate`, { method: 'POST' });
    },
    /** The image at full size (through the API, so a canvas can read it), for the editor. */
    /** The public, permanent link to a file (view only): an image as itself, a video on a bare player page. */
    publicUrl(asset: { shareKey: string }): string {
      return `${http.baseUrl}/archivos/${asset.shareKey}`;
    },
    async original(id: string): Promise<Blob> {
      const res = await fetch(`${http.baseUrl}/api/media/${id}/original`, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) throw new Error('No se pudo cargar la imagen');
      return res.blob();
    },
    /** Move the file of `sourceId` (a finished upload of the same kind) into this asset, keeping its id and references; the old file is deleted. */
    replace(id: string, sourceId: string): Promise<MediaAsset> {
      return http.request(`/api/media/${id}/replace`, { method: 'POST', body: JSON.stringify({ sourceId }) });
    },
    /** Rejects with an `ApiError` of status 409 (body `{ error, usage }`) while content still uses the asset. */
    remove(id: string): Promise<void> {
      return http.request(`/api/media/${id}`, { method: 'DELETE' });
    },
    /**
     * Upload a file to Cloudflare (Images for images, Stream for videos). The
     * media record exists (as `uploading`) as soon as `onStarted` fires, so
     * the caller can reference it and move on; the promise resolves with the
     * `ready` asset: for a video that includes Stream's encoding, polled every
     * few seconds. On failure the record is removed again; so is it when
     * `hooks.signal` aborts (the file is deleted at Cloudflare, whatever stage
     * it had reached), and the promise then rejects with an `AbortError`.
     */
    async upload(file: File, kind: MediaKind, hooks: UploadHooks = {}): Promise<MediaAsset> {
      const contentType = file.type || 'application/octet-stream';
      const { asset, uploadUrl, protocol } = await this.createUpload({ filename: file.name, contentType, kind, sizeBytes: file.size, folderId: hooks.folderId ?? null });
      hooks.onStarted?.(asset);
      const { signal } = hooks;
      try {
        if (protocol === 'tus') {
          await tusUpload(uploadUrl, file, hooks.onProgress, signal);
        } else {
          const form = new FormData();
          form.set('file', file, file.name);
          await xhr('POST', uploadUrl, {}, form, (loaded) => hooks.onProgress?.(Math.min(loaded, file.size), file.size), signal);
        }
        hooks.onProgress?.(file.size, file.size);
        if (signal?.aborted) throw cancelled();
        let current = await this.complete(asset.id, kind === 'image' ? await imageDims(file) : undefined);
        if (current.status === 'processing') hooks.onProcessing?.(current);
        const until = Date.now() + POLL_LIMIT_MS;
        while (current.status === 'processing' && Date.now() < until) {
          await sleep(POLL_MS, signal);
          current = await this.view(asset.id);
        }
        if (signal?.aborted) throw cancelled();
        if (current.status === 'failed') throw new Error('Cloudflare Stream no pudo procesar el video');
        if (current.status !== 'ready') throw new Error('El video sigue en proceso; vuelve a abrirlo más tarde');
        return current;
      } catch (err) {
        // The record goes, with the file at Cloudflare. A cancel is awaited so
        // the caller can refresh its lists once the asset is really gone; if the
        // upload had already finished (abort says 404), the asset is deleted instead.
        const discard = this.abort(asset.id).catch(() => this.remove(asset.id).catch(() => undefined));
        if (isUploadCancelled(err)) await discard;
        throw err;
      }
    },
  };
}
