// Inbound webhooks (no session: each one is verified with its own secret).
import { and, eq, isNull } from 'drizzle-orm';
import type Stripe from 'stripe';
import { invoices, mediaAssets, payments, webhookEvents } from '@dmtx/db';
import { stripeOf, subscribeWithSetupIntent } from '../lib/billing';
import { settleRenewal } from '../lib/charges';
import { verifyStreamWebhook } from '../lib/cloudflare';
import { refreshVideo } from '../lib/media';
import { createApp } from '../lib/openapi';

export const webhooksRoute = createApp();

/**
 * Cloudflare Stream: "video ready" / "video errored". We only take the uid
 * from the payload and ask Stream for the rest, so a forged body can at most
 * trigger a refresh.
 */
webhooksRoute.post('/stream', async (c) => {
  const secret = c.env.CF_STREAM_WEBHOOK_SECRET;
  if (!secret) return c.json({ error: 'Webhook no configurado' }, 404);
  const body = await c.req.text();
  if (!(await verifyStreamWebhook(secret, c.req.header('webhook-signature'), body))) {
    return c.json({ error: 'Firma inválida' }, 401);
  }
  let uid: string | undefined;
  try {
    uid = (JSON.parse(body) as { uid?: string }).uid;
  } catch {
    uid = undefined;
  }
  if (!uid) return c.json({ error: 'Sin uid' }, 400);
  const db = c.get('db');
  const [row] = await db
    .select()
    .from(mediaAssets)
    .where(and(eq(mediaAssets.externalId, uid), isNull(mediaAssets.deletedAt)))
    .limit(1);
  if (row) await refreshVideo(db, c.env, row);
  return c.json({ ok: true });
});

/**
 * Stripe: a backstop. We charge and save cards ourselves, synchronously; these
 * events only make sure the outcome lands when the page or the request didn't
 * finish (a closed sheet, a timeout), and record refunds and disputes. Each
 * event is handled once (`webhook_events`).
 */
webhooksRoute.post('/stripe', async (c) => {
  const secret = c.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !c.env.STRIPE_SECRET_KEY) return c.json({ error: 'Webhook no configurado' }, 404);
  const stripe = stripeOf(c.env);
  const body = await c.req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, c.req.header('stripe-signature') ?? '', secret);
  } catch {
    return c.json({ error: 'Firma inválida' }, 400);
  }

  const db = c.get('db');
  const [fresh] = await db.insert(webhookEvents).values({ id: event.id, type: event.type }).onConflictDoNothing().returning();
  if (!fresh) return c.json({ ok: true, duplicate: true });

  try {
    switch (event.type) {
      case 'setup_intent.succeeded': {
        const si = event.data.object;
        if (si.metadata?.purpose === 'subscription' && si.metadata.userId) {
          await subscribeWithSetupIntent(db, c.env, si.metadata.userId, si.id);
        }
        break;
      }
      case 'payment_intent.succeeded':
      case 'payment_intent.payment_failed':
      case 'payment_intent.requires_action': {
        const pi = event.data.object;
        // A charge that was still processing when we asked: the outcome lands
        // where the charge was made, so a first charge subscribes and a renewal
        // advances (or goes into the retries). Settled ones only keep the details.
        if (pi.metadata?.purpose === 'subscription' && pi.metadata.userId && pi.metadata.setupIntentId) {
          await subscribeWithSetupIntent(db, c.env, pi.metadata.userId, pi.metadata.setupIntentId);
          break;
        }
        if (pi.metadata?.purpose === 'renewal') {
          await settleRenewal(db, c.env, pi);
          break;
        }
        const status =
          event.type === 'payment_intent.succeeded' ? 'succeeded' : event.type === 'payment_intent.requires_action' ? 'requires_action' : 'failed';
        await db
          .update(payments)
          .set({
            status,
            ...(status === 'succeeded' ? { chargedAt: new Date() } : {}),
            ...(status === 'failed'
              ? { failureCode: pi.last_payment_error?.decline_code ?? pi.last_payment_error?.code ?? null, failureReason: pi.last_payment_error?.message ?? null }
              : {}),
          })
          .where(eq(payments.stripePaymentIntentId, pi.id));
        break;
      }
      case 'charge.refunded': {
        const charge = event.data.object;
        const pi = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
        if (pi && charge.refunded) {
          const [paid] = await db.update(payments).set({ status: 'refunded' }).where(eq(payments.stripePaymentIntentId, pi)).returning({ invoiceId: payments.invoiceId });
          if (paid?.invoiceId) await db.update(invoices).set({ amountRefunded: charge.amount_refunded, updatedAt: new Date() }).where(eq(invoices.id, paid.invoiceId));
        }
        break;
      }
      case 'charge.dispute.created': {
        // Logged for now; the admin's payments view will show disputes.
        console.warn('Stripe dispute', event.data.object.id, event.data.object.payment_intent);
        break;
      }
    }
  } catch (e) {
    // Let Stripe retry: forget the event so the retry is handled.
    await db.delete(webhookEvents).where(eq(webhookEvents.id, event.id));
    throw e;
  }
  return c.json({ ok: true });
});
