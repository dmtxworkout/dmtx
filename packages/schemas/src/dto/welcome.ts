import { z } from 'zod';
import { coverCropSchema, uuidSchema, type CoverCrop } from '../common';
import { BUTTON_LIMITS, appPictureSchema, brandButton, brandButtonColors, cornersSchema, fontFamilySchema, fourCorners, hexSchema, inMode, isDark, joinCorners, mixHex, readableOn, withAlpha, type AppPicture, type BrandStyle, type BrandPalette, type ButtonLook, type Mode } from './brand';
import { WELCOME_ICON, WELCOME_ICONS, type AnyIcon } from './welcome-icons';

// The app's welcome screen (what someone sees before signing in), as the portal
// builds it («Bienvenida»): blocks of text, lists, pictures and the two buttons, in any order,
// over a background. What isn't set takes the brand's (dto/brand.ts). The dark mode
// of the phone is as the light one but for the colors and pictures it has of its
// own (`dark`, see inMode): the rest is the same in both. What both sides draw with (sizes, gaps, the background's place and its layer) lives
// here too, so the portal's preview is the app's screen.

export const WELCOME_BLOCKS_MAX = 12;
export const WELCOME_TEXT_MAX = 600;
export const WELCOME_ITEMS_MAX = 12;
export const WELCOME_ITEM_MAX = 140;

const alignSchema = z.enum(['left', 'center', 'right']);
export type WelcomeAlign = z.infer<typeof alignSchema>;
const weightSchema = z.number().int().min(100).max(900).multipleOf(100);
const between = ([min, max]: readonly [number, number]) => z.number().min(min).max(max);

// --- Rich text ------------------------------------------------------------------
// Our own small document rather than HTML: only what the phone can draw is in it.

const runSchema = z.object({
  /** A line break inside the paragraph is «\n». */
  text: z.string().min(1).max(WELCOME_TEXT_MAX),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  strike: z.boolean().optional(),
  color: hexSchema.optional(),
  highlight: hexSchema.optional(),
  /** Null: without one, though the light mode has it. */
  dark: z.object({ color: hexSchema.nullable(), highlight: hexSchema.nullable() }).partial().optional(),
  link: z.string().max(500).regex(/^(https?:\/\/|mailto:)\S+$/i, 'Enlace inválido').optional(),
});
export type WelcomeRun = z.infer<typeof runSchema>;

export const WELCOME_TYPE_LIMITS = { size: [8, 96], line: [80, 250], track: [-3, 12] } as const;
export const WELCOME_KIND = ['p', 'h1', 'h2', 'h3'] as const;
const paragraphSchema = z.object({
  kind: z.enum(WELCOME_KIND),
  align: alignSchema.optional(),
  /** Without them, the kind's own (WELCOME_TYPE) in the brand's typeface. */
  family: fontFamilySchema.optional(),
  weight: weightSchema.optional(),
  size: between(WELCOME_TYPE_LIMITS.size).optional(),
  /** Percent of the size. */
  line: between(WELCOME_TYPE_LIMITS.line).optional(),
  /** Letter spacing. */
  track: between(WELCOME_TYPE_LIMITS.track).optional(),
  runs: z.array(runSchema).max(80),
});
export type WelcomeParagraph = z.infer<typeof paragraphSchema>;
/** Points within a text; a list with its own icons is a block apart. */
const listSchema = z.object({
  kind: z.literal('list'),
  marker: z.enum(['dot', 'number']),
  align: alignSchema.optional(),
  items: z.array(paragraphSchema).min(1).max(20),
});
export type WelcomeTextList = z.infer<typeof listSchema>;
export type WelcomeNode = WelcomeParagraph | WelcomeTextList;

/** All its text, a line per paragraph. */
export const welcomeText = (doc: WelcomeNode[]): string =>
  doc
    .flatMap((n) => (n.kind === 'list' ? n.items : [n]))
    .map((p) => p.runs.map((r) => r.text).join(''))
    .join('\n');

// --- Blocks ---------------------------------------------------------------------

