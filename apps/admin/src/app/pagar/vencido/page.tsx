import { Card } from '@/components/ui/card';
import { Logo } from '@/components/ui/logo';

/** A handoff link that was already used or ran out (they last 5 minutes). */
export default function Vencido() {
  return (
    <>
      <Logo className="mx-auto mb-8 h-12" />
      <Card className="px-6 py-7 text-center">
        <h1 className="text-[20px] font-bold tracking-[-0.02em]">Este enlace ya no sirve</h1>
        <p className="mt-2 text-sm leading-6 text-ink-3">
          Cierra esta ventana y vuelve a tocar <strong className="font-semibold">Suscribirme</strong> en la app.
        </p>
      </Card>
    </>
  );
}
