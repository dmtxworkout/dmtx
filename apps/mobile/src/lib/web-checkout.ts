// The subscription pages on the web, opened from the app in an in-app browser
// (packages/auth/src/web-handoff.ts): the member arrives signed in, and when the
// page is done the server redirects to RETURN, which closes the sheet by itself —
// back where they were, as if they never left.
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { authClient } from './auth';

/** The app's own link the web comes back to (a route too, for Android's deep link). */
const RETURN = 'suscripcion-lista';

/** The page could not even be asked for: no network (or the API is down). */
export class OfflineError extends Error {
  constructor() {
    super('Sin conexión. Para suscribirte necesitas conexión a internet.');
    this.name = 'OfflineError';
  }
}

/**
 * Open a subscription page. Resolves with the `status` the page came back with,
 * or null when the member closed the sheet. Access is read from `/me` afterwards,
 * never from this.
 */
export async function openOnWeb(path: '/pagar' | '/cuenta'): Promise<string | null> {
  const returnUrl = Linking.createURL(RETURN);
  let handoff: { data: { url: string } | null; error: { message?: string } | null };
  try {
    handoff = await authClient.$fetch<{ url: string }>('/web-handoff/create', {
      method: 'POST',
      body: { path, returnUrl },
    });
  } catch {
    // An answer from the server comes back as `error`; a throw is the request not getting through.
    throw new OfflineError();
  }
  const { data, error } = handoff;
  if (error || !data) throw new Error(error?.message ?? 'No pudimos abrir la página. Intenta de nuevo.');
  // The link signs in by itself, so Safari's cookies aren't needed — and without
  // them iOS skips its «wants to use … to sign in» prompt.
  const result = await WebBrowser.openAuthSessionAsync(data.url, returnUrl, { preferEphemeralSession: true });
  if (result.type !== 'success') return null;
  return new URL(result.url).searchParams.get('status');
}
