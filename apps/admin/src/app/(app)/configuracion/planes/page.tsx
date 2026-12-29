'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PlansView } from '@dmtx/api-client';
import { PLAN_NAME_MAX, TRIAL_DAYS_MAX, planCadence, planInputSchema, type PlanInput } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { money } from '@/lib/payments';
import { ActionsMenu } from '@/components/ui/actions-menu';
import { Button } from '@/components/ui/button';
import { CardSection } from '@/components/ui/card';
import { confirm } from '@/components/ui/confirm';
import { Dialog } from '@/components/ui/dialog';
import { Loader } from '@/components/ui/gorilla-loader';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/components/ui/toast';

type Row = PlansView['plans'][number];

const INTERVALS = [
  { unit: 'month', count: 1 },
  { unit: 'month', count: 3 },
  { unit: 'month', count: 6 },
  { unit: 'year', count: 1 },
] as const;
const keyOf = (unit: string, count: number) => `${unit}-${count}`;

/** Every change answers with the whole page's data. */
function useChange<T>(run: (v: T) => Promise<PlansView>, done: string, after?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (view) => {
      qc.setQueryData(['plans'], view);
      toast(done);
      after?.();
    },
    onError: (e) => toast(e instanceof Error ? e.message : 'No se pudo guardar', 'error'),
  });
}

/**
 * «Planes y precios»: the plans a new subscriber chooses from (monthly,
 * yearly…) and, apart, the free trial, the same for all of them: it starts
 * with the account, before a plan is chosen. Who's already paying keeps their price.
 */
