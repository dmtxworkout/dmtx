import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loading } from '../../components/ui';
import { ConfirmDialog } from '../../components/confirm';
import { Group, Row, ScreenHeader } from '../../components/settings';
import { fetchMe } from '../../lib/me';
import { OfflineError, openOnWeb } from '../../lib/web-checkout';
import { useSubscribe } from '../../lib/subscribe';
import type { Entitlement } from '../../lib/types';

const DAY_MS = 86_400_000;

const fmtDate = (iso: string | null | undefined) =>
  iso
    ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('es', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null;

const daysLeft = (iso: string) =>
  Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / DAY_MS));

const UNIT: Record<string, [string, string]> = {
  day: ['día', 'días'],
  week: ['semana', 'semanas'],
  month: ['mes', 'meses'],
  year: ['año', 'años'],
};

function price(plan: NonNullable<Entitlement['plan']>): string {
  const amount = new Intl.NumberFormat('es', {
    style: 'currency',
    currency: plan.currency.toUpperCase(),
  }).format(plan.amountCents / 100);
  const [one, many] = UNIT[plan.intervalUnit] ?? [plan.intervalUnit, plan.intervalUnit];
  return plan.intervalCount === 1
    ? `${amount} / ${one}`
    : `${amount} cada ${plan.intervalCount} ${many}`;
}

function headline(e: Entitlement): {
  title: string;
  line: string;
  tone: 'accent' | 'success' | 'muted';
} {
  if (e.active && e.plan?.cancelAtPeriodEnd) {
    const until = e.source === 'trial' ? e.trialEndsAt : e.currentPeriodEnd;
    return {
      title: 'Cancelada',
      line: until ? `Tienes acceso hasta el ${fmtDate(until)}` : 'No se renovará',
      tone: 'muted',
    };
  }
  if (e.source === 'trial' && e.trialEndsAt && e.plan) {
    const n = daysLeft(e.trialEndsAt);
    return {
      title: 'Suscrito',
      line: `Prueba gratis · ${n} día${n === 1 ? '' : 's'} hasta el primer cobro`,
      tone: 'success',
    };
  }
  if (e.source === 'trial' && e.trialEndsAt) {
    const n = daysLeft(e.trialEndsAt);
    return {
      title: 'Prueba gratis',
      line: `${n} día${n === 1 ? '' : 's'} restante${n === 1 ? '' : 's'}`,
      tone: 'accent',
    };
  }
  if (e.source === 'subscription')
    return {
      title: 'Suscripción activa',
      line: 'Tienes acceso a todo el contenido',
      tone: 'success',
    };
  if (e.source === 'grant')
    return {
      title: 'Acceso de cortesía',
      line: 'Tienes acceso a todo el contenido',
      tone: 'success',
    };
  if (e.trialEndsAt && (e.status === 'trialing' || e.status === 'expired')) {
    return { title: 'Tu prueba terminó', line: 'Suscríbete para seguir entrenando', tone: 'muted' };
  }
  return {
    title: 'Sin suscripción',
    line: 'Suscríbete para entrenar con todo el contenido',
    tone: 'muted',
  };
}

const TONE = {
  accent: 'bg-accent',
  success: 'bg-success',
  muted: 'bg-ink-4',
};

