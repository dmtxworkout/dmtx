'use client';

// The welcome screen's builder, laid out like YouSendIt's form builder: the
// blocks to add and the screen's own settings on the left, the phone on the
// right. A click on a block edits it on the left; it is dragged on the phone to
// move it, and a new one is dragged in from the list (or clicked). The two
// buttons are always there: edited and moved, never removed or added.
import { useState, type PointerEventHandler, type ReactNode } from 'react';
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCenter, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragMoveEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { BUTTON_LIMITS, WELCOME_BLOCKS_MAX, WELCOME_BUTTON_OWN, WELCOME_PCT, WELCOME_TEXT_MAX, welcomeButton, welcomeGap, welcomeText, welcomeTone, type Brand, type BrandFont, type Mode, type Welcome, type WelcomeBackground, type WelcomeBlock, type WelcomeButtonBlock, type WelcomeNode, type WelcomeTextBlock } from '@dmtx/schemas';
import { cn } from '@/lib/utils';
import { drawnWeight, familyOptions, weightOptions } from '@/components/brand/fonts';
import { Field, IconButton, Panel, Row, Seg, inputClass } from '@/components/builder/ui';
import { MediaField } from '@/components/media-field';
import { ColorField } from '@/components/ui/color-field';
import { Dropdown } from '@/components/ui/dropdown';
import { NumberField, SliderField } from '@/components/ui/number-field';
import { Switch } from '@/components/ui/switch';
import { WelcomeTextEditor } from '@/components/welcome-text-editor';
import { BlockView, WelcomePhone, px, welcomeBehind, welcomeLook, type WelcomeLook } from '@/components/welcome-phone';

/** What a text can start as; once on the screen they are all the same kind of block. */
type Start = 'title' | 'text' | 'list' | 'note';
const PALETTE: { start: Start; label: string; path: string; gap: number; doc: WelcomeNode[] }[] = [
  { start: 'title', label: 'Título', path: 'M6 4v16M18 4v16M6 12h12', gap: 8, doc: [{ kind: 'h1', runs: [] }] },
  { start: 'text', label: 'Texto', path: 'M4 7V4h16v3M9 20h6M12 4v16', gap: 8, doc: [{ kind: 'p', runs: [] }] },
  { start: 'list', label: 'Lista', path: 'm3 7 2 2 4-4M3 17l2 2 4-4M13 6h8M13 12h8M13 18h8', gap: 12, doc: [{ kind: 'list', marker: 'check', items: [{ kind: 'p', runs: [] }] }] },
  { start: 'note', label: 'Nota', path: 'M4 12h16M4 17h10', gap: 8, doc: [{ kind: 'p', align: 'center', size: 12, runs: [] }] },
];
const ACTION_LABEL = { register: 'Botón de registro', login: 'Botón de inicio de sesión' } as const;
/** A text is named by what it starts with. */
export const blockName = (b: WelcomeBlock) => {
  if (b.type === 'button') return ACTION_LABEL[b.action];
  const first = b.doc[0]?.kind ?? 'p';
  return first === 'list' ? 'Lista' : first === 'p' ? 'Texto' : 'Título';
};

const newText = (start: Start): WelcomeTextBlock => {
  const { gap, doc } = PALETTE.find((p) => p.start === start)!;
  return { id: crypto.randomUUID(), type: 'text', space: null, gap, doc };
};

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

function CanvasBlock({ b, gap, look, selected, line, onSelect }: { b: WelcomeBlock; gap: number; look: WelcomeLook; selected: boolean; /** Where a new block would land: above or below this one. */ line: 'before' | 'after' | null; onSelect: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: b.id });
  return (
    <div ref={setNodeRef} style={{ marginTop: gap, transform: CSS.Translate.toString(transform), transition }} className={cn('group/block relative shrink-0', isDragging && 'z-30 opacity-80')}>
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
        className={cn('relative cursor-pointer touch-none select-none rounded-[6px] outline outline-2 outline-offset-[5px] focus-visible:outline-accent', selected ? 'outline-accent' : 'outline-transparent hover:outline-accent/50', isDragging && 'cursor-grabbing')}
      >
        <BlockView b={b} look={look} />
      </div>
    </div>
  );
}

