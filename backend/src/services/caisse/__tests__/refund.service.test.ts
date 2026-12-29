import '../../../__mocks__/prisma';
import { Prisma } from '@prisma/client';
import { prismaMock } from '../../../__mocks__/prisma';
import { RefundService } from '../refund.service';

jest.mock('../../../db/stripe', () => ({
  stripe: {
    refunds: { create: jest.fn() },
  },
}));

import { stripe } from '../../../db/stripe';

describe('RefundService.refund', () => {
  let service: RefundService;
  beforeEach(() => {
    service = new RefundService();
    prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
  });

  const cashPayment = {
    id: 'pay-1', clubId: 'club-1', amount: new Prisma.Decimal(25),
    refundedAmount: new Prisma.Decimal(0), method: 'CASH', sourcePackageId: null,
  };

  it('refuse un paiement inconnu ou d\'un autre club', async () => {
    prismaMock.payment.findUnique.mockResolvedValue(null as any);
    await expect(service.refund({ paymentId: 'x', clubId: 'club-1', amount: 5, feeRefund: 'keep' })).rejects.toThrow('PAYMENT_NOT_FOUND');
    prismaMock.payment.findUnique.mockResolvedValue({ ...cashPayment, clubId: 'autre' } as any);
    await expect(service.refund({ paymentId: 'pay-1', clubId: 'club-1', amount: 5, feeRefund: 'keep' })).rejects.toThrow('PAYMENT_NOT_FOUND');
  });

  it('refuse un montant <= 0 ou supérieur au remboursable', async () => {
    prismaMock.payment.findUnique.mockResolvedValue(cashPayment as any);
    await expect(service.refund({ paymentId: 'pay-1', clubId: 'club-1', amount: 0, feeRefund: 'keep' })).rejects.toThrow('VALIDATION_ERROR');
    await expect(service.refund({ paymentId: 'pay-1', clubId: 'club-1', amount: 30, feeRefund: 'keep' })).rejects.toThrow('REFUND_EXCEEDS_PAID');
  });

  it('remboursement partiel : updateMany conditionnel + Refund + status PARTIALLY_REFUNDED', async () => {
    prismaMock.payment.findUnique.mockResolvedValue(cashPayment as any);
    prismaMock.payment.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.refund.create.mockResolvedValue({ id: 'ref-1' } as any);
    prismaMock.payment.update.mockResolvedValue({ id: 'pay-1' } as any);
    await service.refund({ paymentId: 'pay-1', clubId: 'club-1', amount: 10, feeRefund: 'keep', createdByUserId: 'staff-1' });
    expect(prismaMock.payment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'pay-1' }),
      data: { refundedAmount: { increment: new Prisma.Decimal(10) } },
    }));
    expect(prismaMock.refund.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ paymentId: 'pay-1', clubId: 'club-1', createdByUserId: 'staff-1' }),
    }));
    expect(prismaMock.payment.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'pay-1' }, data: { status: 'PARTIALLY_REFUNDED' },
    }));
  });

  it('remboursement total : status REFUNDED', async () => {
    prismaMock.payment.findUnique.mockResolvedValue(cashPayment as any);
    prismaMock.payment.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.refund.create.mockResolvedValue({ id: 'ref-1' } as any);
    prismaMock.payment.update.mockResolvedValue({ id: 'pay-1' } as any);
    await service.refund({ paymentId: 'pay-1', clubId: 'club-1', amount: 25, feeRefund: 'keep' });
    expect(prismaMock.payment.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'REFUNDED' } }));
  });

  it('course concurrente : count===0 → ALREADY_REFUNDED', async () => {
    prismaMock.payment.findUnique.mockResolvedValue(cashPayment as any);
    prismaMock.payment.updateMany.mockResolvedValue({ count: 0 } as any);
    await expect(service.refund({ paymentId: 'pay-1', clubId: 'club-1', amount: 10, feeRefund: 'keep' })).rejects.toThrow('ALREADY_REFUNDED');
  });

  it('paiement prépayé (PACK_CREDIT) : recrédite le MemberPackage', async () => {
    prismaMock.payment.findUnique.mockResolvedValue({ ...cashPayment, method: 'PACK_CREDIT', sourcePackageId: 'pkg-1' } as any);
    prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-1', kind: 'ENTRIES' } as any);
    prismaMock.payment.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.memberPackage.update.mockResolvedValue({ id: 'pkg-1' } as any);
    prismaMock.refund.create.mockResolvedValue({ id: 'ref-1' } as any);
    prismaMock.payment.update.mockResolvedValue({ id: 'pay-1' } as any);
    await service.refund({ paymentId: 'pay-1', clubId: 'club-1', amount: 25, feeRefund: 'keep' });
    expect(prismaMock.memberPackage.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'pkg-1' }, data: { creditsRemaining: { increment: 1 } },
    }));
  });

  // Une entrée était rendue à CHAQUE remboursement quel qu'en soit le montant, alors que les
  // partiels successifs sont autorisés : un geste commercial du club, puis l'annulation du
  // reste par le joueur, rendaient 2 entrées pour 1 consommée.
  it('carnet ENTRIES : un remboursement PARTIEL ne rend aucune entrée', async () => {
    prismaMock.payment.findUnique.mockResolvedValue({ ...cashPayment, method: 'PACK_CREDIT', sourcePackageId: 'pkg-1' } as any);
    prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-1', kind: 'ENTRIES' } as any);
    prismaMock.payment.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.refund.create.mockResolvedValue({ id: 'ref-1' } as any);
    prismaMock.payment.update.mockResolvedValue({ id: 'pay-1' } as any);

    await service.refund({ paymentId: 'pay-1', clubId: 'club-1', amount: 10, feeRefund: 'keep' }); // 10 € sur 25 €

    expect(prismaMock.memberPackage.update).not.toHaveBeenCalled();
  });

  it('carnet ENTRIES : l entrée est rendue quand un dernier partiel SOLDE le paiement', async () => {
    // 10 € déjà remboursés sur 25 € : ce remboursement de 15 € solde le paiement.
    prismaMock.payment.findUnique.mockResolvedValue({
      ...cashPayment, method: 'PACK_CREDIT', sourcePackageId: 'pkg-1',
      refundedAmount: new Prisma.Decimal(10),
    } as any);
    prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-1', kind: 'ENTRIES' } as any);
    prismaMock.payment.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.memberPackage.update.mockResolvedValue({ id: 'pkg-1' } as any);
    prismaMock.refund.create.mockResolvedValue({ id: 'ref-2' } as any);
    prismaMock.payment.update.mockResolvedValue({ id: 'pay-1' } as any);

    await service.refund({ paymentId: 'pay-1', clubId: 'club-1', amount: 15, feeRefund: 'keep' });

    expect(prismaMock.memberPackage.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'pkg-1' }, data: { creditsRemaining: { increment: 1 } },
    }));
  });

  // Le porte-monnaie, lui, est divisible : il rend exactement le montant remboursé.
  it('carnet WALLET : un remboursement partiel recrédite le montant exact', async () => {
    prismaMock.payment.findUnique.mockResolvedValue({ ...cashPayment, method: 'WALLET', sourcePackageId: 'pkg-2' } as any);
    prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-2', kind: 'WALLET' } as any);
    prismaMock.payment.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.memberPackage.update.mockResolvedValue({ id: 'pkg-2' } as any);
    prismaMock.refund.create.mockResolvedValue({ id: 'ref-3' } as any);
    prismaMock.payment.update.mockResolvedValue({ id: 'pay-1' } as any);

    await service.refund({ paymentId: 'pay-1', clubId: 'club-1', amount: 10, feeRefund: 'keep' });

    const arg = (prismaMock.memberPackage.update as jest.Mock).mock.calls[0][0];
    expect(Number(arg.data.amountRemaining.increment)).toBe(10);
  });
});

