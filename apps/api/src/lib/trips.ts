import type { BatchItem } from 'drizzle-orm/batch';
import type { Database } from '@dmtx/db';

/*
 * Every query is an HTTP request to the database of its own (the Neon HTTP
 * driver), so what a save costs is how many it waits for one after the other.
 * Writes that belong together go in one request; work on things that don't
 * touch each other runs at once.
 */

export type Write = BatchItem<'pg'>;

/** Run these writes in order in a single request, as one transaction: all of them happen or none does. */
export async function writeTogether(db: Database, writes: Write[]): Promise<void> {
  const [first, ...rest] = writes;
  if (first) await db.batch([first, ...rest]);
}

/** Do this for every item at once. If some fail, the first error is thrown once the rest are done, so nothing is still being written when the answer goes out. */
export async function forAll<T, R>(items: T[], fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const results = await Promise.allSettled(items.map(fn));
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
  return results.map((r) => (r as PromiseFulfilledResult<Awaited<R>>).value);
}
