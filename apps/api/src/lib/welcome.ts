import { eq } from 'drizzle-orm';
import { type Database, welcomeSettings } from '@dmtx/db';
import { DEFAULT_WELCOME, type Welcome } from '@dmtx/schemas';

/** The app's welcome screen: the admin's, else the default until one is saved. */
export async function getWelcome(db: Database): Promise<Welcome> {
  const [row] = await db.select().from(welcomeSettings).where(eq(welcomeSettings.id, 'default')).limit(1);
  return row ? { ...row.screen, imageAssetId: row.imageAssetId } : DEFAULT_WELCOME;
}

export async function saveWelcome(db: Database, { imageAssetId, ...screen }: Welcome) {
  await db
    .insert(welcomeSettings)
    .values({ id: 'default', screen, imageAssetId })
    .onConflictDoUpdate({ target: welcomeSettings.id, set: { screen, imageAssetId, updatedAt: new Date() } });
}
