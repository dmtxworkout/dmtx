'use client';

// The brand in the portal: what the app is drawn with, for the previews. The
// app's own typefaces come with the page; the catalog's and the uploaded ones are
// declared from their files on the API (the browser only asks for what it draws). A weight or an italic there isn't is shown with the
// nearest face, never faked, as on the phone.
import type { CSSProperties } from 'react';
import { Archivo, IBM_Plex_Mono } from 'next/font/google';
import { useQuery } from '@tanstack/react-query';
import { BUILT_IN_FONTS, CATALOG_FONTS, DEFAULT_FONT, FONT_KIND_LABEL, FONT_WEIGHT_LABEL, catalogFaces, pickFace, type Brand, type BrandFont, type FontFace, type FontKind } from '@dmtx/schemas';
import { API_URL, api } from '@/lib/api';

const archivo = Archivo({ subsets: ['latin'], style: ['normal', 'italic'], preload: false, display: 'swap' });
const plexMono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500', '600', '700'], style: ['normal', 'italic'], preload: false, display: 'swap' });
const BUILT_IN_CSS: Record<string, string> = { Archivo: archivo.style.fontFamily, 'IBM Plex Mono': plexMono.style.fontFamily };

const NONE: BrandFont[] = [];
export function useBrandFonts() {
  return useQuery({ queryKey: ['brand-fonts'], queryFn: () => api.brand.fonts(), staleTime: 5 * 60_000 }).data ?? NONE;
}
export const useBrand = () => useQuery({ queryKey: ['brand'], queryFn: () => api.brand.get(), refetchOnWindowFocus: false });

/** Apart from any font of the same name installed on this computer. */
const cssName = (family: string) => `'dmtx ${family.replace(/['\\]/g, '')}'`;
const CATALOG = Object.fromEntries(Object.keys(CATALOG_FONTS).map((f) => [f, catalogFaces(f)]));
const CATALOG_FACES = Object.values(CATALOG).flat();
export function BrandFontFaces({ fonts }: { fonts: BrandFont[] }) {
  return (
    <style>
      {[...CATALOG_FACES, ...fonts].map((f) => `@font-face{font-family:${cssName(f.family)};font-weight:${f.weight};font-style:${f.italic ? 'italic' : 'normal'};font-display:swap;src:url('${API_URL}${f.path}')}`).join('\n')}
    </style>
  );
}

export const facesOf = (family: string, fonts: BrandFont[]): FontFace[] => BUILT_IN_FONTS[family] ?? CATALOG[family] ?? fonts.filter((f) => f.family === family);
/** The CSS family; one no longer there is the default. */
export const cssFamily = (family: string, fonts: BrandFont[]) => BUILT_IN_CSS[family] ?? (CATALOG[family] || fonts.some((f) => f.family === family) ? cssName(family) : BUILT_IN_CSS[DEFAULT_FONT]!);
export function fontCss(family: string, weight: number, fonts: BrandFont[], italic = false): CSSProperties {
  const list = facesOf(family, fonts);
  const face = pickFace(list.length ? list : BUILT_IN_FONTS[DEFAULT_FONT]!, weight, italic);
  return { fontFamily: cssFamily(family, fonts), fontWeight: face?.weight ?? weight, fontStyle: face?.italic ? 'italic' : 'normal', fontSynthesis: 'none' };
}

const KIND: Record<string, FontKind> = { Archivo: 'sans', 'IBM Plex Mono': 'mono', ...Object.fromEntries(Object.entries(CATALOG_FONTS).map(([f, { kind }]) => [f, kind])) };
const BY_KIND = (Object.keys(FONT_KIND_LABEL) as FontKind[]).map((kind) => [FONT_KIND_LABEL[kind], Object.keys(KIND).filter((f) => KIND[f] === kind).sort()] as const);
/** The typefaces to choose from, each written in itself: the brand's first (away from its own page), then the uploaded ones and the rest by kind. */
export const familyOptions = (fonts: BrandFont[], brand?: Brand) => {
  const seen = new Set<string>();
  const group = (name: string, families: readonly string[]) =>
    families.filter((f) => !seen.has(f) && seen.add(f)).map((value) => ({ value, group: name, label: <span style={{ fontFamily: cssFamily(value, fonts), fontSynthesis: 'none' }}>{value}</span> }));
  const b = brand?.fonts;
  return [...group('Marca', b ? [b.heading.family, b.body.family, b.detail.family, ...[brand.button.primary.family, brand.button.secondary.family].filter((f) => f !== null)] : []), ...group('Tus tipografías', fonts.map((f) => f.family)), ...BY_KIND.flatMap(([name, families]) => group(name, families))];
};
/** The weights a typeface has. */
export const weightOptions = (family: string, fonts: BrandFont[]) =>
  [...new Set(facesOf(family, fonts).filter((f, _, all) => !f.italic || all.every((x) => x.italic)).map((f) => f.weight))].sort((a, b) => a - b).map((w) => ({ value: String(w), label: FONT_WEIGHT_LABEL[w] ?? String(w) }));
/** The weight shown as chosen: the one that is really drawn. */
export const drawnWeight = (family: string, weight: number, fonts: BrandFont[]) => String(pickFace(facesOf(family, fonts), weight, false)?.weight ?? weight);
