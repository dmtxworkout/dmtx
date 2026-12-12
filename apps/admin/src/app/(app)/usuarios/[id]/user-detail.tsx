'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { authClient } from '@/lib/auth-client';
import { access, formatMoney, planLabel } from '@/lib/user-access';
import { cn, formatDateEs } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { MonoLabel } from '@/components/ui/mono-label';
import { Dialog } from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { ACTIVITY_LEVEL_LABEL, ageOn } from '@dmtx/schemas';
import { metabolicRates } from '@dmtx/core';
import { UserActivity, useUserActivity, useUserActivityLoading } from './user-activity';
import { Loader } from '@/components/ui/gorilla-loader';
import { PAYMENT_STATUS, money } from '@/lib/payments';

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 text-[13px]">
      <span className="text-ink-3">{label}</span>
      <span className="text-right font-semibold text-ink-2">{value}</span>
    </div>
  );
}

export function UserDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-user', id], queryFn: () => api.subscriptions.user(id) });
  const activity = useUserActivity(id);
  const activityLoading = useUserActivityLoading(id);
  const pay = useQuery({
    queryKey: ['admin-user-payments', id],
    queryFn: () => api.subscriptions.userPayments(id),
  });
  const profile = activity.data?.profile;
  const rates = profile ? metabolicRates(profile) : null;

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [trialDays, setTrialDays] = useState('30');
  const [compMode, setCompMode] = useState<'forever' | 'until'>('forever');
  const [untilDate, setUntilDate] = useState('');
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  // Re-seed the form only when a different user loads, while rendering so it never shows empty first.
  const [seededId, setSeededId] = useState<string>();
  if (q.data && q.data.id !== seededId) {
    setSeededId(q.data.id);
    setName(q.data.name ?? '');
    setEmail(q.data.email ?? '');
  }

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin-user', id] });
    qc.invalidateQueries({ queryKey: ['admin-users'] });
  };

  const saveUser = useMutation({
    mutationFn: () => api.subscriptions.updateUser(id, { name: name.trim(), email: email.trim() }),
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
        | { t: 'forever' }
        | { t: 'until'; until: string }
        | { t: 'revoke' },
    ) => {
      if (v.t === 'trial') return api.subscriptions.trial(id, v.days);
      if (v.t === 'forever') return api.subscriptions.grant(id, {});
      if (v.t === 'until') return api.subscriptions.grant(id, { until: v.until });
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
  const dirty = q.data
    ? name.trim() !== (q.data.name ?? '') || email.trim() !== (q.data.email ?? '')
    : false;

  // One loader until the user and their whole activity column are in, then the page at once.
  if (q.isLoading || activityLoading || pay.isLoading) return <Loader className="flex-1" />;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="border-b border-line bg-surface px-7 pb-4 pt-5">
        <div className="flex items-center gap-2 font-mono text-xs font-medium text-muted">
          <Link href="/usuarios" className="hover:text-ink-2">
            Usuarios
          </Link>
          <span>/</span>
          <span className="text-ink-2">Detalle</span>
        </div>
        <div className="mt-1 flex items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight">
            {q.data?.name || q.data?.email || '…'}
          </h1>
          {a && <Badge tone={a.tone}>{a.label}</Badge>}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-7 py-6">
        {q.isError || !q.data ? (
          <div className="p-10 text-center text-sm text-accent-dark">Usuario no encontrado.</div>
        ) : (
          <div className="mx-auto grid w-full max-w-[1280px] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
            <UserActivity userId={id} data={activity.data} isError={activity.isError} />

            <div className="flex min-w-0 flex-col gap-5">
              {/* Datos */}
              <section className="flex flex-col gap-4 rounded-xl border border-line-2 bg-surface shadow-card p-5">
                <MonoLabel>Datos</MonoLabel>
                <div className="grid gap-4">
                  <div>
                    <div className="mb-1.5 text-[13px] font-semibold text-ink-2">Nombre</div>
                    <Input value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div>
                    <div className="mb-1.5 text-[13px] font-semibold text-ink-2">Correo</div>
                    <Input value={email} type="email" onChange={(e) => setEmail(e.target.value)} />
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] text-muted">
                    Registrado {formatDateEs(q.data.createdAt)} ·{' '}
                    {q.data.role === 'admin' ? 'Admin' : 'Usuario'}
                  </span>
                  <Button
                    onClick={() => saveUser.mutate()}
                    disabled={!dirty || saveUser.isPending || !name.trim() || !email.trim()}
                  >
                    {saveUser.isPending ? 'Guardando…' : 'Guardar'}
                  </Button>
                </div>
              </section>

              {/* Perfil */}
              {profile && (
                <section className="flex flex-col gap-2.5 rounded-xl border border-line-2 bg-surface shadow-card p-5">
                  <MonoLabel>Perfil</MonoLabel>
                  {profile.dateOfBirth ||
                  profile.gender ||
                  profile.weightKg ||
                  profile.heightCm ||
                  profile.activityLevel ? (
                    <>
                      {profile.dateOfBirth && (
                        <Fact label="Edad" value={`${ageOn(profile.dateOfBirth)} años`} />
                      )}
                      {profile.gender && (
                        <Fact
                          label="Género"
                          value={profile.gender === 'male' ? 'Hombre' : 'Mujer'}
                        />
                      )}
                      {profile.weightKg && (
                        <Fact label="Peso" value={`${Math.round(profile.weightKg * 10) / 10} kg`} />
                      )}
                      {profile.heightCm && <Fact label="Altura" value={`${profile.heightCm} cm`} />}
                      {profile.activityLevel && (
                        <Fact
                          label="Actividad"
                          value={ACTIVITY_LEVEL_LABEL[profile.activityLevel].label}
                        />
                      )}
                      {rates && (
                        <Fact label="Tasa metabólica basal" value={`${rates.basal} kcal/día`} />
                      )}
                      {rates && (
                        <Fact label="Tasa metabólica activa" value={`${rates.active} kcal/día`} />
                      )}
                    </>
                  ) : (
                    <p className="text-[13px] text-muted">Aún no completa sus datos en la app.</p>
                  )}
                </section>
              )}

              {/* Suscripción */}
              <section className="flex flex-col gap-4 rounded-xl border border-line-2 bg-surface shadow-card p-5">
                <div className="flex items-center justify-between">
                  <MonoLabel>Suscripción</MonoLabel>
                  <Link
                    href={`/usuarios/${id}/suscripciones`}
                    className="font-mono text-[11px] font-medium text-accent-dark hover:underline"
                  >
                    Ver historial de suscripciones →
                  </Link>
                </div>

                {sub && a ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
                    <Badge tone={a.tone}>{a.label}</Badge>
                    <span className="text-ink-2">{planLabel(sub)}</span>
                    <span className="font-mono text-ink-3">
                      {formatMoney(sub.unitAmount, sub.currency)}
                    </span>
                    {sub.startedAt && (
                      <span className="font-mono text-[11px] text-muted">
                        desde {formatDateEs(sub.startedAt)}
                      </span>
                    )}
                    {a.ends && (
                      <span className="font-mono text-[11px] text-muted">
                        · {a.tone === 'canceled' ? 'venció' : 'hasta'} {formatDateEs(a.ends)}
                      </span>
                    )}
                    {sub.nextChargeDate && sub.unitAmount > 0 && (
                      <span className="font-mono text-[11px] text-muted">
                        · próximo cobro {formatDateEs(`${sub.nextChargeDate}T12:00:00`)}
                      </span>
                    )}
                  </div>
                ) : (
                  <p className="text-[13px] text-muted">Sin suscripción activa.</p>
                )}

                {/* Manage access */}
                <div className="flex flex-col gap-3 border-t border-line-3 pt-4">
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line-3 bg-surface-2/40 p-3.5">
                    <div>
                      <div className="text-[13px] font-semibold text-ink-2">Prueba gratis</div>
                      <div className="font-mono text-[11px] text-muted">
                        Periodo de prueba temporal
                      </div>
                    </div>
                    <div className="ml-auto flex items-center gap-2">
                      <Input
                        inputMode="numeric"
                        value={trialDays}
                        onChange={(e) => setTrialDays(e.target.value.replace(/[^0-9]/g, ''))}
                        className="w-16 text-center"
                      />
                      <span className="text-[13px] text-muted">días</span>
                      <Button
                        variant="outline"
                        disabled={act.isPending || !Number(trialDays)}
                        onClick={() => act.mutate({ t: 'trial', days: Number(trialDays) })}
                      >
                        Iniciar prueba
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 rounded-lg border border-line-3 bg-surface-2/40 p-3.5">
                    <div>
                      <div className="text-[13px] font-semibold text-ink-2">
                        Cortesía (acceso gratis)
                      </div>
                      <div className="font-mono text-[11px] text-muted">
                        Regala acceso sin costo
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex rounded-lg border border-line-2 bg-surface p-0.5">
                        {(['forever', 'until'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setCompMode(m)}
                            className={cn(
                              'rounded-md px-3 py-1 text-[12px] font-semibold',
                              compMode === m ? 'bg-ink text-white' : 'text-ink-3 hover:text-ink',
                            )}
                          >
                            {m === 'forever' ? 'Para siempre' : 'Hasta una fecha'}
                          </button>
                        ))}
                      </div>
                      {compMode === 'until' && (
                        <input
                          type="date"
                          value={untilDate}
                          onChange={(e) => setUntilDate(e.target.value)}
                          className="h-9 rounded-lg border border-line-2 bg-surface px-3 text-sm text-ink focus:border-accent/40 focus:outline-none"
                        />
                      )}
                      <Button
                        variant="outline"
                        className="ml-auto"
                        disabled={act.isPending || (compMode === 'until' && !untilDate)}
                        onClick={() =>
                          compMode === 'forever'
                            ? act.mutate({ t: 'forever' })
                            : act.mutate({
                                t: 'until',
                                until: new Date(`${untilDate}T23:59:59`).toISOString(),
                              })
                        }
                      >
                        Dar acceso
                      </Button>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={act.isPending || !sub}
                    onClick={() => setConfirmRevoke(true)}
                    className="self-start text-[13px] font-medium text-accent-dark hover:underline disabled:opacity-50"
                  >
                    Revocar acceso
                  </button>
                </div>
              </section>

              {/* Cobros */}
              <section className="flex flex-col gap-3 rounded-xl border border-line-2 bg-surface shadow-card p-5">
                <MonoLabel>Cobros</MonoLabel>
                {pay.data?.data.length ? (
                  <ul className="divide-y divide-line-3">
                    {pay.data.data.map((p) => {
                      const st = PAYMENT_STATUS[p.status] ?? {
                        label: p.status,
                        tone: 'neutral' as const,
                      };
                      return (
                        <li key={p.id} className="flex items-center gap-3 py-2 text-[13px]">
                          <span className="w-24 shrink-0 font-mono text-[12px] text-muted">
                            {formatDateEs(p.createdAt)}
                          </span>
                          <Badge tone={st.tone}>{st.label}</Badge>
                          <span className="min-w-0 flex-1 truncate text-[12px] text-muted">
                            {p.status === 'succeeded' && p.periodEnd
                              ? `cubre hasta ${formatDateEs(p.periodEnd)}`
                              : (p.failureReason ?? '')}
                          </span>
                          <span className="font-semibold tabular-nums">
                            {money(p.amount, p.currency)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-[13px] text-muted">Todavía no se le ha cobrado.</p>
                )}
              </section>

              {/* Contraseña */}
              <section className="flex items-center justify-between gap-3 rounded-xl border border-line-2 bg-surface shadow-card p-5">
                <div>
                  <MonoLabel>Contraseña</MonoLabel>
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
        title="Revocar acceso"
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
              {act.isPending ? 'Revocando…' : 'Revocar acceso'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
