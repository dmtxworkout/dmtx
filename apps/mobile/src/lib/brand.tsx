// The brand set in the portal («Marca»): colors, typefaces, buttons and logo,
// for the whole app. The last one is kept on the phone, so the app opens with it
// at once (offline too); what changed meanwhile comes in while it is in use.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { View, useColorScheme } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { vars } from 'nativewind';
import { DEFAULT_BRAND, appBrandSchema, brandButton, brandPalette, rgbChannels, type AppBrand, type ButtonKind, type ButtonLook, type Mode } from '@dmtx/schemas';
import { api } from './api';
import { dropOldFonts, faceName, loadFaces, type Wanted } from './fonts';
import { kept } from './kept';
import { PaletteContext, paletteOf } from '../theme';

const SHIPPED: AppBrand = { brand: DEFAULT_BRAND, fonts: [], images: { logo: null, logoDark: null } };

const store = kept('brand.json', appBrandSchema);

/** The weights the app is written in, for each of the brand's typefaces. */
function roles({ brand }: AppBrand) {
  const { heading, body, detail } = brand.fonts;
  const of = (family: string, weight: number): Wanted => ({ family, weight });
  return {
    '--font-sans': of(body.family, 400),
    '--font-medium': of(body.family, 500),
    '--font-semibold': of(body.family, 600),
    '--font-bold': of(body.family, 700),
    '--font-heading': of(heading.family, heading.weight),
    // The smaller headings, a step lighter.
    '--font-subheading': of(heading.family, Math.max(100, heading.weight - 100)),
    '--font-mono': of(detail.family, 400),
    '--font-mono-medium': of(detail.family, 500),
    '--font-mono-semibold': of(detail.family, 600),
  };
}

/** The buttons', each with its own: they are drawn by name (`faceName`), not by a class. */
const buttonFaces = ({ brand }: AppBrand): Wanted[] => [brand.button.primary, brand.button.secondary].map(({ family, weight }) => ({ family: family ?? brand.fonts.body.family, weight }));

const BrandContext = createContext<AppBrand>(SHIPPED);
export const useAppBrand = () => useContext(BrandContext);

/** Nothing shows until there is a brand to draw with: the kept one, or the first time what the API says (the shipped one if it takes long). */
export function BrandProvider({ children, onReady }: { children: ReactNode; onReady: () => void }) {
  const mode: Mode = useColorScheme() === 'light' ? 'light' : 'dark';
  const q = useQuery({
    queryKey: ['brand'],
    queryFn: () => api.brand(),
    initialData: store.read,
    initialDataUpdatedAt: 0,
    staleTime: 60_000,
    retry: false,
    networkMode: 'always',
  });
  const next = q.data ?? (q.isError ? SHIPPED : null);

  // It is put on once its typefaces are loaded, all at once.
  const [drawn, setDrawn] = useState<AppBrand | null>(null);
  useEffect(() => {
    if (!next) return;
    let left = false;
    void loadFaces([...Object.values(roles(next)), ...buttonFaces(next)], next.fonts).then(() => {
      if (left) return;
      setDrawn(next);
      if (next === SHIPPED) return;
      store.write(next);
      dropOldFonts(next.fonts);
    });
    return () => {
      left = true;
    };
  }, [next]);
  const ready = !!drawn;
  useEffect(() => {
    if (ready) onReady();
  }, [ready, onReady]);

  const theme = useMemo(() => {
    if (!drawn) return null;
    const p = brandPalette(drawn.brand, mode);
    const colors: [string, string][] = [
      ['--bg', p.bg],
      ['--surface', p.surface],
      ['--surface-2', p.surface2],
      ['--surface-3', p.surface3],
      ['--line', p.line],
      ['--line-2', p.line2],
      ['--ink', p.ink],
      ['--ink-2', p.ink2],
      ['--ink-3', p.ink3],
      ['--ink-4', p.ink4],
      ['--accent', p.accent],
      ['--accent-hover', p.accentHover],
      ['--on-accent', p.onAccent],
      ['--success', p.success],
      ['--placeholder', p.placeholder],
    ];
    const faces = Object.entries(roles(drawn)).map(([k, want]) => [k, faceName(want, drawn.fonts)] as const);
    return { palette: paletteOf(p), style: vars(Object.fromEntries([...colors.map(([k, hex]) => [k, rgbChannels(hex)] as const), ...faces])) };
  }, [drawn, mode]);

  if (!drawn || !theme) return null;
  return (
    <BrandContext.Provider value={drawn}>
      <PaletteContext.Provider value={theme.palette}>
        <View style={[{ flex: 1, backgroundColor: theme.palette.bg }, theme.style]}>{children}</View>
      </PaletteContext.Provider>
    </BrandContext.Provider>
  );
}

/** The brand's button on the app's pages, and the name of its typeface. */
export function useButtonLook(kind: ButtonKind): ButtonLook & { face: string } {
  const { brand, fonts } = useAppBrand();
  const palette = useContext(PaletteContext);
  const look = brandButton(brand, palette, kind);
  return { ...look, face: faceName(look, fonts) };
}

/** The text's typeface in a weight, where a class can't be used. */
export function useTextFace(weight: number): string {
  const { brand, fonts } = useAppBrand();
  return faceName({ family: brand.fonts.body.family, weight }, fonts);
}
