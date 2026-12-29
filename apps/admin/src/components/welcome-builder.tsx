'use client';

// The welcome screen's builder, laid out like YouSendIt's form builder: the
// blocks to add and, in a tab of their own, the screen's settings on the left,
// the phone on the right. A click on a block edits it on the left, under the tabs; it is dragged on the phone to
// move it, and a new one is dragged in from the list (or clicked). The two
// buttons are always there: edited and moved, never removed or added.
import { useState, type PointerEventHandler, type ReactNode } from 'react';
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCenter, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragMoveEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { BUTTON_LIMITS, WELCOME_BLOCKS_MAX, WELCOME_BUTTON_OWN, WELCOME_BUTTON_PADDING, WELCOME_IMAGE, WELCOME_LIST, WELCOME_PADDING, WELCOME_TEXT_MAX, welcomeButton, welcomeFilled, welcomePadding, welcomeText, type Brand, type BrandFont, type Mode, type Welcome, putInMode, type WelcomeBackground, type WelcomeBlock, type WelcomeButtonBlock, type WelcomePadding, type WelcomeParagraph, type WelcomeTextBlock } from '@dmtx/schemas';
import { cn } from '@/lib/utils';
import { drawnWeight, familyOptions, weightOptions } from '@/components/brand/fonts';
import { Field, IconButton, Seg, inputClass } from '@/components/builder/ui';
import { AlignField } from '@/components/ui/align-field';
import { ColorField, SameAsLight, toHex } from '@/components/ui/color-field';
import { CornersField } from '@/components/ui/corners-field';
import { Tooltip } from '@/components/ui/icon-button';
import { Dropdown } from '@/components/ui/dropdown';
import { NumberField } from '@/components/ui/number-field';
import { Section, SectionToggle } from '@/components/ui/section';
import { PaddingField } from '@/components/ui/padding-field';
import { px } from '@/components/phone-frame';
import { DesignSettings } from '@/components/welcome-design-settings';
import { ImageSettings, type BackToLight } from '@/components/welcome-image-settings';
import { ListSettings, newPoint } from '@/components/welcome-list-settings';
import { blockFromMode } from '@/lib/welcome-modes';
import { WelcomeTextEditor } from '@/components/welcome-text-editor';
import { BlockView, WelcomePhone, welcomeBehind, welcomeLook, type WelcomeLook, type WelcomeScreen } from '@/components/welcome-phone';

