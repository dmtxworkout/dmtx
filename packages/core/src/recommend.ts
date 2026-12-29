// What to put in front of a member: scored by what they do in the app, with room
// for things outside it. The API gathers the signals; the arithmetic is here.

export type PieceKind = 'workout' | 'program' | 'skill';

/** Something published. `key` is `kind:id`; a rutina of a program or a skill counts as that program or skill. */
export interface Piece {
  key: string;
  kind: PieceKind;
  /** 0 to 2; null when it says none. */
  difficulty: number | null;
  ageDays: number;
  /** The body zones it mainly works. */
  zones: string[];
}

export interface MemberSignals {
  /** Finished sessions, by piece. */
  trained: { key: string; daysAgo: number }[];
  liked: string[];
  /** Started and left, with no finished session since. */
  halfway: { key: string; daysAgo: number }[];
  opened: { key: string; times: number; daysAgo: number }[];
  /** Zones asked for in a search, by name or filter. */
  searchedZones: { zone: string; daysAgo: number }[];
  /** Pieces whose name was searched for. */
  searched: { key: string; daysAgo: number }[];
  /** What they follow now, and what they followed, left or completed. */
  following: string[];
  followed: string[];
  /** How much people like them train each piece. */
  popularity: Map<string, number>;
  /** What they have half-way on the phone right now: it has its own place on the home, so it is not offered. */
  inProgress: string | null;
  /** The difficulty that suits them, 0 to 2. */
  level: number | null;
}

/** Why a piece is there: up to `trained` it is about this member (`seen`: it works what they have been opening); `other` is only something to discover. */
export type Why = 'halfway' | 'opened' | 'searched' | 'seen' | 'liked' | 'trained' | 'popular' | 'new' | 'other';
export interface Suggestion {
  key: string;
  why: Why;
}

export interface Recommendations {
  /** The top spot. */
  hero: Suggestion | null;
  /** What should interest them, best first, without what they already do. */
  forYou: Suggestion[];
  /** Everything of each kind: two they should like, one to discover, and so on. */
  order: Record<PieceKind, string[]>;
  /** Unlike what they do; and the latest. Empty while the catalog is too small for rows of their own. */
  different: string[];
  fresh: string[];
}

const HALF_LIFE_DAYS = 30;
const RECENT_DAYS = 14;
const NEW_DAYS = 30;
const ROW = 12;
/** A row of its own needs this many pieces, out of a catalog this large. */
const MIN_ROW = 4;
const MIN_CATALOG = 12;
/** How much of what they lean to a piece has to work to count as theirs. */
const MATCH = 0.25;
/** What they did with the piece itself, and what it has in common with the rest of what they do. */
const DIRECT = ['halfway', 'opened', 'searched'] as const;
const ALIKE = ['searched', 'seen', 'liked', 'trained'] as const;

const decay = (daysAgo: number) => 0.5 ** (Math.max(0, daysAgo) / HALF_LIFE_DAYS);

/** A number from 0 to 1 that is always the same for the same text (FNV-1a). */
function chance(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h / 0xffffffff;
}

