'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { authClient } from '@/lib/auth-client';
import { access, formatMoney, planLabel } from '@/lib/user-access';
import { formatDateEs } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Dropdown, type DropdownOption } from '@/components/ui/dropdown';
import { toast } from '@/components/ui/toast';
import { ACTIVITY_LEVEL, ACTIVITY_LEVEL_LABEL, GENDER, MIN_AGE, ageOn, type ActivityLevel, type Gender, type UpdateProfileInput } from '@dmtx/schemas';
import type { MemberProfile, UserSubscription } from '@dmtx/api-client';
import { metabolicRates } from '@dmtx/core';
import { UserActivity, useActivityColumn } from './user-activity';
import { Loader } from '@/components/ui/gorilla-loader';
import { PAYMENT_STATUS, invoiceBadge, money } from '@/lib/payments';

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 text-[13px]">
      <span className="text-ink-3">{label}</span>
      <span className="text-right font-semibold text-ink-2">{value}</span>
    </div>
  );
}

/** A labelled field of the Datos card; `error` shows under it in the accent. */
function Field({ label, htmlFor, error, children }: { label: string; htmlFor?: string; error?: string | null; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-semibold text-ink-2">
        {label}
      </label>
      {children}
      {error && <span className="text-[12px] text-accent-dark">{error}</span>}
    </div>
  );
}

const GENDER_LABEL: Record<Gender, string> = { male: 'Hombre', female: 'Mujer' };
const genderOptions: DropdownOption<Gender>[] = GENDER.map((g) => ({ value: g, label: GENDER_LABEL[g] }));
const activityOptions: DropdownOption<ActivityLevel>[] = ACTIVITY_LEVEL.map((a) => ({ value: a, label: ACTIVITY_LEVEL_LABEL[a].label, hint: ACTIVITY_LEVEL_LABEL[a].hint }));

/** The Datos form: the account and the profile as text, to compare with what is saved. */
interface Form {
  name: string;
  email: string;
  dateOfBirth: string;
  gender: Gender | null;
  weightKg: string;
  heightCm: string;
  activityLevel: ActivityLevel | null;
}
const formOf = (u: { name: string; email: string; profile?: MemberProfile }): Form => ({
  name: u.name ?? '',
  email: u.email ?? '',
  dateOfBirth: u.profile?.dateOfBirth ?? '',
  gender: u.profile?.gender ?? null,
  weightKg: u.profile?.weightKg != null ? String(Math.round(u.profile.weightKg * 10) / 10) : '',
  heightCm: u.profile?.heightCm != null ? String(u.profile.heightCm) : '',
  activityLevel: u.profile?.activityLevel ?? null,
});
const same = (a: Form, b: Form) => (Object.keys(a) as (keyof Form)[]).every((k) => a[k] === b[k]);
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')));

/** What is wrong with each field as typed (the same limits as the app's form), or nothing. */
function formErrors(f: Form) {
  const e: Partial<Record<keyof Form, string>> = {};
  if (!f.name.trim()) e.name = 'Falta el nombre.';
  if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = 'Correo no válido.';
  if (f.dateOfBirth) {
    const age = ageOn(f.dateOfBirth);
    if (!(age >= MIN_AGE && age <= 120)) e.dateOfBirth = `Debe tener entre ${MIN_AGE} y 120 años.`;
  }
  const w = num(f.weightKg);
  if (w != null && !(w >= 30 && w <= 300)) e.weightKg = 'Entre 30 y 300 kg.';
  const h = num(f.heightCm);
  if (h != null && !(Number.isInteger(h) && h >= 100 && h <= 250)) e.heightCm = 'Entre 100 y 250 cm, sin decimales.';
  return e;
}

