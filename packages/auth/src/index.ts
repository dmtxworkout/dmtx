import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { admin, emailOTP } from 'better-auth/plugins';
import { expo } from '@better-auth/expo';
import { createDb } from '@dmtx/db';
import { WEAK_PASSWORD_MESSAGE, passwordIsStrong } from '@dmtx/schemas';
import { Resend } from 'resend';
import { ac, roles } from './permissions';
import { webHandoff } from './web-handoff';

const DEFAULT_FROM = 'DMTX <no-reply@dmtxworkout.com>';

/** A person's name goes into email HTML as text, never as markup. */
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

/** The routes that set a password, and the body field that carries it. */
const PASSWORD_FIELD: Record<string, 'password' | 'newPassword'> = {
  '/sign-up/email': 'password',
  '/reset-password': 'newPassword',
  '/change-password': 'newPassword',
  '/set-password': 'newPassword',
  '/admin/create-user': 'password',
  '/admin/set-user-password': 'newPassword',
};

export interface AuthEnv {
  DATABASE_URL: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  /** Comma-separated list of allowed origins (admin app, mobile, …). */
  TRUSTED_ORIGINS?: string;
  /** The admin app origin — auto-added to trusted origins for cross-origin login. */
  ADMIN_ORIGIN?: string;
  /** The mobile app origin (web build), if any. */
  APP_ORIGIN?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  /** Where the subscription pages live (`/pagar`, `/cuenta`); the admin's origin until the members' web exists. */
  CHECKOUT_ORIGIN?: string;
}

/**
 * Build a Better Auth instance bound to the request env. Instantiate PER
 * REQUEST inside a Worker (env bindings differ per request); never a
 * module-scope singleton.
 */
