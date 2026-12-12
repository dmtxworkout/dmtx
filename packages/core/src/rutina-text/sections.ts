import { Catalog } from './catalog';
import { parseRutina, parseSegmentHeader, SEGMENT_RE } from './parse';
import { segmentHeader } from './serialize';
import type { BlockSection } from '@dmtx/schemas';

/**
 * The admin edits each section in its own tab, so a rutina's text is split
 * into unindented texts (warmup, main, cooldown, and for a skill level the
 * goal) and joined back (Python-style headers) for parsing, preview and
 * saving. Comments and spacing inside a section survive.
 */
export type SectionTexts = Record<BlockSection, string>;

const EMPTY = new Catalog([]);

const HEADER: Record<Exclude<BlockSection, 'main'>, string> = {
  warmup: 'Calentamiento',
  cooldown: 'Estiramiento',
  goal: 'Objetivo',
};

const indent = (text: string) =>
  text
    .split('\n')
    .map((l) => (l.trim() ? `  ${l}` : ''))
    .join('\n');

/** One document from the three section texts; empty sections are left out. */
export function joinSections(parts: SectionTexts): string {
  const out: string[] = [];
  const push = (section: Exclude<BlockSection, 'main'>) => {
    const t = (parts[section] ?? '').replace(/\s+$/, '');
    if (!t.trim()) return;
    out.push(`${HEADER[section]}\n${indent(t)}`);
  };
  push('warmup');
  const main = parts.main.replace(/\s+$/, '');
  if (main.trim()) out.push(main);
  push('cooldown');
  push('goal');
  return out.length ? out.join('\n\n') + '\n' : '';
}

/** A segment of the main section as the admin edits it: the block's name, the version it is (or ''), and its text, without the «== … ==» header. */
export interface SegmentText {
  label: string;
  variant: string;
  text: string;
}

/**
 * The main section's text as its segments («== Fuerza ==» headers): one per
 * header, plus an unnamed one for content written before the first header.
 * A text with no header is one segment with no name.
 */
export function splitSegments(main: string): SegmentText[] {
  const lines = main.split('\n');
  const info = parseRutina(main, { catalog: EMPTY }).lines;
  const out: SegmentText[] = [];
  // `headed`: opened by a «== … ==» line (kept even when empty: a block just added); the unnamed lead
  // segment only exists when it has content.
  let cur: { label: string; variant: string; lines: string[]; headed: boolean } | null = null;
  const flush = () => {
    if (!cur) return;
    const ls = cur.lines;
    while (ls.length && !ls[0]!.trim()) ls.shift();
    while (ls.length && !ls[ls.length - 1]!.trim()) ls.pop();
    if (ls.length || cur.headed) out.push({ label: cur.label, variant: cur.variant, text: ls.length ? ls.join('\n') + '\n' : '' });
    cur = null;
  };
  lines.forEach((line, i) => {
    if (info[i]?.kind === 'segment') {
      flush();
      const h = parseSegmentHeader(line.replace(/\/\/.*$/, '').match(SEGMENT_RE)?.[1] ?? '');
      cur = { label: h.label ?? '', variant: h.variant ?? '', lines: [], headed: true };
      return;
    }
    if (!cur) {
      if (!line.trim()) return;
      cur = { label: '', variant: '', lines: [], headed: false };
    }
    cur.lines.push(line);
  });
  flush();
  return out.length ? out : [{ label: '', variant: '', text: '' }];
}

/** The main section's text from its segments: headers only when there are several segments or the one has a name or a version. */
export function joinSegments(segments: SegmentText[]): string {
  const kept = segments.map((s) => ({ label: s.label.trim(), variant: s.variant.trim(), text: s.text.replace(/\s+$/, '') }));
  const headed = kept.length > 1 || !!kept[0]?.label || !!kept[0]?.variant;
  const out: string[] = [];
  for (const s of kept) {
    if (headed) out.push(segmentHeader(s.label || null, s.variant || null));
    if (s.text.trim()) out.push(s.text);
    out.push('');
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.length ? out.join('\n') + '\n' : '';
}

/** The three section texts of a document, each dedented and without its header. */
export function splitSections(text: string): SectionTexts {
  const lines = text.split('\n');
  const info = parseRutina(text, { catalog: EMPTY }).lines;
  const out: Record<BlockSection, string[]> = { warmup: [], main: [], cooldown: [], goal: [] };
  lines.forEach((line, i) => {
    const li = info[i];
    if (!li || li.kind === 'section') return;
    const section = li.section;
    out[section].push(section !== 'main' && line.startsWith('  ') ? line.slice(2) : line);
  });
  const trim = (ls: string[]) => {
    while (ls.length && !ls[0]!.trim()) ls.shift();
    while (ls.length && !ls[ls.length - 1]!.trim()) ls.pop();
    return ls.length ? ls.join('\n') + '\n' : '';
  };
  return { warmup: trim(out.warmup), main: trim(out.main), cooldown: trim(out.cooldown), goal: trim(out.goal) };
}
