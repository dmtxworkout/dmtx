import type { BetterAuthPlugin } from 'better-auth';
import { createAuthEndpoint, sessionMiddleware } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { generateRandomString } from 'better-auth/crypto';
import * as z from 'zod';

/**
 * Hands the app's signed-in member to a web page (subscribing, managing the
 * subscription) without signing in again, and back to the app when done.
 *
 * 1. The app POSTs `/web-handoff/create` with the page and its own return link;
 *    it gets a link carrying a one-time code (single use, 5 minutes, only its
 *    hash is kept, in Better Auth's verification table).
 * 2. The app opens that link in an in-app browser (`openAuthSessionAsync`).
 *    `/web-handoff/redeem` spends the code, opens a web session of its own (the
 *    app's stays as it was), remembers the return link in a cookie and sends
 *    the browser to the page.
 * 3. When the page is done it goes to `/web-handoff/return`, which redirects to
 *    the app's link. iOS closes the sheet only on a redirect from the server,
 *    not on one from the page's script.
 */

const TTL_MS = 5 * 60 * 1000;
/** The pages a member can be handed to. */
const PATHS = ['/pagar', '/cuenta'];
const RETURN_COOKIE = 'dmtx_app_return';

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

const pageOf = (path: string) => (PATHS.some((p) => path === p || path.startsWith(`${p}?`) || path.startsWith(`${p}/`)) ? path : null);

export function webHandoff({ webOrigin, production }: { webOrigin: string; production: boolean }) {
  // The app's own scheme; Expo Go's links too while developing.
  const returnOk = (url: string) =>
    url.length <= 500 && !/[\s"'<>]/.test(url) && (url.startsWith('dmtx://') || (!production && url.startsWith('exp://')));

  return {
    id: 'web-handoff',
    endpoints: {
      createWebHandoff: createAuthEndpoint(
        '/web-handoff/create',
        {
          method: 'POST',
          use: [sessionMiddleware],
          body: z.object({ path: z.string(), returnUrl: z.string() }),
        },
        async (c) => {
          const path = pageOf(c.body.path);
          if (!path) throw c.error('BAD_REQUEST', { message: 'Página no permitida' });
          if (!returnOk(c.body.returnUrl)) throw c.error('BAD_REQUEST', { message: 'Enlace de regreso no permitido' });
          const code = `dmtx_wh_${generateRandomString(43)}`;
          await c.context.internalAdapter.createVerificationValue({
            identifier: `web-handoff:${await sha256(code)}`,
            value: JSON.stringify({ userId: c.context.session.user.id, path, returnUrl: c.body.returnUrl }),
            expiresAt: new Date(Date.now() + TTL_MS),
          });
          return c.json({ url: `${c.context.baseURL}/web-handoff/redeem?code=${encodeURIComponent(code)}` });
        },
      ),

      redeemWebHandoff: createAuthEndpoint(
        '/web-handoff/redeem',
        { method: 'GET', query: z.object({ code: z.string() }) },
        async (c) => {
          const spent = await c.context.internalAdapter.consumeVerificationValue(`web-handoff:${await sha256(c.query.code)}`);
          if (!spent || spent.expiresAt < new Date()) throw c.redirect(`${webOrigin}/pagar/vencido`);
          const { userId, path, returnUrl } = JSON.parse(spent.value) as { userId: string; path: string; returnUrl: string };
          const user = await c.context.internalAdapter.findUserById(userId);
          if (!user) throw c.redirect(`${webOrigin}/pagar/vencido`);

          const session = await c.context.internalAdapter.createSession(userId);
          await setSessionCookie(c, { session, user });
          c.setCookie(RETURN_COOKIE, returnUrl, {
            path: '/',
            httpOnly: true,
            sameSite: 'lax',
            secure: production,
            maxAge: 60 * 60,
          });
          throw c.redirect(`${webOrigin}${path}`);
        },
      ),

      returnFromWebHandoff: createAuthEndpoint(
        '/web-handoff/return',
        { method: 'GET', query: z.object({ status: z.string().max(40).optional() }) },
        async (c) => {
          const back = c.getCookie(RETURN_COOKIE);
          if (!back || !returnOk(back)) throw c.redirect(`${webOrigin}/pagar/listo`);
          c.setCookie(RETURN_COOKIE, '', { path: '/', maxAge: 0 });
          const status = c.query.status?.replace(/[^\w-]/g, '');
          throw c.redirect(status ? `${back}${back.includes('?') ? '&' : '?'}status=${status}` : back);
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