/** The most room around a block: up and down, and at its sides. */
export const WELCOME_PADDING = { y: 200, x: 120 } as const;
const paddingY = between([0, WELCOME_PADDING.y]);
const paddingX = between([0, WELCOME_PADDING.x]);
/** `padding`: the room around it; unset, the one above that suits what is before it (`welcomePadding`). */
const base = { id: z.string().min(1).max(60), padding: z.object({ top: paddingY, right: paddingX, bottom: paddingY, left: paddingX }).optional() };

export const welcomeTextBlockSchema = z.object({
  ...base,
  type: z.literal('text'),
  /** Between its paragraphs and the points of its lists. */
  gap: z.number().min(0).max(60),
  doc: z
    .array(z.union([listSchema, paragraphSchema]))
    .max(30)
    .refine((d) => welcomeText(d).trim().length > 0, 'Escribe el texto o quita el bloque')
    .refine((d) => welcomeText(d).length <= WELCOME_TEXT_MAX, `Como máximo ${WELCOME_TEXT_MAX} letras por bloque`),
});

/** Points one by one, each with an icon. What is null takes the brand's. */
export const WELCOME_ICON_SIZE = [8, 48] as const;
const iconSchema = z.enum(WELCOME_ICON);
export const welcomeListBlockSchema = z.object({
  ...base,
  type: z.literal('list'),
  items: z
    .array(z.object({ id: z.string().min(1).max(60), text: z.string().trim().min(1, 'Escribe el ítem o quítalo').max(WELCOME_ITEM_MAX), /** Its own; null is the list's. */ icon: iconSchema.nullable() }))
    .min(1, 'Agrega un ítem o quita la lista')
    .max(WELCOME_ITEMS_MAX),
  icon: iconSchema,
  iconSize: between(WELCOME_ICON_SIZE),
  iconColor: hexSchema.nullable(),
  /** A circle behind each icon. */
  badge: z.boolean(),
  badgeColor: hexSchema.nullable(),
  /** The corners of what is behind the icon: 0 is a square; unset, a circle whatever its size. */
  badgeRadius: cornersSchema(100).optional(),
  /** The whole of it: its icons stay in a column. */
  align: alignSchema,
  /** Between its points. */
  gap: z.number().min(0).max(60),
  color: hexSchema.nullable(),
  size: between(WELCOME_TYPE_LIMITS.size).nullable(),
  family: fontFamilySchema.nullable(),
  weight: weightSchema.nullable(),
  dark: z.object({ iconColor: hexSchema.nullable(), badgeColor: hexSchema.nullable(), color: hexSchema.nullable() }).partial().optional(),
});

/** A picture among the blocks. */
export const WELCOME_IMAGE_WIDTH = [10, 100] as const;
export const WELCOME_IMAGE_RADIUS = 200;
/** Its width by its height; `original` is the picture's own, any other crops it. */
export const WELCOME_RATIO = { original: null, wide: 16 / 9, square: 1, tall: 3 / 4 } as const;
export const welcomeImageBlockSchema = z.object({
  ...base,
  type: z.literal('image'),
  /** Null only while it is being built. */
  assetId: uuidSchema.nullable().refine((id): boolean => id !== null, 'Elige la imagen o quita el bloque'),
  /** Percent of the room between the screen's margins. */
  width: between(WELCOME_IMAGE_WIDTH),
  ratio: z.enum(['original', 'wide', 'square', 'tall']),
  /** The part shown of one that is cropped; null is its middle. */
  crop: coverCropSchema.nullable(),
  align: alignSchema,
  radius: cornersSchema(WELCOME_IMAGE_RADIUS),
  /** Another picture, with its own part shown. */
  dark: z.object({ assetId: uuidSchema, crop: coverCropSchema.nullable() }).optional(),
});

/** The highest padding inside a button, up and down and at the sides. */
export const WELCOME_BUTTON_PADDING = { y: 40, x: 80 } as const;
const insideY = between([0, WELCOME_BUTTON_PADDING.y]);
const insideX = between([0, WELCOME_BUTTON_PADDING.x]);