/** What can be added. A title, a text and a note are the same kind of block, started differently. */
type Start = 'title' | 'text' | 'list' | 'image';
const text = (gap: number, p: WelcomeParagraph) => (): WelcomeBlock => ({ id: crypto.randomUUID(), type: 'text', gap, doc: [p] });
const PALETTE: { start: Start; label: string; path: string; make: () => WelcomeBlock }[] = [
  { start: 'title', label: 'Título', path: 'M6 4v16M18 4v16M6 12h12', make: text(8, { kind: 'h1', runs: [] }) },
  { start: 'text', label: 'Texto', path: 'M4 7V4h16v3M9 20h6M12 4v16', make: text(8, { kind: 'p', runs: [] }) },
  { start: 'list', label: 'Lista', path: 'm3 7 2 2 4-4M3 17l2 2 4-4M13 6h8M13 12h8M13 18h8', make: () => ({ ...WELCOME_LIST, id: crypto.randomUUID(), items: [newPoint()] }) },
  { start: 'image', label: 'Imagen', path: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM21 15l-5-5L5 21M10 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z', make: () => ({ ...WELCOME_IMAGE, id: crypto.randomUUID() }) },
];
const ACTION_LABEL = { register: 'Botón de registro', login: 'Botón de inicio de sesión' } as const;
/** A text is named by what it starts with. */
export const blockName = (b: WelcomeBlock) => {
  if (b.type === 'button') return ACTION_LABEL[b.action];
  if (b.type === 'list') return 'Lista';
  if (b.type === 'image') return 'Imagen';
  return (b.doc[0]?.kind ?? 'p').startsWith('h') ? 'Título' : 'Texto';
};
/** What can be read of it. */
const blockText = (b: WelcomeBlock) => (b.type === 'image' ? '' : b.type === 'button' ? b.label : b.type === 'list' ? b.items.map((x) => x.text).join('\n') : welcomeText(b.doc)).trim();
/** What is still missing to save it. */
export const blockMissing = (b: WelcomeBlock) => {
  if (b.type === 'image') return b.assetId ? null : 'elige la imagen o quita el bloque';
  if (blockText(b)) return null;
  return b.type === 'button' ? 'escribe su texto' : 'escribe el texto o quita el bloque';
};

const TRASH = 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6';
const TABS = [
  { value: 'blocks', label: 'Bloques', path: 'M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM15 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1zM15 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1z' },
  { value: 'design', label: 'Diseño', path: 'M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4 4h-2.2a1.8 1.8 0 0 0-1.4 2.9l.3.4a1.7 1.7 0 0 1-1.3 2.7zM13.5 6.5h.01M17.5 10.5h.01M6.5 12.5h.01M8.5 7.5h.01' },
] as const;
const newBlock = (start: Start) => PALETTE.find((p) => p.start === start)!.make();

const Icon = ({ path, className }: { path: string; className?: string }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn('shrink-0', className)}>
    <path d={path} />
  </svg>
);
const Grip = () => (
  <svg width="8" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true" className="shrink-0 text-faint-2">
    {[3, 7, 11].flatMap((y) => [3, 7].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.2" />))}
  </svg>
);

const PALETTE_ID = 'new:';
const isNew = (id: unknown) => String(id).startsWith(PALETTE_ID);

/** A kind of block to add: dragged onto the phone, or clicked. */
function PaletteCard({ start, label, path, disabled, onAdd }: { start: Start; label: string; path: string; disabled: boolean; onAdd: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: PALETTE_ID + start, disabled });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      // With the keyboard it is a button: Enter adds it, and it is moved from there.
      onPointerDown={listeners?.onPointerDown as PointerEventHandler | undefined}
      onClick={onAdd}
      disabled={disabled}
      className={cn('flex h-12 cursor-grab touch-none items-center gap-2.5 rounded-[12px] border border-line bg-surface px-3 text-[13px] font-semibold text-ink shadow-[0_1px_2px_rgba(26,26,26,0.05)] hover:border-ink-3 disabled:cursor-default disabled:opacity-45', isDragging && 'opacity-40')}
    >
      <Icon path={path} className="text-ink-3" />
      <span className="flex-1 text-left">{label}</span>
      <Grip />
    </button>
  );
}

const DropLine = () => <div aria-hidden className="pointer-events-none absolute inset-x-0 z-20 h-[3px] rounded-full bg-accent" />;

/** How far a block's frame stands out, the same on its four sides. */
const FRAME = 6;
/** A link is taller than its text, to be easy to tap: that room, above and under it, is as good as empty, unless it was asked for. */
const slack = (b: WelcomeBlock | undefined) => (b?.type === 'button' && b.look === 'link' && !b.inside ? Math.max(0, (px(44) - px((b.size ?? 15) * 1.4)) / 2) : 0);
/** Where two blocks are close, each frame keeps to its half of the room, so they never cross. */
const frameRoom = (gap: number | null) => (gap === null ? FRAME : Math.max(0, Math.min(FRAME, (gap - 1) / 2)));

function CanvasBlock({ b, filled, room, above, below, look, selected, line, onSelect }: { b: WelcomeBlock; /** As the app shows it; null when it doesn't. */ filled: WelcomeBlock | null; room: WelcomePadding; /** The empty room between it and its neighbours; null at an end. */ above: number | null; below: number | null; look: WelcomeLook; selected: boolean; /** Where a new block would land: above or below this one. */ line: 'before' | 'after' | null; onSelect: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: b.id });
  const out = Math.min(frameRoom(above), frameRoom(below));
  return (
    <div ref={setNodeRef} style={{ margin: [room.top, room.right, room.bottom, room.left].map((n) => `${px(n)}px`).join(' '), transform: CSS.Translate.toString(transform), transition }} className={cn('group/block relative shrink-0', isDragging && 'z-30 opacity-80')}>
      {line && (
        <div className={cn('absolute inset-x-0', line === 'before' ? '-top-2' : '-bottom-1')}>
          <DropLine />
        </div>
      )}
      <div
        {...attributes}
        {...listeners}
        role="button"
        aria-label={`Editar ${blockName(b)}`}
        aria-pressed={selected}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !isDragging) {
            e.preventDefault();
            onSelect();
          } else listeners?.onKeyDown?.(e);
        }}
        className={cn('group/frame relative cursor-pointer touch-none select-none outline-none', isDragging && 'cursor-grabbing')}
      >
        {filled ? <BlockView b={filled} look={look} /> : <div className="opacity-35"><BlockView b={b} look={look} /></div>}
        <span aria-hidden className={cn('pointer-events-none absolute rounded-[10px] border-2 group-focus-visible/frame:border-accent', selected ? 'border-accent' : 'border-transparent group-hover/frame:border-accent/50')} style={{ insetInline: -out, insetBlock: slack(b) - out }} />
      </div>
    </div>
  );
}

