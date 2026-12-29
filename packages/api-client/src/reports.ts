import type { Http } from './http';

export interface ActivityReportItem {
  key: string;
  label: string;
  total: number;
  /** Different people, once each across the whole period. */
  people: number;
}

export interface ActivityReport {
  days: number;
  /** When the daily summary was last added up; null if it never was. */
  updatedAt: string | null;
  searches: ActivityReportItem[];
  emptySearches: ActivityReportItem[];
  filters: ActivityReportItem[];
  opened: (ActivityReportItem & { type: 'workout' | 'program' | 'skill' })[];
  trained: ActivityReportItem[];
}

/** A day, a week or a month of the period (the first and last may be cut short); amounts in cents, days as «2026-12-28». */
export interface DashboardPart {
  from: string;
  to: string;
  revenue: number;
  charges: number;
  /** How many were subscribed when it closed. */
  subscribers: number;
  joined: number;
  left: number;
}

/** The Panel's numbers in a period, next to the period of the same length just before it. */
export interface Dashboard {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  bucket: 'day' | 'week' | 'month';
  /** Collected less given back; `monthly` is what today's subscribers come to a month. */
  revenue: { total: number; previous: number; refunded: number; charges: number; monthly: number };
  subscribers: { total: number; atStart: number; joined: number; left: number };
  accounts: { total: number; previous: number };
  /** Now, whatever the period. */
  trials: { total: number; withCard: number };
  training: { people: number; previous: number; sessions: number };
  series: DashboardPart[];
  /** A skill level's rutina carries its skill; one deleted since has no id. */
  trained: { workoutId: string | null; skillId: string | null; name: string; sessions: number; people: number }[];
}

/** «Reportes → Ingresos»: the Panel's money in a period, looked into. Amounts in cents. */
export interface RevenueReport {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  bucket: Dashboard['bucket'];
  series: DashboardPart[];
  revenue: { total: number; previous: number; refunded: number; charges: number };
  /** Today, whatever the period: what those who will be charged again come to a month, and how many they are. */
  monthly: { total: number; subscribers: number };
  subscribers: { total: number; atStart: number; joined: number; left: number };
  previousSubscribers: { atStart: number; joined: number; left: number };
  /** Invoices the bank refused at least once; `owed` is what the ones still being retried come to. */
  refused: { total: number; previous: number; recovered: number; retrying: number; owed: number };
  first: { revenue: number; charges: number };
  renewals: { revenue: number; charges: number };
  /** `id` and `name` are null for what was taken with a plan deleted since; `subscribers` and `monthly` are today's. */
  plans: { id: string | null; name: string | null; amount: number; intervalUnit: string; intervalCount: number; active: boolean; revenue: number; charges: number; subscribers: number; monthly: number }[];
}

export interface RevenueCharge {
  number: string;
  paidAt: string;
  name: string | null;
  email: string | null;
  plan: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  subtotal: number;
  discount: number;
  paid: number;
  refunded: number;
  currency: string;
}

export type AttentionKey =
  | 'past_due'
  | 'no_plans'
  | 'failed_media'
  | 'leaving'
  | 'trials_ending'
  | 'empty_days'
  | 'no_cover_workout'
  | 'no_cover_program'
  | 'no_cover_skill'
  | 'no_video'
  | 'no_muscles';

export interface AttentionItem {
  key: AttentionKey;
  count: number;
  /** Which ones (the latest 200), to tell a new one from those already seen. */
  ids: string[];
  /** The first few of them. */
  examples: { kind: 'user' | 'media' | 'program' | 'skill' | 'workout' | 'exercise'; id: string; name: string; at: string | null }[];
}

export interface Pending {
  attention: AttentionItem[];
  /** Not published yet: a whole piece, or (with `draftId`) a version in progress of a published one. */
  drafts: { kind: 'workout' | 'program' | 'skill'; id: string; draftId: string | null; name: string; version: string | null; updatedAt: string }[];
  draftsTotal: number;
}

export function reportsApi(http: Http) {
  return {
    dashboard(from: string, to: string): Promise<Dashboard> {
      return http.request(`/api/reports/dashboard?from=${from}&to=${to}`);
    },
    revenue(from: string, to: string): Promise<RevenueReport> {
      return http.request(`/api/reports/revenue?from=${from}&to=${to}`);
    },
    revenueCharges(from: string, to: string): Promise<{ from: string; to: string; charges: RevenueCharge[] }> {
      return http.request(`/api/reports/revenue/charges?from=${from}&to=${to}`);
    },
    pending(): Promise<Pending> {
      return http.request('/api/reports/pending');
    },
    activity(days: number): Promise<ActivityReport> {
      return http.request(`/api/reports/activity?days=${days}`);
    },
    refreshActivity(): Promise<{ ok: true }> {
      return http.request('/api/reports/activity/refresh', { method: 'POST' });
    },
  };
}
