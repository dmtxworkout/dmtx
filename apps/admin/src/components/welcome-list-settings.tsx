'use client';

// A list of the welcome screen, edited point by point, like the social links of
// YouSendIt's email builder: a card per point (dragged to reorder) that
// opens on click to write it and choose its icon, «Agregar ítem», and under
// them how the icons and the text look.
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, pointerWithin, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { WELCOME_ICON, WELCOME_ICONS, WELCOME_ICON_SIZE, WELCOME_ITEMS_MAX, WELCOME_ITEM_MAX, WELCOME_TRIAL, WELCOME_TYPE_LIMITS, welcomeList, type WelcomeIcon, type WelcomeListBlock } from '@dmtx/schemas';
import { cn } from '@/lib/utils';
import { drawnWeight, familyOptions, weightOptions } from '@/components/brand/fonts';
import { Field } from '@/components/builder/ui';
import { AlignField } from '@/components/ui/align-field';
import { ColorField, SameAsLight } from '@/components/ui/color-field';
import { CornersField } from '@/components/ui/corners-field';
import { Dropdown } from '@/components/ui/dropdown';
import { NumberField } from '@/components/ui/number-field';
import { Popover } from '@/components/ui/popover';
import { type BackToLight } from '@/components/welcome-image-settings';
import { Section, SectionToggle } from '@/components/ui/section';
import { MarkIcon, type WelcomeLook } from '@/components/welcome-phone';
import { VariablesMenu } from '@/components/welcome-text-editor';

const nameOf = (icon: WelcomeIcon) => (icon === 'number' ? 'Números' : WELCOME_ICONS[icon].label);
const Mark = ({ icon, size, n = 1 }: { icon: WelcomeIcon; size: number; /** Which point it is in front of. */ n?: number }) => (icon === 'number' ? <span className="text-[13px] font-bold leading-none">{n}</span> : <MarkIcon icon={WELCOME_ICONS[icon]} size={size} />);

/** Every icon in a panel under its button. `auto`: it can be left to the list's. */
function IconPicker({ value, auto, label, className, children, onChange }: { value: WelcomeIcon | null; auto?: boolean; label: string; className: (open: boolean) => string; children: ReactNode; onChange: (icon: WelcomeIcon | null) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pick = (icon: WelcomeIcon | null) => {
    onChange(icon);
    setOpen(false);
    button.current?.focus();
  };
  return (
    <>
      <button ref={button} type="button" title={label} aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)} className={cn('focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/25', className(open))}>
        {children}
      </button>
      {open && (
        <Popover anchor={button} onClose={() => setOpen(false)} width="auto">
          <div className="flex flex-col gap-1.5">
            {auto && (
              <button type="button" onClick={() => pick(null)} className={cn('h-8 rounded-lg px-2.5 text-left text-[13px] font-medium', value === null ? 'bg-accent-tint text-accent-dark' : 'text-ink-2 hover:bg-line-4')}>
                El de la lista
              </button>
            )}
            <div className="grid grid-cols-7 gap-1">
              {WELCOME_ICON.map((icon) => (
                <button key={icon} type="button" title={nameOf(icon)} aria-label={nameOf(icon)} aria-pressed={value === icon} onClick={() => pick(icon)} className={cn('flex h-9 w-9 items-center justify-center rounded-lg text-ink-2 hover:bg-line-4 hover:text-ink', value === icon && 'bg-accent-tint text-accent-dark hover:bg-accent-tint hover:text-accent-dark')}>
                  <Mark icon={icon} size={18} />
                </button>
              ))}
            </div>
          </div>
        </Popover>
      )}
    </>
  );
}

const fieldLook = (open: boolean) => cn('flex h-[38px] w-full items-center gap-2 rounded-[10px] border bg-surface px-3 text-left text-[13px] text-ink', open ? 'border-accent/40' : 'border-line-2 hover:border-faint-2');
/** The picker's button as a field: the icon and its name. */
const FieldFace = ({ icon, n, children }: { icon: WelcomeIcon; n?: number; children: ReactNode }) => (
  <>
    <span className="flex w-[18px] shrink-0 justify-center">
      <Mark icon={icon} size={17} n={n} />
    </span>
    <span className="min-w-0 flex-1 truncate">{children}</span>
    <Chevron className="text-ink-3" />
  </>
);
const Chevron = ({ className }: { className?: string }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn('shrink-0', className)}>
    <path d="m6 9 6 6 6-6" />
  </svg>
);