const sameSides = (a: WelcomePadding, b: WelcomePadding) => a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;

const Grid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-x-2.5 gap-y-3">{children}</div>;

/** A block that only speaks of a free trial there isn't. */
const HiddenNote = () => <p className="text-[12.5px] leading-relaxed text-ink-3">Ahora no se muestra en la app: no hay prueba gratis.</p>;

/** What is edited of the text selected on the phone. */
function TextSettings({ b, padding, look, note, trialDays, onChange }: { trialDays: number | null; b: WelcomeTextBlock; /** The field of the room around it. */ padding: ReactNode; look: WelcomeScreen; note: ReactNode; onChange: (b: WelcomeTextBlock) => void }) {
  const { length } = welcomeText(b.doc);
  return (
    <>
      <Section>
        <WelcomeTextEditor key={look.mode} doc={b.doc} mode={look.mode} trialDays={trialDays} onChange={(doc) => onChange({ ...b, doc })} brand={look.brand} fonts={look.fonts} background={welcomeBehind(look)} ink={look.palette.ink} />
        {length > WELCOME_TEXT_MAX && (
          <p className="text-[12.5px] text-accent-dark">
            Caben {WELCOME_TEXT_MAX} letras en un bloque; van {length}.
          </p>
        )}
        {note}
      </Section>
      <Section title="Espacio">
        <Grid>
          <NumberField label="Entre párrafos" value={b.gap} min={0} max={60} unit="px" onChange={(v) => v !== null && onChange({ ...b, gap: v })} />
        </Grid>
        {padding}
      </Section>
    </>
  );
}