export function createAuth(env: AuthEnv) {
  const db = createDb(env.DATABASE_URL);
  const resend = env.RESEND_API_KEY ? new Resend(env.RESEND_API_KEY) : null;
  const from = env.EMAIL_FROM ?? DEFAULT_FROM;
  const production = env.BETTER_AUTH_URL.startsWith('https://');
  // The members' web pages (the password reset lands there; see apps/admin/src/app/restablecer).
  const webOrigin = env.CHECKOUT_ORIGIN ?? env.ADMIN_ORIGIN ?? 'http://localhost:3001';

  const trustedOrigins = [
    ...(env.TRUSTED_ORIGINS?.split(',').map((s) => s.trim()) ?? []),
    env.ADMIN_ORIGIN,
    env.APP_ORIGIN,
    // Mobile app deep-link scheme (see apps/mobile app.json `scheme`).
    'dmtx://',
  ].filter((v): v is string => Boolean(v));

  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: trustedOrigins.length ? trustedOrigins : undefined,
    database: drizzleAdapter(db, { provider: 'pg' }),
    disabledPaths: [
      '/email-otp/send-verification-otp',
      '/email-otp/check-verification-otp',
      '/sign-in/email-otp',
      '/email-otp/request-password-reset',
      '/forget-password/email-otp',
      '/email-otp/reset-password',
      '/email-otp/request-email-change',
      '/email-otp/change-email',
    ],
    emailAndPassword: {
      enabled: true,
      // Sign-in stays open so an unverified member can come back to the code step;
      // the API keeps content from them (requireAccess).
      requireEmailVerification: false,
      // Whoever signed up with someone else's address loses the session when its
      // owner resets the password, before that owner verifies it.
      revokeSessionsOnPasswordReset: true,
      // The link lands on our own web page, whatever `redirectTo` the client sent:
      // a custom app scheme could be claimed by another app on the phone.
      sendResetPassword: async ({ user, token }) => {
        if (!resend) return;
        const url = `${webOrigin}/restablecer?token=${encodeURIComponent(token)}`;
        await resend.emails.send({
          from,
          to: user.email,
          subject: 'Restablece tu contraseña — DMTX',
          html: `<p>Hola ${escapeHtml(user.name ?? '')},</p><p>Para restablecer tu contraseña, haz clic <a href="${url}">aquí</a>. El enlace vale una hora. Si no lo solicitaste, ignora este correo.</p>`,
        });
      },
    },
    hooks: {
      // A password set over HTTP must meet PASSWORD_RULES. Server-side calls (the
      // seed scripts) have no request and keep their own.
      before: createAuthMiddleware(async (ctx) => {
        const field = PASSWORD_FIELD[ctx.path];
        if (!field || !ctx.request) return;
        const password: unknown = (ctx.body as Record<string, unknown> | undefined)?.[field];
        if (typeof password === 'string' && !passwordIsStrong(password)) {
          throw new APIError('BAD_REQUEST', { code: 'WEAK_PASSWORD', message: WEAK_PASSWORD_MESSAGE });
        }
      }),
    },
    emailVerification: {
      sendVerificationEmail: async ({ user, url }) => {
        if (!resend) return;
        await resend.emails.send({
          from,
          to: user.email,
          subject: 'Verifica tu correo — DMTX',
          html: `<p>Hola ${escapeHtml(user.name ?? '')},</p><p>Verifica tu correo haciendo clic <a href="${url}">aquí</a>.</p>`,
        });
      },
    },
    // How many tries an address (IP) gets: the counters live in the database
    // (table rate_limit in @dmtx/db), since a Worker's memory is per instance.
    rateLimit: {
      enabled: true,
      storage: 'database',
      modelName: 'rateLimit',
      window: 60,
      max: 60,
      customRules: {
        '/sign-in/email': { window: 60, max: 10 },
        '/sign-up/email': { window: 60, max: 5 },
        '/request-password-reset': { window: 60, max: 3 },
        '/forget-password': { window: 60, max: 3 },
        '/reset-password': { window: 60, max: 5 },
        '/change-password': { window: 60, max: 5 },
      },
    },
    advanced: {
      // Behind Cloudflare the visitor's address is this header; the forwarded one can be set by the client.
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
      // In production the admin and the API are sibling subdomains (admin.* and api.*):
      // the session cookie goes on their parent so both see it. Localhost needs none.
      ...(production && env.BETTER_AUTH_URL.startsWith('https://api.')
        ? { crossSubDomainCookies: { enabled: true, domain: new URL(env.BETTER_AUTH_URL).hostname.slice('api.'.length) } }
        : {}),
    },
    plugins: [
      admin({
        ac,
        roles,
        defaultRole: 'user',
        adminRoles: ['admin'],
      }),
      // Mobile app support: trusted-origin handling for the app scheme and
      // SecureStore-backed session cookies from the Expo client.
      expo(),
      // The six-digit code that proves a new member's email. It's made and sent by
      // sendEmailCode: this plugin's own send swallows a failed delivery. Its other
      // flows stay off (disabledPaths above).
      emailOTP({
        otpLength: 6,
        expiresIn: 600,
        storeOTP: 'hashed',
        disableSignUp: true,
        sendVerificationOTP: async () => {},
      }),
      // The app's member handed to the subscription pages on the web and back (see web-handoff.ts).
      webHandoff({
        webOrigin: env.CHECKOUT_ORIGIN ?? env.ADMIN_ORIGIN ?? 'http://localhost:3001',
        production,
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** Emails a new six-digit code; any earlier one stops working. Throws if it can't be delivered. */
export async function sendEmailCode(env: AuthEnv, email: string): Promise<void> {
  if (!env.RESEND_API_KEY) throw new Error('RESEND_API_KEY is not set');
  const otp = await createAuth(env).api.createVerificationOTP({ body: { email, type: 'email-verification' } });
  const { error } = await new Resend(env.RESEND_API_KEY).emails.send({
    from: env.EMAIL_FROM ?? DEFAULT_FROM,
    to: email,
    subject: `${otp} es tu código de DMTX`,
    html: `<p>Tu código para verificar tu correo es:</p><p style="font-size:28px;font-weight:700;letter-spacing:4px">${otp}</p><p>Vence en 10 minutos. Si no creaste una cuenta en DMTX, ignora este correo.</p>`,
  });
  if (error) throw new Error(error.message);
}

export * from './permissions';
