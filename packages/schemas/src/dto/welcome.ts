import { z } from 'zod';
import { uuidSchema } from '../common';
import { BUTTON_LIMITS, appPictureSchema, brandButton, fontFamilySchema, hexSchema, isDark, withAlpha, type BrandStyle, type BrandPalette, type ButtonLook } from './brand';

// The app's welcome screen (what someone sees before signing in), as the portal
// builds it («Bienvenida»): blocks of text and the two buttons, in any order,
// over a background. What isn't set takes the brand's (dto/brand.ts). What both
// sides draw with (sizes, gaps, the background's place and its layer) lives
// here too, so the portal's preview is the app's screen.

export const WELCOME_BLOCKS_MAX = 12;
export const WELCOME_TEXT_MAX = 600;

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
const listSchema = z.object({
  kind: z.literal('list'),
  marker: z.enum(['check', 'dot', 'number']),
  align: alignSchema.optional(),
  items: z.array(paragraphSchema).min(1).max(20),
});
export type WelcomeList = z.infer<typeof listSchema>;
export type WelcomeNode = WelcomeParagraph | WelcomeList;

/** All its text, a line per paragraph. */
export const welcomeText = (doc: WelcomeNode[]): string =>
  doc
    .flatMap((n) => (n.kind === 'list' ? n.items : [n]))
    .map((p) => p.runs.map((r) => r.text).join(''))
    .join('\n');

// --- Blocks ---------------------------------------------------------------------

/** `space`: the room above it; null gives what suits what is before. */
const base = { id: z.string().min(1).max(60), space: z.number().min(0).max(200).nullable() };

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
  /** As wide as the screen; otherwise as its text, with `padX` at each side. */
  full: z.boolean(),
  padX: z.number().min(0).max(80),
  bg: hexSchema.nullable(),
  color: hexSchema.nullable(),
  border: hexSchema.nullable(),
  borderWidth: between(BUTTON_LIMITS.borderWidth).nullable(),
  radius: between(BUTTON_LIMITS.radius).nullable(),
  height: between(BUTTON_LIMITS.height).nullable(),
  size: between(BUTTON_LIMITS.size).nullable(),
  family: fontFamilySchema.nullable(),
  weight: weightSchema.nullable(),
});

export const welcomeBlockSchema = z.discriminatedUnion('type', [welcomeTextBlockSchema, welcomeButtonBlockSchema]);

export const WELCOME_PCT = [10, 400] as const;
export const welcomeBackgroundSchema = z.object({
  /** Behind the picture, or alone; null follows the phone's light or dark mode. */
  color: hexSchema.nullable(),
  /** `cover` fills the screen, `contain` shows it whole, `custom` is `pct` of the screen's width. */
  size: z.enum(['cover', 'contain', 'custom']),
  pct: between(WELCOME_PCT),
  /** Where it sits, 0–100 each way, as CSS does (50, 50 is centred). */
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  /** A layer of color over the picture so the text reads: even, or a shade behind the blocks. */
  layer: z.object({ kind: z.enum(['shade', 'flat']), color: hexSchema, opacity: z.number().min(0).max(100) }),
});
export type WelcomeBackground = z.infer<typeof welcomeBackgroundSchema>;

export const welcomeSchema = z.object({
  blocks: z
    .array(welcomeBlockSchema)
    .max(WELCOME_BLOCKS_MAX)
    .refine((bs) => WELCOME_ACTION.every((a) => bs.filter((b) => b.type === 'button' && b.action === a).length === 1), 'Los botones de registro y de inicio de sesión van siempre, una vez cada uno'),
  logo: z.enum(['left', 'center', 'right', 'none']),
  logoHeight: z.number().min(16).max(160),
  /** Where the blocks sit on the screen. */
  position: z.enum(['top', 'center', 'bottom']),
  background: welcomeBackgroundSchema,
  imageAssetId: uuidSchema.nullable(),
});
export type Welcome = z.infer<typeof welcomeSchema>;
/** As the app gets it (`GET /api/app/welcome`). */
export const appWelcomeSchema = welcomeSchema.omit({ imageAssetId: true }).extend({ image: appPictureSchema.nullable() });
export type AppWelcome = z.infer<typeof appWelcomeSchema>;
export type WelcomeBlock = z.infer<typeof welcomeBlockSchema>;
export type WelcomeTextBlock = z.infer<typeof welcomeTextBlockSchema>;
export type WelcomeButtonBlock = z.infer<typeof welcomeButtonBlockSchema>;

/** Everything a button can change, left to the brand. */
export const WELCOME_BUTTON_OWN = { bg: null, color: null, border: null, borderWidth: null, radius: null, height: null, size: null, family: null, weight: null } as const;
const button = (action: WelcomeButtonBlock['action'], look: WelcomeButtonBlock['look'], label: string): WelcomeButtonBlock => ({ id: action, type: 'button', space: null, action, look, label, align: 'center', full: true, padX: 24, ...WELCOME_BUTTON_OWN });
const line = (text: string): WelcomeParagraph => ({ kind: 'p', runs: [{ text }] });

