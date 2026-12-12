'use client';

// The rich text field for descriptions (Tiptap): headings, bold, italic,
// strikethrough, lists, quotes, links and a divider (undo / redo on the keys). It
// reads and writes Markdown, so the value stays plain text in the database (an
// old description is already valid) and the app draws it with its own
// Markdown component. Only what Markdown can hold is offered (no underline,
// colours or alignment), so nothing is lost on the way to the app.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import { cn } from '@/lib/utils';

const icon = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
    {d}
  </svg>
);
const ICONS = {
  bold: icon(<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" />),
  italic: icon(<path d="M14 5h-4M14 19h-4M14.5 5l-5 14" />),
  strike: icon(<path d="M5 12h14M16 7.5C15.4 6 13.9 5 12 5c-2.5 0-4 1.3-4 3 0 3 8 2.5 8 6.5 0 1.9-1.8 3.5-4.5 3.5-2.2 0-3.9-1-4.5-2.7" />),
  bullet: icon(<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />),
  ordered: icon(<path d="M10 6h10M10 12h10M10 18h10M4 5.5 5 5v4M4 18.5c0-.8.7-1.5 1.5-1.5s1.5.6 1.5 1.3c0 1.2-3 1.7-3 3.2h3" />),
  quote: icon(<path d="M6 17c-1.2-1-2-2.5-2-4.5C4 9 6 7 8.5 6.5M8 17a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM16 17c-1.2-1-2-2.5-2-4.5 0-3.5 2-5.5 4.5-6M18 17a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" />),
  rule: icon(<path d="M4 12h16" />),
  link: icon(<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />),
  clear: icon(<path d="M6 5h12M12 5l-3 14M15 15l5 5M20 15l-5 5" />),
};

export function RichTextField({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
  className?: string;
}) {
  // What this editor last emitted: a value equal to it came from here, not
  // from outside, so the content is left alone (a Markdown round trip is not
  // always byte-identical, and resetting the document on every keystroke
  // dropped the selection and the marks just applied).
  const emitted = useRef(value);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        code: false,
        codeBlock: false,
        underline: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      }),
      Placeholder.configure({ placeholder: placeholder ?? '' }),
      Markdown,
    ],
    content: value,
    contentType: 'markdown',
    immediatelyRender: false,
    editorProps: { attributes: { class: 'min-h-40 px-4 py-3 text-sm leading-6 text-ink outline-none' } },
    onUpdate: ({ editor: e }) => {
      const md = e.isEmpty ? '' : e.getMarkdown();
      emitted.current = md;
      onChange(md);
    },
  });

  // The value changed from outside (Descartar, a reload): the editor follows.
  useEffect(() => {
    if (!editor || value === emitted.current) return;
    emitted.current = value;
    editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false });
  }, [editor, value]);

  const s = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            block: e.isActive('heading', { level: 2 }) ? 'h2' : e.isActive('heading', { level: 3 }) ? 'h3' : 'p',
            bold: e.isActive('bold'),
            italic: e.isActive('italic'),
            strike: e.isActive('strike'),
            bullet: e.isActive('bulletList'),
            ordered: e.isActive('orderedList'),
            quote: e.isActive('blockquote'),
            link: e.isActive('link'),
            href: (e.getAttributes('link').href as string | undefined) ?? '',
          }
        : null,
  });

  // A link is typed in a small bar under the toolbar (no browser prompt).
  const [linking, setLinking] = useState<string | null>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (linking !== null) linkInput.current?.focus();
  }, [linking]);
  const applyLink = () => {
    const href = (linking ?? '').trim();
    const chain = editor?.chain().focus().extendMarkRange('link');
    if (href) chain?.setLink({ href: /^[a-z]+:/i.test(href) ? href : `https://${href}` }).run();
    else chain?.unsetLink().run();
    setLinking(null);
  };

  const btn = (label: string, content: ReactNode, active: boolean | undefined, run: () => void, disabled = false) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled || !editor}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
      className={cn(
        'flex h-7 w-7 flex-none items-center justify-center rounded-md text-ink-2 hover:bg-surface-3 hover:text-ink disabled:pointer-events-none disabled:opacity-35',
        active && 'bg-surface-3 text-ink',
      )}
    >
      {content}
    </button>
  );
  const sep = <span className="mx-0.5 h-4 w-px flex-none bg-line-2" />;
  const chain = () => editor!.chain().focus();

  return (
    <div className={cn('overflow-hidden rounded-lg border border-line-2 bg-surface focus-within:border-accent', className)}>
      {/* One line: undo / redo stay on ⌘Z and ⇧⌘Z. */}
      <div className="flex items-center gap-px overflow-x-auto border-b border-line-3 bg-surface-2/60 px-1 py-1 [scrollbar-width:none]">
        <select
          aria-label="Estilo del texto"
          value={s?.block ?? 'p'}
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'p') chain().setParagraph().run();
            else chain().setHeading({ level: v === 'h2' ? 2 : 3 }).run();
          }}
          className="h-7 flex-none rounded-md border-0 bg-transparent px-1.5 text-[13px] font-medium text-ink-2 hover:bg-surface-3 focus:outline-none"
        >
          <option value="p">Texto</option>
          <option value="h2">Título</option>
          <option value="h3">Subtítulo</option>
        </select>
        {sep}
        {btn('Negrita (⌘B)', ICONS.bold, s?.bold, () => chain().toggleBold().run())}
        {btn('Cursiva (⌘I)', ICONS.italic, s?.italic, () => chain().toggleItalic().run())}
        {btn('Tachado', ICONS.strike, s?.strike, () => chain().toggleStrike().run())}
        {btn('Enlace', ICONS.link, s?.link, () => setLinking(s?.href ?? ''))}
        {sep}
        {btn('Lista con viñetas', ICONS.bullet, s?.bullet, () => chain().toggleBulletList().run())}
        {btn('Lista numerada', ICONS.ordered, s?.ordered, () => chain().toggleOrderedList().run())}
        {btn('Cita', ICONS.quote, s?.quote, () => chain().toggleBlockquote().run())}
        {btn('Separador', ICONS.rule, false, () => chain().setHorizontalRule().run())}
        {sep}
        {btn('Quitar formato', ICONS.clear, false, () => chain().unsetAllMarks().clearNodes().run())}
      </div>
      {linking !== null && (
        <div className="flex items-center gap-2 border-b border-line-3 bg-surface px-3 py-1.5">
          <span className="text-[12px] font-semibold text-ink-3">Enlace</span>
          <input
            ref={linkInput}
            value={linking}
            onChange={(e) => setLinking(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                applyLink();
              } else if (e.key === 'Escape') setLinking(null);
            }}
            placeholder="https://…"
            className="h-7 min-w-0 flex-1 rounded border border-line-2 bg-surface px-2 text-[13px] focus:border-accent focus:outline-none"
          />
          <button type="button" onClick={applyLink} className="text-[12.5px] font-semibold text-accent hover:text-accent-dark">
            Aplicar
          </button>
          {s?.link && (
            <button type="button" onClick={() => (setLinking(''), chain().extendMarkRange('link').unsetLink().run())} className="text-[12.5px] text-ink-3 hover:text-ink">
              Quitar
            </button>
          )}
        </div>
      )}
      <div
        className={cn(
          // The placeholder: Tiptap marks the empty first paragraph; it shows only there.
          '[&_.ProseMirror_p.is-editor-empty:first-child]:before:pointer-events-none [&_.ProseMirror_p.is-editor-empty:first-child]:before:float-left [&_.ProseMirror_p.is-editor-empty:first-child]:before:h-0 [&_.ProseMirror_p.is-editor-empty:first-child]:before:text-muted [&_.ProseMirror_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]',
          '[&_.ProseMirror_p]:my-1.5 [&_.ProseMirror_h2]:mb-1 [&_.ProseMirror_h2]:mt-4 [&_.ProseMirror_h2]:text-[18px] [&_.ProseMirror_h2]:font-bold [&_.ProseMirror_h3]:mb-1 [&_.ProseMirror_h3]:mt-3 [&_.ProseMirror_h3]:text-[15px] [&_.ProseMirror_h3]:font-bold',
          '[&_.ProseMirror_ul]:my-1.5 [&_.ProseMirror_ul]:list-disc [&_.ProseMirror_ul]:pl-5 [&_.ProseMirror_ol]:my-1.5 [&_.ProseMirror_ol]:list-decimal [&_.ProseMirror_ol]:pl-5 [&_.ProseMirror_li_p]:my-0.5',
          '[&_.ProseMirror_blockquote]:my-2 [&_.ProseMirror_blockquote]:border-l-[3px] [&_.ProseMirror_blockquote]:border-line-2 [&_.ProseMirror_blockquote]:pl-3 [&_.ProseMirror_blockquote]:text-ink-2',
          '[&_.ProseMirror_hr]:my-4 [&_.ProseMirror_hr]:border-line-2 [&_.ProseMirror_a]:text-accent [&_.ProseMirror_a]:underline [&_.ProseMirror_s]:text-ink-3',
        )}
      >
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
