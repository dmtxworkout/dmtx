// The welcome screen's rich text, between our own document (@dmtx/schemas: what
// the phone draws) and the editor's (Tiptap's JSON). What the phone couldn't
// draw is dropped here. The editor shows the colors of one of the phone's modes;
// the other's travel in the same mark, unseen (`otherColor`, `otherHighlight`).
import type { JSONContent } from '@tiptap/react';
import { WELCOME_TRIAL, type Mode, type WelcomeAlign, type WelcomeNode, type WelcomeParagraph, type WelcomeRun } from '@dmtx/schemas';
import { toHex } from '@/components/ui/color-field';

const PARA = ['family', 'weight', 'size', 'line', 'track'] as const;
const defined = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== false)) as T;
const alignOf = (a: Record<string, unknown> | undefined) => (['left', 'center', 'right'].includes(a?.textAlign as string) ? (a!.textAlign as WelcomeAlign) : undefined);

/** The dark mode without a color the light one has. */
const NONE = 'none';
/** What the mark of a run holds: the color seen, and the one of the mode that isn't. */
function shown(light: string | undefined, dark: string | null | undefined, mode: Mode): [string | null, string | null] {
  if (mode === 'light') return [light ?? null, dark === null ? NONE : (dark ?? null)];
  return [dark === undefined ? (light ?? null) : dark, light ?? null];
}
/** And back: in the dark mode, one like the light one's isn't its own. */
function kept(seen: unknown, other: unknown, mode: Mode): { light?: string; dark?: string | null } {
  const [now, unseen] = [toHex(seen as string), toHex(other as string)];
  if (mode === 'light') return { light: now ?? undefined, dark: other === NONE ? (now ? null : undefined) : (unseen ?? undefined) };
  return { light: unseen ?? undefined, dark: now === unseen ? undefined : now };
}

function runs(content: JSONContent[] | undefined, mode: Mode): WelcomeRun[] {
  const out: WelcomeRun[] = [];
  for (const n of content ?? []) {
    const text = n.type === 'hardBreak' ? '\n' : n.type === 'trial' ? WELCOME_TRIAL : (n.text ?? '');
    if (!text) continue;
    const mark = (type: string) => n.marks?.find((m) => m.type === type);
    const style = mark('textStyle')?.attrs;
    const color = kept(style?.color, style?.otherColor, mode);
    const highlight = kept(style?.backgroundColor, style?.otherHighlight, mode);
    const dark = Object.fromEntries(Object.entries({ color: color.dark, highlight: highlight.dark }).filter(([, v]) => v !== undefined));
    const run = defined({
      text,
      bold: !!mark('bold'),
      italic: !!mark('italic'),
      underline: !!mark('underline'),
      strike: !!mark('strike'),
      color: color.light,
      highlight: highlight.light,
      dark: Object.keys(dark).length ? dark : undefined,
      link: mark('link')?.attrs?.href as string | undefined,
    });
    // Neighbours that look the same are one.
    const prev = out[out.length - 1];
    if (prev && JSON.stringify({ ...prev, text: '' }) === JSON.stringify({ ...run, text: '' })) prev.text += text;
    else out.push(run);
  }
  return out;
}
function paragraph(n: JSONContent, mode: Mode): WelcomeParagraph {
  const a = n.attrs ?? {};
  return defined({
    kind: n.type === 'heading' ? (`h${a.level as 1 | 2 | 3}` as const) : ('p' as const),
    align: alignOf(a),
    ...(Object.fromEntries(PARA.map((k) => [k, a[k]])) as Partial<WelcomeParagraph>),
    runs: runs(n.content, mode),
  });
}

export const fromEditor = (doc: JSONContent, mode: Mode): WelcomeNode[] =>
  (doc.content ?? []).map((n): WelcomeNode => {
    if (n.type !== 'bulletList' && n.type !== 'orderedList') return paragraph(n, mode);
    return defined({
      kind: 'list' as const,
      marker: n.type === 'orderedList' ? ('number' as const) : ('dot' as const),
      align: alignOf(n.attrs),
      items: (n.content ?? []).map((li) => paragraph(li.content?.[0] ?? { type: 'paragraph' }, mode)),
    });
  });

/** A text cut where the variable is, which the editor has as one piece. */
const words = (text: string) => text.split(WELCOME_TRIAL).flatMap((t, i) => [...(i ? [WELCOME_TRIAL] : []), ...(t ? [t] : [])]);
function textNodes(list: WelcomeRun[], mode: Mode): JSONContent[] {
  return list.flatMap((r) => {
    const [color, otherColor] = shown(r.color, r.dark?.color, mode);
    const [backgroundColor, otherHighlight] = shown(r.highlight, r.dark?.highlight, mode);
    const style = { color, backgroundColor, otherColor, otherHighlight };
    const marks: JSONContent['marks'] = [
      ...(['bold', 'italic', 'underline', 'strike'] as const).filter((k) => r[k]).map((type) => ({ type })),
      ...(Object.values(style).some(Boolean) ? [{ type: 'textStyle', attrs: style }] : []),
      ...(r.link ? [{ type: 'link', attrs: { href: r.link } }] : []),
    ];
    return r.text.split('\n').flatMap((text, i): JSONContent[] => [...(i ? [{ type: 'hardBreak', marks }] : []), ...words(text).map((t) => (t === WELCOME_TRIAL ? { type: 'trial', marks } : { type: 'text', text: t, marks }))]);
  });
}
function paragraphNode(p: WelcomeParagraph, mode: Mode): JSONContent {
  const attrs = { textAlign: p.align ?? null, ...Object.fromEntries(PARA.map((k) => [k, p[k] ?? null])) };
  const content = textNodes(p.runs, mode);
  return p.kind === 'p' ? { type: 'paragraph', attrs, content } : { type: 'heading', attrs: { ...attrs, level: Number(p.kind[1]) }, content };
}
export const toEditor = (doc: WelcomeNode[], mode: Mode): JSONContent => ({
  type: 'doc',
  content: (doc.length ? doc : [{ kind: 'p' as const, runs: [] }]).map((n) =>
    n.kind !== 'list'
      ? paragraphNode(n, mode)
      : { type: n.marker === 'number' ? 'orderedList' : 'bulletList', attrs: { textAlign: n.align ?? null }, content: n.items.map((p) => ({ type: 'listItem', content: [paragraphNode({ ...p, kind: 'p' }, mode)] })) },
  ),
});
