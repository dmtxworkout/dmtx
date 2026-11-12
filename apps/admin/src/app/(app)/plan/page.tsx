'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PlanSettings } from '@dmtx/api-client';
import { api } from '@/lib/api';
import { PageHeader } from '@/components/ui/page-header';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Loader } from '@/components/ui/gorilla-loader';
import { toast } from '@/components/ui/toast';

const INTERVALS = [
  { key: 'month-1', label: 'Mensual', unit: 'month', count: 1 },
  { key: 'month-3', label: 'Cada 3 meses', unit: 'month', count: 3 },
  { key: 'month-6', label: 'Cada 6 meses', unit: 'month', count: 6 },
  { key: 'year-1', label: 'Anual', unit: 'year', count: 1 },
] as const;

/**
 * «Plan y precio»: what new subscribers pay and how long their free trial is.
 * Who's already paying keeps their price (change it on their page in Usuarios).
 */
export default function PlanPage() {
  const qc = useQueryClient();
  const plan = useQuery({ queryKey: ['plan'], queryFn: () => api.subscriptions.plan() });
  const [price, setPrice] = useState('');
  const [cycle, setCycle] = useState<string>('month-1');
  const [trial, setTrial] = useState('');

  // The form takes the saved plan while rendering (not in an effect), so it never shows empty first.
  const [loaded, setLoaded] = useState<PlanSettings | undefined>();
  if (plan.data && plan.data !== loaded) {
    setLoaded(plan.data);
    setPrice(plan.data.amountCents ? (plan.data.amountCents / 100).toFixed(2) : '');
    setCycle(`${plan.data.intervalUnit}-${plan.data.intervalCount}`);
    setTrial(String(plan.data.trialDays));
  }

  const save = useMutation({
    mutationFn: (p: PlanSettings) => api.subscriptions.savePlan(p),
    onSuccess: (p) => {
      qc.setQueryData(['plan'], p);
      toast('Plan guardado');
    },
    onError: (e) => toast(e instanceof Error ? e.message : 'No se pudo guardar', 'error'),
  });

  const submit = () => {
    const cents = Math.round(Number(price.replace(',', '.')) * 100);
    const days = Number(trial);
    const iv = INTERVALS.find((i) => i.key === cycle) ?? INTERVALS[0];
    if (!Number.isFinite(cents) || cents < 50) return toast('Escribe un precio de al menos $0.50', 'error');
    if (!Number.isInteger(days) || days < 0 || days > 90) return toast('Los días de prueba van de 0 a 90', 'error');
    save.mutate({ amountCents: cents, currency: 'usd', intervalUnit: iv.unit, intervalCount: iv.count, trialDays: days });
  };

  if (plan.isLoading) return <Loader className="flex-1" />;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader title="Plan y precio" subtitle="Lo que pagan los nuevos suscriptores" />
      <div className="min-h-0 flex-1 overflow-y-auto px-8 pb-10 pt-[22px]">
        <Card className="max-w-xl p-6">
          <div className="grid gap-5">
            <div className="grid gap-1.5">
              <Label htmlFor="price">Precio (USD)</Label>
              <Input id="price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="9.99" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="interval">Se cobra</Label>
              <Select id="interval" value={cycle} onChange={(e) => setCycle(e.target.value)}>
                {INTERVALS.map((i) => (
                  <option key={i.key} value={i.key}>
                    {i.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="trial">Días de prueba gratis</Label>
              <Input id="trial" inputMode="numeric" value={trial} onChange={(e) => setTrial(e.target.value)} placeholder="7" />
              <p className="text-xs text-muted">Para las cuentas nuevas. Durante la prueba se guarda la tarjeta y el primer cobro llega al terminar.</p>
            </div>
            <p className="rounded-lg bg-paper px-3 py-2.5 text-xs leading-5 text-muted">
              Un cambio aplica a quien se suscriba desde ahora. Quien ya paga conserva su precio; para cambiarlo, abre su página en Usuarios.
            </p>
            <div>
              <Button onClick={submit} disabled={save.isPending}>
                {save.isPending ? 'Guardando…' : 'Guardar'}
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
