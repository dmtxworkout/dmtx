import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Tu suscripción · DMTX' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

/** Managing the subscription, from the app like /pagar (see pagar/layout.tsx). */
export default function CuentaLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper px-5 py-8">
      <div className="mx-auto flex w-full max-w-md flex-col">{children}</div>
    </div>
  );
}
