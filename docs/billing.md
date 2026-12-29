# Billing (self-managed)

Stripe is only the **payment rail** (Customers, saved cards, PaymentIntents). Our DB owns the pricing and schedule so admins can set **custom per-user prices**, discounts/comps, and report on everything with SQL. **Not yet implemented** — this is the design + the tables that already exist.

## Tables (in `packages/db/src/schema/billing.ts`)

- **`subscriptions`** — one row per subscription **episode** (a continuous relationship), and **`kind`** says what it is (2026-12-22): **`trial`** — free with an end (`trial_end`): the sign-up trial (provisioned lazily on first access, the trial days of «Planes y precios», else `TRIAL_DAYS`) or one the admin gives by days or until a date; the app shows «te quedan N días» and offers to subscribe, and a card added during it is charged **when it ends** (the row converts to `paid` in place; nothing is charged at once); **`paid`** — the plan's price, renewed by the charge loop; **`free`** — free for good (admin-given, no end, never charged). A user accumulates episodes over time (resubscribe, a free grant…); **at most one is "live"** (`status IN active|trialing|past_due|paused`), enforced by a partial unique index `subscriptions_one_live_per_user` on `user_id`. Terminal rows (`canceled`, `expired`) are kept as history. Fields: `unit_amount` / `currency` / `interval_unit` + `interval_count` (the custom price), `discount_id` / inline `discount_*`, `status` (active|trialing|past_due|paused|canceled|expired), `current_period_start/end`, `ended_at`, `trial_end`, **`next_charge_date`** (what the cron scans), `default_payment_method_id`, `failed_attempts`, `stripe_customer_id`.
- **`discounts`** — reusable coupons (percent|fixed, duration, validity, max redemptions).
- **`invoices`** — what a member was billed: **one per period that came due** (the first charge, each renewal), issued **before** the card is charged, numbered in order within its year (**`number`**: `2026-000001`, from `invoice_counters`), `status` (**open** until a charge pays it → **paid**; **void** when a first charge was refused, nothing was owed; **uncollectible** when a renewal is given up after the retries), `subtotal` / `discount_amount` / `tax_amount` (none yet) / `total` / `amount_paid` / `amount_refunded`, `period_start/end`, `issued_at` / `paid_at` / `closed_at`, `billing_name` / `billing_email` as they were, `stripe_payment_intent_id` (the charge that paid it, or the last tried), and **`key`** (unique; what makes a period's invoice one: `<subscription>:<period_start>`, or `subscribe-<setup_intent>` for a first charge before the subscription row exists). **`invoice_lines`**: its lines (`kind` subscription|proration|adjustment, description, quantity, unit_amount, amount, period) — today one, the plan's period. **Basis for all revenue reporting** (by `paid_at`). Receipts to the member still come from Stripe (`receipt_email`); the pages list the invoices.
- **`payments`** — ledger, **one row per charge attempt against an invoice** (`invoice_id`; the retries of a refused renewal are attempts 2, 3…): `amount`, `status` (pending|succeeded|failed|requires_action|refunded), `stripe_payment_intent_id`, `attempt`, `idempotency_key` (`<invoice key>:<attempt>`, Stripe's too), failure info, `charged_at`.
- **`webhook_events`** — processed Stripe `event.id` for idempotent handling.

Same shape as Stripe's own (Subscription → Invoice → PaymentIntent) and Chargebee's or Recurly's: the subscription row mutates as periods pass, the invoices accumulate. Lines with several concepts, taxes and credit notes have their columns waiting (`tax_amount`, line `kind`) for when the marketplace needs them.

## Subscribing from the app (in-app browser)

The app never takes a card. «Suscribirme» opens the subscription page on the web in an in-app browser that closes by itself when done, so the member is back where they were, with access:

1. The app POSTs `/api/auth/web-handoff/create` `{ path: '/pagar', returnUrl: 'dmtx://suscripcion-lista' }` and gets a link with a one-time code (5 minutes, single use, only its hash kept in Better Auth's `verification` table). Plugin: `packages/auth/src/web-handoff.ts`.
2. It opens it with `WebBrowser.openAuthSessionAsync(url, returnUrl, { preferEphemeralSession: true })` (`apps/mobile/src/lib/web-checkout.ts`).
3. `/web-handoff/redeem` spends the code, opens a separate web session (cookie), remembers the return link in `dmtx_app_return` and redirects to `CHECKOUT_ORIGIN + path` — the admin's `/pagar` for now (`apps/admin/src/app/pagar`), the members' web later.
4. When done, the page goes to `/api/auth/web-handoff/return?status=…`, which 302s to the app's link (iOS only closes the sheet on a server redirect). The app then rereads `/me`; access comes from the DB, never from the redirect.

Only `/pagar` and `/cuenta` can be handed to, and only `dmtx://` return links (`exp://` too outside production).

**On the page** (`/pagar`): `GET /api/app/me/billing` (the plans, trial end, saved card) → the plan is chosen → `POST …/setup-intent` → Stripe's Payment Element confirms the SetupIntent (`usage: 'off_session'`, cards only) → `POST …/subscribe { setupIntentId }` (`subscribeWithSetupIntent` in `apps/api/src/lib/billing.ts`):

- **In the free trial:** the card and the chosen plan's price go on the trial row; `next_charge_date` = the trial's end. Nothing is charged now.
- **Already subscribed:** only the card changes.
- **No trial left:** the first period is charged now (PaymentIntent `off_session`, idempotency key `subscribe-<setupIntentId>`), a new `active` episode starts, and a `payments` row records it.

The `setup_intent.succeeded` webhook runs the same function, so a closed sheet still subscribes; it's safe to run twice (same card → nothing to do; the one-live-per-user index and Stripe's idempotency key keep it to one episode and one charge).

**Managing it** (`/cuenta`, from the app's «Tarjeta y pago»): the price, the next charge (or when a canceled one ends), the card with «Cambiar» (a new SetupIntent; with a charge pending it's retried at once), the charges so far, and «Cancelar suscripción» (`POST …/cancel` sets `cancel_at_period_end`: access lasts until the paid period or the trial ends, then the daily run ends it without charging) / «Reanudar» (`POST …/resume`). `/pagar` sends who's subscribed to `/cuenta`, and `/cuenta` sends who isn't to `/pagar`.

**In the admin:** «Cobros» lists every invoice (number, who, total, status, and how collecting it went: «2 intentos · Rechazado: …», «Cubre hasta…»), filterable by paid / pending / uncollectible / refunded / void, with this month's revenue (invoices paid this month), paying subscribers, trials with a card and open invoices; «Cobrar ahora» runs today's charges. Each user's page lists their invoices with their attempts, and the access form: «Gratis hasta una fecha» (days or a date: a `trial`) or «Gratis para siempre» (`free`), «Quitar el acceso» to end the live episode. `POST /api/subscriptions/:userId/trial { days?, until? }` and `/grant` (forever).

**The plans** (`plans`: name, price, interval, `active` = offered) are set in the admin's «Planes y precios» (`/configuracion/planes`; `GET/POST /api/subscriptions/plans`, `PATCH/DELETE …/plans/:id`). All give the same access. A subscription copies the price when it starts and keeps `plan_id`; a change applies to the next subscribers, and deleting a plan leaves who has it paying the same. With more than one offered, `/pagar` asks which («Elige tu plan», with what a longer one comes to a month); with none, it says there are no plans yet. The choice goes on the SetupIntent's metadata (`PUT …/setup-intent/:id/plan`) just before the card is confirmed, so the webhook subscribes to the same one.

**The free trial** (`plan_settings`, one row: `trial_days`; `PUT /api/subscriptions/trial-days`) is apart and the same for every plan: it starts with the account, before a plan is chosen. A member can't switch plans yet (cancel, then subscribe to the other).

**Webhook** `POST /api/webhooks/stripe` (events on your account): `setup_intent.succeeded`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.requires_action`, `charge.refunded`, `charge.dispute.created`. Locally: `stripe listen --api-key $STRIPE_SECRET_KEY --forward-to localhost:8787/api/webhooks/stripe` (its `whsec_` goes in `STRIPE_WEBHOOK_SECRET`).

## The charge loop (built: `apps/api/src/lib/charges.ts`)

Each due subscription gets its period's invoice **issued first** (`invoiceForPeriod` in `apps/api/src/lib/invoices.ts`; the one already issued is reused, so a run that died, the webhook and a retry all meet on the same row), then the card is charged for `invoice.total` with idempotency key `<invoice key>:<attempt>`; the outcome is a `payments` row against it. Paid → the invoice is `paid` and the subscription advances (`kind` becomes `paid` if it was a trial). Refused → the invoice stays `open` while the retries run; after the last one the subscription is canceled and the invoice `uncollectible`. A first charge from `/pagar` works the same under the key `subscribe-<setupIntent>`; refused, its invoice is `void` (the member was never subscribed).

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