/** `register` and `login`: always there, once each. What is null takes the brand's button. */
export const WELCOME_ACTION = ['register', 'login'] as const;
export const welcomeButtonBlockSchema = z.object({
  ...base,
  type: z.literal('button'),
  action: z.enum(WELCOME_ACTION),
  /** The brand's two buttons, or underlined text. */
  look: z.enum(['primary', 'secondary', 'link']),
  label: z.string().trim().min(1, 'Escribe el texto del botón').max(60),
  align: alignSchema,
  /** As wide as the screen; otherwise as its text and its padding. */
  full: z.boolean(),
  /** Between its text and its edges; unset, what makes it as tall as the brand's (`welcomeButtonPadding`). */
  inside: z.object({ top: insideY, right: insideX, bottom: insideY, left: insideX }).optional(),
  bg: hexSchema.nullable(),
  color: hexSchema.nullable(),
  border: hexSchema.nullable(),
  borderWidth: between(BUTTON_LIMITS.borderWidth).nullable(),
  radius: cornersSchema(BUTTON_LIMITS.radius[1]).nullable(),
  size: between(BUTTON_LIMITS.size).nullable(),
  family: fontFamilySchema.nullable(),
  weight: weightSchema.nullable(),
  dark: z.object({ bg: hexSchema.nullable(), color: hexSchema.nullable(), border: hexSchema.nullable() }).partial().optional(),
});

export const welcomeBlockSchema = z.discriminatedUnion('type', [welcomeTextBlockSchema, welcomeListBlockSchema, welcomeImageBlockSchema, welcomeButtonBlockSchema]);
/** As the app gets them: a picture, already framed, instead of its place in the library. */
const appImageBlockSchema = welcomeImageBlockSchema.omit({ assetId: true, crop: true, dark: true }).extend({ image: appPictureSchema, dark: z.object({ image: appPictureSchema }).optional() });
const appWelcomeBlockSchema = z.discriminatedUnion('type', [welcomeTextBlockSchema, welcomeListBlockSchema, appImageBlockSchema, welcomeButtonBlockSchema]);

/** CSS degrees, by eighths: 0 up, 90 right, 180 down. */
const angleSchema = z.number().int().min(0).max(315).multipleOf(45);
const percentSchema = z.number().min(0).max(100);
export const WELCOME_PCT = [10, 400] as const;
/** What is behind the blocks. */
export const welcomeBackgroundSchema = z.object({
  imageAssetId: uuidSchema.nullable(),
  /** Behind the picture, or alone; null is the brand's for each mode (black behind a picture). */
  color: hexSchema.nullable(),
  /** From `color` to this one; null is one color. */
  gradient: z.object({ to: hexSchema, angle: angleSchema }).nullable(),
  /** `cover` fills the screen, `contain` shows it whole, `custom` is `pct` of the screen's width. */
  size: z.enum(['cover', 'contain', 'custom']),
  pct: between(WELCOME_PCT),
  repeat: z.enum(['none', 'both', 'x', 'y']),
  /** Where it sits, 0–100 each way, as CSS does (50, 50 is centred). */
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  /**
   * A layer over the picture so the text reads: a shade behind the blocks, an even
   * color, or a gradient (from `color` to `to`, each with its opacity, towards `angle`).
   */
  layer: z.object({ kind: z.enum(['shade', 'flat', 'gradient']), color: hexSchema, opacity: percentSchema, to: hexSchema, toOpacity: percentSchema, angle: angleSchema }),
});
export type WelcomeBackground = z.infer<typeof welcomeBackgroundSchema>;
const appBackgroundSchema = welcomeBackgroundSchema.omit({ imageAssetId: true }).extend({ image: appPictureSchema.nullable() });
/** What both modes have, and over it what the dark one has of its own. */
const withDark = <S extends z.ZodRawShape>(s: z.ZodObject<S>) => s.extend({ dark: s.partial().optional() });
export type AppWelcomeBackground = z.infer<typeof appBackgroundSchema>;
/** All but its picture. */
type BackgroundLook = Omit<WelcomeBackground, 'imageAssetId'>;

