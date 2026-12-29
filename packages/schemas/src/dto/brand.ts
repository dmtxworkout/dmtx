import { z } from 'zod';
import { uuidSchema } from '../common';

// The app's brand, as the portal sets it («Marca»): its colors, typefaces,
// buttons and logo. The app reads it when it opens and draws everything with
// it. What is worked out from it (the grays of each mode, the face of a font
// for a weight, a button's look) lives here, so the portal's previews and the
// app come out the same.

export const hexSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color inválido');

// --- Colors -------------------------------------------------------------------

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
/** «209 80 42»: the shape the app's CSS variables take. */
export const rgbChannels = (hex: string) => rgb(hex).join(' ');
export const withAlpha = (hex: string, alpha: number) => `rgba(${rgb(hex).join(',')},${Math.round(alpha * 1000) / 1000})`;
/** `a` with `part` (0–1) of `b` in it. */
export function mixHex(a: string, b: string, part: number): string {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i]! - v) * part).toString(16).padStart(2, '0')).join('')}`;
}
/** Whether white reads better than black on it (WCAG luminance, leaning to white on the saturated colors). */
export function isDark(hex: string): boolean {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.36;
}
export const readableOn = (hex: string) => (isDark(hex) ? '#ffffff' : '#111114');

// --- Fonts --------------------------------------------------------------------

export const FONT_WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const;
export const FONT_WEIGHT_LABEL: Record<number, string> = { 100: 'Fina', 200: 'Extraligera', 300: 'Ligera', 400: 'Normal', 500: 'Media', 600: 'Seminegrita', 700: 'Negrita', 800: 'Extranegrita', 900: 'Negra' };
const weightSchema = z.number().int().min(100).max(900).multipleOf(100);
/** A typeface by its name: one the app ships with, one of the catalog (font-catalog.ts), or one uploaded. */
export const fontFamilySchema = z.string().trim().min(1).max(60);

export interface FontFace {
  weight: number;
  italic: boolean;
}
const faces = (upright: number[], italic: number[]): FontFace[] => [...upright.map((weight) => ({ weight, italic: false })), ...italic.map((weight) => ({ weight, italic: true }))];
/** What the app has inside; it downloads any other. */
export const BUILT_IN_FONTS: Record<string, FontFace[]> = {
  Archivo: faces([400, 500, 600, 700, 800, 900], [400, 700, 900]),
  'IBM Plex Mono': faces([400, 500, 600, 700], [400, 700]),
};
export const DEFAULT_FONT = 'Archivo';

/** The face drawn for a weight: the same one or the nearest there is (the phone doesn't fake a bold or an italic). */
export function pickFace<T extends FontFace>(list: T[], weight: number, italic: boolean): T | undefined {
  const same = list.filter((f) => f.italic === italic);
  return [...(same.length ? same : list)].sort((a, b) => Math.abs(a.weight - weight) - Math.abs(b.weight - weight) || (weight >= 600 ? b.weight - a.weight : a.weight - b.weight))[0];
}

export const BRAND_FONT_MAX_BYTES = 3 * 1024 * 1024;
export const BRAND_FONTS_MAX = 40;
/** One uploaded file: a face of a typeface. */
export const brandFontSchema = z.object({
  id: uuidSchema,
  family: fontFamilySchema,
  weight: weightSchema,
  italic: z.boolean(),
  fileName: z.string(),
  sizeBytes: z.number().int(),
  /** Where it is downloaded from, on the API. */
  path: z.string(),
});
export type BrandFont = z.infer<typeof brandFontSchema>;
export const uploadBrandFontSchema = z.object({
  family: fontFamilySchema,
  weight: weightSchema,
  italic: z.boolean(),
  fileName: z.string().trim().min(1).max(200),
  /** The .ttf or .otf file, in base64. */
  data: z.string().min(1).max(Math.ceil(BRAND_FONT_MAX_BYTES / 3) * 4),
});
export type UploadBrandFont = z.infer<typeof uploadBrandFontSchema>;

// --- The phone's modes --------------------------------------------------------

export type Mode = 'light' | 'dark';
/**
 * Colors and pictures are set for both of the phone's modes at once; what the dark one has
 * of its own is apart, in `dark`, over the rest. A key that isn't there is as in the light one.
 */
export function inMode<T extends { dark?: object }>(x: T, mode: Mode): Omit<T, 'dark'> {
  const { dark, ...base } = x;
  return (mode === 'dark' ? { ...base, ...dark } : base) as Omit<T, 'dark'>;
}
/** A change made while looking at a mode: in the dark one, `keys` change only there (and what ends up as in the light one is no longer its own). */
export function putInMode<T extends object>(x: T, mode: Mode, keys: readonly string[], patch: Partial<Omit<T, 'dark'>>): T {
  if (mode === 'light') return { ...x, ...patch };
  const { dark: before, ...base } = x as Record<string, unknown> & { dark?: Record<string, unknown> };
  const dark = { ...before };
  for (const [k, v] of Object.entries(patch)) {
    if (!keys.includes(k)) base[k] = v;
    else if (JSON.stringify(v) === JSON.stringify(base[k])) delete dark[k];
    else dark[k] = v;
  }
  return { ...base, ...(Object.keys(dark).length > 0 && { dark }) } as T;
}

// --- The brand ----------------------------------------------------------------

/** A color left at null is worked out: the accent, or what reads on it. */
const buttonColorsSchema = z.object({ bg: hexSchema.nullable(), color: hexSchema.nullable(), border: hexSchema.nullable() });
export type ButtonColors = z.infer<typeof buttonColorsSchema>;
/** The brand's two: the one that stands out and the one beside it, each placed by the app. */
export type ButtonKind = 'primary' | 'secondary';
/** How round the corners are: the four alike, or each its own (top left, top right, bottom right, bottom left). */
export const cornersSchema = (max: number) => {
  const corner = z.number().min(0).max(max);
  return z.union([corner, z.object({ tl: corner, tr: corner, br: corner, bl: corner })]);
};
export type Corners = z.infer<ReturnType<typeof cornersSchema>>;
export type FourCorners = Exclude<Corners, number>;
export const fourCorners = (r: Corners): FourCorners => (typeof r === 'number' ? { tl: r, tr: r, br: r, bl: r } : r);
/** One number again when they are all alike. */
export const joinCorners = (c: FourCorners): Corners => (c.tl === c.tr && c.tl === c.br && c.tl === c.bl ? c.tl : c);
/** As a style, of the web or of the app. `size`: what each is drawn at. */
export const cornersStyle = (r: Corners, size: (n: number) => number = (n) => n) => {
  const { tl, tr, br, bl } = fourCorners(r);
  return { borderTopLeftRadius: size(tl), borderTopRightRadius: size(tr), borderBottomRightRadius: size(br), borderBottomLeftRadius: size(bl) };
};
export const BUTTON_LIMITS = { radius: [0, 40], height: [36, 72], size: [11, 24], borderWidth: [0, 6] } as const;
const between = ([min, max]: readonly [number, number]) => z.number().min(min).max(max);
/** All of a button: its colors (the light mode's) and its shape and text (both's). */
const buttonStyleSchema = buttonColorsSchema.extend({
  radius: cornersSchema(BUTTON_LIMITS.radius[1]),
  height: between(BUTTON_LIMITS.height),
  size: between(BUTTON_LIMITS.size),
  borderWidth: between(BUTTON_LIMITS.borderWidth),
  /** Null: the text's. */
  family: fontFamilySchema.nullable(),
  weight: weightSchema,
});
export type ButtonStyle = z.infer<typeof buttonStyleSchema>;

export const brandSchema = z.object({
  accent: hexSchema,
  /** The background and the text of each mode; the grays between come from them. */
  light: z.object({ bg: hexSchema, ink: hexSchema }),
  /** With what it changes of the accent and of the buttons' colors: without it, they are the light one's. */
  dark: z.object({ bg: hexSchema, ink: hexSchema, accent: hexSchema.optional(), primary: buttonColorsSchema.partial().optional(), secondary: buttonColorsSchema.partial().optional() }),
  /** Offered first in every color picker of the portal. */
  colors: z.array(z.object({ name: z.string().trim().max(40), hex: hexSchema })).max(16),
  fonts: z.object({
    heading: z.object({ family: fontFamilySchema, weight: weightSchema }),
    body: z.object({ family: fontFamilySchema }),
    /** Labels, durations and other data. */
    detail: z.object({ family: fontFamilySchema }),
  }),
  button: z.object({ primary: buttonStyleSchema, secondary: buttonStyleSchema }),
  /** `Tint`: one flat color, the text's of each mode; otherwise the picture as it is, with its own for dark backgrounds if there is one. */
  logoTint: z.boolean(),
  logoAssetId: uuidSchema.nullable(),
  logoDarkAssetId: uuidSchema.nullable(),
});
export type Brand = z.infer<typeof brandSchema>;
/** All but its pictures: what the rest is worked out from. */
export const brandStyleSchema = brandSchema.omit({ logoAssetId: true, logoDarkAssetId: true });
export type BrandStyle = z.infer<typeof brandStyleSchema>;

/** A picture as the app gets it, and its width by its height. */
export const appPictureSchema = z.object({ url: z.string(), aspect: z.number().positive().nullable() });
export type AppPicture = z.infer<typeof appPictureSchema>;
const logoSchema = appPictureSchema.nullable();
/** What the app is drawn with (`GET /api/app/brand`): the brand, the typefaces it uses and doesn't ship with, and its logo. */
export const appBrandSchema = z.object({
  brand: brandStyleSchema,
  fonts: z.array(brandFontSchema.pick({ id: true, family: true, weight: true, italic: true, path: true }).extend({ id: z.string() })),
  images: z.object({ logo: logoSchema, logoDark: logoSchema }),
});
export type AppBrand = z.infer<typeof appBrandSchema>;

const BUTTON: ButtonStyle = { bg: null, color: null, border: null, radius: 12, height: 48, size: 15, borderWidth: 1, family: null, weight: 700 };
export const DEFAULT_BRAND: Brand = {
  accent: '#d1502a',
  light: { bg: '#ffffff', ink: '#111114' },
  dark: { bg: '#0d0d0f', ink: '#f2f2f4' },
  colors: [
    { name: 'Terracota', hex: '#d1502a' },
    { name: 'Negro', hex: '#111114' },
    { name: 'Blanco', hex: '#ffffff' },
  ],
  fonts: { heading: { family: 'Archivo', weight: 800 }, body: { family: 'Archivo' }, detail: { family: 'IBM Plex Mono' } },
  button: { primary: BUTTON, secondary: BUTTON },
  logoTint: true,
  logoAssetId: null,
  logoDarkAssetId: null,
};

// --- What is worked out from it -------------------------------------------------

export interface BrandPalette {
  /** The one its colors are of. */
  mode: Mode;
  bg: string;
  surface: string;
  surface2: string;
  surface3: string;
  line: string;
  line2: string;
  ink: string;
  ink2: string;
  ink3: string;
  ink4: string;
  accent: string;
  accentHover: string;
  /** What reads on the accent. */
  onAccent: string;
  success: string;
  /** A picture or video still loading. */
  placeholder: string;
}
type Grays = Omit<BrandPalette, 'mode' | 'accent' | 'accentHover' | 'onAccent' | 'success' | 'bg' | 'ink'>;
/** The grays drawn by hand for the original background and text. */
const ORIGINAL: Record<Mode, Grays> = {
  light: { surface: '#f5f5f7', surface2: '#ececf0', surface3: '#e4e4ea', line: '#e0e0e6', line2: '#eeeef2', ink2: '#3e3e46', ink3: '#6b6b74', ink4: '#9a9aa2', placeholder: '#ececf0' },
  dark: { surface: '#16161b', surface2: '#1e1e25', surface3: '#22222a', line: '#26262e', line2: '#1a1a20', ink2: '#b8b8c0', ink3: '#8b8b93', ink4: '#6d6d75', placeholder: '#1c1c21' },
};
/** The accent of a mode. */
export const brandAccent = (b: BrandStyle, mode: Mode): string => (mode === 'dark' && b.dark.accent) || b.accent;
export function brandPalette(b: BrandStyle, mode: Mode): BrandPalette {
  const { bg, ink } = b[mode];
  const accent = brandAccent(b, mode);
  const original = bg.toLowerCase() === DEFAULT_BRAND[mode].bg && ink.toLowerCase() === DEFAULT_BRAND[mode].ink;
  const on = (part: number) => mixHex(bg, ink, part);
  const grays: Grays = original
    ? ORIGINAL[mode]
    : { surface: on(0.04), surface2: on(0.08), surface3: on(0.105), line: on(0.125), line2: on(0.065), ink2: on(0.78), ink3: on(0.59), ink4: on(0.42), placeholder: on(0.08) };
  return { mode, bg, ink, ...grays, accent, accentHover: mixHex(accent, '#000000', 0.1), onAccent: readableOn(accent), success: mode === 'dark' ? '#4c9c6b' : '#3f8a5c' };
}

export interface ButtonLook {
  bg: string;
  color: string;
  border: string;
  borderWidth: number;
  radius: Corners;
  height: number;
  size: number;
  family: string;
  weight: number;
}
/** The colors set for one of the brand's buttons in a mode. */
export const brandButtonColors = (b: BrandStyle, mode: Mode, kind: ButtonKind): ButtonColors => {
  const { bg, color, border } = b.button[kind];
  return { bg, color, border, ...(mode === 'dark' && b.dark[kind]) };
};
/** A button of the brand on a page of that palette. `over`: on a picture, where the plain one is glassy. `c`: other colors than its own. */
export function brandButton(b: BrandStyle, p: BrandPalette, kind: ButtonKind, over = false, c: ButtonColors = brandButtonColors(b, p.mode, kind)): ButtonLook {
  const { radius, height, size, weight, borderWidth, family } = b.button[kind];
  const bg = c.bg ?? (kind === 'primary' ? p.accent : null);
  return {
    bg: bg ?? (over ? 'rgba(0,0,0,0.2)' : 'transparent'),
    color: c.color ?? (bg ? readableOn(bg) : p.ink),
    border: c.border ?? (kind === 'primary' || bg ? 'transparent' : over ? withAlpha(p.ink, 0.4) : p.line),
    borderWidth: c.border || !bg ? borderWidth : 0,
    radius,
    height,
    size,
    weight,
    family: family ?? b.fonts.body.family,
  };
}