/** «Suscripción»: what the member has (trial, subscription or grant), its dates and price, and where to manage it. */
export default function MiSuscripcion() {
  const { subscribe, opening, dialog } = useSubscribe();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const e = me.data?.entitlement;
  const [problem, setProblem] = useState<{ title: string; message: string } | null>(null);

  if (!e) {
    return <Loading />;
  }

  const h = headline(e);
  const plan = e.plan ?? null;
  // Subscribed during the trial counts: the first charge is already set.
  const canSubscribe = !plan && (!e.active || e.source === 'trial');
  // The card and the plan are on the web (the subscription page shows the card and changes it).
  const manage = async () => {
    try {
      await openOnWeb('/cuenta');
    } catch (err) {
      // Without network (or the server having trouble) the page cannot open: say so.
      setProblem(
        err instanceof OfflineError
          ? { title: 'Sin conexión', message: 'Para ver o cambiar tu tarjeta necesitas conexión a internet.' }
          : { title: 'No pudimos abrir la página', message: err instanceof Error ? err.message : 'Intenta de nuevo en un momento.' },
      );
    } finally {
      void qc.invalidateQueries({ queryKey: ['me'] });
    }
  };

  return (
    <>
      <ScreenHeader title="Suscripción" />
      <ScrollView contentContainerClassName="px-5 pb-12">
        <View className="mt-5 rounded-2xl bg-surface p-5">
          <View className="flex-row items-center gap-2">
            <View className={`h-2.5 w-2.5 rounded-full ${TONE[h.tone]}`} />
            <Text className="font-mono-medium text-[11px] uppercase tracking-wider text-ink-3">
              Estado
            </Text>
          </View>
          <Text className="mt-2 font-extrabold text-[24px] tracking-tight text-ink">{h.title}</Text>
          <Text className="mt-1 font-sans text-[14px] text-ink-3">{h.line}</Text>
        </View>

        {e.source === 'trial' ? (
          <Group>
            {e.startedAt ? <Row label="Empezó" value={fmtDate(e.startedAt) ?? ''} /> : null}
            <Row label="Termina" value={fmtDate(e.trialEndsAt) ?? ''} />
            {plan ? <Row label="Plan" value={price(plan)} /> : null}
            {plan ? (
              <Row
                label="Primer cobro"
                value={fmtDate(plan.nextChargeDate ?? e.trialEndsAt) ?? '—'}
              />
            ) : null}
          </Group>
        ) : null}

        {e.source === 'subscription' ? (
          <Group>
            {plan ? <Row label="Plan" value={price(plan)} /> : null}
            {plan?.cancelAtPeriodEnd ? (
              <Row label="Termina" value={fmtDate(e.currentPeriodEnd) ?? '—'} />
            ) : (
              <Row
                label="Próximo cobro"
                value={fmtDate(plan?.nextChargeDate ?? e.currentPeriodEnd) ?? '—'}
              />
            )}
            {e.startedAt ? <Row label="Miembro desde" value={fmtDate(e.startedAt) ?? ''} /> : null}
          </Group>
        ) : null}

        {e.source === 'grant' ? (
          <Group>
            <Row label="Hasta" value={fmtDate(e.currentPeriodEnd) ?? 'Sin fecha de fin'} />
            {e.startedAt ? <Row label="Desde" value={fmtDate(e.startedAt) ?? ''} /> : null}
          </Group>
        ) : null}

        {!e.active && (e.trialEndsAt || e.currentPeriodEnd) ? (
          <Group>
            <Row label="Terminó" value={fmtDate(e.currentPeriodEnd ?? e.trialEndsAt) ?? ''} />
          </Group>
        ) : null}

        <Group note="Se abre una página segura de DMTX. Los cambios se ven aquí al volver.">
          {canSubscribe ? (
            <Pressable
              onPress={() => void subscribe()}
              disabled={opening}
              className={`min-h-[52px] items-center justify-center active:bg-surface-2 ${opening ? 'opacity-50' : ''}`}
            >
              <Text className="font-semibold text-[15px] text-accent">{opening ? 'Cargando…' : 'Suscribirme'}</Text>
            </Pressable>
          ) : plan ? (
            <Row label="Tarjeta y pago" onPress={() => void manage()} />
          ) : (
            <Row label="Acceso de cortesía" value="Sin cobros" />
          )}
        </Group>
      </ScrollView>
      <ConfirmDialog
        visible={!!problem}
        title={problem?.title ?? ''}
        message={problem?.message ?? ''}
        actions={[{ label: 'Entendido', style: 'cancel' }]}
        onClose={() => setProblem(null)}
      />
      {dialog}
    </>
  );
}