export const welcomeSchema = z.object({
  blocks: z
    .array(welcomeBlockSchema)
    .max(WELCOME_BLOCKS_MAX)
    .refine((bs) => WELCOME_ACTION.every((a) => bs.filter((b) => b.type === 'button' && b.action === a).length === 1), 'Los botones de registro y de inicio de sesión van siempre, una vez cada uno'),
  logo: z.enum(['left', 'center', 'right', 'none']),
  logoHeight: z.number().min(16).max(160),
  /** Where the blocks sit on the screen. */
  position: z.enum(['top', 'center', 'bottom']),
  background: withDark(welcomeBackgroundSchema),
});
export type Welcome = z.infer<typeof welcomeSchema>;
/** As the app gets it (`GET /api/app/welcome`). */
export const appWelcomeSchema = welcomeSchema.omit({ background: true, blocks: true }).extend({ blocks: z.array(appWelcomeBlockSchema), background: withDark(appBackgroundSchema) });
export type AppWelcome = z.infer<typeof appWelcomeSchema>;
export type WelcomeBlock = z.infer<typeof welcomeBlockSchema>;
export type WelcomeTextBlock = z.infer<typeof welcomeTextBlockSchema>;
export type WelcomeListBlock = z.infer<typeof welcomeListBlockSchema>;
export type WelcomeImageBlock = z.infer<typeof welcomeImageBlockSchema>;
export type AppWelcomeBlock = z.infer<typeof appWelcomeBlockSchema>;
export type AppWelcomeImageBlock = z.infer<typeof appImageBlockSchema>;
export type WelcomeButtonBlock = z.infer<typeof welcomeButtonBlockSchema>;

/** In a text or a point, the days the free trial lasts now («Planes y precios»): «7 días». */
export const WELCOME_TRIAL = '{{diasDePrueba}}';
export const trialText = (days: number) => (days === 1 ? '1 día' : `${days} días`);
/** A block with its variables written out. Without a free trial, a line or a point that names it isn't shown; null is a block left with nothing. */
export function welcomeFilled<B extends WelcomeBlock | AppWelcomeBlock>(b: B, trialDays: number | null): B | null {
  const shows = (text: string) => !!trialDays || !text.includes(WELCOME_TRIAL);
  const fill = (text: string) => (trialDays ? text.replaceAll(WELCOME_TRIAL, trialText(trialDays)) : text);
  if (b.type === 'list') {
    const items = b.items.filter((x) => shows(x.text)).map((x) => ({ ...x, text: fill(x.text) }));
    return items.length ? { ...b, items } : null;
  }
  if (b.type !== 'text' || !welcomeText(b.doc).includes(WELCOME_TRIAL)) return b;
  const lines = (list: WelcomeParagraph[]) => list.filter((p) => shows(welcomeText([p]))).map((p) => ({ ...p, runs: p.runs.map((r) => ({ ...r, text: fill(r.text) })) }));
  const doc = b.doc.flatMap((n): WelcomeNode[] => {
    if (n.kind !== 'list') return lines([n]);
    const items = lines(n.items);
    return items.length ? [{ ...n, items }] : [];
  });
  return welcomeText(doc).trim() ? { ...b, doc } : null;
}

/** The screen for the app, with `picture` finding each picture and the days of the free trial written out; a block whose picture is missing is left out. */
export function appWelcome({ background, blocks, ...screen }: Welcome, picture: (assetId: string | null, crop?: CoverCrop | null) => AppPicture | null, trialDays: number | null): AppWelcome {
  const { dark, imageAssetId, ...behind } = background;
  const { imageAssetId: darkId, ...darkBehind } = dark ?? {};
  return {
    ...screen,
    blocks: blocks.flatMap((b): AppWelcomeBlock[] => {
      if (b.type !== 'image') {
        const filled = welcomeFilled(b, trialDays);
        return filled ? [filled] : [];
      }
      const { assetId, crop, dark: own, ...rest } = b;
      const image = picture(assetId, crop);
      const night = own && picture(own.assetId, own.crop);
      return image ? [{ ...rest, image, ...(night && { dark: { image: night } }) }] : [];
    }),
    background: { ...behind, image: picture(imageAssetId), ...(dark && { dark: { ...darkBehind, ...(darkId !== undefined && { image: picture(darkId) }) } }) },
  };
}

