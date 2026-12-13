'use client';

import { Suspense, type FormEvent, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { WEAK_PASSWORD_MESSAGE, passwordIsStrong } from '@dmtx/schemas';
import { authClient } from '@/lib/auth-client';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Logo } from '@/components/ui/logo';

/**
 * The password reset. The email's link brings the token here (`?token=`); the
 * API's sendResetPassword builds that link, whatever the client asked, so it
 * never lands on an app scheme another app could claim. Done, a member goes
 * back to the app and signs in with the new password.
 */
export default function Restablecer() {
  return (
    <>
      <Logo className="mx-auto mb-8 h-12" />
      <Suspense fallback={null}>
        <ResetForm />
      </Suspense>
    </>
  );
}

function ResetForm() {
  const token = useSearchParams().get('token');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (!token) {
    return (
      <Card className="px-6 py-7 text-center">
        <h1 className="text-[20px] font-bold tracking-[-0.02em]">Enlace incompleto</h1>
        <p className="mt-2 text-sm leading-6 text-ink-3">Abre el enlace del correo tal como llegó, o pide uno nuevo desde la app.</p>
      </Card>
    );
  }
  if (done) {
    return (
      <Card className="px-6 py-7 text-center">
        <h1 className="text-[20px] font-bold tracking-[-0.02em]">Contraseña actualizada</h1>
        <p className="mt-2 text-sm leading-6 text-ink-3">Vuelve a la app de DMTX y entra con tu nueva contraseña.</p>
        <a href="dmtx://login" className="mt-5 inline-flex h-10 items-center justify-center rounded-lg bg-ink px-5 text-sm font-semibold text-white hover:bg-ink-2">
          Abrir la app
        </a>
      </Card>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!passwordIsStrong(password)) return setError(WEAK_PASSWORD_MESSAGE);
    if (password !== again) return setError('Las contraseñas no coinciden.');
    setBusy(true);
    const res = await authClient.resetPassword({ newPassword: password, token });
    setBusy(false);
    if (res.error) {
      setError(res.error.code === 'WEAK_PASSWORD' ? WEAK_PASSWORD_MESSAGE : 'El enlace ya no vale: pide uno nuevo desde la app.');
      return;
    }
    setDone(true);
  };

  return (
    <Card className="px-6 py-7">
      <h1 className="text-[20px] font-bold tracking-[-0.02em]">Nueva contraseña</h1>
      <p className="mt-1 text-sm leading-6 text-ink-3">{WEAK_PASSWORD_MESSAGE}</p>
      <form onSubmit={submit} className="mt-5 flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="password">Contraseña</Label>
          <Input id="password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="again">Repite la contraseña</Label>
          <Input id="again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
        </div>
        {error && <p className="text-sm text-accent-dark">{error}</p>}
        <Button type="submit" disabled={busy || !password || !again}>
          {busy ? 'Guardando…' : 'Guardar contraseña'}
        </Button>
      </form>
    </Card>
  );
}
