'use client';

// The rich text of the welcome screen (Tiptap), with what YouSendIt's builders
// offer: the kind of each paragraph, its typeface, weight, size and spacing,
// bold / italic / underline / strikethrough, colors, highlight, alignment,
// lists, links and emoji. It edits our own document (lib/welcome-doc.ts), which
// is just what the phone can draw. The box has the screen's own background, so
// white text is seen while it is written.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { EditorContent, Extension, Node, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { ListItem } from '@tiptap/extension-list';
import TextAlign from '@tiptap/extension-text-align';
import { BackgroundColor, Color, TextStyle } from '@tiptap/extension-text-style';
import { WELCOME_KIND, WELCOME_TRIAL, WELCOME_TYPE_LIMITS, boldOf, trialText, welcomeType, type Brand, type BrandFont, type Mode, type WelcomeNode, type WelcomeParagraph } from '@dmtx/schemas';
import { cn } from '@/lib/utils';
import { fromEditor, toEditor } from '@/lib/welcome-doc';
import { cssFamily, drawnWeight, facesOf, familyOptions } from '@/components/brand/fonts';
import { ColorPanel, toHex } from '@/components/ui/color-field';
import { Dropdown } from '@/components/ui/dropdown';
import { NumberField } from '@/components/ui/number-field';
import { Popover } from '@/components/ui/popover';

