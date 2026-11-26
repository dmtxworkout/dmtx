# Billing (self-managed)

Stripe is only the **payment rail** (Customers, saved cards, PaymentIntents). Our DB owns the pricing and schedule so admins can set **custom per-user prices**, discounts/comps, and report on everything with SQL. **Not yet implemented** — this is the design + the tables that already exist.

## Tables (in `packages/db/src/schema/billing.ts`)

- **`subscriptions`** — one row per subscription **episode** (a continuous relationship): trial → converts to paid in place → recurring charges advance it. A user accumulates episodes over time (resubscribe, comp); **at most one is "live"** (`status IN active|trialing|past_due|paused`), enforced by a partial unique index `subscriptions_one_live_per_user` on `user_id`. Terminal rows (`canceled`, `expired`) are kept as history. Fields: `unit_amount` / `currency` / `interval_unit` + `interval_count` (the custom price), `discount_id` / inline `discount_*`, `status` (active|trialing|past_due|paused|canceled|expired), `current_period_start/end`, `ended_at`, `trial_end`, **`next_charge_date`** (what the cron scans), `default_payment_method_id`, `failed_attempts`, `stripe_customer_id`.
- **`discounts`** — reusable coupons (percent|fixed, duration, validity, max redemptions).
- **`payments`** — ledger, one row per charge attempt: `amount`, `status` (pending|succeeded|failed|requires_action|refunded), `stripe_payment_intent_id`, `period_start/end`, `attempt`, `idempotency_key` (unique per `subscription+period`), failure info. **Basis for all revenue reporting.**
- **`webhook_events`** — processed Stripe `event.id` for idempotent handling.

## Subscribing from the app (in-app browser)

The app never takes a card. «Suscribirme» opens the subscription page on the web in an in-app browser that closes by itself when done, so the member is back where they were, with access:

1. The app POSTs `/api/auth/web-handoff/create` `{ path: '/pagar', returnUrl: 'dmtx://suscripcion-lista' }` and gets a link with a one-time code (5 minutes, single use, only its hash kept in Better Auth's `verification` table). Plugin: `packages/auth/src/web-handoff.ts`.
2. It opens it with `WebBrowser.openAuthSessionAsync(url, returnUrl, { preferEphemeralSession: true })` (`apps/mobile/src/lib/web-checkout.ts`).
3. `/web-handoff/redeem` spends the code, opens a separate web session (cookie), remembers the return link in `dmtx_app_return` and redirects to `CHECKOUT_ORIGIN + path` — the admin's `/pagar` for now (`apps/admin/src/app/pagar`), the members' web later.
4. When done, the page goes to `/api/auth/web-handoff/return?status=…`, which 302s to the app's link (iOS only closes the sheet on a server redirect). The app then rereads `/me`; access comes from the DB, never from the redirect.

Only `/pagar` and `/cuenta` can be handed to, and only `dmtx://` return links (`exp://` too outside production).

**On the page** (`/pagar`): `GET /api/app/me/billing` (price, trial end, saved card) → `POST …/setup-intent` → Stripe's Payment Element confirms the SetupIntent (`usage: 'off_session'`, cards only) → `POST …/subscribe { setupIntentId }` (`subscribeWithSetupIntent` in `apps/api/src/lib/billing.ts`):

- **In the free trial:** the card and the plan's price go on the trial row; `next_charge_date` = the trial's end. Nothing is charged now.
- **Already subscribed:** only the card changes.
- **No trial left:** the first period is charged now (PaymentIntent `off_session`, idempotency key `subscribe-<setupIntentId>`), a new `active` episode starts, and a `payments` row records it.

The `setup_intent.succeeded` webhook runs the same function, so a closed sheet still subscribes; it's safe to run twice (same card → nothing to do; the one-live-per-user index and Stripe's idempotency key keep it to one episode and one charge).

**Managing it** (`/cuenta`, from the app's «Tarjeta y pago»): the price, the next charge (or when a canceled one ends), the card with «Cambiar» (a new SetupIntent; with a charge pending it's retried at once), the charges so far, and «Cancelar suscripción» (`POST …/cancel` sets `cancel_at_period_end`: access lasts until the paid period or the trial ends, then the daily run ends it without charging) / «Reanudar» (`POST …/resume`). `/pagar` sends who's subscribed to `/cuenta`, and `/cuenta` sends who isn't to `/pagar`.

**In the admin:** «Cobros» lists every charge attempt with this month's revenue, paying subscribers, trials with a card and pending charges, and «Cobrar ahora» runs today's charges; each user's page lists their charges and next charge date.

