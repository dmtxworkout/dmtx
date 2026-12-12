import type { WorkoutDetail } from './types';

/**
 * A rutina's main section may be written in SEGMENTS («== Fuerza ==» in the
 * editor): the pieces of a training the member does and logs one at a time
 * (strength, then a metcon, then accessory work). What is written under one
 * segment, formats included, plays in one go; a rutina with no header is one
 * segment. A segment may come in VERSIONS («== Metcon · Escalada ==»): the
 * member picks one on the rutina screen. The app calls segments «bloques».
 */
export interface Segment {
  index: number;
  label: string | null;
  /** «Fuerza», or «Bloque 2» when it has no name. */
  name: string;
  /** It has text of its own besides its versions (shown as «Principal» among them). */
  base: boolean;
  /** Its versions, as written («Escalada», «RX»). */
  variants: string[];
  /** The video class of its own text, when it has one. */
  video: SegmentVideo | null;
  /** The class of each of its versions that has one, by name. */
  variantVideos: Record<string, SegmentVideo>;
  /** Trained already: from this program day, or today on a rutina of its own. */
  done: boolean;
  /** The user's last session of it, when there is one. */
  lastLogId: string | null;
}

export type SegmentVideo = NonNullable<NonNullable<WorkoutDetail['segments']>[number]['video']>;

/** A version to pick on a segment: null is the segment's own text («Principal»). */
export interface SegmentVersion {
  variant: string | null;
  name: string;
}

const sameDay = (iso: string | null | undefined, now = new Date()) => {
  if (!iso) return false;
  const d = new Date(iso);
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
};

/** The segments as the rutina lists them (from the API, or from the blocks of a copy saved before the API said). */
export function segmentsOf(w: WorkoutDetail, programDayId: string | null = null): Segment[] {
  const listed =
    w.segments ??
    (() => {
      const out = new Map<number, { label: string | null; base: boolean; variants: string[] }>();
      for (const b of w.blocks) {
        if ((b.section ?? 'main') !== 'main') continue;
        const i = b.segmentIndex ?? 0;
        const s = out.get(i) ?? { label: b.segmentLabel ?? null, base: false, variants: [] };
        if (b.segmentVariant) {
          if (!s.variants.includes(b.segmentVariant)) s.variants.push(b.segmentVariant);
        } else s.base = true;
        out.set(i, s);
      }
      return [...out.entries()].sort((a, b) => a[0] - b[0]).map(([index, s]) => ({ index, ...s, video: null, variantVideos: {} }));
    })();
  const logs = w.lastLogs ?? [];
  return listed.map((s) => {
    const mine = logs.filter((l) => (l.segmentIndex ?? 0) === s.index);
    // A session of the whole rutina (saved before segments existed) counts for every segment.
    const whole = logs.filter((l) => l.segmentIndex == null && listed.length > 1);
    const done = programDayId
      ? [...mine, ...whole].some((l) => l.programDayId === programDayId)
      : [...mine, ...whole].some((l) => sameDay(l.completedAt ?? l.startedAt));
    return {
      index: s.index,
      label: s.label,
      name: s.label ?? `Bloque ${s.index + 1}`,
      base: s.base ?? true,
      variants: s.variants ?? [],
      video: s.video ?? null,
      variantVideos: s.variantVideos ?? {},
      done,
      lastLogId: mine[0]?.id ?? null,
    };
  });
}

/** Several segments: the rutina screen lists them, and each one plays and logs on its own. */
export const hasSegments = (w: WorkoutDetail) => segmentsOf(w).length > 1;

/** The first segment not done yet (to start, or to log), else the first one. */
export const nextSegment = (segments: Segment[]) => segments.find((s) => !s.done) ?? segments[0] ?? null;

/** The versions a segment offers, the segment's own text first; empty when it has only one way to be done. */
export function versionsOf(seg: Segment): SegmentVersion[] {
  if (!seg.variants.length) return [];
  return [...(seg.base ? [{ variant: null, name: 'Principal' }] : []), ...seg.variants.map((v) => ({ variant: v, name: v }))];
}

/** The version a segment opens on when none was picked: its own text, else its first version. */
export const defaultVersion = (seg: Segment): string | null => (seg.base || !seg.variants.length ? null : (seg.variants[0] ?? null));

/** The class video of a segment in one version (null: the segment's own text). */
export const segmentVideo = (seg: Segment, variant: string | null): SegmentVideo | null => (variant ? (seg.variantVideos[variant] ?? null) : seg.video);

/** A segment has a class in some version (its row offers it, and the download takes it). */
export const hasSegmentVideo = (seg: Segment) => !!seg.video || Object.keys(seg.variantVideos).length > 0;

/**
 * The rutina cut down to one segment, in one version: its main blocks only,
 * plus the warm-up when this is the first segment of the day (`warmup`) and
 * the stretch when it is the last one left (`cooldown`). `segment` marks the
 * copy, for the session it saves (`segmentFields`).
 */
export function scopeToSegment(
  w: WorkoutDetail,
  index: number,
  opts: { warmup: boolean; cooldown: boolean; variant?: string | null },
): WorkoutDetail {
  const segments = segmentsOf(w);
  const seg = segments.find((s) => s.index === index) ?? segments[0];
  if (!seg) return w;
  const variant = opts.variant === undefined ? defaultVersion(seg) : opts.variant;
  // One segment with no versions: the rutina as it is.
  if (segments.length < 2 && !seg.variants.length && !seg.video) return w;
  // The class of the version played takes the main video's place (none when it has no class).
  const v = segmentVideo(seg, variant);
  return {
    ...w,
    segment: { index: seg.index, label: seg.label, variant },
    hasVideo: !!v,
    videoUrl: v?.url ?? null,
    videoDurationSeconds: v?.durationSeconds ?? null,
    videoAspect: v?.aspect ?? null,
    videoCaptions: v?.captions ?? false,
    videoPending: v?.pending ?? false,
    blocks: w.blocks.filter((b) => {
      const section = b.section ?? 'main';
      if (section === 'main') return (b.segmentIndex ?? 0) === seg.index && (b.segmentVariant ?? null) === variant;
      if (section === 'warmup') return opts.warmup;
      if (section === 'cooldown') return opts.cooldown;
      return true;
    }),
    warmupVideoUrl: opts.warmup ? w.warmupVideoUrl : null,
    cooldownVideoUrl: opts.cooldown ? w.cooldownVideoUrl : null,
  };
}

/** The segment (and version) a rutina copy was cut to, as the session saves it (nothing on a rutina with one). */
export const segmentFields = (w: WorkoutDetail) =>
  w.segment
    ? { segmentIndex: w.segment.index, segmentLabel: w.segment.label, segmentVariant: w.segment.variant ?? null }
    : {};

/** «Fuerza», «Bloque 2», «Metcon · Escalada»: a session's segment for a row or a title; null on a rutina with one segment. */
export const segmentName = (s: { segmentIndex?: number | null; segmentLabel?: string | null; segmentVariant?: string | null }) => {
  if (s.segmentIndex == null) return null;
  const name = s.segmentLabel ?? `Bloque ${s.segmentIndex + 1}`;
  return s.segmentVariant ? `${name} · ${s.segmentVariant}` : name;
};
