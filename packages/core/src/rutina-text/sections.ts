import { Catalog } from './catalog';
import { parseRutina } from './parse';
import type { TextSection } from '@dmtx/schemas';

/**
 * A block's text has two parts the admin edits apart: its content, and the
 * «Objetivo» (the marks to reach, written by the goal panel). They are kept
 * as unindented texts and joined back (Python-style header) for parsing,
 * preview and saving. Comments and spacing inside each survive.
 */
export type SectionTexts = Record<TextSection, string>;

const EMPTY = new Catalog([]);

const indent = (text: string) =>
  text
    .split('\n')
    .map((l) => (l.trim() ? `  ${l}` : ''))
    .join('\n');

/** One document from the two texts; an empty «Objetivo» is left out. */
export function joinSections(parts: SectionTexts): string {
  const out: string[] = [];
  const main = parts.main.replace(/\s+$/, '');
  if (main.trim()) out.push(main);
  const goal = (parts.goal ?? '').replace(/\s+$/, '');
  if (goal.trim()) out.push(`Objetivo\n${indent(goal)}`);
  return out.length ? out.join('\n\n') + '\n' : '';
}

/** The two texts of a document, the «Objetivo» dedented and without its header. */
export function splitSections(text: string): SectionTexts {
  const lines = text.split('\n');
  const info = parseRutina(text, { catalog: EMPTY }).lines;
  const out: Record<TextSection, string[]> = { main: [], goal: [] };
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
  return { main: trim(out.main), goal: trim(out.goal) };
}
