import type { FormatConfig, WorkoutFormat } from '@dmtx/schemas';
import { estimateDurationSeconds, type DurationGroup } from '../duration';
import { formatHeader } from './serialize';

/**
 * The derived caches a block carries (`workout_blocks` / `saved_blocks`):
 * recomputed from its own content whenever it changes, read through the link
 * by the rutinas that share a saved block.
 */
export interface BlockCaches {
  /** The first part's format («AMRAP»); null for a plain sequence or a video-only block. */
  format: WorkoutFormat | null;
  /** The class video's length when it has one, else the text's estimate (whole minutes); null for an empty block. */
  durationSeconds: number | null;
  hasVideo: boolean;
  isGuided: boolean;
}

export function blockCaches(input: {
  format: WorkoutFormat | null | undefined;
  groups: DurationGroup[];
  /** The class video's length in seconds; null when the block has no video (or its length is unknown yet). */
  videoSeconds?: number | null;
  hasVideo?: boolean;
}): BlockCaches {
  const isGuided = input.groups.length > 0;
  const hasVideo = input.hasVideo ?? input.videoSeconds != null;
  const estimate = isGuided ? estimateDurationSeconds(input.groups) : null;
  return {
    format: isGuided ? (input.format ?? null) : null,
    durationSeconds: input.videoSeconds ?? estimate,
    hasVideo,
    isGuided,
  };
}

/**
 * What a block node is headed by when it has no name: its first part's header
 * («Circuito · 4 rondas», «AMRAP 12 min»), «Clase en video» for a video-only
 * block, or null when it is a plain list of exercises.
 */
export function blockHeading(groups: { kind: string; format?: WorkoutFormat | null; formatConfig?: FormatConfig | null }[], hasVideo: boolean): string | null {
  const part = groups.find((g) => g.kind === 'part' && g.format);
  if (part?.format) return formatHeader(part.format, part.formatConfig ?? null).replace(/^(\S+(?: time)?)\s+(.+)$/i, '$1 · $2');
  return hasVideo && !groups.length ? 'Clase en video' : null;
}

/** The equipment a block needs: the union of its exercises', in first-use order. */
export function deriveEquipment(exerciseIds: string[], equipmentOf: (exerciseId: string) => string[]): string[] {
  const out: string[] = [];
  for (const id of exerciseIds) for (const e of equipmentOf(id)) if (!out.includes(e)) out.push(e);
  return out;
}