describe('RefundService.refund — paiements ONLINE', () => {
  let service: RefundService;
  beforeEach(() => {
    service = new RefundService();
    jest.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
  });

  const onlinePayment = {
    id: 'pay-online-1',
    clubId: 'club-1',
    amount: new Prisma.Decimal(25),
    refundedAmount: new Prisma.Decimal(0),
    method: 'ONLINE',
    status: 'CAPTURED',
    sourcePackageId: null,
    stripePaymentIntentId: 'pi_1',
  };

  it('appelle stripe.refunds.create pour un paiement ONLINE', async () => {
    prismaMock.payment.findUnique.mockResolvedValue(onlinePayment as any);
    prismaMock.club.findUnique.mockResolvedValue({ stripeAccountId: 'acct_1' } as any);
    (stripe.refunds.create as jest.Mock).mockResolvedValue({ id: 'ref_1' });
    prismaMock.payment.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.refund.create.mockResolvedValue({ id: 'rf-1' } as any);
    prismaMock.payment.update.mockResolvedValue({ id: 'pay-online-1' } as any);

    await service.refund({ paymentId: 'pay-online-1', clubId: 'club-1', amount: 25, feeRefund: 'keep' });

    expect(stripe.refunds.create).toHaveBeenCalledWith(
      { payment_intent: 'pi_1', amount: 2500 },
      { stripeAccount: 'acct_1', idempotencyKey: 'refund:pay-online-1:0:2500' },
    );
  });

  describe('frais de réservation en ligne (platformFeeCents)', () => {
    const withFee = { ...onlinePayment, platformFeeCents: 40 };
    beforeEach(() => {
      prismaMock.club.findUnique.mockResolvedValue({ stripeAccountId: 'acct_1' } as any);
      (stripe.refunds.create as jest.Mock).mockResolvedValue({ id: 'ref_f' });
      prismaMock.payment.updateMany.mockResolvedValue({ count: 1 } as any);
      prismaMock.refund.create.mockResolvedValue({ id: 'rf-f' } as any);
      prismaMock.payment.update.mockResolvedValue({ id: 'pay-online-1' } as any);
    });

    it('le payeur annule (keep) : le club rend son prix, Palova garde le frais', async () => {
      prismaMock.payment.findUnique.mockResolvedValue(withFee as any);
      await service.refund({ paymentId: 'pay-online-1', clubId: 'club-1', amount: 25, feeRefund: 'keep' });
      expect(stripe.refunds.create).toHaveBeenCalledWith(
        { payment_intent: 'pi_1', amount: 2500 }, expect.anything(),
      );
    });

    it('le club annule (return) : le joueur récupère prix + frais', async () => {
      prismaMock.payment.findUnique.mockResolvedValue(withFee as any);
      await service.refund({ paymentId: 'pay-online-1', clubId: 'club-1', amount: 25, feeRefund: 'return' });
      expect(stripe.refunds.create).toHaveBeenCalledWith(
        { payment_intent: 'pi_1', amount: 2540, refund_application_fee: true }, expect.anything(),
      );
      // La base n'enregistre que la part du club.
      const arg = (prismaMock.refund.create as jest.Mock).mock.calls[0][0];
      expect(Number(arg.data.amount)).toBe(25);
    });

    it('geste partiel du club (return) : le frais n’est pas rendu', async () => {
      prismaMock.payment.findUnique.mockResolvedValue(withFee as any);
      await service.refund({ paymentId: 'pay-online-1', clubId: 'club-1', amount: 5, feeRefund: 'return' });
      expect(stripe.refunds.create).toHaveBeenCalledWith(
        { payment_intent: 'pi_1', amount: 500 }, expect.anything(),
      );
    });

    it('paiement sans frais (return) : rien d’ajouté', async () => {
      prismaMock.payment.findUnique.mockResolvedValue(onlinePayment as any);
      await service.refund({ paymentId: 'pay-online-1', clubId: 'club-1', amount: 25, feeRefund: 'return' });
      expect(stripe.refunds.create).toHaveBeenCalledWith(
        { payment_intent: 'pi_1', amount: 2500 }, expect.anything(),
      );
    });
  });

  it('idempotencyKey déterministe qui varie selon le déjà-remboursé (anti-double / non-collision)', async () => {
    // Remboursement partiel de 5 € sur un paiement déjà remboursé de 10 € → alreadyCents=1000.
    prismaMock.payment.findUnique.mockResolvedValue({
      ...onlinePayment, refundedAmount: new Prisma.Decimal(10),
    } as any);
    prismaMock.club.findUnique.mockResolvedValue({ stripeAccountId: 'acct_1' } as any);
    (stripe.refunds.create as jest.Mock).mockResolvedValue({ id: 'ref_2' });
    prismaMock.payment.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.refund.create.mockResolvedValue({ id: 'rf-2' } as any);
    prismaMock.payment.update.mockResolvedValue({ id: 'pay-online-1' } as any);

    await service.refund({ paymentId: 'pay-online-1', clubId: 'club-1', amount: 5, feeRefund: 'keep' });

    // Clé distincte du remboursement initial (0:2500) → deux remboursements légitimes ne se collapsent pas.
    expect(stripe.refunds.create).toHaveBeenCalledWith(
      { payment_intent: 'pi_1', amount: 500 },
      { stripeAccount: 'acct_1', idempotencyKey: 'refund:pay-online-1:1000:500' },
    );
  });

  it('ne pas appeler stripe.refunds.create pour un paiement CASH', async () => {
    prismaMock.payment.findUnique.mockResolvedValue({
      ...onlinePayment, method: 'CASH', stripePaymentIntentId: null,
    } as any);
    prismaMock.payment.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.refund.create.mockResolvedValue({ id: 'rf-1' } as any);
    prismaMock.payment.update.mockResolvedValue({ id: 'pay-online-1' } as any);

    await service.refund({ paymentId: 'pay-online-1', clubId: 'club-1', amount: 25, feeRefund: 'keep' });

    expect(stripe.refunds.create).not.toHaveBeenCalled();
  });

  it('ne crée pas le Refund DB si stripe.refunds.create échoue', async () => {
    prismaMock.payment.findUnique.mockResolvedValue(onlinePayment as any);
    prismaMock.club.findUnique.mockResolvedValue({ stripeAccountId: 'acct_1' } as any);
    (stripe.refunds.create as jest.Mock).mockRejectedValue(new Error('stripe error'));
    prismaMock.payment.updateMany.mockResolvedValue({ count: 1 } as any);

    await expect(
      service.refund({ paymentId: 'pay-online-1', clubId: 'club-1', amount: 25, feeRefund: 'keep' })
    ).rejects.toThrow('stripe error');

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    // Réservé avant Stripe, puis LIBÉRÉ : le montant n'est plus compté comme remboursé.
    const calls = prismaMock.payment.updateMany.mock.calls;
    expect(calls).toHaveLength(2);
    expect(Number((calls[1][0] as any).data.refundedAmount.increment)).toBe(-25);
  });

  it('lève STRIPE_NOT_CONFIGURED si le club n\'a pas de compte Stripe', async () => {
    prismaMock.payment.findUnique.mockResolvedValue(onlinePayment as any);
    prismaMock.club.findUnique.mockResolvedValue({ stripeAccountId: null } as any);

    await expect(
      service.refund({ paymentId: 'pay-online-1', clubId: 'club-1', amount: 25, feeRefund: 'keep' })
    ).rejects.toThrow('STRIPE_NOT_CONFIGURED');

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});