const ALIGN = [
  { value: 'left' as const, label: 'Izquierda' },
  { value: 'center' as const, label: 'Centro' },
  { value: 'right' as const, label: 'Derecha' },
];
const Grid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-x-2.5 gap-y-3">{children}</div>;

/** What is edited of the text selected on the phone. */
function TextSettings({ b, gap, w, look, trialDays, onChange }: { b: WelcomeTextBlock; /** The room above it, set or not. */ gap: number; w: Welcome; look: WelcomeLook; trialDays: number | null; onChange: (b: WelcomeTextBlock) => void }) {
  const text = welcomeText(b.doc);
  return (
    <>
      <div className="flex flex-col gap-2">
        <WelcomeTextEditor doc={b.doc} onChange={(doc) => onChange({ ...b, doc })} brand={look.brand} fonts={look.fonts} background={welcomeBehind(w, look)} ink={look.palette.ink} />
        {text.length > WELCOME_TEXT_MAX && (
          <p className="text-[12.5px] text-accent-dark">
            Caben {WELCOME_TEXT_MAX} letras en un bloque; van {text.length}.
          </p>
        )}
        {trialDays !== null && /\d+\s*d[ií]as?/i.test(text) && <p className="text-[12.5px] leading-relaxed text-ink-3">Es solo texto. La prueba gratis se cambia en Plan y precio; ahora es de {trialDays === 1 ? '1 día' : `${trialDays} días`}.</p>}
      </div>
      <Panel title="Espacio">
        <Grid>
          <NumberField label="Arriba del bloque" value={b.space} auto={gap} min={0} max={200} unit="px" onChange={(space) => onChange({ ...b, space })} />
          <NumberField label="Entre párrafos" value={b.gap} min={0} max={60} unit="px" onChange={(v) => v !== null && onChange({ ...b, gap: v })} />
        </Grid>
      </Panel>
    </>
  );
}

