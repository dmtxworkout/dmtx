// The welcome screen's rich text, between our own document (@dmtx/schemas: what
// the phone draws) and the editor's (Tiptap's JSON). What the phone couldn't
// draw is dropped here.
import type { JSONContent } from '@tiptap/react';
import type { WelcomeAlign, WelcomeNode, WelcomeParagraph, WelcomeRun } from '@dmtx/schemas';
import { toHex } from '@/components/ui/color-field';

const PARA = ['family', 'weight', 'size', 'line', 'track'] as const;
const defined = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== false)) as T;
const alignOf = (a: Record<string, unknown> | undefined) => (['left', 'center', 'right'].includes(a?.textAlign as string) ? (a!.textAlign as WelcomeAlign) : undefined);

function runs(content: JSONContent[] | undefined): WelcomeRun[] {
  const out: WelcomeRun[] = [];
  for (const n of content ?? []) {
    const text = n.type === 'hardBreak' ? '\n' : (n.text ?? '');
    if (!text) continue;
    const mark = (type: string) => n.marks?.find((m) => m.type === type);
    const style = mark('textStyle')?.attrs;
    const run = defined({
      text,
      bold: !!mark('bold'),
      italic: !!mark('italic'),
      underline: !!mark('underline'),
      strike: !!mark('strike'),
      color: toHex(style?.color as string) ?? undefined,
      highlight: toHex(style?.backgroundColor as string) ?? undefined,
      link: mark('link')?.attrs?.href as string | undefined,
    });
    // Neighbours that look the same are one.
    const prev = out[out.length - 1];
    if (prev && JSON.stringify({ ...prev, text: '' }) === JSON.stringify({ ...run, text: '' })) prev.text += text;
    else out.push(run);
  }
  return out;
}
function paragraph(n: JSONContent): WelcomeParagraph {
  const a = n.attrs ?? {};
  return defined({
    kind: n.type === 'heading' ? (`h${a.level as 1 | 2 | 3}` as const) : ('p' as const),
    align: alignOf(a),
    ...(Object.fromEntries(PARA.map((k) => [k, a[k]])) as Partial<WelcomeParagraph>),
    runs: runs(n.content),
  });
}

export const fromEditor = (doc: JSONContent): WelcomeNode[] =>
  (doc.content ?? []).map((n): WelcomeNode => {
    if (n.type !== 'bulletList' && n.type !== 'orderedList') return paragraph(n);
    return defined({
      kind: 'list' as const,
      marker: n.type === 'orderedList' ? ('number' as const) : n.attrs?.marker === 'check' ? ('check' as const) : ('dot' as const),
      align: alignOf(n.attrs),
      items: (n.content ?? []).map((li) => paragraph(li.content?.[0] ?? { type: 'paragraph' })),
    });
  });

function textNodes(list: WelcomeRun[]): JSONContent[] {
  return list.flatMap((r) => {
    const marks: JSONContent['marks'] = [
      ...(['bold', 'italic', 'underline', 'strike'] as const).filter((k) => r[k]).map((type) => ({ type })),
      ...(r.color || r.highlight ? [{ type: 'textStyle', attrs: { color: r.color ?? null, backgroundColor: r.highlight ?? null } }] : []),
      ...(r.link ? [{ type: 'link', attrs: { href: r.link } }] : []),
    ];
    return r.text.split('\n').flatMap((text, i): JSONContent[] => [...(i ? [{ type: 'hardBreak', marks }] : []), ...(text ? [{ type: 'text', text, marks }] : [])]);
  });
}
function paragraphNode(p: WelcomeParagraph): JSONContent {
  const attrs = { textAlign: p.align ?? null, ...Object.fromEntries(PARA.map((k) => [k, p[k] ?? null])) };
  const content = textNodes(p.runs);
  return p.kind === 'p' ? { type: 'paragraph', attrs, content } : { type: 'heading', attrs: { ...attrs, level: Number(p.kind[1]) }, content };
}
export const toEditor = (doc: WelcomeNode[]): JSONContent => ({
  type: 'doc',
  content: (doc.length ? doc : [{ kind: 'p' as const, runs: [] }]).map((n) =>
    n.kind !== 'list'
      ? paragraphNode(n)
      : { type: n.marker === 'number' ? 'orderedList' : 'bulletList', attrs: { textAlign: n.align ?? null, ...(n.marker !== 'number' && { marker: n.marker }) }, content: n.items.map((p) => ({ type: 'listItem', content: [paragraphNode({ ...p, kind: 'p' })] })) },
  ),
});
