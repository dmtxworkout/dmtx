import type { FontFace } from './brand';

// The typefaces to choose from besides the app's own two: open-license ones from
// Google Fonts. They aren't inside the app: a phone downloads, from our API
// (`/fuentes`), only the faces the brand is written in. The API gets each file
// from the npm package it is published in, at the version fixed here.

export type FontKind = 'sans' | 'display' | 'serif' | 'mono';
export const FONT_KIND_LABEL: Record<FontKind, string> = { sans: 'Sin serifa', display: 'Condensadas y de impacto', serif: 'Con serifa', mono: 'Monoespaciadas' };

const span = (from: number, to: number) => Array.from({ length: (to - from) / 100 + 1 }, (_, i) => from + i * 100);
/** `italic`: every weight has its italic too. */
export const CATALOG_FONTS: Record<string, { kind: FontKind; version: string; weights: number[]; italic: boolean }> = {
  'Barlow': { kind: 'sans', version: '0.4.1', weights: span(100, 900), italic: true },
  'DM Sans': { kind: 'sans', version: '0.4.2', weights: span(100, 900), italic: true },
  'Figtree': { kind: 'sans', version: '0.4.1', weights: span(300, 900), italic: true },
  'Inter': { kind: 'sans', version: '0.4.3', weights: span(100, 900), italic: true },
  'Kanit': { kind: 'sans', version: '0.4.1', weights: span(100, 900), italic: true },
  'Lato': { kind: 'sans', version: '0.4.1', weights: [100, 300, 400, 700, 900], italic: true },
  'League Spartan': { kind: 'sans', version: '0.4.2', weights: span(100, 900), italic: false },
  'Lexend': { kind: 'sans', version: '0.4.1', weights: span(100, 900), italic: false },
  'Manrope': { kind: 'sans', version: '0.4.3', weights: span(200, 800), italic: false },
  'Montserrat': { kind: 'sans', version: '0.4.2', weights: span(100, 900), italic: true },
  'Nunito': { kind: 'sans', version: '0.4.2', weights: span(200, 900), italic: true },
  'Open Sans': { kind: 'sans', version: '0.4.2', weights: span(300, 800), italic: true },
  'Outfit': { kind: 'sans', version: '0.4.3', weights: span(100, 900), italic: false },
  'Plus Jakarta Sans': { kind: 'sans', version: '0.4.2', weights: span(200, 800), italic: true },
  'Poppins': { kind: 'sans', version: '0.4.1', weights: span(100, 900), italic: true },
  'Raleway': { kind: 'sans', version: '0.4.2', weights: span(100, 900), italic: true },
  'Roboto': { kind: 'sans', version: '0.4.3', weights: span(100, 900), italic: true },
  'Rubik': { kind: 'sans', version: '0.4.2', weights: span(300, 900), italic: true },
  'Sora': { kind: 'sans', version: '0.4.2', weights: span(100, 800), italic: false },
  'Space Grotesk': { kind: 'sans', version: '0.4.1', weights: span(300, 700), italic: false },
  'Urbanist': { kind: 'sans', version: '0.4.2', weights: span(100, 900), italic: true },
  'Work Sans': { kind: 'sans', version: '0.4.2', weights: span(100, 900), italic: true },
  'Anton': { kind: 'display', version: '0.4.2', weights: [400], italic: false },
  'Archivo Black': { kind: 'display', version: '0.4.1', weights: [400], italic: false },
  'Archivo Narrow': { kind: 'display', version: '0.4.2', weights: span(400, 700), italic: true },
  'Barlow Condensed': { kind: 'display', version: '0.4.1', weights: span(100, 900), italic: true },
  'Bebas Neue': { kind: 'display', version: '0.4.1', weights: [400], italic: false },
  'Oswald': { kind: 'display', version: '0.4.2', weights: span(200, 700), italic: false },
  'Russo One': { kind: 'display', version: '0.4.1', weights: [400], italic: false },
  'Saira Condensed': { kind: 'display', version: '0.4.1', weights: span(100, 900), italic: false },
  'Teko': { kind: 'display', version: '0.4.1', weights: span(300, 700), italic: false },
  'DM Serif Display': { kind: 'serif', version: '0.4.2', weights: [400], italic: true },
  'Lora': { kind: 'serif', version: '0.4.2', weights: span(400, 700), italic: true },
  'Playfair Display': { kind: 'serif', version: '0.4.2', weights: span(400, 900), italic: true },
  'DM Mono': { kind: 'mono', version: '0.4.2', weights: span(300, 500), italic: true },
  'JetBrains Mono': { kind: 'mono', version: '0.4.1', weights: span(100, 800), italic: true },
  'Roboto Mono': { kind: 'mono', version: '0.4.2', weights: span(100, 700), italic: true },
  'Space Mono': { kind: 'mono', version: '0.4.2', weights: [400, 700], italic: true },
};

const FACE: Record<number, string> = { 100: '100Thin', 200: '200ExtraLight', 300: '300Light', 400: '400Regular', 500: '500Medium', 600: '600SemiBold', 700: '700Bold', 800: '800ExtraBold', 900: '900Black' };
export interface CatalogFace extends FontFace {
  id: string;
  family: string;
  /** Where it is downloaded from, on the API. */
  path: string;
}
/** Every face of a typeface of the catalog; none if it isn't there. */
export function catalogFaces(family: string): CatalogFace[] {
  const f = Object.hasOwn(CATALOG_FONTS, family) ? CATALOG_FONTS[family]! : null;
  if (!f) return [];
  return (f.italic ? [false, true] : [false]).flatMap((italic) =>
    f.weights.map((weight) => {
      const id = `${family.replaceAll(' ', '')}_${FACE[weight]}${italic ? '_Italic' : ''}`;
      return { id, family, weight, italic, path: `/fuentes/${id}.ttf` };
    }),
  );
}
/** Where the API gets a face from, by its id; null if it isn't in the catalog. */
export function catalogSource(id: string): string | null {
  for (const [family, { version }] of Object.entries(CATALOG_FONTS))
    if (catalogFaces(family).some((f) => f.id === id)) return `https://cdn.jsdelivr.net/npm/@expo-google-fonts/${family.toLowerCase().replaceAll(' ', '-')}@${version}/${id.slice(id.indexOf('_') + 1)}/${id}.ttf`;
  return null;
}
