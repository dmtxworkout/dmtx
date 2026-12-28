// What a font file says of itself: its typeface, weight and style, read in the
// browser from the file's own tables, so uploading one needs nothing typed.
import { BRAND_FONT_MAX_BYTES } from '@dmtx/schemas';

export interface FontFileInfo {
  family: string;
  weight: number;
  italic: boolean;
  /** Every weight in one file: the phone draws only the one it opens with. */
  variable: boolean;
}

/** The weight in the name of a family that doesn't separate it («Montserrat SemiBold»). */
const STYLE_WORDS = /[\s-]+(thin|hairline|(extra|ultra)[\s-]?light|light|regular|normal|book|medium|(semi|demi)[\s-]?bold|(extra|ultra)[\s-]?bold|bold|black|heavy|italic|oblique)$/i;

export async function readFontFile(file: File): Promise<FontFileInfo> {
  if (file.size > BRAND_FONT_MAX_BYTES) throw new Error('Pesa más de 3 MB');
  const d = new DataView(await file.arrayBuffer());
  const tag = (at: number) => String.fromCharCode(d.getUint8(at), d.getUint8(at + 1), d.getUint8(at + 2), d.getUint8(at + 3));
  const kind = d.byteLength > 12 ? tag(0) : '';
  if (kind === 'wOFF' || kind === 'wOF2') throw new Error('Es una fuente para páginas web (WOFF). Sube la versión TTF u OTF.');
  if (kind !== 'OTTO' && kind !== 'true' && !(d.byteLength > 12 && d.getUint32(0) === 0x00010000)) throw new Error('No es una fuente TTF u OTF');
  try {
    const tables = new Map<string, number>();
    for (let i = 0; i < d.getUint16(4); i++) tables.set(tag(12 + i * 16), d.getUint32(12 + i * 16 + 8));

    const os2 = tables.get('OS/2');
    const weight = os2 === undefined ? 400 : Math.min(900, Math.max(100, Math.round(d.getUint16(os2 + 4) / 100) * 100));
    const italic = os2 !== undefined && (d.getUint16(os2 + 62) & 1) === 1;

    // The typeface's own name (16) when it has one, else the plain family (1).
    const names = new Map<number, string>();
    const at = tables.get('name');
    if (at !== undefined) {
      const text = at + d.getUint16(at + 4);
      for (let i = 0; i < d.getUint16(at + 2); i++) {
        const r = at + 6 + i * 12;
        const [platform, id, length, offset] = [d.getUint16(r), d.getUint16(r + 6), d.getUint16(r + 8), d.getUint16(r + 10)];
        if ((id !== 1 && id !== 16) || (names.has(id) && platform !== 3)) continue;
        const bytes = new Uint8Array(d.buffer, text + offset, length);
        names.set(id, new TextDecoder(platform === 1 ? 'latin1' : 'utf-16be').decode(bytes).trim());
      }
    }
    let family = names.get(16) || names.get(1) || file.name.replace(/\.[^.]+$/, '');
    while (!names.get(16) && STYLE_WORDS.test(family)) family = family.replace(STYLE_WORDS, '');
    return { family: family.slice(0, 60), weight, italic, variable: tables.has('fvar') };
  } catch {
    throw new Error('El archivo está dañado');
  }
}

export function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(new Error('No se pudo leer el archivo'));
    r.readAsDataURL(file);
  });
}
