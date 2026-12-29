import type { ActivityLevel, Gender, InvoiceStatus, PaymentStatus, Plan, PlanInput, SubscriptionKind, UpdateProfileInput } from '@dmtx/schemas';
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

/** A rutina written in a skill opens its skill. */
export interface ContentLink {
  type: 'workout' | 'program' | 'skill';
  id: string;
}

export interface UserActivity {
  summary: { sessions: number; sessions30d: number; minutes: number; lastActiveAt: string | null; lastSessionAt: string | null };
  profile: MemberProfile;
  /** `link`: what opens it in the portal, while it exists. The programs are those they follow or followed (`left`). */
  programs: { id: string; name: string; sessions: number; daysDone: number; daysTotal: number; left: boolean; lastAt: string | null; link: ContentLink | null }[];
  skills: { id: string; name: string; sessions: number; level: number; levels: number; completed: boolean; lastAt: string | null; link: ContentLink | null }[];
  /**
   * What the app's home shows them: its top spot (`top`), then «Te puede gustar».
   * `why`: an admin featured it, they left it half-way, opened it more than once,
   * searched for it, it is like what they have been opening, like or train, people like them train
   * it, it is new, or nothing in particular.
   */
  recommended: { type: ContentLink['type']; id: string; name: string; top: boolean; why: 'featured' | 'halfway' | 'opened' | 'searched' | 'seen' | 'liked' | 'trained' | 'popular' | 'new' | 'other' }[];
}

/** `session`: finished or not; `partial`: only those left half-way; `missed`: the searches that found nothing. */
export type UserHistoryType = 'all' | 'session' | 'partial' | 'view' | 'start' | 'search' | 'missed';

export type UserHistoryContent = 'program' | 'skill' | 'workout' | 'exercise';
export interface UserHistoryQuery {
  type?: UserHistoryType;
  /** `program:<id>`, `skill:<id>`, `workout:<id>` or `exercise:<id>`. */
  content?: string | null;
  /** Days of Ecuador (YYYY-MM-DD), both included. */
  from?: string | null;
  to?: string | null;
  page?: number;
  limit: number;
}

export interface SessionOrigin {
  type: 'program' | 'skill';
  name: string;
}

export interface UserHistoryItem {
  id: string;
  type: 'session' | 'view' | 'start' | 'search';
  /** The name it had then; none in a search. */
  title: string | null;
  /** Of a session: finished, or left half-way. */
  completed: boolean | null;
  about: ContentLink['type'] | null;
  link: ContentLink | null;
  /** Of a session or a start: its block and the program or skill it was of (none: a rutina on its own). Of a session, how long it took. */
  block: string | null;
  origin: SessionOrigin | null;
  minutes: number | null;
  /** Of a search. */
  query: string | null;
  filters: string[];
  results: number;
  at: string;
}

export interface UserSession {
  id: string;
  title: string;
  completed: boolean;
  at: string;
  startedAt: string | null;
  link: ContentLink | null;
  block: string | null;
  origin: SessionOrigin | null;
  variant: string | null;
  mode: 'class' | 'guided' | null;
  format: string | null;
  seconds: number | null;
  rounds: number | null;
  volumeKg: number | null;
  notes: string | null;
  /** In the order they were made; `line` groups those of one exercise of the block. */
  marks: { id: string; line: string; exercise: string; round: number | null; set: number | null; reps: number | null; seconds: number | null; meters: number | null; loadKg: number | null }[];
}

export interface UserHistoryPage {
  items: UserHistoryItem[];
  total: number;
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

/** The plans, each with how many are subscribed to it now, and the free trial of a new account. */
export interface PlansView {
  plans: (Plan & { subscribers: number })[];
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
    plans(): Promise<PlansView> {
      return http.request('/api/subscriptions/plans');
    },
    createPlan(plan: PlanInput): Promise<PlansView> {
      return http.request('/api/subscriptions/plans', { method: 'POST', body: JSON.stringify(plan) });
    },
    updatePlan(id: string, patch: Partial<PlanInput>): Promise<PlansView> {
      return http.request(`/api/subscriptions/plans/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
    },
    removePlan(id: string): Promise<PlansView> {
      return http.request(`/api/subscriptions/plans/${id}`, { method: 'DELETE' });
    },
    saveTrialDays(trialDays: number): Promise<PlansView> {
      return http.request('/api/subscriptions/trial-days', { method: 'PUT', body: JSON.stringify({ trialDays }) });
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
    activityHistory(id: string, query: UserHistoryQuery): Promise<UserHistoryPage> {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) if (v !== null && v !== undefined) qs.set(k, String(v));
      return http.request(`/api/subscriptions/users/${id}/activity/history?${qs}`);
    },
    userSession(id: string, logId: string): Promise<UserSession> {
      return http.request(`/api/subscriptions/users/${id}/activity/sessions/${logId}`);
    },
    /** What is in their history, to filter it by. */
    async activityContent(id: string): Promise<{ type: UserHistoryContent; id: string; name: string }[]> {
      return (await http.request<{ data: { type: UserHistoryContent; id: string; name: string }[] }>(`/api/subscriptions/users/${id}/activity/content`)).data;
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
    /** Free until a date: a trial, like the sign-up one. `until` (ISO date) wins, else `days`, else the free trial's. */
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
