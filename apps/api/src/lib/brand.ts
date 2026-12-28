import { asc, eq } from 'drizzle-orm';
import { type Database, brandFonts, brandSettings } from '@dmtx/db';
import { DEFAULT_BRAND, type Brand, type BrandFont, type Welcome } from '@dmtx/schemas';

/** The app's brand: the admin's, else the one the app ships with. */
export async function getBrand(db: Database): Promise<Brand> {
  const [row] = await db.select().from(brandSettings).where(eq(brandSettings.id, 'default')).limit(1);
  if (!row) return DEFAULT_BRAND;
  const { brand, logoAssetId, logoDarkAssetId, markAssetId, markDarkAssetId } = row;
  return { ...brand, logoAssetId, logoDarkAssetId, markAssetId, markDarkAssetId };
}

export async function saveBrand(db: Database, { logoAssetId, logoDarkAssetId, markAssetId, markDarkAssetId, ...brand }: Brand) {
  const values = { brand, logoAssetId, logoDarkAssetId, markAssetId, markDarkAssetId };
  await db
    .insert(brandSettings)
    .values({ id: 'default', ...values })
    .onConflictDoUpdate({ target: brandSettings.id, set: { ...values, updatedAt: new Date() } });
}

const { id, family, weight, italic, fileName, sizeBytes, format } = brandFonts;
/** The faces uploaded, without their files. */
export async function listBrandFonts(db: Database): Promise<BrandFont[]> {
  const rows = await db.select({ id, family, weight, italic, fileName, sizeBytes, format }).from(brandFonts).orderBy(asc(family), asc(weight), asc(italic));
  return rows.map(({ format: ext, ...r }) => ({ ...r, path: `/fuentes/${r.id}.${ext}` }));
}

/** The typefaces the brand and the welcome screen use, each with where. */
export function familiesInUse(b: Brand, w: Welcome): Map<string, string> {
  const used = new Map<string, string>();
  const add = (name: string | null | undefined, where: string) => name && !used.has(name) && used.set(name, where);
  add(b.fonts.heading.family, 'los títulos');
  add(b.fonts.body.family, 'el texto');
  add(b.fonts.detail.family, 'los datos y etiquetas');
  add(b.button.family, 'los botones');
  for (const block of w.blocks) {
    if (block.type === 'button') add(block.family, 'la pantalla de bienvenida');
    else for (const p of block.doc.flatMap((n) => (n.kind === 'list' ? n.items : [n]))) add(p.family, 'la pantalla de bienvenida');
  }
  return used;
}