export default function PlansPage() {
  const view = useQuery({ queryKey: ['plans'], queryFn: () => api.subscriptions.plans() });
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const update = useChange((v: { id: string; patch: Partial<PlanInput> }) => api.subscriptions.updatePlan(v.id, v.patch), 'Plan guardado');
  const remove = useChange((id: string) => api.subscriptions.removePlan(id), 'Plan eliminado');

  if (view.isError) return <p className="p-8 text-[13px] text-ink-3">{view.error.message}</p>;
  if (!view.data) return <Loader className="flex-1" />;
  const { plans, trialDays } = view.data;

  const askRemove = async (p: Row) => {
    const keep = p.subscribers ? ` ${p.subscribers === 1 ? 'La persona que lo tiene conserva' : `Las ${p.subscribers} personas que lo tienen conservan`} su precio y se le${p.subscribers === 1 ? '' : 's'} sigue cobrando igual.` : '';
    if (await confirm({ title: 'Eliminar plan', message: `Se elimina el plan «${p.name}» y nadie más podrá elegirlo.${keep}`, confirmLabel: 'Eliminar' })) remove.mutate(p.id);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader title="Planes y precios" actions={<Button size="sm" onClick={() => setEditing('new')}>Nuevo plan</Button>} />
      <div className="min-h-0 flex-1 overflow-y-auto px-8 pb-10 pt-[22px]">
        <div className="flex max-w-2xl flex-col gap-8">
          <CardSection title="Planes" hint="Al suscribirse, cada persona elige uno. Quien ya paga conserva su precio aunque lo cambies aquí." className="gap-0 p-0">
            {plans.length === 0 && (
              <div className="flex flex-col items-center gap-3 px-5 py-9 text-center">
                <p className="text-[13px] text-ink-3">Todavía no hay planes, así que nadie puede suscribirse.</p>
                <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
                  Crear el primero
                </Button>
              </div>
            )}
            {plans.map((p) => (
              <div key={p.id} className="flex items-center gap-4 border-b border-line-3 px-5 py-3.5 last:border-b-0">
                <button type="button" onClick={() => setEditing(p)} className="min-w-0 flex-1 text-left focus:outline-none focus-visible:underline">
                  <span className={`block truncate text-[14px] font-semibold ${p.active ? 'text-ink' : 'text-ink-3'}`}>{p.name}</span>
                  <span className="block text-[12.5px] text-ink-3">
                    {p.name === planCadence(p.intervalUnit, p.intervalCount) ? '' : `${planCadence(p.intervalUnit, p.intervalCount)} · `}
                    {p.subscribers === 1 ? '1 suscriptor' : `${p.subscribers} suscriptores`}
                    {p.active ? '' : ' · No se ofrece'}
                  </span>
                </button>
                <span className={`text-[15px] font-semibold tabular-nums ${p.active ? 'text-ink' : 'text-ink-3'}`}>{money(p.amountCents, p.currency)}</span>
                <ActionsMenu
                  label="···"
                  chevron={false}
                  size="sm"
                  ariaLabel={`Acciones de ${p.name}`}
                  items={[
                    { label: 'Editar', onSelect: () => setEditing(p) },
                    { label: p.active ? 'Dejar de ofrecer' : 'Ofrecer', onSelect: () => update.mutate({ id: p.id, patch: { active: !p.active } }) },
                    { label: 'Eliminar', danger: true, onSelect: () => void askRemove(p) },
                  ]}
                />
              </div>
            ))}
          </CardSection>
          <TrialDays key={trialDays} saved={trialDays} />
        </div>
      </div>
      {editing && <PlanDialog plan={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function TrialDays({ saved }: { saved: number }) {
  const [typed, setTyped] = useState(String(saved));
  const save = useChange((days: number) => api.subscriptions.saveTrialDays(days), 'Prueba gratis guardada');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const days = Number(typed);
    if (!typed.trim() || !Number.isInteger(days) || days < 0 || days > TRIAL_DAYS_MAX) return toast(`Los días de prueba van de 0 a ${TRIAL_DAYS_MAX}`, 'error');
    save.mutate(days);
  };
  return (
    <CardSection title="Prueba gratis" hint="Es la misma para todos los planes: empieza al crear la cuenta, antes de elegir uno. Un cambio aplica a las cuentas nuevas.">
      <form onSubmit={submit} className="grid gap-1.5">
        <Label htmlFor="trial">Días de prueba</Label>
        <div className="flex gap-2">
          <NumberInput id="trial" inputMode="numeric" value={typed} max={TRIAL_DAYS_MAX} onValue={setTyped} className="w-[140px]" />
          {typed !== String(saved) && (
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Guardando…' : 'Guardar'}
            </Button>
          )}
        </div>
        <p className="text-xs text-muted">Con 0 no hay prueba gratis. Si alguien se suscribe durante la prueba, el primer cobro llega cuando termina.</p>
      </form>
    </CardSection>
  );
}

function PlanDialog({ plan, onClose }: { plan: Row | null; onClose: () => void }) {
  // Named after how often it is charged until a name is written.
  const [name, setName] = useState<string | null>(plan?.name ?? null);
  const [price, setPrice] = useState(plan ? (plan.amountCents / 100).toFixed(2) : '');
  const [cycle, setCycle] = useState(plan ? keyOf(plan.intervalUnit, plan.intervalCount) : 'month-1');
  const [active, setActive] = useState(plan?.active ?? true);
  const iv = INTERVALS.find((i) => keyOf(i.unit, i.count) === cycle) ?? INTERVALS[0];
  const shownName = name ?? planCadence(iv.unit, iv.count);
  const save = useChange((p: PlanInput) => (plan ? api.subscriptions.updatePlan(plan.id, p) : api.subscriptions.createPlan(p)), plan ? 'Plan guardado' : 'Plan creado', onClose);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const cents = Math.round(Number(price.replace(',', '.')) * 100);
    if (!price.trim() || !Number.isFinite(cents)) return toast('Escribe el precio', 'error');
    const input = planInputSchema.safeParse({ name: shownName, amountCents: cents, intervalUnit: iv.unit, intervalCount: iv.count, active });
    if (!input.success) return toast(input.error.issues[0]?.message ?? 'Revisa el plan', 'error');
    save.mutate(input.data);
  };

  return (
    <Dialog open onClose={onClose} title={plan ? 'Editar plan' : 'Nuevo plan'} className="max-w-md">
      <form onSubmit={submit} className="grid gap-5 overflow-y-auto p-5">
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="price">Precio (USD)</Label>
            <NumberInput id="price" autoFocus value={price} onValue={setPrice} placeholder="9.99" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="cycle">Se cobra</Label>
            <Select id="cycle" value={cycle} onChange={(e) => setCycle(e.target.value)}>
              {INTERVALS.map((i) => (
                <option key={keyOf(i.unit, i.count)} value={keyOf(i.unit, i.count)}>
                  {planCadence(i.unit, i.count)}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="name">Nombre</Label>
          <Input id="name" maxLength={PLAN_NAME_MAX} value={shownName} onChange={(e) => setName(e.target.value)} />
          <p className="text-xs text-muted">Lo ve quien se suscribe.</p>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] font-semibold text-ink">Ofrecerlo a nuevos suscriptores</span>
          <Switch label="Ofrecerlo a nuevos suscriptores" checked={active} onChange={setActive} />
        </div>
        {plan && plan.subscribers > 0 && <p className="rounded-lg bg-paper px-3 py-2.5 text-xs leading-5 text-ink-3">Un cambio aplica a quien se suscriba desde ahora. Quien ya lo tiene conserva su precio.</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Guardando…' : plan ? 'Guardar' : 'Crear plan'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