/** What to send: only what changed, in the API's shape. */
function patchOf(f: Form, saved: Form): { name?: string; email?: string; profile?: UpdateProfileInput } | null {
  const out: { name?: string; email?: string; profile?: UpdateProfileInput } = {};
  if (f.name.trim() !== saved.name) out.name = f.name.trim();
  if (f.email.trim() !== saved.email) out.email = f.email.trim();
  const p: UpdateProfileInput = {};
  if (f.dateOfBirth && f.dateOfBirth !== saved.dateOfBirth) p.dateOfBirth = f.dateOfBirth;
  if (f.gender && f.gender !== saved.gender) p.gender = f.gender;
  if (f.weightKg !== saved.weightKg && num(f.weightKg) != null) p.weightKg = num(f.weightKg)!;
  if (f.heightCm !== saved.heightCm && num(f.heightCm) != null) p.heightCm = num(f.heightCm)!;
  if (f.activityLevel && f.activityLevel !== saved.activityLevel) p.activityLevel = f.activityLevel;
  if (Object.keys(p).length) out.profile = p;
  return Object.keys(out).length ? out : null;
}

/** How the member stands: the badge, a plain sentence, and the dates that matter. */
function standing(sub: UserSubscription | null): { tone: ReturnType<typeof access>['tone']; title: string; detail: string | null; facts: { label: string; value: string }[]; forever: boolean; paying: boolean } {
  const a = access(sub);
  const date = (iso: string) => formatDateEs(iso);
  if (!sub) return { tone: a.tone, title: 'Sin acceso', detail: 'Nunca ha tenido suscripción.', facts: [], forever: false, paying: false };
  const since = sub.startedAt ? [{ label: 'Desde', value: date(sub.startedAt) }] : [];
  const live = a.tone === 'active' || a.tone === 'trialing';
  if (a.tone === 'trialing')
    return {
      tone: a.tone,
      title: 'Prueba',
      detail: a.ends ? (sub.nextChargeDate ? `Hasta el ${date(a.ends)}. Ya puso tarjeta: ese día se le hace el primer cobro.` : `Hasta el ${date(a.ends)}. Si pone tarjeta antes, el primer cobro cae ese día; si no, pierde el acceso.`) : null,
      facts: [...since, ...(a.ends ? [{ label: 'Hasta', value: date(a.ends) }] : [])],
      forever: false,
      paying: false,
    };
  if (live && sub.kind === 'free') return { tone: a.tone, title: 'Gratis', detail: 'Para siempre. Nunca se le cobra.', facts: since, forever: true, paying: false };
  if (live)
    return {
      tone: a.tone,
      title: 'Suscripción activa',
      detail: `${planLabel(sub)} · ${formatMoney(sub.unitAmount, sub.currency)}`,
      facts: [...since, ...(sub.currentPeriodEnd ? [{ label: 'Periodo pagado hasta', value: date(sub.currentPeriodEnd) }] : []), ...(sub.nextChargeDate ? [{ label: 'Próximo cobro', value: date(`${sub.nextChargeDate}T12:00:00`) }] : [])],
      forever: false,
      paying: true,
    };
  if (sub.status === 'past_due') return { tone: 'past_due', title: 'Pago pendiente', detail: 'El último cobro no pasó; se reintenta.', facts: since, forever: false, paying: true };
  // Nothing live: what lapsed, and when.
  const when = a.ends ? ` el ${date(a.ends)}` : '';
  const why = sub.status === 'canceled' ? `Se canceló${when}.` : sub.status === 'trialing' ? `La prueba venció${when}.` : `Venció${when}.`;
  return { tone: a.tone, title: 'Sin acceso', detail: why, facts: since, forever: false, paying: false };
}

/** What the member has, as the Acceso field offers it (`paid` only shows as the current value: it is paid from the app). */
type Access = 'none' | 'trial' | 'free' | 'paid';
const ACCESS_LABEL: Record<Access, { label: string; hint: string }> = {
  none: { label: 'Sin acceso', hint: 'Solo ve el catálogo' },
  trial: { label: 'Prueba', hint: 'Gratis hasta una fecha; la app le ofrece suscribirse y el primer cobro cae al terminar' },
  free: { label: 'Gratis', hint: 'Para siempre; nunca se le cobra' },
  paid: { label: 'Suscripción de pago', hint: 'La paga desde la app' },
};
const dayOf = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : '');
const plusDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