/** `seed`: who and which day it is, so what there is to discover changes from one day to the next, not on every visit. */
export function recommend(pieces: Piece[], s: MemberSignals, seed: string): Recommendations {
  const byKey = new Map(pieces.map((p) => [p.key, p]));

  // How much they lean to each zone, and what says so.
  type Source = (typeof ALIKE)[number];
  const lean = new Map<string, Record<Source, number>>();
  let total = 0;
  const add = (zones: string[], source: Source, weight: number) => {
    for (const z of zones) {
      const w = lean.get(z) ?? { searched: 0, seen: 0, liked: 0, trained: 0 };
      w[source] += weight;
      total += weight;
      lean.set(z, w);
    }
  };
  const zonesOf = (key: string) => byKey.get(key)?.zones ?? [];
  for (const t of s.trained) add(zonesOf(t.key), 'trained', decay(t.daysAgo));
  for (const key of s.liked) add(zonesOf(key), 'liked', 2);
  for (const h of s.halfway) add(zonesOf(h.key), 'seen', decay(h.daysAgo));
  for (const o of s.opened) add(zonesOf(o.key), 'seen', 0.3 * Math.min(o.times, 5) * decay(o.daysAgo));
  for (const z of s.searchedZones) add([z.zone], 'searched', 1.5 * decay(z.daysAgo));

  const halfway = new Map(s.halfway.map((h) => [h.key, h.daysAgo]));
  const opened = new Map(s.opened.map((o) => [o.key, o]));
  const searched = new Map<string, number>();
  for (const x of s.searched) searched.set(x.key, Math.min(x.daysAgo, searched.get(x.key) ?? Infinity));
  const mostPopular = Math.max(0, ...pieces.map((p) => s.popularity.get(p.key) ?? 0));

  const scored = pieces.map((p) => {
    const parts: Record<Exclude<Why, 'other'>, number> = { halfway: 0, opened: 0, searched: 0, seen: 0, liked: 0, trained: 0, popular: 0, new: 0 };
    const left = halfway.get(p.key);
    if (left !== undefined) parts.halfway = 3 * decay(left);
    const seen = opened.get(p.key);
    // Opening something once says little.
    if (seen && seen.times > 1) parts.opened = (1 + Math.min(1, (seen.times - 2) / 4)) * decay(seen.daysAgo);
    const looked = searched.get(p.key);
    if (looked !== undefined) parts.searched = 2 * decay(looked);
    const direct = parts.halfway + parts.opened + parts.searched;

    let match = 0;
    if (total > 0)
      for (const z of p.zones) {
        const w = lean.get(z);
        if (!w) continue;
        for (const source of ALIKE) {
          // Over the root of how many it works: a full-body piece is not everyone's best match.
          const share = w[source] / total / Math.sqrt(p.zones.length);
          match += share;
          parts[source] += 3 * share;
        }
      }
    parts.popular = mostPopular > 0 ? (s.popularity.get(p.key) ?? 0) / mostPopular : 0;
    parts.new = 0.5 * Math.max(0, 1 - p.ageDays / NEW_DAYS);

    const fit = s.level === null || p.difficulty === null ? 1 : [1, 0.75, 0.4][Math.abs(p.difficulty - s.level)]!;
    const personal = direct > 0 || match >= MATCH;
    const among: Exclude<Why, 'other'>[] = direct > 0 ? [...DIRECT] : personal ? [...ALIKE] : ['popular', 'new'];
    const best = among.reduce((a, b) => (parts[b] > parts[a] ? b : a));
    return {
      piece: p,
      key: p.key,
      personal,
      why: (parts[best] > 0 ? best : 'other') as Why,
      score: Object.values(parts).reduce((a, b) => a + b, 0) * fit,
      discovery: (parts.popular + parts.new + 0.5 * chance(`${seed}:${p.key}`)) * fit,
    };
  });
  type Scored = (typeof scored)[number];
  const byScore = (a: Scored, b: Scored) => b.score - a.score || a.piece.ageDays - b.piece.ageDays;
  const byDiscovery = (a: Scored, b: Scored) => b.discovery - a.discovery;
  const pick = ({ key, why }: Scored): Suggestion => ({ key, why });

  const following = new Set(s.following);
  const involved = new Set([...s.following, ...s.followed]);
  // Done these days: something else, unless they left it half-way since.
  const recent = new Set(s.trained.filter((t) => t.daysAgo <= RECENT_DAYS && !halfway.has(t.key)).map((t) => t.key));
  const liked = new Set(s.liked);
  const offered = scored.filter((x) => x.key !== s.inProgress && !involved.has(x.key) && !recent.has(x.key) && !liked.has(x.key)).sort(byScore);

  const top = offered[0] ?? scored.filter((x) => x.key !== s.inProgress && !following.has(x.key)).sort(byScore)[0] ?? [...scored].sort(byScore)[0];

  // Best first, never more than two of a kind in a row while there is another kind.
  const queue = offered.filter((x) => x.personal && x !== top);
  const forYou: Scored[] = [];
  while (queue.length && forYou.length < ROW) {
    const [a, b] = forYou.slice(-2);
    const same = a && b && a.piece.kind === b.piece.kind ? a.piece.kind : null;
    const next = Math.max(0, queue.findIndex((x) => x.piece.kind !== same));
    forYou.push(...queue.splice(next, 1));
  }

  const orderOf = (kind: PieceKind): string[] => {
    const all = scored.filter((x) => x.piece.kind === kind);
    // A skill under way is picked up from its row; a program has its own place on the home («Te toca»).
    const first = kind === 'skill' ? all.filter((x) => following.has(x.key)).sort(byScore) : [];
    const last = all.filter((x) => !first.includes(x) && (involved.has(x.key) || recent.has(x.key))).sort(byScore);
    const rest = all.filter((x) => !first.includes(x) && !last.includes(x));
    const theirs = rest.filter((x) => x.personal).sort(byScore);
    const others = rest.filter((x) => !x.personal).sort(byDiscovery);
    const mixed: Scored[] = [];
    while (theirs.length || others.length) mixed.push(...theirs.splice(0, 2), ...others.splice(0, 1));
    return [...first, ...mixed, ...last].map((x) => x.key);
  };

  const row = (xs: Scored[]) => (pieces.length >= MIN_CATALOG && xs.length >= MIN_ROW ? xs.slice(0, ROW).map((x) => x.key) : []);
  const isNew = scored.filter((x) => x.piece.ageDays <= NEW_DAYS && !involved.has(x.key)).sort((a, b) => a.piece.ageDays - b.piece.ageDays);

  return {
    hero: top ? pick(top) : null,
    forYou: forYou.map(pick),
    order: { workout: orderOf('workout'), program: orderOf('program'), skill: orderOf('skill') },
    // With nothing known about them, everything is a discovery already.
    different: row(total > 0 ? offered.filter((x) => !x.personal && x !== top && !opened.has(x.key)).sort(byDiscovery) : []),
    // While most of the catalog is new, being new says nothing.
    fresh: isNew.length <= pieces.length / 2 ? row(isNew) : [],
  };
}
