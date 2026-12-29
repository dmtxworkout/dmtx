import { createRoute, z } from '@hono/zod-openapi';
import { and, count, eq, sql } from 'drizzle-orm';
import { brandFonts } from '@dmtx/db';
import { BRAND_FONT_MAX_BYTES, BRAND_FONTS_MAX, BUILT_IN_FONTS, CATALOG_FONTS, brandFontSchema, brandSchema, catalogSource, fontFamilySchema, uploadBrandFontSchema } from '@dmtx/schemas';
import { familiesInUse, getBrand, listBrandFonts, saveBrand } from '../lib/brand';
import { createApp } from '../lib/openapi';
import { getWelcome } from '../lib/welcome';
import { requireAdmin } from '../middleware/auth';

const json = <T extends z.ZodType>(schema: T) => ({ 'application/json': { schema } });
const errorSchema = z.object({ error: z.string() });

/** The app's brand, as the portal edits it (the app reads it at `/api/app/brand`, without a session). */
export const brandRoute = createApp();
brandRoute.use('*', requireAdmin);

brandRoute.openapi(
  createRoute({ method: 'get', path: '/', tags: ['brand'], responses: { 200: { description: 'Marca', content: json(brandSchema) } } }),
  async (c) => c.json(await getBrand(c.get('db')), 200),
);

brandRoute.openapi(
  createRoute({ method: 'put', path: '/', tags: ['brand'], request: { body: { content: json(brandSchema) } }, responses: { 200: { description: 'Guardada', content: json(brandSchema) } } }),
  async (c) => {
    await saveBrand(c.get('db'), c.req.valid('json'));
    return c.json(await getBrand(c.get('db')), 200);
  },
);

brandRoute.openapi(
  createRoute({ method: 'get', path: '/fonts', tags: ['brand'], responses: { 200: { description: 'Tipografías subidas', content: json(z.array(brandFontSchema)) } } }),
  async (c) => c.json(await listBrandFonts(c.get('db')), 200),
);

/** What the file is, by its first bytes: TrueType, or OpenType with CFF outlines. Nothing else opens on the phones. */
function fontFormat(bytes: Uint8Array): 'ttf' | 'otf' | null {
  const tag = [...bytes.slice(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return tag === '00010000' || tag === '74727565' ? 'ttf' : tag === '4f54544f' ? 'otf' : null;
}

// One face. The same family, weight and style again takes the place of the one there was, with a new id: phones keep the files by id.
brandRoute.openapi(
  createRoute({
    method: 'post',
    path: '/fonts',
    tags: ['brand'],
    request: { body: { content: json(uploadBrandFontSchema) } },
    responses: { 201: { description: 'Subida', content: json(z.array(brandFontSchema)) }, 400: { description: 'Archivo inválido', content: json(errorSchema) } },
  }),
  async (c) => {
    const db = c.get('db');
    const { data, ...face } = c.req.valid('json');
    let bytes: Buffer;
    try {
      bytes = Buffer.from(data, 'base64');
    } catch {
      return c.json({ error: 'No se pudo leer el archivo' }, 400);
    }
    const format = fontFormat(bytes);
    if (!format) return c.json({ error: 'El archivo no es una fuente TTF u OTF' }, 400);
    if (bytes.length > BRAND_FONT_MAX_BYTES) return c.json({ error: 'El archivo pesa más de 3 MB' }, 400);
    if ([...Object.keys(BUILT_IN_FONTS), ...Object.keys(CATALOG_FONTS)].some((f) => f.toLowerCase() === face.family.toLowerCase())) return c.json({ error: `«${face.family}» ya está en la lista de tipografías. Ponle otro nombre.` }, 400);
    const [n] = await db.select({ n: count() }).from(brandFonts);
    if ((n?.n ?? 0) >= BRAND_FONTS_MAX) return c.json({ error: `Caben ${BRAND_FONTS_MAX} archivos. Elimina alguno antes.` }, 400);
    const values = { ...face, format, sizeBytes: bytes.length, data: bytes.toString('base64') };
    await db.batch([
      db.delete(brandFonts).where(and(eq(brandFonts.family, face.family), eq(brandFonts.weight, face.weight), eq(brandFonts.italic, face.italic))),
      db.insert(brandFonts).values(values),
    ]);
    return c.json(await listBrandFonts(db), 201);
  },
);

// A whole typeface, or one of its faces (`id`). The last one of a typeface in use stays: what uses it is changed first.
brandRoute.openapi(
  createRoute({
    method: 'delete',
    path: '/fonts',
    tags: ['brand'],
    request: { query: z.object({ family: fontFamilySchema, id: z.uuid().optional() }) },
    responses: { 200: { description: 'Eliminada', content: json(z.array(brandFontSchema)) }, 409: { description: 'En uso', content: json(errorSchema) } },
  }),
  async (c) => {
    const db = c.get('db');
    const { family, id } = c.req.valid('query');
    const [brand, welcome, [left]] = await Promise.all([
      getBrand(db),
      getWelcome(db),
      db.select({ n: sql<number>`count(*) filter (where ${brandFonts.id} is distinct from ${id ?? null})`.mapWith(Number) }).from(brandFonts).where(eq(brandFonts.family, family)),
    ]);
    const where = familiesInUse(brand, welcome).get(family);
    if (where && (!id || !left?.n)) return c.json({ error: `«${family}» se usa en ${where}. Elige otra tipografía ahí y guarda antes de eliminarla.` }, 409);
    await db.delete(brandFonts).where(and(eq(brandFonts.family, family), id ? eq(brandFonts.id, id) : undefined));
    return c.json(await listBrandFonts(db), 200);
  },
);

/** The font files themselves, public: the app downloads them before anyone signs in, and the portal draws with them. A file never changes under its id. */
export const fontFilesRoute = createApp();
fontFilesRoute.get('/:file', async (c) => {
  const id = c.req.param('file').replace(/\.(ttf|otf)$/, '');
  const headers = (format: string) => ({ 'content-type': `font/${format}`, 'cache-control': 'public, max-age=31536000, immutable', 'cross-origin-resource-policy': 'cross-origin' });
  const source = catalogSource(id);
  if (source) {
    // Cloudflare keeps it: the npm mirror is asked once.
    const file = await fetch(source, { cf: { cacheEverything: true, cacheTtl: 31536000 } });
    return file.ok ? new Response(file.body, { headers: headers('ttf') }) : c.text('No disponible', 502);
  }
  if (!z.uuid().safeParse(id).success) return c.text('No encontrado', 404);
  const [row] = await c.get('db').select({ data: brandFonts.data, format: brandFonts.format }).from(brandFonts).where(eq(brandFonts.id, id)).limit(1);
  if (!row) return c.text('No encontrado', 404);
  return new Response(Buffer.from(row.data, 'base64'), { headers: headers(row.format) });
});