/** What a paragraph changes of its kind; kept as data so copying within the editor keeps it. */
const OWN = ['family', 'weight', 'size', 'line', 'track'] as const;
type Own = Partial<Pick<WelcomeParagraph, (typeof OWN)[number]>>;
const cleared = Object.fromEntries(OWN.map((k) => [k, null]));
const ParagraphStyle = Extension.create({
  name: 'paragraphStyle',
  priority: 1000,
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: Object.fromEntries(
          OWN.map((k) => [
            k,
            {
              default: null,
              parseHTML: (el: HTMLElement) => {
                const v = el.getAttribute(`data-${k}`);
                return v === null ? null : k === 'family' ? v : Number(v);
              },
              renderHTML: (a: Record<string, unknown>) => (a[k] === null || a[k] === undefined ? {} : { [`data-${k}`]: a[k] }),
            },
          ]),
        ),
      },
    ];
  },
  addKeyboardShortcuts() {
    return {
      // What follows a heading is plain text, without the heading's size.
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parent.type.name !== 'heading' || $from.parentOffset < $from.parent.content.size) return false;
        return editor.chain().splitBlock().updateAttributes('paragraph', cleared).run();
      },
    };
  },
});
/** The colors of the phone's mode that isn't looked at go with the text, unseen. The property set tells Tiptap it is a style, so a copy keeps them. */
const OtherMode = Extension.create({
  name: 'otherMode',
  addGlobalAttributes() {
    const attribute = (data: string) => ({ default: null, parseHTML: (el: HTMLElement) => el.getAttribute(data), renderHTML: (a: Record<string, unknown>) => (a[data === 'data-other-color' ? 'otherColor' : 'otherHighlight'] ? { [data]: a[data === 'data-other-color' ? 'otherColor' : 'otherHighlight'], style: '--other-mode: 1' } : {}) });
    return [{ types: ['textStyle'], attributes: { otherColor: attribute('data-other-color'), otherHighlight: attribute('data-other-highlight') } }];
  },
});
/** The days of the free trial: one piece, so it is never cut in two. The phone shows what they are now. */
const Trial = Node.create({
  name: 'trial',
  group: 'inline',
  inline: true,
  atom: true,
  parseHTML: () => [{ tag: 'span[data-trial]' }],
  renderHTML: () => ['span', { 'data-trial': '', title: 'Días de prueba: los de Planes y precios' }, WELCOME_TRIAL],
  renderText: () => WELCOME_TRIAL,
});
/** One level, one paragraph per point. */
const Point = ListItem.extend({ content: 'paragraph' });
const icon = (d: ReactNode, size = 16) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const ICON = {
  bold: icon(<path strokeWidth={2.3} d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" />),
  italic: icon(<path d="M19 4h-9M14 20H5M15 4 9 20" />),
  underline: icon(<path d="M6 4v6a6 6 0 0 0 12 0V4M4 20h16" />),
  strike: icon(<path d="M16 4H9a3 3 0 0 0-2.83 4M14 12a4 4 0 0 1 0 8H6M4 12h16" />),
  marker: icon(<path d="m9 11-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />, 14),
  left: icon(<path d="M4 6h16M4 12h10M4 18h13" />),
  center: icon(<path d="M4 6h16M7 12h10M5.5 18h13" />),
  right: icon(<path d="M4 6h16M10 12h10M7 18h13" />),
  dot: icon(<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />),
  number: icon(<path d="M10 6h10M10 12h10M10 18h10M4 5.5 5 5v4M4 18.5c0-.8.7-1.5 1.5-1.5s1.5.6 1.5 1.3c0 1.2-3 1.7-3 3.2h3" />),
  link: icon(<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />),
  emoji: icon(<path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" />),
  variable: icon(<path d="M8 4H7a2 2 0 0 0-2 2v3.5a2.5 2.5 0 0 1-2 2.5 2.5 2.5 0 0 1 2 2.5V18a2 2 0 0 0 2 2h1M16 4h1a2 2 0 0 1 2 2v3.5a2.5 2.5 0 0 0 2 2.5 2.5 2.5 0 0 0-2 2.5V18a2 2 0 0 1-2 2h-1" />),
  spacing: icon(<path d="M11 6h10M11 12h10M11 18h10M5 4v16M2.5 6.5 5 4l2.5 2.5M2.5 17.5 5 20l2.5-2.5" />),
  clear: icon(<path d="M4 7V4h16v3M5 20h6M13 4 8 20M15 15l5 5M20 15l-5 5" />),
};
const EMOJI = '💪 🏋️ 🔥 🏆 🎯 ⚡ 🚀 🏃 🚴 🧘 🤸 🥇 🏅 ⏱️ 📈 📅 🎉 👏 🙌 🤝 👊 🦍 ❤️ ⭐ ✨ ✅ ☑️ ➡️ 👉 👇 📲 🎥 🏠 🌎 💯 😎 😤 🥵 🙂 😉'.split(' ');

const tool = (on: boolean) => cn('flex h-[30px] min-w-[28px] flex-none items-center justify-center rounded-md px-1 text-ink-2 hover:bg-line-3 hover:text-ink disabled:opacity-35', on && 'bg-line-3 text-ink');

/** A tool that opens a small panel under it. */
function Pop({ label, trigger, active = false, children }: { label: string; trigger: ReactNode; active?: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  return (
    <>
      <button ref={ref} type="button" title={label} aria-label={label} aria-expanded={open} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen((o) => !o)} className={tool(open || active)}>
        {trigger}
      </button>
      {open && (
        <Popover anchor={ref} onClose={close} width="auto">
          {children(close)}
        </Popover>
      )}
    </>
  );
}

/** What can be written by its name, its value being the phone's to show. The text being written keeps the cursor. */
export function VariablesMenu({ trialDays, onPick }: { trialDays: number | null; onPick: () => void }) {
  return (
    <Pop label="Variables" trigger={ICON.variable}>
      {(close) => (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onPick();
            close();
          }}
          className="flex h-8 min-w-[200px] items-center justify-between gap-4 rounded-lg px-2 text-left text-[13px] font-semibold text-ink hover:bg-line-4"
        >
          Días de prueba <span className="font-normal text-ink-3">{trialDays ? trialText(trialDays) : 'Sin prueba'}</span>
        </button>
      )}
    </Pop>
  );
}

const KIND_LABEL: Record<WelcomeParagraph['kind'], string> = { p: 'Párrafo', h1: 'Título 1', h2: 'Título 2', h3: 'Título 3' };
const ALIGN = [
  ['left', 'A la izquierda'],
  ['center', 'Al centro'],
  ['right', 'A la derecha'],
] as const;
const LISTS = [
  ['dot', 'Lista con puntos'],
  ['number', 'Lista numerada'],
] as const;

export function WelcomeTextEditor({ doc, mode, trialDays, onChange, brand, fonts, background, ink }: { trialDays: number | null; doc: WelcomeNode[]; /** The one whose colors are seen and set; mounted anew for the other. */ mode: Mode; onChange: (doc: WelcomeNode[]) => void; brand: Brand; fonts: BrandFont[]; /** The screen's, behind the text while it is written. */ background: string; ink: string }) {
  // What this editor last gave: a value equal to it came from here, and the content is left alone.
  const given = useRef(JSON.stringify(doc));
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, code: false, codeBlock: false, blockquote: false, horizontalRule: false, trailingNode: false, listItem: false, link: { openOnClick: false, autolink: false, protocols: ['mailto'] } }),
      Point,
      TextStyle,
      Color,
      BackgroundColor,
      OtherMode,
      Trial,
      // Unset is the screen's own (left); a list is aligned as a whole.
      TextAlign.configure({ types: ['paragraph', 'heading', 'bulletList', 'orderedList'], alignments: ['left', 'center', 'right'], defaultAlignment: null }),
      ParagraphStyle,
      Placeholder.configure({ placeholder: 'Escribe aquí…' }),
    ],
    content: toEditor(doc, mode),
    immediatelyRender: false,
    editorProps: { attributes: { class: 'wte min-h-[120px] px-3.5 py-3 outline-none', 'aria-label': 'Texto' } },
    onUpdate: ({ editor: e }) => {
      const next = fromEditor(e.getJSON(), mode);
      given.current = JSON.stringify(next);
      onChange(next);
    },
  });
  // Changed from outside (undo, Descartar): the editor follows.
  const value = JSON.stringify(doc);
  useEffect(() => {
    if (!editor || value === given.current) return;
    given.current = value;
    editor.commands.setContent(toEditor(JSON.parse(value) as WelcomeNode[], mode), { emitUpdate: false });
  }, [editor, value, mode]);
  // Picked on the phone, it is ready to be written. Not at once: for a moment after a drop, dnd-kit clears every selection, the caret too.
  useEffect(() => {
    if (!editor) return;
    const t = window.setTimeout(() => !editor.isDestroyed && editor.commands.focus('end', { scrollIntoView: false }), 80);
    return () => window.clearTimeout(t);
  }, [editor]);

  // The typefaces used in it, by paragraph: the editor marks each with its name.
  const own = [...new Set(doc.flatMap((n) => (n.kind === 'list' ? n.items : [n])).map((p) => p.family).filter((f): f is string => !!f))];
  const h = brand.fonts.heading;
  return (
    <div className="overflow-hidden rounded-xl border border-line-2 bg-surface focus-within:border-accent/50">
      {editor && <Toolbar editor={editor} mode={mode} trialDays={trialDays} brand={brand} fonts={fonts} ink={ink} />}
      <div
        style={{ background, color: ink, '--wte-body': cssFamily(brand.fonts.body.family, fonts), '--wte-head': cssFamily(h.family, fonts), '--wte-head-w': h.weight } as CSSProperties}
        className="max-h-[320px] cursor-text overflow-y-auto"
        onClick={(e) => e.target === e.currentTarget && editor?.commands.focus('end')}
      >
        <EditorContent editor={editor} />
      </div>
      {/* Sized for the box, not as on the phone: that is what the phone is for. */}
      <style>{`
        .wte{font-synthesis:none;font-family:var(--wte-body);font-size:15px;line-height:1.45;font-weight:500;caret-color:currentColor}
        .wte :is(h1,h2,h3){font-family:var(--wte-head);font-weight:var(--wte-head-w);line-height:1.15}
        .wte h1{font-size:26px}.wte h2{font-size:21px}.wte h3{font-size:17px}
        .wte > * + *{margin-top:6px}
        .wte ul,.wte ol{padding-left:22px}.wte ol{list-style:decimal}.wte ul{list-style:disc}
        .wte [data-trial]{border-radius:5px;padding:1px 4px;background:color-mix(in srgb,currentColor 14%,transparent)}
        .wte [data-trial].ProseMirror-selectednode{outline:2px solid var(--color-accent)}
        .wte a{text-decoration:underline}.wte strong{font-weight:800}
        .wte p.is-editor-empty:first-child::before,.wte :is(h1,h2,h3).is-editor-empty:first-child::before{content:attr(data-placeholder);float:left;height:0;opacity:.45;pointer-events:none}
        ${own.map((f) => `.wte [data-family="${CSS.escape(f)}"]{font-family:${cssFamily(f, fonts)}}`).join('')}
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((w) => `.wte [data-weight="${w}00"]{font-weight:${w}00}`).join('')}
      `}</style>
    </div>
  );
}

