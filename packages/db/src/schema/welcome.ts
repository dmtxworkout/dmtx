import { jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import type { Welcome } from '@dmtx/schemas';
import { timestamps } from './_shared';

/** The app's welcome screen (one row, id `default`), built in the admin. Its pictures are by id inside it: the library looks for them there. */
export const welcomeSettings = pgTable('welcome_settings', {
  id: text('id').primaryKey().default('default'),
  screen: jsonb().$type<Welcome>().notNull(),
  ...timestamps,
});
