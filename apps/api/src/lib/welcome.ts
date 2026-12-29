import { eq } from 'drizzle-orm';
import { type Database, welcomeSettings } from '@dmtx/db';
import { DEFAULT_WELCOME, type Welcome } from '@dmtx/schemas';

/** The app's welcome screen: the admin's, else the default until one is saved. */
export async function getWelcome(db: Database): Promise<Welcome> {
  const [row] = await db.select().from(welcomeSettings).where(eq(welcomeSettings.id, 'default')).limit(1);
  return row?.screen ?? DEFAULT_WELCOME;
}

export async function saveWelcome(db: Database, screen: Welcome) {
  await db
    .insert(welcomeSettings)
    .values({ id: 'default', screen })
    .onConflictDoUpdate({ target: welcomeSettings.id, set: { screen, updatedAt: new Date() } });
}
