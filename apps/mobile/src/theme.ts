import { useColorScheme } from 'react-native';

/**
 * DMTX mobile palettes: the app follows the phone's light or dark mode. The
 * Tailwind tokens (`bg-bg`, `text-ink`…) switch by themselves (CSS variables in
 * global.css, kept in step with these); where a raw color is needed (icons,
 * SVG, navigation) components read it with `useColors()`.
 */
const dark = {
  bg: '#0d0d0f',
  surface: '#16161b',
  surface2: '#1e1e25',
  surface3: '#22222a',
  line: '#26262e',
  line2: '#1a1a20',
  ink: '#f2f2f4',
  ink2: '#b8b8c0',
  ink3: '#8b8b93',
  ink4: '#6d6d75',
  accent: '#d1502a',
  accentHover: '#bd4522',
  success: '#4c9c6b',
  /** A liked heart: the accent. */
  like: '#d1502a',
  white: '#ffffff',
  /** A picture or video still loading. */
  placeholder: '#1c1c21',
};

const light: typeof dark = {
  bg: '#ffffff',
  surface: '#f5f5f7',
  surface2: '#ececf0',
  surface3: '#e4e4ea',
  line: '#e0e0e6',
  line2: '#eeeef2',
  ink: '#111114',
  ink2: '#3e3e46',
  ink3: '#6b6b74',
  ink4: '#9a9aa2',
  accent: '#d1502a',
  accentHover: '#bd4522',
  success: '#3f8a5c',
  like: '#d1502a',
  white: '#ffffff',
  placeholder: '#ececf0',
};

export type Palette = typeof dark;
export const palettes = { dark, light };

export function useColors(): Palette {
  return useColorScheme() === 'light' ? light : dark;
}
