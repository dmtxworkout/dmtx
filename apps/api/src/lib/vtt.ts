// WebVTT, the subtitle format Stream speaks, to and from a list of cues.

export interface Cue {
  start: number;
  end: number;
  text: string;
}

const seconds = (t: string) => {
  const parts = t.split(':').map(Number);
  while (parts.length < 3) parts.unshift(0);
  return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
};

const stamp = (s: number) => {
  const ms = Math.round(s * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(h)}:${pad(m)}:${pad(sec)}.${pad(ms % 1000, 3)}`;
};

export function parseVtt(vtt: string): Cue[] {
  const cues: Cue[] = [];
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
    if (text) cues.push({ start: seconds(a!), end: seconds(b!), text });
  }
  return cues;
}

export function toVtt(cues: Cue[]): string {
  const body = cues
    .filter((c) => c.text.trim())
    .map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text.replace(/\s+/g, ' ').trim()}`)
    .join('\n\n');
  return `WEBVTT\n\n${body}\n`;
}
