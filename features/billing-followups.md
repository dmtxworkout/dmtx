# Billing follow-ups

**Status:** idea — not scheduled
**Added:** 2026-11-11

## Summary
What the self-managed billing (docs/billing.md) still lacks after phases 1–4:
running the charges through a Cloudflare Queue, editing one member's price in
the admin, and refunds from the admin.

## Why
- **Queue:** today the daily cron (`0 14 * * *`, `chargeDue` in
  `apps/api/src/lib/charges.ts`) charges inline, 5 at a time, up to 500 per run.
  Fine for now; with thousands due the same day it can hit the Worker's time
  limit and Stripe's rate limit. The design in docs/billing.md is cron →
  Cloudflare Queue → consumers that charge with backoff.
- **Per-member price:** the model already keeps each subscription's own price
  (`subscriptions.unit_amount`, discounts), but the admin can only set the plan
  for new subscribers («Plan y precio»).
- **Refunds:** today they're made in Stripe's dashboard; the
  `charge.refunded` webhook marks the payment refunded.

## Open questions
- Queue: when to switch (volume threshold), retries/backoff per message, and a
  dead-letter queue for charges that keep erroring.
- Per-member price: does a change apply from the next charge only (yes, most
  likely), and do we email the member about it?
- Refunds: full only or partial too; does a refund also end access?

## What it would touch
- `apps/api/wrangler.toml` (`[[queues.producers]]` / `[[queues.consumers]]`),
  the Worker's `queue()` handler, `chargeDue` splitting into enqueue + charge one.
  Needs Cloudflare Queues on the account (paid Workers plan).
- `PATCH /api/subscriptions/users/:id/price` + a field on the user's page in the admin.
- `POST /api/subscriptions/payments/:id/refund` (Stripe `refunds.create`) + a
  button in «Cobros» and on the user's page.

## Prerequisites
Phases 1–4 (built 2026-11-11). Stripe live keys and the production webhook.