/** What is edited of one of the two buttons. */
function ButtonSettings({ b, gap, look, onChange }: { b: WelcomeButtonBlock; gap: number; look: WelcomeLook; onChange: (b: WelcomeButtonBlock) => void }) {
  const set = (patch: Partial<WelcomeButtonBlock>) => onChange({ ...b, ...patch });
  // What the brand gives where nothing is set.
  const brand = welcomeButton(look.brand, look.palette, { ...b, ...WELCOME_BUTTON_OWN }, look.over);
  const now = welcomeButton(look.brand, look.palette, b, look.over);
  const own = (Object.keys(WELCOME_BUTTON_OWN) as (keyof typeof WELCOME_BUTTON_OWN)[]).some((k) => b[k] !== null);
  const link = b.look === 'link';
  const size = (label: string, key: 'radius' | 'height' | 'size' | 'borderWidth') => <NumberField label={label} value={b[key]} auto={brand[key]} min={BUTTON_LIMITS[key][0]} max={BUTTON_LIMITS[key][1]} unit="px" onChange={(v) => set({ [key]: v })} />;
  return (
    <>
      <Panel>
        <Field label="Texto" htmlFor="wb-label">
          <input id="wb-label" value={b.label} maxLength={60} onChange={(e) => set({ label: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Se ve como">
          <div>
            <Seg label="Se ve como" size="sm" value={b.look} onChange={(v) => set({ look: v, bg: null, color: null, border: null })} options={[{ value: 'primary', label: 'Principal' }, { value: 'secondary', label: 'Secundario' }, { value: 'link', label: 'Enlace' }]} />
          </div>
        </Field>
        <p className="text-[12.5px] leading-relaxed text-ink-3">{b.action === 'register' ? 'Lleva a crear una cuenta.' : 'Lleva a iniciar sesión.'} No se puede quitar, pero sí mover.</p>
      </Panel>
      <Panel title="Estilo">
        <p className="-mt-1.5 text-[12.5px] leading-relaxed text-ink-3">
          {own ? (
            <>
              Este botón tiene su propio estilo.{' '}
              <button type="button" onClick={() => set(WELCOME_BUTTON_OWN)} className="font-semibold text-accent-dark hover:underline">
                Usar el de la marca
              </button>
            </>
          ) : (
            'Usa el de la marca. Aquí cambias solo este.'
          )}
        </p>
        <Grid>
          {!link && <ColorField label="Fondo" value={b.bg} auto={brand.bg} autoLabel="De la marca" onChange={(bg) => set({ bg })} />}
          <ColorField label="Texto" value={b.color} auto={welcomeButton(look.brand, look.palette, { ...b, color: null }, look.over).color} onChange={(color) => set({ color })} />
          {!link && (
            <>
              <ColorField label="Borde" value={b.border} auto={brand.border} autoLabel="De la marca" onChange={(border) => set({ border, ...(border && !now.borderWidth && { borderWidth: 1 }) })} />
              {size('Grosor del borde', 'borderWidth')}
              {size('Esquinas', 'radius')}
            </>
          )}
          {size('Alto', 'height')}
          {size('Tamaño de letra', 'size')}
        </Grid>
        <Field label="Tipografía">
          <Dropdown aria-label="Tipografía" value={now.family} onChange={(family) => set({ family: family === brand.family ? null : family, weight: null })} options={familyOptions(look.fonts)} />
        </Field>
        <Field label="Grosor de letra">
          <Dropdown aria-label="Grosor de letra" value={drawnWeight(now.family, now.weight, look.fonts)} onChange={(v) => set({ weight: Number(v) })} options={weightOptions(now.family, look.fonts)} />
        </Field>
      </Panel>
      <Panel title="Lugar">
        {!link && (
          <Row label="A todo el ancho">
            <Switch label="A todo el ancho" checked={b.full} onChange={(full) => set({ full })} />
          </Row>
        )}
        {(link || !b.full) && (
          <Field label="Alineación">
            <div>
              <Seg label="Alineación" size="sm" value={b.align} onChange={(align) => set({ align })} options={ALIGN} />
            </div>
          </Field>
        )}
        <Grid>
          <NumberField label="Arriba del botón" value={b.space} auto={gap} min={0} max={200} unit="px" onChange={(space) => set({ space })} />
          {!link && !b.full && <NumberField label="A los lados del texto" value={b.padX} min={0} max={80} unit="px" onChange={(v) => v !== null && set({ padX: v })} />}
        </Grid>
      </Panel>
    </>
  );
}

const PLACES = [0, 50, 100].flatMap((y) => [0, 50, 100].map((x) => ({ x, y, label: [{ 0: 'arriba', 50: 'centro', 100: 'abajo' }[y], { 0: 'izquierda', 50: 'centro', 100: 'derecha' }[x]].filter((v, i, a) => a.indexOf(v) === i).join(', ') })));

/** What is behind the blocks: a color, a picture, and how it sits. */
function BackgroundSettings({ w, look, set, setBackground }: { w: Welcome; look: WelcomeLook; set: (patch: Partial<Welcome>) => void; setBackground: (patch: Partial<WelcomeBackground>) => void }) {
  const b = w.background;
  const layer = (patch: Partial<WelcomeBackground['layer']>) => setBackground({ layer: { ...b.layer, ...patch } });
  return (
    <Panel title="Fondo">
      <ColorField label="Color" value={b.color} auto={w.imageAssetId ? '#000000' : look.palette.surface} autoLabel={w.imageAssetId ? 'Negro' : 'Claro u oscuro, según el teléfono'} onChange={(color) => setBackground({ color })} />
      <MediaField kind="image" variant="bar" label="Imagen" value={w.imageAssetId} onChange={(imageAssetId) => set({ imageAssetId })} help="Opcional. Una imagen o un fotograma de un video." />
      {w.imageAssetId && (
        <>
          <Field label="Tamaño">
            <div>
              <Seg label="Tamaño" size="sm" value={b.size} onChange={(size) => setBackground({ size })} options={[{ value: 'cover', label: 'Llenar' }, { value: 'contain', label: 'Completa' }, { value: 'custom', label: 'A medida' }]} />
            </div>
          </Field>
          {b.size === 'custom' && <SliderField label="Ancho de la imagen" value={b.pct} min={WELCOME_PCT[0]} max={WELCOME_PCT[1]} onChange={(pct) => setBackground({ pct })} />}
          <Field label="Posición">
            <div className="flex items-center gap-4">
              <div role="radiogroup" aria-label="Posición" className="grid w-[92px] shrink-0 grid-cols-3 gap-1 rounded-[10px] bg-line-3 p-1">
                {PLACES.map((p) => {
                  const on = p.x === b.x && p.y === b.y;
                  return (
                    <button key={p.label} type="button" role="radio" aria-checked={on} title={p.label} aria-label={p.label} onClick={() => setBackground({ x: p.x, y: p.y })} className={cn('flex h-6 items-center justify-center rounded-md', on ? 'bg-surface shadow-[0_1px_2px_rgba(26,26,26,0.12)]' : 'hover:bg-surface/60')}>
                      <span className={cn('h-1.5 w-1.5 rounded-full', on ? 'bg-accent' : 'bg-faint')} />
                    </button>
                  );
                })}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <SliderField label="Horizontal" value={b.x} min={0} max={100} onChange={(x) => setBackground({ x })} />
                <SliderField label="Vertical" value={b.y} min={0} max={100} onChange={(y) => setBackground({ y })} />
              </div>
            </div>
          </Field>
          <Field label="Capa sobre la imagen">
            <div>
              <Seg label="Capa sobre la imagen" size="sm" value={b.layer.kind} onChange={(kind) => layer({ kind, opacity: kind === 'flat' && b.layer.opacity > 70 ? 45 : b.layer.opacity })} options={[{ value: 'shade', label: 'Degradado' }, { value: 'flat', label: 'Pareja' }]} />
            </div>
          </Field>
          <ColorField label="Color de la capa" value={b.layer.color} onChange={(color) => color && layer({ color })} />
          <SliderField label="Opacidad de la capa" value={b.layer.opacity} min={0} max={100} onChange={(opacity) => layer({ opacity })} />
        </>
      )}
    </Panel>
  );
}

/** The phone as the place a new block is dropped on (a hook of its own: it only works inside the DndContext). */
function DropPhone({ w, look, children }: { w: Welcome; look: ReturnType<typeof welcomeLook>; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: 'phone' });
  return (
    <WelcomePhone w={w} look={look} phoneRef={setNodeRef}>
      {children}
    </WelcomePhone>
  );
}

export function WelcomeBuilder({ w, brand, fonts, onChange, trialDays }: { w: Welcome; brand: Brand; fonts: BrandFont[]; onChange: (update: (w: Welcome) => Welcome) => void; trialDays: number | null }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Undone or discarded away, it is no longer selected.
  const selected = w.blocks.find((b) => b.id === selectedId) ?? null;
  // Without a picture or a color, the screen follows the phone's mode: either can be looked at.
  const [mode, setMode] = useState<Mode>('light');
  const look = welcomeLook(w, brand, fonts, mode);
  const follows = welcomeTone(w, !!w.imageAssetId) === null;
  const autoGap = selected ? welcomeGap(w.blocks[w.blocks.indexOf(selected) - 1], { ...selected, space: null }) : 0;
  const full = w.blocks.length >= WELCOME_BLOCKS_MAX;

  const set = (patch: Partial<Welcome>) => onChange((now) => ({ ...now, ...patch }));
  const setBackground = (patch: Partial<WelcomeBackground>) => onChange((now) => ({ ...now, background: { ...now.background, ...patch } }));
  const setBlock = (b: WelcomeBlock) => setBlocks((bs) => bs.map((x) => (x.id === b.id ? b : x)));
  const setBlocks = (f: (bs: WelcomeBlock[]) => WelcomeBlock[]) => onChange((now) => ({ ...now, blocks: f(now.blocks) }));
  const insert = (b: WelcomeBlock, at: number) => {
    setBlocks((bs) => [...bs.slice(0, at), b, ...bs.slice(at)]);
    setSelectedId(b.id);
  };
  // Clicked in the list: after the block selected, else above the first button.
  const add = (start: Start) => {
    const i = selected ? w.blocks.indexOf(selected) + 1 : w.blocks.findIndex((b) => b.type === 'button');
    insert(newText(start), i < 0 ? w.blocks.length : i);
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
      if (at !== null) insert(newText(String(active.id).slice(PALETTE_ID.length) as Start), at);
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
        <aside className="flex w-[404px] shrink-0 flex-col gap-4 overflow-y-auto border-r border-line bg-surface p-5">
          {selected ? (
            <>
              <div className="flex h-9 items-center justify-between gap-2">
                <button type="button" onClick={() => setSelectedId(null)} className="-ml-1 flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 text-[14px] font-semibold text-ink hover:text-accent-dark">
                  <Icon path="m15 18-6-6 6-6" />
                  <span className="truncate">{blockName(selected)}</span>
                </button>
                {selected.type === 'text' && (
                  <span className="flex shrink-0 items-center">
                    <IconButton size="sm" label="Duplicar" disabled={full} onClick={() => insert({ ...selected, id: crypto.randomUUID() }, w.blocks.indexOf(selected) + 1)} path="M8 8h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1zM16 8V5a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h4" />
                    <IconButton size="sm" label="Quitar" onClick={() => setBlocks((bs) => bs.filter((x) => x.id !== selected.id))} path="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
                  </span>
                )}
              </div>
              {selected.type === 'text' ? (
                <TextSettings key={selected.id} b={selected} gap={autoGap} w={w} look={look} trialDays={trialDays} onChange={setBlock} />
              ) : (
                <ButtonSettings key={selected.id} b={selected} gap={autoGap} look={look} onChange={setBlock} />
              )}
            </>
          ) : (
            <>
              <section className="flex flex-col gap-3">
                <h2 className="text-[14px] font-semibold text-ink">Agregar texto</h2>
                <div className="grid grid-cols-2 gap-2">
                  {PALETTE.map((p) => (
                    <PaletteCard key={p.start} start={p.start} label={p.label} path={p.path} disabled={full} onAdd={() => add(p.start)} />
                  ))}
                </div>
                <p className="text-[12.5px] leading-relaxed text-ink-3">{full ? `Caben ${WELCOME_BLOCKS_MAX} bloques. Quita uno para agregar otro.` : 'Arrástralo al teléfono o haz clic. Para editar un bloque, haz clic en él.'}</p>
              </section>
              <BackgroundSettings w={w} look={look} set={set} setBackground={setBackground} />
              <Panel title="Diseño">
                <Field label="Contenido">
                  <div>
                    <Seg label="Contenido" size="sm" value={w.position} onChange={(position) => set({ position })} options={[{ value: 'top', label: 'Arriba' }, { value: 'center', label: 'Centro' }, { value: 'bottom', label: 'Abajo' }]} />
                  </div>
                </Field>
                <Field label="Logo">
                  <div>
                    <Seg label="Logo" size="sm" value={w.logo} onChange={(logo) => set({ logo })} options={[...ALIGN, { value: 'none', label: 'Sin logo' }]} />
                  </div>
                </Field>
                {w.logo !== 'none' && <SliderField label="Alto del logo" value={w.logoHeight} min={16} max={160} unit=" px" onChange={(logoHeight) => set({ logoHeight })} />}
              </Panel>
            </>
          )}
        </aside>

        <div className="relative min-w-0 flex-1 overflow-auto bg-paper" onClick={() => setSelectedId(null)}>
          {/* The room of the save bar is always there: the phone doesn't move when it shows. */}
          <div className="flex min-h-full flex-col items-center px-6 pb-[84px] pt-6">
            {follows && (
              <div className="mb-4" onClick={(e) => e.stopPropagation()}>
                <Seg label="Modo del teléfono" size="sm" value={mode} onChange={setMode} options={[{ value: 'light', label: 'Claro' }, { value: 'dark', label: 'Oscuro' }]} />
              </div>
            )}
            <DropPhone w={w} look={look}>
              <SortableContext items={w.blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                {w.blocks.map((b, i) => (
                  <CanvasBlock
                    key={b.id}
                    b={b}
                    gap={px(welcomeGap(w.blocks[i - 1], b))}
                    look={look}
                    selected={b.id === selectedId}
                    line={dropAt === i ? 'before' : dropAt === w.blocks.length && i === w.blocks.length - 1 ? 'after' : null}
                    onSelect={() => setSelectedId(b.id)}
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
