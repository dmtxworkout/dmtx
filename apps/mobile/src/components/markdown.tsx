import { Linking, Text, View } from 'react-native';

// A description as the admin wrote it in the portal's rich text field, which
// saves Markdown: paragraphs, ## titles and ### subheadings, - and 1. lists,
// > quotes, --- dividers, **bold**, *italic*, ~~struck~~ and [links](url).
// Only that much is read; anything else shows as the text it is.

type Block =
  | { kind: 'p' | 'h2' | 'h3' | 'quote'; text: string }
  | { kind: 'ul' | 'ol'; items: string[] }
  | { kind: 'hr' };

function blocks(md: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  let quote: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: 'p', text: para.join('\n') });
    if (quote.length) out.push({ kind: 'quote', text: quote.join('\n') });
    para = [];
    quote = [];
  };
  for (const raw of md.replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    const number = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    const quoted = line.match(/^>\s?(.*)$/);
    if (!line.trim()) flush();
    else if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      flush();
      out.push({ kind: 'hr' });
    } else if (heading) {
      flush();
      out.push({ kind: heading[1]!.length <= 2 ? 'h2' : 'h3', text: heading[2]! });
    } else if (quoted) {
      if (para.length) flush();
      quote.push(quoted[1]!);
    } else if (bullet || number) {
      flush();
      const kind = bullet ? 'ul' : 'ol';
      const last = out[out.length - 1];
      const item = (bullet ?? number)![1]!;
      if (last && last.kind === kind) last.items.push(item);
      else out.push({ kind, items: [item] });
    } else {
      if (quote.length) flush();
      // A hard line break is written as a trailing backslash or two spaces.
      para.push(line.replace(/\\$/, ''));
    }
  }
  flush();
  return out;
}

const unescape = (t: string) => t.replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, '$1');

/** **bold**, *italic* / _italic_, ~~struck~~ and [links](url) inside a line. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|~~[^~]+~~|\[[^\]]+\]\([^)\s]+\)|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g).filter(Boolean);
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith('**') && p.endsWith('**') && p.length > 4) {
          return (
            <Text key={i} className="font-bold text-ink">
              <Inline text={p.slice(2, -2)} />
            </Text>
          );
        }
        if (p.startsWith('~~') && p.endsWith('~~') && p.length > 4) {
          return (
            <Text key={i} className="line-through text-ink-3">
              {unescape(p.slice(2, -2))}
            </Text>
          );
        }
        const link = p.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
        if (link) {
          return (
            <Text key={i} className="text-accent underline" onPress={() => void Linking.openURL(link[2]!)}>
              {unescape(link[1]!)}
            </Text>
          );
        }
        if ((p.startsWith('*') && p.endsWith('*')) || (p.startsWith('_') && p.endsWith('_'))) {
          return (
            <Text key={i} className="italic">
              {unescape(p.slice(1, -1))}
            </Text>
          );
        }
        return unescape(p);
      })}
    </>
  );
}

const BODY = 'font-sans text-[14px] leading-6 text-ink-2';

export function Markdown({ text }: { text: string }) {
  return (
    <View className="gap-2.5">
      {blocks(text).map((b, i) => {
        if (b.kind === 'hr') return <View key={i} className="my-1 h-px bg-line" />;
        if ('items' in b) {
          return (
            <View key={i} className="gap-1">
              {b.items.map((item, j) => (
                <View key={j} className="flex-row gap-2 pr-2">
                  <Text className={`w-5 ${BODY} text-ink-3`}>{b.kind === 'ul' ? '•' : `${j + 1}.`}</Text>
                  <Text className={`flex-1 ${BODY}`}>
                    <Inline text={item} />
                  </Text>
                </View>
              ))}
            </View>
          );
        }
        if (b.kind === 'quote') {
          return (
            <View key={i} className="border-l-[3px] border-line pl-3">
              <Text className={`${BODY} italic`}>
                <Inline text={b.text} />
              </Text>
            </View>
          );
        }
        return (
          <Text key={i} className={b.kind === 'h2' ? 'pt-1.5 font-extrabold text-[19px] text-ink' : b.kind === 'h3' ? 'pt-1 font-bold text-[16px] text-ink' : BODY}>
            <Inline text={b.text} />
          </Text>
        );
      })}
    </View>
  );
}