**The plan** (`plan_settings`, one row) is set in the admin's «Plan y precio»: price, interval, trial days. A subscription copies the price when it starts; a change applies to the next subscribers.

**Webhook** `POST /api/webhooks/stripe` (events on your account): `setup_intent.succeeded`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.requires_action`, `charge.refunded`, `charge.dispute.created`. Locally: `stripe listen --api-key $STRIPE_SECRET_KEY --forward-to localhost:8787/api/webhooks/stripe` (its `whsec_` goes in `STRIPE_WEBHOOK_SECRET`).

## The charge loop (built: `apps/api/src/lib/charges.ts`)

What runs today: a second daily cron (`0 14 * * *`, `CHARGE_CRON` in `src/index.ts`) calls `chargeDue`, which charges up to 500 due subscriptions, 5 at a time, inline (the Queue below is for when one run isn't enough). Admins can run it now with `POST /api/subscriptions/charge-due`.

- **Due** = live (`trialing`/`active`/`past_due`), a card on file, a price, `next_charge_date <= today`.
- **Period** paid = from `current_period_end` (renewal) or `trial_end` (first charge) for one interval; payment idempotency key `{subscription}:{period_start}:{attempt}`, and a period already paid is never charged again.
- **Success** → `active`, periods advance, `failed_attempts = 0`; Stripe emails the receipt (`receipt_email`).
- **Failure** → `past_due`, retried 1, 3, 5 and 7 days after the first failure (Resend email each time); when the fourth retry fails too → `canceled`. **Access stays while it retries**: a week to sort the card out.
- **Still processing** (Stripe answers `processing`, rare with cards) → a `pending` payments row, nothing counted against the member, no email; `next_charge_date` moves to tomorrow so the run asks Stripe again instead of charging twice. The `payment_intent.succeeded` / `payment_failed` webhooks settle it first (`settleRenewal`): the period advances, or the refusal goes into the retries. The first charge on `/pagar` works the same way (`subscribeWithSetupIntent` keeps a `pending` row and answers `processing`; the page shows «Pago en proceso» and the webhook, carrying the SetupIntent id in the PaymentIntent's metadata, calls it again to create the episode).
- `cancel_at_period_end` → ends when the paid time does, no charge.
- Entitlement: a trial with a card stays open past its end, and a paid subscription past its period end, until the day's run renews or ends them.

Original design notes:

1. **Signup (web):** create a Stripe Customer, save the card via a **SetupIntent** (`usage: 'off_session'`, with mandate text), store `default_payment_method_id`.
2. **Daily cron** — a Cloudflare **Cron Trigger** on the API Worker (`scheduled()` handler) selects `subscriptions WHERE status IN ('active','past_due') AND next_charge_date <= today` and **enqueues each to a Cloudflare Queue** (don't charge inline — Worker CPU + Stripe rate limits). Queue consumers charge in parallel with backoff.
3. **Charge** = Stripe **PaymentIntent** `off_session: true, confirm: true`, amount = price − discount, **idempotency key `{subscription_id}:{period_start}`**. Check no succeeded/pending `payments` row exists for the period first.
4. **Success** → append `payments` (succeeded), advance `current_period_*` + `next_charge_date`, reset `failed_attempts`.
5. **Decline** → append `payments` (failed), `failed_attempts++`, set `past_due`, schedule dunning retries (+1/+3/+5/+7 days), Resend email; after N → `canceled` + revoke access.
6. **`requires_action` (SCA/3DS)** → email the user a confirmation link; resolve via webhook.
7. **Webhooks** (`payment_intent.*`, `charge.refunded`, `charge.dispute.created`, `payment_method.*`) reconcile final state — standard Workers rules (async `constructEventAsync`, raw body once, public route, `event.id` idempotency).

## Reporting (all local SQL — never live Stripe API)

- Next billing date → `subscriptions.next_charge_date`.
- Revenue in a period → `SUM(amount) FROM payments WHERE status='succeeded' AND charged_at BETWEEN …`.
- Revenue by segment → join `payments → user/profile`, group by cohort/plan/discount/geo.
- MRR / churn / ARPU → derived from `subscriptions` + `payments`.
- Scale path: indexed queries → nightly rollup tables → Neon read replica / warehouse only if needed.

## Responsibilities we own (cost of control)

Idempotency / double-charge prevention, dunning schedule, off-session SCA handling, refunds + proration on mid-cycle price changes, and reconciliation.

## App-store note

Stripe web subscriptions only. Charging for digital subscriptions **inside** the iOS/Android app requires Apple/Google IAP — plan the mobile monetization around web signup (or add RevenueCat) before shipping the app.
