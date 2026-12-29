// What an address of Cloudflare Stream says. A signed one carries a token in the
// video's place, which changes each time it is asked for: the video's id and
// when the token expires are read from it.

function videoSegment(url: string): { uid: string; expires: number | null } | null {
  const segment = /cloudflarestream\.com\/([^/]+)\//.exec(url)?.[1];
  if (!segment) return null;
  const payload = segment.split('.')[1];
  if (!payload) return { uid: segment, expires: null };
  try {
    const { sub, exp } = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: string; exp?: number };
    return sub ? { uid: sub, expires: exp ? exp * 1000 : null } : null;
  } catch {
    return null;
  }
}

/** The video behind an address, the same one however it was signed. */
export const videoUid = (url: string): string | null => videoSegment(url)?.uid ?? null;

/** The address stops working within `ms` (or already has). */
export function expiresWithin(url: string, ms: number): boolean {
  const expires = videoSegment(url)?.expires;
  return expires != null && expires < Date.now() + ms;
}