/** The text with its variables marked, as the text editor draws them. It takes no more room than the bare text. */
const Marked = ({ text }: { text: string }) =>
  text.split(WELCOME_TRIAL).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <span className="rounded-[4px] bg-ink/12 shadow-[0_0_0_2px] shadow-ink/12">{WELCOME_TRIAL}</span>}
      {part}
    </Fragment>
  ));

type Item = WelcomeListBlock['items'][number];

/** Writes a point: as tall as its text. Enter goes on to the next one. */
function PointText({ value, trialDays, only, onChange, onEnter, onRemove }: { value: string; trialDays: number | null; only: boolean; onChange: (text: string) => void; onEnter: () => void; onRemove: () => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = area.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const insertTrial = () => {
    const el = area.current;
    if (!el) return;
    const [from, to] = [el.selectionStart, el.selectionEnd];
    const text = value.slice(0, from) + WELCOME_TRIAL + value.slice(to);
    if (text.length > WELCOME_ITEM_MAX) return;
    onChange(text);
    const cursor = from + WELCOME_TRIAL.length;
    requestAnimationFrame(() => (el.focus(), el.setSelectionRange(cursor, cursor)));
  };
  const type = 'col-start-1 row-start-1 whitespace-pre-wrap px-3 py-2 text-[14px] leading-[21px] [overflow-wrap:anywhere]';
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex h-7 items-center justify-between">
        <span className="text-[13px] font-semibold text-ink">Texto</span>
        <VariablesMenu trialDays={trialDays} onPick={insertTrial} />
      </div>
      <div className="grid rounded-[10px] border border-line-2 bg-surface focus-within:border-accent/50">
        {/* Under the text, seen only where a variable is; it also gives the box its height. */}
        <div aria-hidden="true" className={cn(type, 'pointer-events-none min-h-[60px] select-none text-transparent')}>
          <Marked text={value} />
          {'\u200b'}
        </div>
        <textarea
          ref={area}
          rows={1}
          value={value}
          maxLength={WELCOME_ITEM_MAX}
          aria-label="Texto del ítem"
          placeholder="Escribe aquí…"
          onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, ' '))}
          onKeyDown={(e) => {
            const el = e.currentTarget;
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onEnter();
            } else if (e.key === 'Backspace' && !value && !only) {
              e.preventDefault();
              onRemove();
            } else if (e.key === 'Backspace' && el.selectionStart === el.selectionEnd && value.slice(0, el.selectionStart).endsWith(WELCOME_TRIAL)) {
              // A variable goes whole: selected first, then deleted by the browser.
              el.setSelectionRange(el.selectionStart - WELCOME_TRIAL.length, el.selectionStart);
            }
          }}
          className={cn(type, 'resize-none overflow-hidden bg-transparent text-ink placeholder:text-muted focus:outline-none')}
        />
      </div>
    </div>
  );
}