/** What is edited of one of the two buttons. */
function ButtonSettings({ b, padding, look, back, onChange }: { b: WelcomeButtonBlock; back: BackToLight; padding: ReactNode; look: WelcomeLook; onChange: (b: WelcomeButtonBlock) => void }) {
  const set = (patch: Partial<WelcomeButtonBlock>) => onChange({ ...b, ...patch });
  // What the brand gives where nothing is set.
  const brand = welcomeButton(look.brand, look.palette, { ...b, ...WELCOME_BUTTON_OWN }, look.over);
  const now = welcomeButton(look.brand, look.palette, b, look.over);
  const own = (Object.keys(WELCOME_BUTTON_OWN) as (keyof typeof WELCOME_BUTTON_OWN)[]).some((k) => (b[k] ?? null) !== null);
  const link = b.look === 'link';
  const bordered = now.borderWidth > 0;
  const size = (label: string, key: 'size' | 'borderWidth') => <NumberField label={label} value={b[key]} auto={brand[key]} min={BUTTON_LIMITS[key][0]} max={BUTTON_LIMITS[key][1]} unit="px" onChange={(v) => set({ [key]: v })} />;
  return (
    <>
      <Section>
        <Field label="Texto del botón" htmlFor="wb-label">
          <input id="wb-label" value={b.label} maxLength={60} onChange={(e) => set({ label: e.target.value })} className={inputClass} />
        </Field>
      </Section>
      <Section
        title="Estilo"
        aside={
          own && (
            <Tooltip label="Volver al estilo de Marca">
              <button type="button" onClick={() => set(WELCOME_BUTTON_OWN)} className="text-[12px] font-semibold text-accent-dark hover:underline">
                Restablecer
              </button>
            </Tooltip>
          )
        }
      >
        <Seg wide label="Estilo" value={b.look} onChange={(v) => set({ look: v, bg: null, color: null, border: null, ...((link || v === 'link') && v !== b.look && { inside: undefined }) })} options={[{ value: 'primary', label: 'Principal' }, { value: 'secondary', label: 'Secundario' }, { value: 'link', label: 'Enlace' }]} />
        <Grid>
          {!link && <ColorField showAuto label="Color del botón" value={b.bg} auto={brand.bg} autoLabel="El de la marca" onBack={back('bg')} onChange={(bg) => set({ bg })} />}
          <ColorField showAuto label="Color del texto" value={b.color} auto={welcomeButton(look.brand, look.palette, { ...b, color: null }, look.over).color} onBack={back('color')} onChange={(color) => set({ color })} />
        </Grid>
        <Field label="Tipografía">
          <Dropdown className="h-[38px] rounded-[10px]" aria-label="Tipografía" value={now.family} onChange={(family) => set({ family: family === brand.family ? null : family, weight: null })} options={familyOptions(look.fonts, look.brand)} search="Buscar tipografía…" />
        </Field>
        <Grid>
          <Field label="Grosor de letra">
            <Dropdown className="h-[38px] rounded-[10px]" aria-label="Grosor de letra" value={drawnWeight(now.family, now.weight, look.fonts)} onChange={(v) => set({ weight: Number(v) })} options={weightOptions(now.family, look.fonts)} />
          </Field>
          {size('Tamaño de letra', 'size')}
        </Grid>
        {!link && <CornersField value={b.radius} auto={brand.radius} max={BUTTON_LIMITS.radius[1]} onChange={(radius) => set({ radius })} />}
        <PaddingField
          value={now.inside}
          limits={WELCOME_BUTTON_PADDING}
          onChange={(inside) => {
            // Back to what the brand gives, it goes on following it.
            const auto = welcomeButton(look.brand, look.palette, { ...b, inside: undefined }, look.over).inside;
            set({ inside: sameSides(inside, auto) ? undefined : inside });
          }}
        />
        {!link && (
          <Field label="Ancho">
            <Seg wide label="Ancho" value={b.full ? 'full' : 'text'} onChange={(v) => set({ full: v === 'full' })} options={[{ value: 'full', label: 'Completo' }, { value: 'text', label: 'Según el texto' }]} />
          </Field>
        )}
        {(link || !b.full) && <AlignField value={b.align} onChange={(align) => set({ align })} />}
      </Section>
      {!link && (
        <Section
          title="Borde"
          aside={
            <span className="flex items-center gap-1">
              {bordered && back('border') && <SameAsLight onClick={back('border')!} />}
              {/* The brand's own border is taken off with a 0; one of its own, by leaving it to the brand, which has none. */}
              <SectionToggle on={bordered} label={bordered ? 'Quitar el borde' : 'Agregar un borde'} onClick={() => set(bordered ? { border: null, borderWidth: brand.borderWidth ? 0 : null } : brand.borderWidth ? { borderWidth: null } : { border: toHex(look.palette.ink), borderWidth: 1 })} />
            </span>
          }
        >
          {bordered && (
            <Grid>
              <ColorField showAuto label="Color" value={b.border} auto={now.border} autoLabel="El de la marca" onChange={(border) => set({ border })} />
              {size('Grosor', 'borderWidth')}
            </Grid>
          )}
        </Section>
      )}
      <Section title="Espacio">{padding}</Section>
    </>
  );
}

/** The phone as the place a new block is dropped on (a hook of its own: it only works inside the DndContext). */
function DropPhone({ look, children }: { look: WelcomeScreen; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: 'phone' });
  return (
    <WelcomePhone look={look} phoneRef={setNodeRef}>
      {children}
    </WelcomePhone>
  );
}