/** What each kind of block has for each mode; a text's are in its runs, and the background's are all. */
export const WELCOME_OWN = { list: ['iconColor', 'badgeColor', 'color'], button: ['bg', 'color', 'border'] } as const;

const runInMode = ({ dark, ...r }: WelcomeRun, mode: Mode): WelcomeRun => {
  const { color, highlight, ...rest } = mode === 'dark' ? { ...r, ...dark } : r;
  return { ...rest, ...(color && { color }), ...(highlight && { highlight }) };
};
/** A block as one of the phone's modes shows it. */
export function welcomeBlockIn<B extends WelcomeBlock | AppWelcomeBlock>(b: B, mode: Mode): B {
  if (b.type !== 'text') return inMode(b, mode) as B;
  const para = (p: WelcomeParagraph) => ({ ...p, runs: p.runs.map((r) => runInMode(r, mode)) });
  return { ...b, doc: b.doc.map((n) => (n.kind === 'list' ? { ...n, items: n.items.map(para) } : para(n))) };
}
export type WelcomeScene = Omit<Welcome, 'background'> & { background: WelcomeBackground };
export type AppWelcomeScene = Omit<AppWelcome, 'background'> & { background: AppWelcomeBackground };
/** The screen in one of the phone's modes. */
export function welcomeScene(w: Welcome, mode: Mode): WelcomeScene;
export function welcomeScene(w: AppWelcome, mode: Mode): AppWelcomeScene;
export function welcomeScene(w: Welcome | AppWelcome, mode: Mode) {
  return { ...w, blocks: w.blocks.map((b) => welcomeBlockIn(b, mode)), background: inMode(w.background, mode) };
}
/** Every picture in it, for either mode. */
export const welcomePictures = ({ background: g, blocks }: Welcome): (string | null | undefined)[] => [g.imageAssetId, g.dark?.imageAssetId, ...blocks.flatMap((b) => (b.type === 'image' ? [b.assetId, b.dark?.assetId] : []))];

/** Everything a button can change, left to the brand. */
export const WELCOME_BUTTON_OWN = { bg: null, color: null, border: null, borderWidth: null, radius: null, inside: undefined, size: null, family: null, weight: null } as const;
const button = (action: WelcomeButtonBlock['action'], look: WelcomeButtonBlock['look'], label: string): WelcomeButtonBlock => ({ id: action, type: 'button', action, look, label, align: 'center', full: true, ...WELCOME_BUTTON_OWN });
/** A list as it starts, but for its points. */
export const WELCOME_LIST = { type: 'list', icon: 'check', iconSize: 14, iconColor: null, badge: true, badgeColor: null, align: 'left', gap: 12, color: null, size: null, family: null, weight: null } as const;
/** A picture as it starts, before it is chosen. */
export const WELCOME_IMAGE = { type: 'image', assetId: null, width: 100, ratio: 'original', crop: null, align: 'center', radius: 16 } as const;

export const WELCOME_BACKGROUND: WelcomeBackground = {
  imageAssetId: null,
  color: null,
  gradient: null,
  size: 'cover',
  pct: 100,
  repeat: 'none',
  x: 50,
  y: 50,
  layer: { kind: 'shade', color: '#000000', opacity: 100, to: '#000000', toOpacity: 80, angle: 180 },
};

/** What it shows until the portal saves its own (and in the app the first time it is opened without a connection). */
export const DEFAULT_WELCOME: Welcome = {
  blocks: [
    { id: 'title', type: 'text', gap: 8, doc: [{ kind: 'h1', runs: [{ text: 'Entrena como un atleta.' }] }] },
    { ...WELCOME_LIST, id: 'points', items: ['Programas de 2 a 12 semanas', 'Video demo en cada ejercicio', 'Registra tus marcas y supéralas'].map((text, i) => ({ id: `point-${i + 1}`, text, icon: null })) },
    button('register', 'primary', 'Empezar gratis'),
    button('login', 'secondary', 'Ya tengo cuenta'),
    { id: 'note', type: 'text', gap: 8, doc: [{ kind: 'p', align: 'center', family: 'IBM Plex Mono', weight: 400, size: 12, runs: [{ text: `${WELCOME_TRIAL} gratis · cancela cuando quieras` }] }] },
  ],
  logo: 'left',
  logoHeight: 30,
  position: 'bottom',
  background: WELCOME_BACKGROUND,
};

