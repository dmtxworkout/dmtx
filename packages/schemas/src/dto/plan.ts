import { z } from 'zod';
import { BILLING_INTERVAL_UNIT, type BillingIntervalUnit } from '../enums';

// The plans a member chooses from when they subscribe («Planes y precios» in the
// portal): the same access, paid every month, every year… The free trial is the
// same for all of them: it starts with the account, before a plan is chosen.

export const PLAN_NAME_MAX = 40;
export const TRIAL_DAYS_MAX = 90;

export const planInputSchema = z.object({
  name: z.string().trim().min(1, 'Ponle un nombre al plan').max(PLAN_NAME_MAX),
  amountCents: z.number().int().min(50, 'El precio es de al menos $0.50').max(1_000_000, 'El precio es muy alto'),
  intervalUnit: z.enum(BILLING_INTERVAL_UNIT),
  intervalCount: z.number().int().min(1).max(12),
  /** Offered to new subscribers; off, only who already has it keeps it. */
  active: z.boolean(),
});
export type PlanInput = z.infer<typeof planInputSchema>;

export const trialDaysSchema = z.object({ trialDays: z.number().int().min(0).max(TRIAL_DAYS_MAX) });

export interface Plan extends PlanInput {
  id: string;
  currency: string;
}

/** How often it is charged: «Mensual», «Cada 3 meses», «Anual». */
export function planCadence(unit: string, count: number): string {
  const [one, many] = { day: ['Diario', 'días'], week: ['Semanal', 'semanas'], month: ['Mensual', 'meses'], year: ['Anual', 'años'] }[unit] ?? ['Mensual', 'meses'];
  return count > 1 ? `Cada ${count} ${many}` : one!;
}

const DAYS: Record<BillingIntervalUnit, number> = { day: 1, week: 7, month: 30, year: 365 };
/** The shortest period first; between equals, the cheapest. */
export const byPeriod = (a: Omit<PlanInput, 'name' | 'active'>, b: Omit<PlanInput, 'name' | 'active'>) =>
  DAYS[a.intervalUnit] * a.intervalCount - DAYS[b.intervalUnit] * b.intervalCount || a.amountCents - b.amountCents;

/** What a plan of several months comes to a month, in cents; null for the rest. */
export function perMonth(p: { amountCents: number; intervalUnit: string; intervalCount: number }): number | null {
  const months = p.intervalUnit === 'year' ? 12 * p.intervalCount : p.intervalUnit === 'month' ? p.intervalCount : 0;
  return months > 1 ? Math.round(p.amountCents / months) : null;
}
