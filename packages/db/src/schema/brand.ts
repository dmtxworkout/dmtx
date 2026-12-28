import { boolean, integer, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { BrandStyle } from '@dmtx/schemas';
import { primaryId, timestamps } from './_shared';
import { mediaAssets } from './media';

const image = () => uuid().references(() => mediaAssets.id, { onDelete: 'set null' });

/** The app's brand (one row, id `default`); its pictures apart, so the library knows they are used. */
export const brandSettings = pgTable('brand_settings', {
  id: text('id').primaryKey().default('default'),
  brand: jsonb().$type<BrandStyle>().notNull(),
  logoAssetId: image(),
  logoDarkAssetId: image(),
  markAssetId: image(),
  markDarkAssetId: image(),
  ...timestamps,
});

/** The typefaces uploaded: a file per face. They are few and small, so the file itself is here (base64). */
export const brandFonts = pgTable(
  'brand_fonts',
  {
    id: primaryId(),
    family: text().notNull(),
    weight: integer().notNull(),
    italic: boolean().notNull(),
    fileName: text().notNull(),
    sizeBytes: integer().notNull(),
    format: text().$type<'ttf' | 'otf'>().notNull(),
    data: text().notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex('brand_fonts_face').on(t.family, t.weight, t.italic)],
);