export function UserDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-user', id], queryFn: () => api.subscriptions.user(id) });
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api.subscriptions.plans() });
  const activity = useActivityColumn(id);
  const inv = useQuery({
    queryKey: ['admin-user-invoices', id],
    queryFn: () => api.subscriptions.userInvoices(id),
  });

  const [form, setForm] = useState<Form>(formOf({ name: '', email: '' }));
  // The Acceso form: what is chosen (null: as it is) and, for a trial, until when.
  const [accessPick, setAccessPick] = useState<Access | null>(null);
  const [until, setUntil] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  // Re-seed the form only when a different user loads (or it was saved), while rendering so it never shows empty first.
  const [seeded, setSeeded] = useState<string>();
  const seedKey = q.data ? `${q.data.id}:${q.dataUpdatedAt}` : undefined;
  if (q.data && seedKey !== seeded) {
    setSeeded(seedKey);
    setForm(formOf(q.data));
    setAccessPick(null);
    setUntil(null);
  }
  const saved = q.data ? formOf(q.data) : null;
  const errors = formErrors(form);
  const patch = saved ? patchOf(form, saved) : null;
  const set = (p: Partial<Form>) => setForm((f) => ({ ...f, ...p }));
  // The age and the rates as the form stands (what the app shows the member).
  const rates = metabolicRates({ gender: form.gender, dateOfBirth: form.dateOfBirth || null, heightCm: num(form.heightCm), weightKg: num(form.weightKg), activityLevel: form.activityLevel });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin-user', id] });
    qc.invalidateQueries({ queryKey: ['admin-users'] });
    qc.invalidateQueries({ queryKey: ['admin-user-activity', id] });
    qc.invalidateQueries({ queryKey: ['admin-user-invoices', id] });
  };

  const saveUser = useMutation({
    mutationFn: () => api.subscriptions.updateUser(id, patch!),
    onSuccess: () => {
      invalidate();
      toast('Datos guardados');
    },
    onError: (e) => toast(e instanceof Error ? e.message : 'No se pudo guardar', 'error'),
  });

  const act = useMutation({
    mutationFn: (
      v:
        | { t: 'trial'; days: number }
        | { t: 'until'; until: string }
        | { t: 'forever' }
        | { t: 'revoke' },
    ) => {
      if (v.t === 'trial') return api.subscriptions.trial(id, { days: v.days });
      if (v.t === 'until') return api.subscriptions.trial(id, { until: v.until });
      if (v.t === 'forever') return api.subscriptions.grant(id);
      return api.subscriptions.revoke(id);
    },
    onSuccess: () => {
      invalidate();
      toast('Suscripción actualizada');
    },
    onError: (e) => toast(e instanceof Error ? e.message : 'No se pudo actualizar', 'error'),
  });

  const reset = useMutation({
    mutationFn: async () => {
      const r = await authClient.requestPasswordReset({
        email: q.data!.email,
        redirectTo: `${window.location.origin}/login`,
      });
      if (r.error) throw new Error(r.error.message ?? 'Error');
      return r;
    },
    onSuccess: () => toast('Correo de restablecimiento enviado'),
    onError: () => toast('No se pudo enviar el correo', 'error'),
  });

  const sub = q.data?.subscription ?? null;
  const a = q.data ? access(q.data.subscription) : null;
  const st = standing(sub);
  // The Acceso form against what they have now: a change is saved with «Guardar».
  const currentAccess: Access = st.paying ? 'paid' : st.forever ? 'free' : a?.tone === 'trialing' ? 'trial' : 'none';
  const currentUntil = currentAccess === 'trial' ? dayOf(sub?.trialEnd) : '';
  const accessValue = accessPick ?? currentAccess;
  const untilValue = until ?? (accessValue === 'trial' ? currentUntil : '');
  const accessDirty = accessValue !== currentAccess || (accessValue === 'trial' && untilValue !== currentUntil);
  const accessOptions: DropdownOption<Access>[] = (['none', 'trial', 'free', 'paid'] as const)
    // A paid subscription is only ever the current value; no free period is offered over one.
    .filter((k) => (k === 'paid' ? currentAccess === 'paid' : !(k === 'trial' && currentAccess === 'paid')))
    .map((k) => ({ value: k, ...ACCESS_LABEL[k], disabled: k === 'paid' }));
  const chooseAccess = (k: Access) => {
    setAccessPick(k);
    // A trial starts with the plan's days unless it already has a date.
    if (k === 'trial' && !(until ?? currentUntil)) setUntil(plusDays(plans.data?.trialDays ?? 7));
  };
  const saveAccess = () => {
    if (accessValue === 'none') setConfirmRevoke(true);
    else if (accessValue === 'free') act.mutate({ t: 'forever' });
    else act.mutate({ t: 'until', until: new Date(`${untilValue}T23:59:59`).toISOString() });
  };

  // One loader until the user and their whole activity column are in, then the page at once.
  if (q.isLoading || activity.loading || inv.isLoading) return <Loader className="flex-1" />;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* The member's name is the crumb itself; how they stand is on the Suscripción card. */}
      <header className="flex min-h-14 items-center border-b border-line bg-surface px-7">
        <h1 className="flex min-w-0 items-center gap-2 font-mono text-xs font-medium text-muted">
          <Link href="/usuarios" className="hover:text-ink-2">
            Usuarios
          </Link>
          <span>/</span>
          <span className="truncate text-[13px] font-semibold text-ink">{q.data?.name || q.data?.email || '…'}</span>
        </h1>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-7 py-6">
        {q.isError || !q.data ? (
          <div className="p-10 text-center text-sm text-accent-dark">Usuario no encontrado.</div>
        ) : (
          <div className="mx-auto grid w-full max-w-[1280px] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
            <UserActivity userId={id} data={activity.data} />

            <div className="flex min-w-0 flex-col gap-4">
              {/* Suscripción: what they have, as a form like Datos; «Guardar» applies a change */}
              <section className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-5 shadow-card">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-bold text-ink">Suscripción</h2>
                  <Link
                    href={`/usuarios/${id}/suscripciones`}
                    className="text-[13px] font-semibold text-accent-dark hover:underline"
                  >
                    Ver historial →
                  </Link>
                </div>
                <div className={accessValue === 'trial' || (accessValue === 'paid' && sub) ? 'grid grid-cols-2 gap-3' : 'grid gap-3'}>
                  <Field label="Acceso">
                    <Dropdown value={accessValue} options={accessOptions} onChange={chooseAccess} aria-label="Acceso" className="h-9 w-full" />
                  </Field>
                  {accessValue === 'trial' ? (
                    <Field label="Hasta" htmlFor="u-until">
                      <input
                        id="u-until"
                        type="date"
                        value={untilValue}
                        min={plusDays(1)}
                        onChange={(e) => setUntil(e.target.value)}
                        className="h-9 w-full rounded-lg border border-line-2 bg-surface px-3 text-sm text-ink focus:border-accent/40 focus:outline-none"
                      />
                    </Field>
                  ) : accessValue === 'paid' && sub ? (
                    <Field label="Plan">
                      <div className="flex h-9 items-center rounded-lg border border-line-2 bg-surface-2/50 px-3 text-sm text-ink-2">
                        {planLabel(sub)} · {formatMoney(sub.unitAmount, sub.currency)}
                      </div>
                    </Field>
                  ) : null}
                </div>
                {!accessDirty && st.facts.length > 0 ? (
                  <div className="flex flex-col gap-1.5 border-t border-line-3 pt-3">
                    {st.facts.map((f) => (
                      <Fact key={f.label} label={f.label} value={f.value} />
                    ))}
                  </div>
                ) : null}
                <div className="flex flex-col gap-3">
                  <span className="text-[13px] leading-[18px] text-ink-3">
                    {accessDirty
                      ? accessValue === 'none'
                        ? 'Pierde el acceso de inmediato; lo que tenía queda en el historial.'
                        : currentAccess === 'none'
                          ? ACCESS_LABEL[accessValue].hint
                          : 'Sustituye el acceso que tiene ahora; el anterior queda en el historial.'
                      : (st.detail ?? ACCESS_LABEL[currentAccess].hint)}
                  </span>
                  {accessDirty && (
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="outline"
                        disabled={act.isPending}
                        onClick={() => {
                          setAccessPick(null);
                          setUntil(null);
                        }}
                      >
                        Cancelar
                      </Button>
                      <Button onClick={saveAccess} disabled={act.isPending || (accessValue === 'trial' && !untilValue)}>
                        {act.isPending ? 'Guardando…' : 'Guardar'}
                      </Button>
                    </div>
                  )}
                </div>
              </section>

              {/* Datos: the account and the profile, all of it editable */}
              <section className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-5 shadow-card">
                <h2 className="text-[15px] font-bold text-ink">Datos</h2>
                <div className="grid gap-4">
                  <Field label="Nombre" htmlFor="u-name" error={errors.name}>
                    <Input id="u-name" value={form.name} onChange={(e) => set({ name: e.target.value })} />
                  </Field>
                  <Field label="Correo" htmlFor="u-email" error={errors.email}>
                    <Input id="u-email" value={form.email} type="email" onChange={(e) => set({ email: e.target.value })} />
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Nacimiento" htmlFor="u-dob" error={errors.dateOfBirth}>
                      <input
                        id="u-dob"
                        type="date"
                        value={form.dateOfBirth}
                        onChange={(e) => set({ dateOfBirth: e.target.value })}
                        className="h-9 w-full rounded-lg border border-line-2 bg-surface px-3 text-sm text-ink focus:border-accent/40 focus:outline-none"
                      />
                    </Field>
                    <Field label="Género">
                      <Dropdown value={form.gender} options={genderOptions} onChange={(gender) => set({ gender })} aria-label="Género" className="h-9 w-full" placeholder="Sin dato" />
                    </Field>
                    <Field label="Peso" htmlFor="u-weight" error={errors.weightKg}>
                      <NumberInput id="u-weight" min={30} max={300} inputMode="decimal" value={form.weightKg} onValue={(weightKg) => set({ weightKg })} unit="kg" placeholder="—" />
                    </Field>
                    <Field label="Altura" htmlFor="u-height" error={errors.heightCm}>
                      <NumberInput id="u-height" min={100} max={250} inputMode="numeric" value={form.heightCm} onValue={(heightCm) => set({ heightCm })} unit="cm" placeholder="—" />
                    </Field>
                  </div>
                  <Field label="Actividad">
                    <Dropdown value={form.activityLevel} options={activityOptions} onChange={(activityLevel) => set({ activityLevel })} aria-label="Actividad" className="h-9 w-full" placeholder="Sin dato" />
                  </Field>
                </div>
                {/* What the app works out from the profile. */}
                {(form.dateOfBirth && !errors.dateOfBirth) || rates ? (
                  <div className="flex flex-col gap-1.5 border-t border-line-3 pt-3">
                    {form.dateOfBirth && !errors.dateOfBirth && <Fact label="Edad" value={`${ageOn(form.dateOfBirth)} años`} />}
                    {rates && <Fact label="Tasa metabólica basal" value={`${rates.basal} kcal/día`} />}
                    {rates && <Fact label="Tasa metabólica activa" value={`${rates.active} kcal/día`} />}
                  </div>
                ) : null}
                <div className="flex flex-col gap-3">
                  <span className="text-[13px] text-ink-3">
                    Registrado {formatDateEs(q.data.createdAt)} ·{' '}
                    {q.data.role === 'admin' ? 'Admin' : 'Usuario'}
                  </span>
                  {saved && !same(form, saved) && (
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" disabled={saveUser.isPending} onClick={() => setForm(saved)}>
                        Cancelar
                      </Button>
                      <Button onClick={() => saveUser.mutate()} disabled={!patch || saveUser.isPending || Object.keys(errors).length > 0}>
                        {saveUser.isPending ? 'Guardando…' : 'Guardar'}
                      </Button>
                    </div>
                  )}
                </div>
              </section>

              {/* Facturas: what they were billed, each with how collecting it went */}
              <section className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-5 shadow-card">
                <h2 className="text-[15px] font-bold text-ink">Facturas</h2>
                {inv.data?.data.length ? (
                  <ul className="divide-y divide-line-3">
                    {inv.data.data.map((i) => {
                      const s = invoiceBadge(i);
                      const last = i.attempts[0];
                      const lastLabel = last ? (PAYMENT_STATUS[last.status]?.label ?? last.status) : null;
                      const note =
                        i.status === 'paid' && i.periodEnd
                          ? `Cubre hasta el ${formatDateEs(i.periodEnd)}`
                          : last && last.status !== 'succeeded'
                            ? `${i.attempts.length > 1 ? `${i.attempts.length} intentos · ` : ''}${lastLabel}${last.failureReason ? `: ${last.failureReason}` : ''}`
                            : '';
                      return (
                        <li key={i.id} className="flex items-start gap-3 py-2.5 text-[13px]">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-[13px] font-semibold text-ink">Nº {i.number}</span>
                              <Badge tone={s.tone}>{s.label}</Badge>
                            </div>
                            <div className="mt-0.5 truncate text-[13px] text-ink-3">
                              {formatDateEs(i.paidAt ?? i.issuedAt)}
                              {note ? ` · ${note}` : ''}
                            </div>
                          </div>
                          <span className="font-semibold tabular-nums">{money(i.total, i.currency)}</span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-[13px] text-muted">Todavía no se le ha facturado nada.</p>
                )}
              </section>

              {/* Contraseña */}
              <section className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface p-5 shadow-card">
                <div>
                  <h2 className="text-[15px] font-bold text-ink">Contraseña</h2>
                  <p className="mt-1.5 text-[13px] text-ink-3">
                    Envía un correo para que el usuario restablezca su contraseña.
                  </p>
                </div>
                <Button
                  variant="outline"
                  className="shrink-0 whitespace-nowrap"
                  disabled={reset.isPending}
                  onClick={() => reset.mutate()}
                >
                  {reset.isPending ? 'Enviando…' : 'Enviar correo'}
                </Button>
              </section>
            </div>
          </div>
        )}
      </div>

      <Dialog
        open={confirmRevoke}
        onClose={() => setConfirmRevoke(false)}
        title="Quitar el acceso"
        className="max-w-md"
      >
        <div className="flex flex-col gap-4 p-5">
          <p className="text-[13.5px] leading-relaxed text-ink-2">
            Se cancelará la suscripción activa de{' '}
            <span className="font-semibold text-ink">{q.data?.name || q.data?.email}</span>. Perderá
            el acceso de inmediato. El registro queda en el historial y puedes volver a darle acceso
            cuando quieras.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmRevoke(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={act.isPending}
              onClick={() => {
                act.mutate({ t: 'revoke' });
                setConfirmRevoke(false);
              }}
            >
              {act.isPending ? 'Quitando…' : 'Quitar el acceso'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
