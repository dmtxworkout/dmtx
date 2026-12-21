import { integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { bodyPartEnum, muscleZoneEnum, primaryId, timestamps } from './_shared';
import { mediaAssets } from './media';

/** A muscle tag, e.g. "Bíceps", in a body zone (Brazos): the app browses rutinas by zone and muscle. */
export const muscles = pgTable('muscles', {
  id: primaryId(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  zone: muscleZoneEnum(),
  // Other names people search it by ("isquios"); only the name is ever shown.
  aliases: jsonb().$type<string[]>().notNull().default([]),
  // What lights up on the drawn body when something works it.
  bodyPart: bodyPartEnum(),
  position: integer().notNull().default(0),
  ...timestamps,
});

export const equipment = pgTable('equipment', {
  id: primaryId(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  iconAssetId: uuid().references(() => mediaAssets.id, { onDelete: 'set null' }),
  position: integer().notNull().default(0),
  ...timestamps,
});

/**
 * A variant tag: how or where a rutina is done («Gym», «Casa», «Hotel»…),
 * created by an admin. A rutina's variant carries any number (`workoutVariantTags`); the
 * catalog filters by it, and a rutina with several variants labels each by its
 * tags so the member picks the one for where they are.
 */
export const variants = pgTable('variants', {
  id: primaryId(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  position: integer().notNull().default(0),
  ...timestamps,
});