// --- How it is drawn (points on a phone 390 wide) ---------------------------------

/** Each kind of paragraph: its size, line height (percent) and weight; the headings' weight is the brand's. */
export const WELCOME_TYPE = {
  p: { size: 16, line: 145, weight: 500 },
  h1: { size: 40, line: 105, weight: null },
  h2: { size: 28, line: 115, weight: null },
  h3: { size: 20, line: 125, weight: null },
} as const;
export interface WelcomeType {
  family: string;
  weight: number;
  size: number;
  lineHeight: number;
  track: number;
}
export function welcomeType(b: BrandStyle, p: Pick<WelcomeParagraph, 'kind' | 'family' | 'weight' | 'size' | 'line' | 'track'>): WelcomeType {
  const own = WELCOME_TYPE[p.kind];
  const size = p.size ?? own.size;
  return {
    family: p.family ?? (p.kind === 'p' ? b.fonts.body.family : b.fonts.heading.family),
    weight: p.weight ?? own.weight ?? b.fonts.heading.weight,
    size,
    lineHeight: Math.round((size * (p.line ?? own.line)) / 100),
    track: p.track ?? 0,
  };
}
/** Bold stands out from its paragraph whatever its weight. */
export const boldOf = (weight: number) => (weight >= 700 ? 900 : 700);

/** A list's text and its icons: `box` is the icon's room, its circle if it has one (`bg`). */
export function welcomeList(brand: BrandStyle, p: BrandPalette, b: WelcomeListBlock, over: boolean) {
  const type = welcomeType(brand, { kind: 'p', family: b.family ?? undefined, weight: b.weight ?? undefined, size: b.size ?? undefined });
  const box = b.badge ? Math.round(b.iconSize * 1.7) : b.iconSize;
  // No more than a circle.
  const own = fourCorners(b.badgeRadius ?? box);
  const round = (n: number) => Math.min(n, Math.round(box / 2));
  return {
    type,
    color: b.color ?? p.ink,
    icon: {
      size: b.iconSize,
      box,
      radius: joinCorners({ tl: round(own.tl), tr: round(own.tr), br: round(own.br), bl: round(own.bl) }),
      bg: b.badge ? (b.badgeColor ?? (over ? withAlpha(p.ink, 0.2) : p.surface2)) : null,
      color: b.iconColor ?? (b.badge && b.badgeColor ? readableOn(b.badgeColor) : over ? p.ink : p.accent),
    },
    /** The first line and the icon are centred on each other. */
    row: Math.max(box, type.lineHeight),
    /** Between the icon and the text. */
    indent: b.badge ? 12 : 10,
    /** Alone, a number is read as text: a little bigger than an icon of the same size. */
    numberSize: b.badge ? b.iconSize - 1 : b.iconSize + 2,
  };
}
/** What a point has in front: a number, or an icon's path. */
export const welcomeMark = (b: WelcomeListBlock, i: number): { number: string } | AnyIcon => {
  const icon = b.items[i]?.icon ?? b.icon;
  return icon === 'number' ? { number: b.badge ? `${i + 1}` : `${i + 1}.` } : WELCOME_ICONS[icon];
};

