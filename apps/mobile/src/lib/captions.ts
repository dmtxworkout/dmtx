import { useQuery } from '@tanstack/react-query';

// The subtitles of a Stream video, drawn by our player instead of the system's:
// read from the HLS manifest (its SUBTITLES playlist points at one WebVTT file),
// then re-cut so every caption is one or two lines of similar length.

export interface Cue {
  start: number;
  end: number;
  lines: string[];
}

/** About what fits on one line over a phone-wide video. */
const LINE = 38;

const seconds = (t: string) => {
  const [h, m, s] = t.split(':').length === 3 ? t.split(':') : ['0', ...t.split(':')];
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
};

/** One or two lines, split at the space that leaves them closest in length. */
function balance(text: string): string[] {
  if (text.length <= LINE) return [text];
  let best = -1;
  for (let i = text.indexOf(' '); i !== -1; i = text.indexOf(' ', i + 1)) {
    if (best === -1 || Math.abs(text.length / 2 - i) < Math.abs(text.length / 2 - best)) best = i;
  }
  return best === -1 ? [text] : [text.slice(0, best), text.slice(best + 1)];
}

/** A long caption becomes several shorter ones, its time shared out by length. */
function recut(start: number, end: number, text: string): Cue[] {
  const parts = Math.ceil(text.length / (LINE * 2));
  if (parts <= 1) return [{ start, end, lines: balance(text) }];
  const words = text.split(' ');
  const target = text.length / parts;
  const chunks: string[] = [];
  let cur = '';
  for (const w of words) {
    if (cur && cur.length + 1 + w.length > target && chunks.length < parts - 1) {
      chunks.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) chunks.push(cur);
  const total = chunks.reduce((n, c) => n + c.length, 0);
  let t = start;
  return chunks.map((c) => {
    const d = ((end - start) * c.length) / total;
    const cue = { start: t, end: t + d, lines: balance(c) };
    t += d;
    return cue;
  });
}

export function parseVtt(vtt: string): Cue[] {
  const raw: { start: number; end: number; text: string }[] = [];
  // The last caption, when it is only a word or two still waiting for the next.
  let orphan: (typeof raw)[number] | null = null;
  for (const block of vtt.replace(/\r/g, '').split(/\n\n+/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at === -1) continue;
    const [a, b] = lines[at]!.split('-->').map((x) => x.trim().split(' ')[0]!);
    const text = lines
      .slice(at + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    const start = seconds(a!);
    const end = seconds(b!);
    const prev = raw[raw.length - 1];
    const follows = prev && start - prev.end < 0.5;
    // A word or two left on its own («con») joins the caption it touches: the one
    // before when it fits there, else the one after.
    if (follows && orphan === prev) {
      prev.text = `${prev.text} ${text}`;
      prev.end = end;
      orphan = null;
    } else if (follows && text.length < 14 && prev.text.length + text.length < LINE * 2) {
      prev.text += ` ${text}`;
      prev.end = end;
    } else {
      const cue = { start, end, text };
      raw.push(cue);
      orphan = text.length < 14 ? cue : null;
    }
  }
  return raw.flatMap((c) => recut(c.start, c.end, c.text));
}

/** A playlist entry against the playlist it came from (React Native's URL can't resolve relative ones). */
function resolve(ref: string, base: string): string {
  if (/^https?:\/\//.test(ref)) return ref;
  const origin = base.match(/^https?:\/\/[^/]+/)![0];
  if (ref.startsWith('/')) return origin + ref;
  const dir = base.split('?')[0]!.slice(origin.length).split('/').slice(0, -1);
  const [path, query] = ref.split('?');
  for (const part of path!.split('/')) {
    if (part === '..') dir.pop();
    else if (part !== '.') dir.push(part);
  }
  return `${origin}${dir.join('/')}${query ? `?${query}` : ''}`;
}

async function loadCaptions(manifestUrl: string): Promise<Cue[]> {
  const master = await (await fetch(manifestUrl)).text();
  const uri = master.match(/TYPE=SUBTITLES[^\n]*URI="([^"]+)"/)?.[1];
  if (!uri) return [];
  const playlistUrl = resolve(uri, manifestUrl);
  const playlist = await (await fetch(playlistUrl)).text();
  const files = playlist.split('\n').filter((l) => l && !l.startsWith('#'));
  const texts = await Promise.all(files.map(async (f) => (await fetch(resolve(f, playlistUrl))).text()));
  return texts.flatMap(parseVtt);
}

/** A video's captions, when they are turned on (none for an offline copy, or a video without them). */
export function useCaptions(uri: string, on: boolean): Cue[] {
  const q = useQuery({
    queryKey: ['captions', uri],
    queryFn: () => loadCaptions(uri),
    enabled: on && uri.startsWith('http'),
    staleTime: Infinity,
  });
  return on ? (q.data ?? []) : [];
}

export const cueAt = (cues: Cue[], t: number) => cues.find((c) => t >= c.start && t < c.end) ?? null;
