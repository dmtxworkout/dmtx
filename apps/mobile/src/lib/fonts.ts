// The typefaces the brand can use. The app ships with two; the ones of the
// catalog and the uploaded in the portal are downloaded once and kept on the phone. A face is registered
// under its own name, and `faceName` says which one draws a weight.
import * as Font from 'expo-font';
import { Directory, File, Paths } from 'expo-file-system';
import {
  Archivo_400Regular,
  Archivo_400Regular_Italic,
  Archivo_500Medium,
  Archivo_600SemiBold,
  Archivo_700Bold,
  Archivo_700Bold_Italic,
  Archivo_800ExtraBold,
  Archivo_900Black,
  Archivo_900Black_Italic,
} from '@expo-google-fonts/archivo';
import { IBMPlexMono_400Regular, IBMPlexMono_400Regular_Italic, IBMPlexMono_500Medium, IBMPlexMono_600SemiBold, IBMPlexMono_700Bold, IBMPlexMono_700Bold_Italic } from '@expo-google-fonts/ibm-plex-mono';
import { DEFAULT_FONT, pickFace, type BrandFont } from '@dmtx/schemas';
import { API_URL } from './auth';

export type AppFont = Pick<BrandFont, 'id' | 'family' | 'weight' | 'italic' | 'path'>;
interface Face {
  name: string;
  weight: number;
  italic: boolean;
  /** Shipped: the module. */
  module?: number;
  /** Any other: its path on the API. */
  path?: string;
}

const face = (name: string, module: number, weight: number, italic = false): Face => ({ name, module, weight, italic });
/** The same faces as `BUILT_IN_FONTS` (@dmtx/schemas), which the portal chooses among. */
const SHIPPED: Record<string, Face[]> = {
  Archivo: [
    face('Archivo_400Regular', Archivo_400Regular, 400),
    face('Archivo_500Medium', Archivo_500Medium, 500),
    face('Archivo_600SemiBold', Archivo_600SemiBold, 600),
    face('Archivo_700Bold', Archivo_700Bold, 700),
    face('Archivo_800ExtraBold', Archivo_800ExtraBold, 800),
    face('Archivo_900Black', Archivo_900Black, 900),
    face('Archivo_400Regular_Italic', Archivo_400Regular_Italic, 400, true),
    face('Archivo_700Bold_Italic', Archivo_700Bold_Italic, 700, true),
    face('Archivo_900Black_Italic', Archivo_900Black_Italic, 900, true),
  ],
  'IBM Plex Mono': [
    face('IBMPlexMono_400Regular', IBMPlexMono_400Regular, 400),
    face('IBMPlexMono_500Medium', IBMPlexMono_500Medium, 500),
    face('IBMPlexMono_600SemiBold', IBMPlexMono_600SemiBold, 600),
    face('IBMPlexMono_700Bold', IBMPlexMono_700Bold, 700),
    face('IBMPlexMono_400Regular_Italic', IBMPlexMono_400Regular_Italic, 400, true),
    face('IBMPlexMono_700Bold_Italic', IBMPlexMono_700Bold_Italic, 700, true),
  ],
};

export interface Wanted {
  family: string;
  weight: number;
  italic?: boolean;
}
function faceOf({ family, weight, italic = false }: Wanted, fonts: AppFont[]): Face {
  const others = fonts.filter((f) => f.family === family).map((f): Face => ({ name: `brand-${f.id}`, weight: f.weight, italic: f.italic, path: f.path }));
  const list = SHIPPED[family] ?? (others.length ? others : SHIPPED[DEFAULT_FONT]!);
  return pickFace(list, weight, italic)!;
}
/** The name to draw with. One that couldn't be loaded (no connection the first time) is the shipped typeface. */
export function faceName(want: Wanted, fonts: AppFont[]): string {
  const f = faceOf(want, fonts);
  return f.module || Font.isLoaded(f.name) ? f.name : faceOf({ ...want, family: DEFAULT_FONT }, []).name;
}

const folder = () => new Directory(Paths.document, 'fonts');
const kept = (f: Face) => new File(folder(), f.path!.split('/').pop()!);

async function load(f: Face): Promise<void> {
  if (Font.isLoaded(f.name)) return;
  if (f.module) return Font.loadAsync(f.name, f.module);
  const file = kept(f);
  if (!file.exists) {
    folder().create({ intermediates: true, idempotent: true });
    await File.downloadFileAsync(`${API_URL}${f.path}`, file, { idempotent: true });
  }
  await Font.loadAsync(f.name, file.uri);
}
/** Loads what is about to be drawn; one that fails is left for the next time. */
export async function loadFaces(want: Wanted[], fonts: AppFont[]): Promise<void> {
  const faces = new Map(want.map((w) => faceOf(w, fonts)).map((f) => [f.name, f]));
  // The default in the same weights too: it stands in for one that fails.
  for (const w of want) {
    const f = faceOf({ ...w, family: DEFAULT_FONT }, []);
    faces.set(f.name, f);
  }
  await Promise.all([...faces.values()].map((f) => load(f).catch(() => undefined)));
}
/** Files of typefaces no longer in use. */
export function dropOldFonts(fonts: AppFont[]) {
  try {
    const current = new Set(fonts.map((f) => f.path.split('/').pop()));
    if (folder().exists) for (const f of folder().list()) if (f instanceof File && !current.has(f.name)) f.delete();
  } catch {
    // They only take room.
  }
}
