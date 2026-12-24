import type { workouts } from '@dmtx/db';
import type { WorkoutVariant } from '@dmtx/schemas';

/**
 * A rutina's content as a short fingerprint: everything the builders write
 * into it, so an edit can tell whether the rutina is still the one it started
 * from. A linked saved block counts as the link, not its content (that is
 * edited apart). Status and difficulty count only where they are the rutina's
 * own (listed); one written in a skill takes its name, description and cover
 * from the level, so those don't count either.
 */
export async function contentVersion(w: typeof workouts.$inferSelect, extraMuscleIds: string[], variants: WorkoutVariant[]): Promise<string> {
  const content = [
    w.ownerSkillId && !w.listed ? null : [w.name, w.description || null, w.thumbnailAssetId, w.posterAssetId, w.thumbnailCrop ?? null, w.posterCrop ?? null],
    w.listed ? [w.status, w.difficulty] : null,
    [...extraMuscleIds].sort(),
    variants.map((v) => [v.id, v.tags.map((t) => t.id).sort(), v.blocks.map((b) => [b.id, b.section, b.name, ...(b.savedBlockId ? [b.savedBlockId] : [null, b.sourceText, b.videoAssetId, b.goals])])]),
  ];
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(content)));
  return [...new Uint8Array(hash)].slice(0, 16).map((x) => x.toString(16).padStart(2, '0')).join('');
}
