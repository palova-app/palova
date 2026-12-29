/**
 * Régression des remboursements sur PostgreSQL local réel, Stripe simulé.
 * FINANCIAL_AUDIT_ALLOWED=1 node -r ts-node/register scripts/auditRefundPostgres.ts
 * Chaque passage crée son club et ses paiements, puis supprime seulement ces données.
 */
import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../src/db/prisma';
import { stripe } from '../src/db/stripe';
import { RefundService } from '../src/services/caisse/refund.service';

async function main() {
  assert.equal(process.env.FINANCIAL_AUDIT_ALLOWED, '1', 'FINANCIAL_AUDIT_ALLOWED=1 requis');
  const database = new URL(process.env.DATABASE_URL ?? '');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname), 'Base locale requise');
  const suffix = randomUUID().replaceAll('-', '');
  const club = await prisma.club.create({ data: {
    slug: `e2e-financial-${suffix}`, name: 'Audit financier E2E',
    address: '1 rue des Tests', city: 'Paris', postalCode: '75001',
    stripeAccountId: 'acct_e2e_simulated', listedInDirectory: false, sitePublished: false,
  } });
  const paymentIds: string[] = [];
  const external = new Map<string, number>();
  let responseLost = false;
  const originalCreate = stripe.refunds.create;
  const originalRead = prisma.payment.findUnique.bind(prisma.payment);
  const service = new RefundService();
  let scenarios = 0;

  (stripe.refunds.create as any) = async (body: { amount: number }, options: { idempotencyKey: string }) => {
    if (!external.has(options.idempotencyKey)) external.set(options.idempotencyKey, body.amount);
    if (responseLost) { responseLost = false; throw new Error('NETWORK_RESPONSE_LOST'); }
    return { id: `re_e2e_${external.size}` };
  };

  async function payment(method: 'ONLINE' | 'CASH' = 'ONLINE') {
    const row = await prisma.payment.create({ data: {
      clubId: club.id, amount: new Prisma.Decimal(25), method,
      ...(method === 'ONLINE' ? { stripePaymentIntentId: `pi_e2e_${randomUUID()}` } : {}),
    } });
    paymentIds.push(row.id);
    external.clear();
    return row;
  }
  const refund = (id: string, amount: number) => service.refund({ paymentId: id, clubId: club.id, amount });

  async function inspect(id: string, expectedCents: number, rows: number, online = true) {
    const row = await originalRead({ where: { id }, include: { refunds: true } });
    assert.ok(row);
    assert.equal(Math.round(Number(row.refundedAmount) * 100), expectedCents);
    assert.equal(row.refunds.length, rows);
    assert.equal(row.refunds.reduce((sum, r) => sum + Math.round(Number(r.amount) * 100), 0), expectedCents);
    if (online) assert.equal([...external.values()].reduce((a, b) => a + b, 0), expectedCents);
    scenarios++;
  }

  async function race(id: string, amounts: number[]) {
    // Les deux lectures voient réellement le même état avant les deux UPDATE concurrents.
    let readCount = 0;
    let release!: () => void;
    const ready = new Promise<void>((resolve) => { release = resolve; });
    (prisma.payment.findUnique as any) = async (args: any) => {
      const row = await originalRead(args);
      if (args.where.id === id) { readCount++; if (readCount === amounts.length) release(); await ready; }
      return row;
    };
    try {
      return await Promise.allSettled(amounts.map((amount) => refund(id, amount)));
    } finally {
      (prisma.payment.findUnique as any) = originalRead;
    }
  }

  try {
    for (const amounts of [[5, 10], [5, 5]]) {
      const p = await payment();
      const results = await race(p.id, amounts);
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      assert.equal(rejected.reason.message, 'ALREADY_REFUNDED');
      await inspect(p.id, [...external.values()][0], 1);
    }

    const sequential = await payment();
    await refund(sequential.id, 5);
    await refund(sequential.id, 10);
    await inspect(sequential.id, 1500, 2);

    const lost = await payment();
    responseLost = true;
    await assert.rejects(refund(lost.id, 5), /NETWORK_RESPONSE_LOST/);
    const afterLoss = await originalRead({ where: { id: lost.id } });
    assert.equal(Number(afterLoss?.refundedAmount), 0);
    await refund(lost.id, 5);
    await inspect(lost.id, 500, 1);

    for (const amount of [0.001, 1.005, Infinity]) {
      const invalid = await payment();
      await assert.rejects(refund(invalid.id, amount), /VALIDATION_ERROR/);
      await inspect(invalid.id, 0, 0);
    }

    const manual = await payment('CASH');
    const manualResults = await race(manual.id, [5, 10]);
    assert.equal(manualResults.filter((r) => r.status === 'fulfilled').length, 1);
    const manualRow = await originalRead({ where: { id: manual.id } });
    await inspect(manual.id, Math.round(Number(manualRow?.refundedAmount) * 100), 1, false);
    console.log(`${scenarios} scénarios réussis : PostgreSQL réel, Stripe simulé.`);
  } finally {
    (stripe.refunds.create as any) = originalCreate;
    (prisma.payment.findUnique as any) = originalRead;
    await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
    await prisma.club.delete({ where: { id: club.id } });
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