function ItemCard({ item, n, icon, open, only, trialDays, onToggle, onChange, onEnter, onRemove }: { item: Item; n: number; /** What it shows: its own or the list's. */ icon: WelcomeIcon; open: boolean; only: boolean; trialDays: number | null; onToggle: () => void; onChange: (patch: Partial<Item>) => void; onEnter: () => void; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn('rounded-[12px] border bg-surface', open ? 'border-accent/50' : 'border-line-2', isDragging && 'relative z-10 border-accent shadow-lg')}>
      <div className="flex h-12 items-center gap-1 pl-1 pr-1.5">
        <button ref={setActivatorNodeRef} type="button" {...attributes} {...listeners} aria-label="Mover" title="Arrastra para mover" className="flex h-8 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-faint-2 hover:text-ink-3 active:cursor-grabbing">
          <svg width="8" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true">
            {[3, 7, 11].flatMap((y) => [3, 7].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.2" />))}
          </svg>
        </button>
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-[10px] px-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/25">
          <Chevron className={cn('text-ink-3 transition-transform duration-150', open && 'rotate-180')} />
          <span className="flex w-[18px] shrink-0 justify-center text-ink-2">
            <Mark icon={icon} size={17} n={n} />
          </span>
          <span className={cn('min-w-0 flex-1 truncate text-[14px]', item.text ? 'text-ink' : 'text-muted')}>{item.text ? <Marked text={item.text} /> : 'Sin texto'}</span>
        </button>
        <button type="button" aria-label="Quitar ítem" title={only ? 'La lista tiene al menos un ítem' : 'Quitar ítem'} disabled={only} onClick={onRemove} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-line-4 hover:text-accent-dark disabled:opacity-30">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
          </svg>
        </button>
      </div>
      {open && (
        <div className="flex flex-col gap-3 px-3 pb-3">
          <PointText value={item.text} trialDays={trialDays} only={only} onChange={(text) => onChange({ text })} onEnter={onEnter} onRemove={onRemove} />
          <Field label="Ícono">
            <IconPicker value={item.icon} auto label={`Ícono: ${item.icon ? nameOf(item.icon) : 'el de la lista'}`} className={fieldLook} onChange={(own) => onChange({ icon: own })}>
              <FieldFace icon={icon} n={n}>
                {item.icon ? nameOf(item.icon) : 'El de la lista'}
              </FieldFace>
            </IconPicker>
          </Field>
        </div>
      )}
    </div>
  );
}

/** The point under the cursor: an open one is much taller than the rest, so its middle says little. */
const underCursor: CollisionDetection = (args) => {
  const under = pointerWithin(args);
  return under.length ? under : closestCenter(args);
};

export const newPoint = (): Item => ({ id: crypto.randomUUID(), text: '', icon: null });

export function ListSettings({ b, padding, look, note, back, trialDays, onChange }: { trialDays: number | null; b: WelcomeListBlock; /** The field of the room around it. */ padding: ReactNode; look: WelcomeLook; note?: ReactNode; back: BackToLight; onChange: (b: WelcomeListBlock) => void }) {
  const set = (patch: Partial<WelcomeListBlock>) => onChange({ ...b, ...patch });
  const setItems = (items: Item[]) => set({ items });
  // The one being written; one at a time.
  const [opened, setOpened] = useState<string | null>(b.items.length === 1 && !b.items[0]!.text ? b.items[0]!.id : null);
  const full = b.items.length >= WELCOME_ITEMS_MAX;
  const add = (at: number) => {
    if (full) return;
    const item = newPoint();
    setItems([...b.items.slice(0, at), item, ...b.items.slice(at)]);
    setOpened(item.id);
  };
  const remove = (i: number) => {
    setItems(b.items.filter((_, k) => k !== i));
    // Emptied while it was being written: back to the one before.
    if (b.items[i]!.id === opened) setOpened(b.items[i]!.text ? null : (b.items[i - 1]?.id ?? null));
  };
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) setItems(arrayMove(b.items, b.items.findIndex((x) => x.id === active.id), b.items.findIndex((x) => x.id === over.id)));
  };
  // What the brand gives where nothing is set.
  const auto = welcomeList(look.brand, look.palette, { ...b, iconColor: null, color: null, size: null, family: null, weight: null }, look.over);
  const now = welcomeList(look.brand, look.palette, b, look.over);
  const badge = welcomeList(look.brand, look.palette, { ...b, badge: true, badgeColor: null, badgeRadius: undefined }, look.over).icon;
  return (
    <>
      <Section>
        {/* Its own drag and drop, apart from the blocks'. */}
        <DndContext sensors={sensors} collisionDetection={underCursor} onDragEnd={onDragEnd}>
          <SortableContext items={b.items.map((x) => x.id)} strategy={verticalListSortingStrategy}>
            <div className="flex flex-col gap-2">
              {b.items.map((item, i) => (
                <ItemCard key={item.id} item={item} n={i + 1} icon={item.icon ?? b.icon} open={item.id === opened} only={b.items.length === 1} trialDays={trialDays} onToggle={() => setOpened(item.id === opened ? null : item.id)} onChange={(patch) => setItems(b.items.map((x) => (x.id === item.id ? { ...x, ...patch } : x)))} onEnter={() => add(i + 1)} onRemove={() => remove(i)} />
              ))}
            </div>
          </SortableContext>
        </DndContext>
        <button type="button" disabled={full} title={full ? `Caben ${WELCOME_ITEMS_MAX} ítems` : undefined} onClick={() => add(b.items.length)} className="h-9 self-start rounded-[10px] border border-line-2 bg-surface px-3.5 text-[13px] font-semibold text-ink hover:bg-surface-2 disabled:opacity-40">
          Agregar ítem
        </button>
        {note}
      </Section>
      <Section title="Íconos">
        <IconPicker value={b.icon} label={`Ícono: ${nameOf(b.icon)}`} className={fieldLook} onChange={(icon) => icon && set({ icon })}>
          <FieldFace icon={b.icon}>{nameOf(b.icon)}</FieldFace>
        </IconPicker>
        <div className="grid grid-cols-2 gap-x-2.5 gap-y-3">
          <NumberField label="Tamaño" value={b.iconSize} min={WELCOME_ICON_SIZE[0]} max={WELCOME_ICON_SIZE[1]} unit="px" onChange={(iconSize) => iconSize !== null && set({ iconSize })} />
          <ColorField showAuto label="Color" value={b.iconColor} auto={auto.icon.color} onBack={back('iconColor')} onChange={(iconColor) => set({ iconColor })} />
        </div>
      </Section>
      <Section
        title="Fondo del ícono"
        aside={
          <span className="flex items-center gap-1">
            {b.badge && back('badgeColor') && <SameAsLight onClick={back('badgeColor')!} />}
            <SectionToggle on={b.badge} label={b.badge ? 'Quitar el fondo del ícono' : 'Agregar un fondo al ícono'} onClick={() => set({ badge: !b.badge })} />
          </span>
        }
      >
        {b.badge && (
          <>
            <ColorField showAuto label="Color" value={b.badgeColor} auto={badge.bg!} onChange={(badgeColor) => set({ badgeColor })} />
            {/* From a square (0) to a circle, which it is to begin with. */}
            <CornersField value={b.badgeRadius ?? null} auto={badge.radius} max={Math.round(badge.box / 2)} onChange={(r) => set({ badgeRadius: r ?? undefined })} />
          </>
        )}
      </Section>
      <Section title="Texto">
        <Field label="Tipografía">
          <Dropdown className="h-[38px] rounded-[10px]" aria-label="Tipografía" value={now.type.family} onChange={(family) => set({ family: family === auto.type.family ? null : family, weight: null })} options={familyOptions(look.fonts, look.brand)} search="Buscar tipografía…" />
        </Field>
        <div className="grid grid-cols-2 gap-x-2.5 gap-y-3">
          <Field label="Grosor">
            <Dropdown className="h-[38px] rounded-[10px]" aria-label="Grosor" value={drawnWeight(now.type.family, now.type.weight, look.fonts)} onChange={(v) => set({ weight: Number(v) })} options={weightOptions(now.type.family, look.fonts)} />
          </Field>
          <NumberField label="Tamaño" value={b.size} auto={auto.type.size} min={WELCOME_TYPE_LIMITS.size[0]} max={WELCOME_TYPE_LIMITS.size[1]} unit="px" onChange={(size) => set({ size })} />
          <ColorField showAuto label="Color" value={b.color} auto={auto.color} onBack={back('color')} onChange={(color) => set({ color })} />
        </div>
      </Section>
      <Section title="Alineación">
        <AlignField hideLabel value={b.align} onChange={(align) => set({ align })} />
      </Section>
      <Section title="Espacio">
        <div className="grid grid-cols-2 gap-x-2.5">
          <NumberField label="Entre ítems" value={b.gap} min={0} max={60} unit="px" onChange={(v) => v !== null && set({ gap: v })} />
        </div>
        {padding}
      </Section>
    </>
  );
}