export function WelcomeBuilder({ w, brand, fonts, onChange, trialDays }: { w: Welcome; brand: Brand; fonts: BrandFont[]; onChange: (update: (w: Welcome) => Welcome) => void; trialDays: number | null }) {
  const [tab, setTab] = useState<'blocks' | 'design'>('blocks');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** A block is edited in Bloques, whatever tab was open. */
  const select = (id: string) => {
    setSelectedId(id);
    setTab('blocks');
  };
  /** A tab shows its own content: the block being edited is left. */
  const openTab = (t: typeof tab) => {
    setSelectedId(null);
    setTab(t);
  };
  // Undone or discarded away, it is no longer selected.
  const selected = w.blocks.find((b) => b.id === selectedId) ?? null;
  // What is changed while looking at the dark one is only its own (its colors and pictures; the rest is both's).
  const [mode, setMode] = useState<Mode>('light');
  const look = welcomeLook(w, brand, fonts, mode);
  const note = selected && blockText(selected) && !welcomeFilled(selected, trialDays) && <HiddenNote />;
  const rooms = w.blocks.map((b, i) => welcomePadding(w.blocks[i - 1], b));
  /** Between a block and the one before it. */
  const between = (i: number) => px(rooms[i - 1]!.bottom + rooms[i]!.top);
  const full = w.blocks.length >= WELCOME_BLOCKS_MAX;

  const set = (patch: Partial<Welcome>) => onChange((now) => ({ ...now, ...patch }));
  const setBackground = (patch: Partial<WelcomeBackground>) => onChange((now) => ({ ...now, background: putInMode(now.background, mode, Object.keys(now.background), patch) }));
  // Edited as the mode looked at shows it.
  const shown = selected && look.scene.blocks.find((b) => b.id === selected.id)!;
  const setBlock = (b: WelcomeBlock) => setBlocks((bs) => bs.map((x) => (x.id === b.id ? blockFromMode(x, b, mode) : x)));
  const back: BackToLight = (...keys) => {
    if (mode === 'light' || !selected || !shown || selected.type === 'text' || !keys.some((k) => k in (selected.dark ?? {}))) return undefined;
    const light = selected as unknown as Record<string, unknown>;
    return () => setBlock({ ...shown, ...Object.fromEntries(keys.map((k) => [k, light[k]])) } as WelcomeBlock);
  };
  const padding = selected && (
    <PaddingField
      label={selected.type === 'button' ? 'Padding del bloque' : undefined}
      value={rooms[w.blocks.indexOf(selected)]!}
      limits={WELCOME_PADDING}
      onChange={(own) => {
        // Left as it was to begin with, it goes on suiting what is before it.
        const auto = welcomePadding(w.blocks[w.blocks.indexOf(selected) - 1], { ...selected, padding: undefined });
        setBlock({ ...shown!, padding: sameSides(own, auto) ? undefined : own });
      }}
    />
  );
  const setBlocks = (f: (bs: WelcomeBlock[]) => WelcomeBlock[]) => onChange((now) => ({ ...now, blocks: f(now.blocks) }));
  const insert = (b: WelcomeBlock, at: number) => {
    setBlocks((bs) => [...bs.slice(0, at), b, ...bs.slice(at)]);
    select(b.id);
  };
  // Clicked in the list: after the block selected, else above the first button.
  const add = (start: Start) => {
    const i = selected ? w.blocks.indexOf(selected) + 1 : w.blocks.findIndex((b) => b.type === 'button');
    insert(newBlock(start), i < 0 ? w.blocks.length : i);
  };

  const [dragging, setDragging] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  // A new block only lands on the phone; one of the phone's moves among the others.
  const collide: CollisionDetection = (args) => {
    if (isNew(args.active.id) && !pointerWithin(args).some((c) => c.id === 'phone')) return [];
    return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((d) => d.id !== 'phone') });
  };
  /** Where a new block would land: above or below the one it is closest to. Null off the phone. */
  const landing = ({ active, over: o }: DragMoveEvent | DragEndEvent) => {
    const i = o ? w.blocks.findIndex((b) => b.id === o.id) : -1;
    const r = active.rect.current.translated;
    return i < 0 || !r || !o ? null : r.top + r.height / 2 > o.rect.top + o.rect.height / 2 ? i + 1 : i;
  };
  const onDragMove = (e: DragMoveEvent) => {
    if (isNew(e.active.id)) setDropAt(landing(e));
  };
  const onDragEnd = (e: DragEndEvent) => {
    const { active, over: o } = e;
    if (isNew(active.id)) {
      const at = landing(e);
      if (at !== null) insert(newBlock(String(active.id).slice(PALETTE_ID.length) as Start), at);
    } else if (o && active.id !== o.id) setBlocks((bs) => arrayMove(bs, bs.findIndex((b) => b.id === active.id), bs.findIndex((b) => b.id === o.id)));
    setDragging(null);
    setDropAt(null);
  };
  const carried = PALETTE.find((p) => PALETTE_ID + p.start === dragging);

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collide}
      onDragStart={({ active }) => setDragging(String(active.id))}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setDragging(null);
        setDropAt(null);
      }}
    >
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[404px] shrink-0 flex-col border-r border-line bg-surface">
          <div role="tablist" aria-label="Panel" className="grid h-12 shrink-0 grid-cols-2 border-b border-line">
            {TABS.map((t) => (
              <button key={t.value} type="button" role="tab" aria-selected={tab === t.value} onClick={() => openTab(t.value)} className={cn('-mb-px flex h-12 items-center justify-center gap-2 border-b-2 text-[13.5px] font-semibold outline-none transition-colors focus-visible:bg-surface-2', tab === t.value ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:bg-surface-2 hover:text-ink')}>
                <Icon path={t.path} className={tab === t.value ? 'text-accent' : undefined} />
                {t.label}
              </button>
            ))}
          </div>
          {/* A block is edited under its tab; each thing opened starts from its top. */}
          <div key={selected?.id ?? tab} role="tabpanel" aria-label={tab === 'blocks' ? 'Bloques' : 'Diseño'} className="flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable]">
            {selected ? (
              <>
                {/* Its name is part of what is under it, not a second bar. */}
                <div className="flex shrink-0 items-center gap-1 pb-0.5 pl-3 pr-4 pt-3.5">
                  <IconButton size="sm" label="Volver a los bloques" onClick={() => setSelectedId(null)} path="m15 18-6-6 6-6" />
                  <h2 className="min-w-0 flex-1 truncate text-[15px] font-bold text-ink">{blockName(selected)}</h2>
                  {selected.type === 'button' ? (
                    <Tooltip label="Este botón va siempre" description="Lo puedes mover en el teléfono, pero no quitar.">
                      <IconButton size="sm" label="Quitar: este botón va siempre" disabled onClick={() => undefined} path={TRASH} />
                    </Tooltip>
                  ) : (
                    <>
                      <IconButton size="sm" label="Duplicar" disabled={full} onClick={() => insert({ ...selected, id: crypto.randomUUID() }, w.blocks.indexOf(selected) + 1)} path="M8 8h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1zM16 8V5a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h4" />
                      <IconButton size="sm" label="Quitar" onClick={() => setBlocks((bs) => bs.filter((x) => x.id !== selected.id))} path={TRASH} />
                    </>
                  )}
                </div>
                {shown?.type === 'list' ? (
                  <ListSettings b={shown} padding={padding} look={look} back={back} trialDays={trialDays} note={note} onChange={setBlock} />
                ) : shown?.type === 'image' ? (
                  <ImageSettings b={shown} padding={padding} back={back} onChange={setBlock} />
                ) : shown?.type === 'button' ? (
                  <ButtonSettings b={shown} padding={padding} look={look} back={back} onChange={setBlock} />
                ) : selected.type === 'text' ? (
                  <TextSettings b={selected} padding={padding} look={look} trialDays={trialDays} note={note} onChange={setBlock} />
                ) : null}
              </>
            ) : tab === 'blocks' ? (
              <div className="flex flex-col gap-3 p-5">
                <p className="text-[12.5px] leading-relaxed text-ink-3">{full ? `Caben ${WELCOME_BLOCKS_MAX} bloques. Quita uno para agregar otro.` : 'Arrastra un bloque al teléfono o haz clic para agregarlo. Para editar uno, haz clic en él en el teléfono.'}</p>
                <div className="grid grid-cols-2 gap-2">
                  {PALETTE.map((p) => (
                    <PaletteCard key={p.start} start={p.start} label={p.label} path={p.path} disabled={full} onAdd={() => add(p.start)} />
                  ))}
                </div>
              </div>
            ) : (
              <DesignSettings w={w} look={look} set={set} setBackground={setBackground} />
            )}
          </div>
        </aside>

        <div className="relative min-w-0 flex-1 overflow-auto bg-paper" onClick={() => setSelectedId(null)}>
          <div className="flex min-h-full flex-col items-center px-6 pb-8 pt-6">
            <div className="mb-4" onClick={(e) => e.stopPropagation()}>
              <Seg label="Modo del teléfono" size="sm" value={mode} onChange={setMode} options={[{ value: 'light', label: 'Claro' }, { value: 'dark', label: 'Oscuro' }]} />
            </div>
            <DropPhone look={look}>
              <SortableContext items={w.blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                {look.scene.blocks.map((b, i) => (
                  <CanvasBlock
                    key={b.id}
                    b={b}
                    filled={blockText(b) ? welcomeFilled(b, trialDays) : b}
                    room={rooms[i]!}
                    above={i ? slack(w.blocks[i - 1]) + between(i) + slack(b) : null}
                    below={i < w.blocks.length - 1 ? slack(b) + between(i + 1) + slack(w.blocks[i + 1]) : null}
                    look={look}
                    selected={b.id === selectedId}
                    line={dropAt === i ? 'before' : dropAt === w.blocks.length && i === w.blocks.length - 1 ? 'after' : null}
                    onSelect={() => select(b.id)}
                  />
                ))}
              </SortableContext>
            </DropPhone>
          </div>
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {carried && (
          <div className="flex h-12 w-[160px] items-center gap-2.5 rounded-[12px] border border-accent bg-surface px-3 text-[13px] font-semibold text-ink shadow-lg">
            <Icon path={carried.path} className="text-accent" />
            {carried.label}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