/** The line its text takes: even, so that whole paddings center it. */
const buttonLine = (size: number) => 2 * Math.round(size * 0.65);
/** `line`: its text's; `height` is that and its padding, with the border inside. */
export type WelcomeButtonLook = ButtonLook & { line: number; inside: WelcomePadding };
export function welcomeButton(brand: BrandStyle, p: BrandPalette, b: WelcomeButtonBlock, over: boolean): WelcomeButtonLook {
  const kind = b.look === 'secondary' ? 'secondary' : 'primary';
  // Its own colors go through the brand's rules: the text that reads on its background, no border unless asked.
  const c = brandButtonColors(brand, p.mode, kind);
  const own = brandButton(brand, p, kind, over, { bg: b.bg ?? c.bg, color: b.color ?? (b.bg ? null : c.color), border: b.border ?? c.border });
  const look = {
    ...own,
    borderWidth: b.borderWidth ?? own.borderWidth,
    border: own.border === 'transparent' && b.borderWidth ? own.color : own.border,
    radius: b.radius ?? own.radius,
    size: b.size ?? own.size,
    family: b.family ?? own.family,
    weight: b.weight ?? own.weight,
  };
  const link = b.look === 'link';
  const line = buttonLine(look.size);
  const height = b.inside ? line + b.inside.top + b.inside.bottom : link ? 44 : own.height;
  const y = Math.max(0, Math.round((height - line) / 2));
  const x = link ? 0 : b.full ? 20 : 24;
  const drawn = { ...look, line, height, inside: b.inside ?? { top: y, right: x, bottom: y, left: x } };
  return link ? { ...drawn, bg: 'transparent', color: b.color ?? p.ink, borderWidth: 0 } : drawn;
}

type AnyBlock = WelcomeBlock | AppWelcomeBlock;
export type WelcomePadding = NonNullable<WelcomeBlock['padding']>;
/** The room above a block when it has none set: the buttons and what goes with them stay together. */
function roomAbove(prev: AnyBlock | undefined, b: AnyBlock): number {
  if (!prev) return 0;
  const small = (x: AnyBlock) => x.type === 'text' && x.doc.every((n) => n.kind === 'p' && (n.size ?? WELCOME_TYPE.p.size) <= 13);
  if (prev.type === 'button' && b.type === 'button') return prev.look === 'link' || b.look === 'link' ? 4 : 12;
  if ((prev.type === 'button' && small(b)) || (small(prev) && b.type === 'button')) return 12;
  if (prev.type === 'button' || b.type === 'button') return 28;
  return small(prev) || small(b) ? 12 : 20;
}
/** The room around a block, its own or the one that suits what is before it. */
export const welcomePadding = (prev: AnyBlock | undefined, b: AnyBlock): WelcomePadding => b.padding ?? { top: roomAbove(prev, b), right: 0, bottom: 0, left: 0 };

type Screen = { w: number; h: number };
/** A gradient's line on the screen, corner to corner as CSS draws it. */
export function welcomeGradientLine({ w, h }: Screen, angle: number) {
  const [x, y] = [Math.sin((angle * Math.PI) / 180), -Math.cos((angle * Math.PI) / 180)];
  const half = (Math.abs(w * x) + Math.abs(h * y)) / 2;
  return { x1: w / 2 - x * half, y1: h / 2 - y * half, x2: w / 2 + x * half, y2: h / 2 + y * half };
}

