'use client';

// A small rich text field (Tiptap): bold, italic, a subheading and lists —
// what a description needs, nothing more. It reads and writes Markdown, so
// the value stays plain text in the database (an old description is already
// valid) and the app renders it with its own Markdown component.
import { useEffect } from 'react';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { cn } from '@/lib/utils';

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
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [3] },
        code: false,
        codeBlock: false,
        blockquote: false,
        horizontalRule: false,
        strike: false,
        link: false,
        underline: false,
      }),
      Markdown,
    ],
    content: value,
    contentType: 'markdown',
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: 'min-h-36 px-3 py-2.5 text-sm leading-6 text-ink outline-none',
        ...(placeholder ? { 'data-placeholder': placeholder } : {}),
      },
    },
    onUpdate: ({ editor: e }) => onChange(e.isEmpty ? '' : e.getMarkdown()),
  });

  // The value changed from outside (Descartar, a reload): the editor follows.
  useEffect(() => {
    if (!editor) return;
    const current = editor.isEmpty ? '' : editor.getMarkdown();
    if (current !== value) editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false });
  }, [editor, value]);

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive('bold'),
            italic: e.isActive('italic'),
            heading: e.isActive('heading', { level: 3 }),
            bullet: e.isActive('bulletList'),
            ordered: e.isActive('orderedList'),
            empty: e.isEmpty,
          }
        : null,
  });

  const tool = (label: string, title: string, active: boolean | undefined, run: () => void, extra?: string) => (
    <button
      type="button"
      title={title}
      aria-pressed={!!active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
      className={cn('flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-[13px] text-ink-2 hover:bg-surface-3 hover:text-ink', active && 'bg-surface-3 text-ink', extra)}
    >
      {label}
    </button>
  );

  return (
    <div className={cn('overflow-hidden rounded-lg border border-line-2 bg-surface focus-within:border-accent', className)}>
      <div className="flex items-center gap-0.5 border-b border-line-3 bg-surface-2/60 px-1.5 py-1">
        {tool('B', 'Negrita (⌘B)', state?.bold, () => editor?.chain().focus().toggleBold().run(), 'font-bold')}
        {tool('I', 'Cursiva (⌘I)', state?.italic, () => editor?.chain().focus().toggleItalic().run(), 'italic font-serif')}
        <span className="mx-1 h-4 w-px bg-line-2" />
        {tool('Subtítulo', 'Subtítulo', state?.heading, () => editor?.chain().focus().toggleHeading({ level: 3 }).run(), 'text-[12px] font-semibold')}
        <span className="mx-1 h-4 w-px bg-line-2" />
        {tool('• Lista', 'Lista con viñetas', state?.bullet, () => editor?.chain().focus().toggleBulletList().run(), 'text-[12px]')}
        {tool('1. Lista', 'Lista numerada', state?.ordered, () => editor?.chain().focus().toggleOrderedList().run(), 'text-[12px]')}
      </div>
      <div
        className={cn(
          'relative',
          '[&_.ProseMirror_p]:my-1.5 [&_.ProseMirror_h3]:mb-1 [&_.ProseMirror_h3]:mt-3 [&_.ProseMirror_h3]:text-[15px] [&_.ProseMirror_h3]:font-bold',
          '[&_.ProseMirror_ul]:my-1.5 [&_.ProseMirror_ul]:list-disc [&_.ProseMirror_ul]:pl-5 [&_.ProseMirror_ol]:my-1.5 [&_.ProseMirror_ol]:list-decimal [&_.ProseMirror_ol]:pl-5',
          '[&_.ProseMirror_li_p]:my-0.5',
        )}
      >
        {placeholder && state?.empty && (
          <span className="pointer-events-none absolute left-3 top-[14px] text-sm text-muted">{placeholder}</span>
        )}
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
