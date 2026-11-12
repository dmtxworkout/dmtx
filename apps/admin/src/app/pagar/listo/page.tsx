import { Card } from '@/components/ui/card';
import { Logo } from '@/components/ui/logo';

/** Where the way back lands when it can't reach the app (opened outside it). */
export default function Listo() {
  return (
    <>
      <Logo className="mx-auto mb-8 h-12" />
      <Card className="px-6 py-7 text-center">
        <h1 className="text-[20px] font-bold tracking-[-0.02em]">Listo</h1>
        <p className="mt-2 text-sm leading-6 text-ink-3">
          Ya puedes cerrar esta ventana y volver a la app de DMTX.
        </p>
      </Card>
    </>
  );
}