type Behind = Pick<Welcome, 'position' | 'logo'> & { background: BackgroundLook };
type Place = 'blocks' | 'logo';
/** How far along a gradient the blocks, or the logo, are (0–1). */
function reach(w: Behind, at: Place, angle: number): number {
  const screen = { w: 390, h: 844 };
  const x = screen.w * (at === 'logo' ? { left: 0.15, center: 0.5, right: 0.85, none: 0.5 }[w.logo] : 0.5);
  const y = screen.h * (at === 'logo' ? 0.1 : { top: 0.35, center: 0.5, bottom: 0.72 }[w.position]);
  const { x1, y1, x2, y2 } = welcomeGradientLine(screen, angle);
  const [dx, dy] = [x2 - x1, y2 - y1];
  return Math.min(1, Math.max(0, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
}
/** The background's color behind the blocks, or behind the logo: with a gradient they can be a dark one and a light one. */
export function welcomeColorAt(w: Behind, at: Place): string | null {
  const { color, gradient } = w.background;
  return color && gradient ? mixHex(color, gradient.to, reach(w, at, gradient.angle)) : color;
}

type Layer = BackgroundLook['layer'];
/** A gradient layer's color and opacity (0–100) a `part` of the way: mixed by how much of each shows, as CSS does. */
function layerAt({ color, opacity, to, toOpacity }: Layer, part: number) {
  const mixed = opacity + (toOpacity - opacity) * part;
  return { color: mixed ? mixHex(color, to, (toOpacity * part) / mixed) : color, opacity: mixed };
}

/** Whether what is behind the blocks (or the logo) is dark or light; null when it is the brand's own background. */
export function welcomeTone(w: Behind, picture: boolean, at: Place = 'blocks'): 'light' | 'dark' | null {
  if (picture) {
    // A picture counts as dark unless a light layer covers it.
    const l = w.background.layer;
    const { color, opacity } = l.kind === 'gradient' ? layerAt(l, reach(w, at, l.angle)) : l;
    return opacity >= 40 && !isDark(color) ? 'light' : 'dark';
  }
  const color = welcomeColorAt(w, at);
  return color ? (isDark(color) ? 'dark' : 'light') : null;
}

/** The picture's box on the screen (`aspect` is its width by its height). */
export function welcomePicture(screen: Screen, aspect: number, b: BackgroundLook) {
  const [a, c] = [screen.w, screen.h * aspect];
  const width = b.size === 'cover' ? Math.max(a, c) : b.size === 'contain' ? Math.min(a, c) : (screen.w * b.pct) / 100;
  const height = width / aspect;
  return { width, height, left: ((screen.w - width) * b.x) / 100, top: ((screen.h - height) * b.y) / 100 };
}

/** One that fills the screen has nowhere to repeat. */
export const welcomeRepeat = (b: BackgroundLook) => (b.size === 'cover' ? 'none' : b.repeat);
/** Every copy of the picture that shows, when it repeats (the same places CSS gives them). */
export function welcomeTiles(screen: Screen, aspect: number, b: BackgroundLook) {
  const box = welcomePicture(screen, aspect, b);
  const repeat = welcomeRepeat(b);
  const along = (repeats: boolean, at: number, size: number, room: number) => {
    if (!repeats) return [at];
    const first = at - Math.ceil(at / size) * size;
    return Array.from({ length: Math.ceil((room - first) / size) }, (_, i) => first + i * size);
  };
  const lefts = along(repeat === 'both' || repeat === 'x', box.left, box.width, screen.w);
  return along(repeat === 'both' || repeat === 'y', box.top, box.height, screen.h).flatMap((top) => lefts.map((left) => ({ ...box, left, top })));
}

/** The shade, top to bottom: [how far down, how strong], strongest behind the blocks. */
const SHADE: Record<Welcome['position'], [at: number, strength: number][]> = {
  bottom: [[0, 0.45], [0.2, 0.05], [0.4, 0.15], [0.65, 0.75], [1, 0.92]],
  center: [[0, 0.5], [0.3, 0.65], [0.7, 0.65], [1, 0.6]],
  top: [[0, 0.8], [0.5, 0.7], [0.8, 0.15], [1, 0.4]],
};
export interface GradientStop {
  /** How far along, 0–1. */
  at: number;
  color: string;
  opacity: number;
}
/** The layer over the picture, as a gradient whatever its kind. */
export function welcomeLayer(w: Pick<Behind, 'background' | 'position'>): { angle: number; stops: GradientStop[] } {
  const { layer } = w.background;
  const stop = (at: number, color: string, opacity: number) => ({ at, color, opacity: Math.round(opacity * 10) / 1000 });
  // The phone mixes two colors of different opacity otherwise than CSS: with steps this short both look the same.
  if (layer.kind === 'gradient')
    return {
      angle: layer.angle,
      stops: Array.from({ length: 9 }, (_, i) => {
        const { color, opacity } = layerAt(layer, i / 8);
        return stop(i / 8, color, opacity);
      }),
    };
  const strengths = layer.kind === 'flat' ? ([[0, 1], [1, 1]] as [number, number][]) : SHADE[w.position];
  return { angle: 180, stops: strengths.map(([at, strength]) => stop(at, layer.color, strength * layer.opacity)) };
}
export function welcomeLayerCss(w: Pick<Behind, 'background' | 'position'>): string {
  const { angle, stops } = welcomeLayer(w);
  return `linear-gradient(${angle}deg,${stops.map((s) => `${withAlpha(s.color, s.opacity)} ${s.at * 100}%`).join(',')})`;
}
