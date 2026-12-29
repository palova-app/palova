/** Real Stripe API, TEST MODE only. Does not validate the application's UI/webhooks. */
import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { prisma } from '../src/db/prisma';

async function main() {
  assert.equal(process.env.STRIPE_SANDBOX_AUDIT_ALLOWED, '1');
  assert.ok(process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_'), 'TEST secret required');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL!).hostname), 'Local DB required');
  assert.ok(process.env.STRIPE_AUDIT_CLUB_SLUG, 'Select a club explicitly');
  const club = await prisma.club.findUniqueOrThrow({ where: { slug: process.env.STRIPE_AUDIT_CLUB_SLUG }, select: { stripeAccountId: true, stripeAccountStatus: true } });
  assert.equal(club.stripeAccountStatus, 'ACTIVE'); assert.ok(club.stripeAccountId);
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2026-05-27.dahlia', timeout: 12000, maxNetworkRetries: 0 });
  const scope = { stripeAccount: club.stripeAccountId! };
  assert.equal((await stripe.accounts.retrieve(club.stripeAccountId!)).charges_enabled, true);
  const run = 'palova-audit-' + randomUUID();
  const intents: string[] = [];
  const create = async (sample: string) => {
    const pi = await stripe.paymentIntents.create({ amount: 1000, currency: 'eur', payment_method_types: ['card'], metadata: { audit: run, sample } }, { ...scope, idempotencyKey: run + sample });
    intents.push(pi.id); assert.equal(pi.livemode, false); return pi;
  };
  try {
    const ordinary = await create('visa');
    const paid = await stripe.paymentIntents.confirm(ordinary.id, { payment_method: 'pm_card_visa' }, scope);
    assert.equal(paid.status, 'succeeded'); assert.equal(paid.amount_received, 1000);
    console.log('PASS Stripe sandbox card success');
    const partial = await stripe.refunds.create({ payment_intent: paid.id, amount: 400 }, { ...scope, idempotencyKey: run + '-partial' });
    assert.equal(partial.status, 'succeeded'); assert.equal(partial.amount, 400);
    const rest = await stripe.refunds.create({ payment_intent: paid.id, amount: 600 }, { ...scope, idempotencyKey: run + '-remaining' });
    assert.equal(rest.status, 'succeeded');
    const charge = await stripe.charges.retrieve(paid.latest_charge as string, {}, scope);
    assert.equal(charge.amount_refunded, 1000); assert.equal(charge.refunded, true);
    console.log('PASS Stripe sandbox partial and remaining network refund');
    const declined = await create('decline');
    let declinedCode: string | undefined;
    try { await stripe.paymentIntents.confirm(declined.id, { payment_method: 'pm_card_chargeDeclined' }, scope); }
    catch (error) { declinedCode = (error as { code?: string }).code; }
    assert.equal(declinedCode, 'card_declined');
    assert.equal((await stripe.paymentIntents.retrieve(declined.id, {}, scope)).status, 'requires_payment_method');
    console.log('PASS Stripe sandbox card decline');
    const challenge = await create('3ds');
    const action = await stripe.paymentIntents.confirm(challenge.id, { payment_method: 'pm_card_threeDSecure2Required', use_stripe_sdk: true, return_url: 'https://palova.test/stripe-audit-return' }, scope);
    assert.equal(action.status, 'requires_action'); assert.equal(action.amount_received, 0); assert.ok(action.next_action);
    console.log('PASS Stripe sandbox requires 3DS action without marking payment successful');
  } finally {
    for (const id of intents) {
      const pi = await stripe.paymentIntents.retrieve(id, {}, scope); assert.equal(pi.livemode, false);
      if (pi.status === 'succeeded') {
        const charge = await stripe.charges.retrieve(pi.latest_charge as string, {}, scope);
        const remaining = charge.amount - charge.amount_refunded;
        if (remaining > 0) await stripe.refunds.create({ payment_intent: id, amount: remaining }, { ...scope, idempotencyKey: run + '-cleanup-' + id });
      } else if (['requires_payment_method', 'requires_confirmation', 'requires_action', 'requires_capture'].includes(pi.status)) {
        await stripe.paymentIntents.cancel(id, {}, scope);
      }
    }
    console.log('Cleanup: pending test intents canceled; charged test balance refunded');
  }
}
main().catch(error => {
  // Never log errors containing keys or client secrets.
  console.error('Stripe sandbox audit failed', { type: error?.type || error?.name, code: error?.code, status: error?.statusCode });
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
