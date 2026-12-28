import { createContext, useContext } from 'react';
import { DEFAULT_BRAND, brandPalette, type BrandPalette } from '@dmtx/schemas';

/**
 * The app's colors: the brand's (set in the portal's «Marca»), in the phone's
 * light or dark mode. The Tailwind tokens (`bg-bg`, `text-ink`…) follow them by
 * themselves (CSS variables, lib/brand.tsx); where a raw color is needed
 * (icons, SVG, navigation) components read it with `useColors()`.
 */
export interface Palette extends BrandPalette {
  /** On pictures and videos. */
  white: string;
}
export const paletteOf = (p: BrandPalette): Palette => ({ ...p, white: '#ffffff' });

export const PaletteContext = createContext<Palette>(paletteOf(brandPalette(DEFAULT_BRAND, 'dark')));

export function useColors(): Palette {
  return useContext(PaletteContext);
}
