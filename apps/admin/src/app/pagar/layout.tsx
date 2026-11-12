import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Suscripción · DMTX' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

/**
 * The members' subscription pages, opened from the app in an in-app browser
 * (see packages/auth/src/web-handoff.ts). They live in the admin for now, outside
 * its admin-only shell; they move to the members' web when it exists (the API's
 * CHECKOUT_ORIGIN says where). Each page puts the logo with its content, so
 * nothing but the loader shows while one loads.
 */
export default function PagarLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper px-5 py-8">
      <div className="mx-auto flex w-full max-w-md flex-col">{children}</div>
    </div>
  );
}
