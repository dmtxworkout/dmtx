import { Text, View } from 'react-native';

// A description as the admin wrote it in the portal's rich text field, which
// saves Markdown: paragraphs, ### subheadings, - and 1. lists, **bold** and
// *italic*. Only that much is read; anything else shows as the text it is.

type Block = { kind: 'p' | 'h'; text: string } | { kind: 'ul' | 'ol'; items: string[] };

function blocks(md: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: 'p', text: para.join('\n') });
    para = [];
  };
  for (const raw of md.replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    const number = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (!line.trim()) flush();
    else if (heading) {
      flush();
      out.push({ kind: 'h', text: heading[1]! });
    } else if (bullet || number) {
      flush();
      const kind = bullet ? 'ul' : 'ol';
      const last = out[out.length - 1];
      const item = (bullet ?? number)![1]!;
      if (last && last.kind === kind) last.items.push(item);
      else out.push({ kind, items: [item] });
    } else para.push(line.replace(/\\$/, ''));
  }
  flush();
  return out;
}

/** **bold** and *italic* (or _italic_) inside a line; backslash escapes are dropped. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g).filter(Boolean);
  const plain = (t: string) => t.replace(/\\([\\`*_{}[\]()#+\-.!>])/g, '$1');
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('**') && p.endsWith('**') && p.length > 4 ? (
          <Text key={i} className="font-bold text-ink">
            {plain(p.slice(2, -2))}
          </Text>
        ) : (p.startsWith('*') && p.endsWith('*')) || (p.startsWith('_') && p.endsWith('_')) ? (
          <Text key={i} className="italic">
            {plain(p.slice(1, -1))}
          </Text>
        ) : (
          plain(p)
        ),
      )}
    </>
  );
}

export function Markdown({ text }: { text: string }) {
  return (
    <View className="gap-2.5">
      {blocks(text).map((b, i) =>
        'text' in b && b.kind === 'h' ? (
          <Text key={i} className="pt-1 font-bold text-[16px] text-ink">
            <Inline text={b.text} />
          </Text>
        ) : 'text' in b ? (
          <Text key={i} className="font-sans text-[14px] leading-6 text-ink-2">
            <Inline text={b.text} />
          </Text>
        ) : (
          <View key={i} className="gap-1">
            {b.items.map((item, j) => (
              <View key={j} className="flex-row gap-2 pr-2">
                <Text className="w-5 font-sans text-[14px] leading-6 text-ink-3">{b.kind === 'ul' ? '•' : `${j + 1}.`}</Text>
                <Text className="flex-1 font-sans text-[14px] leading-6 text-ink-2">
                  <Inline text={item} />
                </Text>
              </View>
            ))}
          </View>
        ),
      )}
    </View>
  );
}
