import '../../__mocks__/prisma';
import { Prisma } from '@prisma/client';
import { prismaMock } from '../../__mocks__/prisma';
import { RefundService } from '../caisse/refund.service';

jest.mock('../../db/stripe', () => ({ stripe: { refunds: { create: jest.fn() } } }));
import { stripe } from '../../db/stripe';

// Simule la garantie d'idempotence Stripe et la garde DB compare-and-set.
// Aucun appel Stripe ni acces a une base reelle.
describe('Remboursements : coherence Stripe / registre en cas de reprise', () => {
  let recordedCents: number;
  let stripeCents: number;
  let refundRows: number;
  let lostResponse: boolean;
  let stripeKeys: Set<string>;
  const service = new RefundService();

  beforeEach(() => {
    jest.clearAllMocks();
    recordedCents = 0; stripeCents = 0; refundRows = 0; lostResponse = false;
    stripeKeys = new Set();
    (prismaMock.payment.findUnique as jest.Mock).mockImplementation(async () => ({
      id: 'pay-audit', clubId: 'club-1', amount: new Prisma.Decimal(25),
      refundedAmount: new Prisma.Decimal(recordedCents / 100), method: 'ONLINE',
      status: 'CAPTURED', sourcePackageId: null, stripePaymentIntentId: 'pi_audit',
    } as never));
    prismaMock.club.findUnique.mockResolvedValue({ stripeAccountId: 'acct_audit' } as never);
    prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
    (prismaMock.payment.updateMany as jest.Mock).mockImplementation(async (args: any) => {
      if (Math.round(Number(args.where.refundedAmount) * 100) !== recordedCents) return { count: 0 };
      recordedCents += Math.round(Number(args.data.refundedAmount.increment) * 100);
      return { count: 1 };
    });
    (prismaMock.refund.create as jest.Mock).mockImplementation(async () => { refundRows++; return { id: `rf-${refundRows}` } as never; });
    prismaMock.payment.update.mockResolvedValue({ id: 'pay-audit' } as never);
    (stripe.refunds.create as jest.Mock).mockImplementation(async (body, options) => {
      if (!stripeKeys.has(options.idempotencyKey)) {
        stripeKeys.add(options.idempotencyKey);
        stripeCents += body.amount;
      }
      if (lostResponse) { lostResponse = false; throw new Error('NETWORK_RESPONSE_LOST'); }
      return { id: `re-${options.idempotencyKey}` };
    });
  });

  const refund = (amount: number) => service.refund({ paymentId: 'pay-audit', clubId: 'club-1', amount, feeRefund: 'keep' });

  it('deux demandes simultanees identiques ne remboursent qu une fois', async () => {
    const results = await Promise.allSettled([refund(5), refund(5)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(stripeCents).toBe(500);
    expect(recordedCents).toBe(500);
    expect(refundRows).toBe(1);
  });

  it('une reponse Stripe perdue est recuperable sans second remboursement', async () => {
    lostResponse = true;
    await expect(refund(5)).rejects.toThrow('NETWORK_RESPONSE_LOST');
    expect(recordedCents).toBe(0);
    await refund(5);
    expect(stripeCents).toBe(500);
    expect(recordedCents).toBe(500);
    expect(refundRows).toBe(1);
  });

  it('deux partiels successifs legitimes sont comptabilises exactement', async () => {
    await refund(5);
    await refund(10);
    expect(stripeCents).toBe(1500);
    expect(recordedCents).toBe(1500);
    expect(refundRows).toBe(2);
  });

  it('deux partiels simultanes differents gardent Stripe et le registre coherents', async () => {
    await Promise.allSettled([refund(5), refund(10)]);
    expect({ stripeCents, recordedCents }).toEqual({ stripeCents: recordedCents, recordedCents });
  });

  it.each([0.001, 1.005, Infinity])('refuse le montant non monetaire %s avant tout effet', async (amount) => {
    await expect(refund(amount)).rejects.toThrow('VALIDATION_ERROR');
    expect(stripe.refunds.create).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});