function Toolbar({ editor, mode, trialDays, brand, fonts, ink }: { trialDays: number | null; editor: Editor; mode: Mode; brand: Brand; fonts: BrandFont[]; ink: string }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const level = ([1, 2, 3] as const).find((l) => e.isActive('heading', { level: l }));
      const style = e.getAttributes('textStyle');
      const a = e.getAttributes(level ? 'heading' : 'paragraph');
      const list: (typeof LISTS)[number][0] | null = e.isActive('orderedList') ? 'number' : e.isActive('bulletList') ? 'dot' : null;
      return {
        kind: (level ? `h${level}` : 'p') as WelcomeParagraph['kind'],
        own: Object.fromEntries(OWN.map((k) => [k, (a[k] as unknown) ?? undefined])) as Own,
        bold: e.isActive('bold'),
        italic: e.isActive('italic'),
        underline: e.isActive('underline'),
        strike: e.isActive('strike'),
        link: e.isActive('link') ? ((e.getAttributes('link').href as string | undefined) ?? '') : null,
        color: toHex(style.color as string),
        highlight: toHex(style.backgroundColor as string),
        lightColor: toHex(style.otherColor as string),
        lightHighlight: toHex(style.otherHighlight as string),
        list,
        align: ALIGN.find(([v]) => e.isActive({ textAlign: v }))?.[0] ?? ('left' as (typeof ALIGN)[number][0]),
      };
    },
  });
  const [linking, setLinking] = useState<string | null>(null);
  const [linkError, setLinkError] = useState(false);
  const type = welcomeType(brand, { kind: s.kind, ...s.own });
  const chain = () => editor.chain().focus();
  // In the dark mode, a color of its own can go back to the light one's.
  const own = (now: string | null, light: string | null) => mode === 'dark' && now !== light;
  // Written straight into the paragraphs selected, without taking the cursor from the box being typed in.
  const put = (own: Record<string, unknown>) => editor.chain().updateAttributes('paragraph', own).updateAttributes('heading', own).run();

  const setKind = (kind: WelcomeParagraph['kind']) => {
    // A list's points are paragraphs: as a heading it leaves the list.
    const c = s.list && kind !== 'p' ? chain().liftListItem('listItem') : chain();
    if (kind === 'p') c.setNode('paragraph', cleared).run();
    else c.setNode('heading', { ...cleared, level: Number(kind[1]) }).run();
  };
  const setList = (marker: (typeof LISTS)[number][0]) => (marker === 'number' ? chain().toggleOrderedList() : chain().toggleBulletList()).run();
  const applyLink = () => {
    const url = (linking ?? '').trim();
    const href = !url ? '' : /^(https?:\/\/|mailto:)/i.test(url) ? url : url.includes('@') && !url.includes('/') ? `mailto:${url}` : `https://${url}`;
    if (href && !/^(https?:\/\/[^\s.]+\.\S+|mailto:\S+@\S+)$/i.test(href)) return setLinkError(true);
    if (href) chain().extendMarkRange('link').setLink({ href }).run();
    else chain().extendMarkRange('link').unsetLink().run();
    setLinking(null);
  };
  // A typeface without a file for it stays as it is, here and in the app: it can't be turned on.
  const noBold = drawnWeight(type.family, boldOf(type.weight), fonts) === drawnWeight(type.family, type.weight, fonts);
  const noItalic = !facesOf(type.family, fonts).some((f) => f.italic);
  const btn = (label: string, content: ReactNode, on: boolean, run: () => void, missing?: string | false) => (
    <button key={label} type="button" title={missing || label} aria-label={label} aria-pressed={on} disabled={!!missing && !on} onMouseDown={(e) => e.preventDefault()} onClick={run} className={cn(tool(on), 'disabled:pointer-events-auto disabled:cursor-default disabled:opacity-35')}>
      {content}
    </button>
  );
  const small = 'h-[34px] rounded-lg px-2.5 text-[13px]';
  return (
    <div className="flex flex-col border-b border-line bg-surface-2/60">
      <div className="flex gap-1.5 px-2 pt-2">
        <Dropdown aria-label="Tipo de párrafo" value={s.kind} onChange={setKind} options={WELCOME_KIND.map((value) => ({ value, label: KIND_LABEL[value] }))} className={cn(small, 'w-[98px] shrink-0')} />
        <Dropdown aria-label="Tipografía" value={type.family} onChange={(family) => put({ family: family === welcomeType(brand, { kind: s.kind }).family ? null : family, weight: null })} options={familyOptions(fonts, brand)} search="Buscar tipografía…" menuWidth={250} className={cn(small, 'min-w-0 flex-1')} />
        <NumberField hideLabel label="Tamaño" value={type.size} min={WELCOME_TYPE_LIMITS.size[0]} max={WELCOME_TYPE_LIMITS.size[1]} unit="px" onChange={(size) => size !== null && put({ size: size === welcomeType(brand, { kind: s.kind }).size ? null : size })} className="w-[74px] shrink-0 [&_input]:pl-2.5 [&_input]:text-[13px] [&>span]:h-[34px] [&>span]:rounded-lg [&>span]:pr-2" />
      </div>
      <div className="flex items-center justify-between px-1.5 py-1.5">
        {btn('Negrita (⌘B)', ICON.bold, s.bold, () => chain().toggleBold().run(), noBold && 'Esta tipografía no tiene un grosor mayor')}
        {btn('Cursiva (⌘I)', ICON.italic, s.italic, () => chain().toggleItalic().run(), noItalic && 'Esta tipografía no tiene cursiva')}
        {btn('Subrayado (⌘U)', ICON.underline, s.underline, () => chain().toggleUnderline().run())}
        {btn('Tachado', ICON.strike, s.strike, () => chain().toggleStrike().run())}
        <Pop
          label="Color del texto"
          trigger={
            <span className="flex flex-col items-center gap-[2px]">
              <span className="text-[13px] font-bold leading-none">A</span>
              <span className="h-[3px] w-4 rounded-full border border-black/10" style={{ background: s.color ?? ink }} />
            </span>
          }
        >
          {(close) => <ColorPanel value={s.color ?? toHex(ink) ?? '#111114'} onChange={(c) => editor.chain().setColor(c).run()} onBack={own(s.color, s.lightColor) ? () => ((s.lightColor ? chain().setColor(s.lightColor) : chain().unsetColor()).run(), close()) : undefined} auto={{ label: 'Automático', active: !s.color, onPick: () => (chain().unsetColor().run(), close()) }} />}
        </Pop>
        <Pop
          label="Resaltado"
          trigger={
            <span className="flex flex-col items-center gap-[2px]">
              {ICON.marker}
              <span className="h-[3px] w-4 rounded-full border border-black/10" style={{ background: s.highlight ?? 'transparent' }} />
            </span>
          }
        >
          {(close) => <ColorPanel value={s.highlight ?? brand.accent.toLowerCase()} onChange={(c) => editor.chain().setBackgroundColor(c).run()} onBack={own(s.highlight, s.lightHighlight) ? () => ((s.lightHighlight ? chain().setBackgroundColor(s.lightHighlight) : chain().unsetBackgroundColor()).run(), close()) : undefined} auto={{ label: 'Sin resaltado', active: !s.highlight, onPick: () => (chain().unsetBackgroundColor().run(), close()) }} />}
        </Pop>
        <Pop label="Alineación" trigger={ICON[s.align]}>
          {(close) => <div className="flex gap-0.5">{ALIGN.map(([v, label]) => btn(label, ICON[v], s.align === v, () => (chain().setTextAlign(v).run(), close())))}</div>}
        </Pop>
        <Pop label="Listas" active={!!s.list} trigger={ICON[s.list ?? 'dot']}>
          {(close) => <div className="flex gap-0.5">{LISTS.map(([v, label]) => btn(label, ICON[v], s.list === v, () => (setList(v), close())))}</div>}
        </Pop>
        {btn('Enlace', ICON.link, s.link !== null || linking !== null, () => (setLinkError(false), setLinking(linking === null ? (s.link ?? '') : null)))}
        <Pop label="Emojis" trigger={ICON.emoji}>
          {(close) => (
            <div className="grid grid-cols-8 gap-0.5">
              {EMOJI.map((e) => (
                <button key={e} type="button" aria-label={e} onMouseDown={(ev) => ev.preventDefault()} onClick={() => (chain().insertContent(e).run(), close())} className="flex h-8 w-8 items-center justify-center rounded-md text-[18px] hover:bg-line-4">
                  {e}
                </button>
              ))}
            </div>
          )}
        </Pop>
        <Pop label="Espaciado" active={s.own.line !== undefined || s.own.track !== undefined} trigger={ICON.spacing}>
          {(close) => (
            <div className="flex w-[232px] flex-col gap-3 p-1.5">
              <div className="grid grid-cols-2 gap-2">
                <NumberField label="Interlineado" value={s.own.line ?? null} auto={Math.round((type.lineHeight / type.size) * 100)} min={WELCOME_TYPE_LIMITS.line[0]} max={WELCOME_TYPE_LIMITS.line[1]} unit="%" onChange={(line) => put({ line })} />
                <NumberField label="Entre letras" value={s.own.track ?? null} auto={0} min={WELCOME_TYPE_LIMITS.track[0]} max={WELCOME_TYPE_LIMITS.track[1]} step={0.5} unit="px" onChange={(track) => put({ track })} />
              </div>
              <button type="button" onClick={() => (chain().unsetAllMarks().updateAttributes('paragraph', cleared).updateAttributes('heading', cleared).run(), close())} className="flex h-8 items-center gap-2 rounded-lg px-1.5 text-[13px] font-medium text-ink-2 hover:bg-line-4 hover:text-ink">
                {ICON.clear} Quitar formato
              </button>
            </div>
          )}
        </Pop>
        <VariablesMenu
          trialDays={trialDays}
          onPick={() => {
            const { storedMarks, selection } = editor.state;
            chain().insertContent({ type: 'trial', marks: (storedMarks ?? selection.$from.marks()).map((m) => m.toJSON()) }).run();
          }}
        />
      </div>
      {linking !== null && (
        <div className="flex flex-col gap-1 border-t border-line-3 px-2 py-2">
          <div className="flex items-center gap-1.5">
            <input
              autoFocus
              value={linking}
              aria-label="Dirección del enlace"
              aria-invalid={linkError}
              onChange={(e) => (setLinking(e.target.value), setLinkError(false))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyLink();
                } else if (e.key === 'Escape') setLinking(null);
              }}
              placeholder="https://… o un correo"
              className="h-8 min-w-0 flex-1 rounded-lg border border-line-2 bg-surface px-2.5 text-[13px] focus:border-accent/50 focus:outline-none"
            />
            <button type="button" onClick={applyLink} className="h-8 rounded-lg px-2 text-[13px] font-semibold text-accent-dark hover:bg-line-4">
              {linking.trim() || s.link === null ? 'Aplicar' : 'Quitar'}
            </button>
          </div>
          {linkError && <p className="text-[12px] text-accent-dark">Escribe una dirección completa, como dmtxworkout.com.</p>}
        </div>
      )}
    </div>
  );
}
