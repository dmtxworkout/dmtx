import { jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import type { Welcome } from '@dmtx/schemas';
import { timestamps } from './_shared';
import { mediaAssets } from './media';

/** The app's welcome screen (one row, id `default`), built in the admin; its picture apart, so the library knows it is used. */
export const welcomeSettings = pgTable('welcome_settings', {
  id: text('id').primaryKey().default('default'),
  screen: jsonb().$type<Omit<Welcome, 'imageAssetId'>>().notNull(),
  imageAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  ...timestamps,
});