/** What it shows until the portal saves its own (and in the app the first time it is opened without a connection). */
export const DEFAULT_WELCOME: Welcome = {
  blocks: [
    { id: 'title', type: 'text', space: null, gap: 8, doc: [{ kind: 'h1', runs: [{ text: 'Entrena como un atleta.' }] }] },
    { id: 'points', type: 'text', space: null, gap: 12, doc: [{ kind: 'list', marker: 'check', items: ['Programas de 2 a 12 semanas', 'Video demo en cada ejercicio', 'Registra tus marcas y supéralas'].map(line) }] },
    button('register', 'primary', 'Empezar gratis'),
    button('login', 'secondary', 'Ya tengo cuenta'),
    { id: 'note', type: 'text', space: null, gap: 8, doc: [{ kind: 'p', align: 'center', family: 'IBM Plex Mono', weight: 400, size: 12, runs: [{ text: '7 días gratis · cancela cuando quieras' }] }] },
  ],
  logo: 'left',
  logoHeight: 30,
  position: 'bottom',
  background: { color: null, size: 'cover', pct: 100, x: 50, y: 50, layer: { kind: 'shade', color: '#000000', opacity: 100 } },
  imageAssetId: null,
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

export function welcomeButton(brand: BrandStyle, p: BrandPalette, b: WelcomeButtonBlock, over: boolean): ButtonLook {
  const kind = b.look === 'secondary' ? 'secondary' : 'primary';
  // Its own colors go through the brand's rules: the text that reads on its background, no border unless asked.
  const c = brand.button[kind];
  const own = brandButton({ ...brand, button: { ...brand.button, [kind]: { bg: b.bg ?? c.bg, color: b.color ?? (b.bg ? null : c.color), border: b.border ?? c.border } } }, p, kind, over);
  const look = {
    ...own,
    borderWidth: b.borderWidth ?? own.borderWidth,
    border: own.border === 'transparent' && b.borderWidth ? own.color : own.border,
    radius: b.radius ?? own.radius,
    height: b.height ?? own.height,
    size: b.size ?? own.size,
    family: b.family ?? own.family,
    weight: b.weight ?? own.weight,
  };
  return b.look === 'link' ? { ...look, bg: 'transparent', color: b.color ?? p.ink, borderWidth: 0, height: b.height ?? 44 } : look;
}

/** The room above a block when it has none set: the buttons and what goes with them stay together. */
export function welcomeGap(prev: WelcomeBlock | undefined, b: WelcomeBlock): number {
  if (b.space !== null) return b.space;
  if (!prev) return 0;
  const small = (x: WelcomeBlock) => x.type === 'text' && x.doc.every((n) => n.kind === 'p' && (n.size ?? WELCOME_TYPE.p.size) <= 13);
  if (prev.type === 'button' && b.type === 'button') return prev.look === 'link' || b.look === 'link' ? 4 : 12;
  if ((prev.type === 'button' && small(b)) || (small(prev) && b.type === 'button')) return 12;
  if (prev.type === 'button' || b.type === 'button') return 28;
  return small(prev) || small(b) ? 12 : 20;
}

/** Whether what is behind the text is dark or light; null when it is the phone's own mode. */
export function welcomeTone(w: Pick<Welcome, 'background'>, picture: boolean): 'light' | 'dark' | null {
  const { color, layer } = w.background;
  // A picture counts as dark unless a light layer covers it.
  if (picture) return layer.opacity >= 40 && !isDark(layer.color) ? 'light' : 'dark';
  return color ? (isDark(color) ? 'dark' : 'light') : null;
}

/** The picture's box on the screen (`aspect` is its width by its height). */
export function welcomePicture(screen: { w: number; h: number }, aspect: number, b: WelcomeBackground) {
  const [a, c] = [screen.w, screen.h * aspect];
  const width = b.size === 'cover' ? Math.max(a, c) : b.size === 'contain' ? Math.min(a, c) : (screen.w * b.pct) / 100;
  const height = width / aspect;
  return { width, height, left: ((screen.w - width) * b.x) / 100, top: ((screen.h - height) * b.y) / 100 };
}

/** The shade, top to bottom: [how far down, how strong], strongest behind the blocks. */
const SHADE: Record<Welcome['position'], [at: number, strength: number][]> = {
  bottom: [[0, 0.45], [0.2, 0.05], [0.4, 0.15], [0.65, 0.75], [1, 0.92]],
  center: [[0, 0.5], [0.3, 0.65], [0.7, 0.65], [1, 0.6]],
  top: [[0, 0.8], [0.5, 0.7], [0.8, 0.15], [1, 0.4]],
};
export function welcomeLayer(w: Pick<Welcome, 'background' | 'position'>): { at: number; opacity: number }[] {
  const { kind, opacity } = w.background.layer;
  const stops = kind === 'flat' ? ([[0, 1], [1, 1]] as [number, number][]) : SHADE[w.position];
  return stops.map(([at, strength]) => ({ at, opacity: Math.round(strength * opacity * 10) / 1000 }));
}
export const welcomeLayerCss = (w: Pick<Welcome, 'background' | 'position'>) =>
  `linear-gradient(${welcomeLayer(w)
    .map((s) => `${withAlpha(w.background.layer.color, s.opacity)} ${s.at * 100}%`)
    .join(',')})`;
