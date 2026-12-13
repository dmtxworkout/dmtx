import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Restablecer contraseña · DMTX' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

/** Where the password-reset email lands (members and admins alike), like /pagar: outside the admin shell. */
export default function RestablecerLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper px-5 py-8">
      <div className="mx-auto flex w-full max-w-md flex-col">{children}</div>
    </div>
  );
}
