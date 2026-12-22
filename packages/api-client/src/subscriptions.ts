import type { ActivityLevel, Gender, InvoiceStatus, PaymentStatus, SubscriptionKind, UpdateProfileInput } from '@dmtx/schemas';
import type { Http } from './http';

export interface UserSubscription {
  status: string;
  /** A free period with an end (`trial`), a paid one, or free for good. */
  kind: SubscriptionKind;
  unitAmount: number;
  currency: string;
  intervalUnit: string;
  intervalCount: number;
  trialEnd: string | null;
  currentPeriodEnd: string | null;
  nextChargeDate: string | null;
  startedAt: string | null;
}

export interface SubscriptionHistoryItem {
  id: string;
  status: string;
  kind: SubscriptionKind;
  unitAmount: number;
  currency: string;
  intervalUnit: string;
  intervalCount: number;
  trialEnd: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  startedAt: string | null;
  endedAt: string | null;
  canceledAt: string | null;
}

export interface MemberProfile {
  gender: Gender | null;
  dateOfBirth: string | null;
  heightCm: number | null;
  weightKg: number | null;
  activityLevel: ActivityLevel | null;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string | null;
  createdAt: string;
  /** Present on the detail endpoint: what the member told the app about themselves. */
  profile?: MemberProfile;
  subscription: UserSubscription | null;
  /** Present on the detail endpoint: all episodes, newest first. */
  history?: SubscriptionHistoryItem[];
}

export interface UserActivity {
  summary: { sessions: number; sessions30d: number; minutes: number; lastActiveAt: string | null };
  profile: MemberProfile;
  workouts: { id: string | null; name: string; sessions: number; minutes: number; lastAt: string }[];
  programs: { id: string; name: string; sessions: number; daysDone: number; daysTotal: number; lastAt: string }[];
  skills: { id: string; name: string; sessions: number; level: number; levels: number; lastAt: string | null }[];
  /** Opened or started, not yet done: the most looked at first. */
  interest: { type: 'workout' | 'program' | 'skill'; id: string; name: string; views: number; starts: number; lastAt: string }[];
}

export type UserHistoryType = 'all' | 'session' | 'view' | 'start' | 'search';

export interface UserHistoryPage {
  items: {
    id: string;
    type: Exclude<UserHistoryType, 'all'>;
    title: string;
    detail: string | null;
    query: string | null;
    filters: string[];
    results: number;
    at: string;
  }[];
  nextCursor: string | null;
}

export interface EntitlementResult {
  active: boolean;
  status: string;
  source: 'trial' | 'subscription' | 'grant' | 'none';
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
}

/** One charge attempt against an invoice (amount in cents). */
export interface InvoiceAttempt {
  id: string;
  attempt: number;
  status: PaymentStatus;
  amount: number;
  failureCode: string | null;
  failureReason: string | null;
  chargedAt: string | null;
  createdAt: string;
}

export interface InvoiceLine {
  id: string;
  kind: 'subscription' | 'proration' | 'adjustment';
  description: string;
  quantity: number;
  unitAmount: number;
  amount: number;
  periodStart: string | null;
  periodEnd: string | null;
}

/** What a member was billed for one period (amounts in cents), with its lines and the attempts to collect it. */
export interface Invoice {
  id: string;
  number: string;
  status: InvoiceStatus;
  currency: string;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  amountPaid: number;
  amountRefunded: number;
  periodStart: string | null;
  periodEnd: string | null;
  issuedAt: string;
  paidAt: string | null;
  closedAt: string | null;
  billingName: string | null;
  billingEmail: string | null;
  subscriptionId: string | null;
  lines: InvoiceLine[];
  attempts: InvoiceAttempt[];
}

export interface InvoicesPage {
  data: (Invoice & { userId: string; name: string; email: string })[];
  hasMore: boolean;
  /** This month so far (cents and counts). */
  month: { revenue: number; refunded: number; failed: number; open: number; from: string };
  subscribers: { paying: number; pastDue: number; trialWithCard: number };
}

export interface ChargeRun {
  due: number;
  charged: number;
  failed: number;
  canceled: number;
  ended: number;
  /** Still with Stripe («processing»): settled by the webhook, or looked at again tomorrow. */
  pending: number;
}

/** The plan new subscribers get (price in cents). */
export interface PlanSettings {
  amountCents: number;
  currency: 'usd';
  intervalUnit: 'day' | 'week' | 'month' | 'year';
  intervalCount: number;
  trialDays: number;
}

export function subscriptionsApi(http: Http) {
  return {
    invoices(opts?: { status?: string; before?: string }): Promise<InvoicesPage> {
      const p = new URLSearchParams();
      if (opts?.status) p.set('status', opts.status);
      if (opts?.before) p.set('before', opts.before);
      const qs = p.toString();
      return http.request(`/api/subscriptions/invoices${qs ? `?${qs}` : ''}`);
    },
    userInvoices(id: string): Promise<{ data: Invoice[] }> {
      return http.request(`/api/subscriptions/users/${id}/invoices`);
    },
    chargeDue(): Promise<ChargeRun> {
      return http.request('/api/subscriptions/charge-due', { method: 'POST' });
    },
    plan(): Promise<PlanSettings> {
      return http.request('/api/subscriptions/plan');
    },
    savePlan(plan: PlanSettings): Promise<PlanSettings> {
      return http.request('/api/subscriptions/plan', { method: 'PATCH', body: JSON.stringify(plan) });
    },
    users(search?: string): Promise<{ data: AdminUser[] }> {
      const qs = search ? `?search=${encodeURIComponent(search)}` : '';
      return http.request(`/api/subscriptions/users${qs}`);
    },
    user(id: string): Promise<AdminUser> {
      return http.request(`/api/subscriptions/users/${id}`);
    },
    activity(id: string): Promise<UserActivity> {
      return http.request(`/api/subscriptions/users/${id}/activity`);
    },
    activityHistory(id: string, opts: { type: UserHistoryType; cursor?: string | null; limit: number }): Promise<UserHistoryPage> {
      const qs = new URLSearchParams({ type: opts.type, limit: String(opts.limit) });
      if (opts.cursor) qs.set('cursor', opts.cursor);
      return http.request(`/api/subscriptions/users/${id}/activity/history?${qs}`);
    },
    updateUser(id: string, patch: { name?: string; email?: string; profile?: UpdateProfileInput }): Promise<{ ok: true }> {
      return http.request(`/api/subscriptions/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },
    /** Free for good: never charged, no end. */
    grant(userId: string): Promise<{ ok: true; entitlement: EntitlementResult }> {
      return http.request(`/api/subscriptions/${userId}/grant`, { method: 'POST', body: JSON.stringify({}) });
    },
    /** Free until a date: a trial, like the sign-up one. `until` (ISO date) wins, else `days`, else the plan's trial days. */
    trial(userId: string, opts?: { days?: number | null; until?: string | null }): Promise<{ ok: true; entitlement: EntitlementResult }> {
      return http.request(`/api/subscriptions/${userId}/trial`, {
        method: 'POST',
        body: JSON.stringify({ days: opts?.days ?? null, until: opts?.until ?? null }),
      });
    },
    revoke(userId: string): Promise<{ ok: true; entitlement: EntitlementResult }> {
      return http.request(`/api/subscriptions/${userId}/revoke`, { method: 'POST' });
    },
  };
}
