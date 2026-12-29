import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { releaseCoverageFrom } from '../subscriptionCoverage';
import { SubscriptionService } from '../subscription.service';
import { SubscriptionBillingService } from '../subscriptionBilling.service';

// Un abonnement arrêté ne doit plus couvrir les créneaux À VENIR : constaté en préprod le
// 2026-09-27, une adhésion vendue, posée sur une réservation du 2 octobre, puis annulée et
// remboursée — la réservation restait « payée par abonnement », par un abonnement disparu.

const FROM = new Date('2026-09-27T21:32:00.000Z');

beforeEach(() => {
  prismaMock.payment.findMany.mockResolvedValue([
    { id: 'pay-1', participantId: 'part-1' },
    { id: 'pay-2', participantId: null },
  ] as never);
  prismaMock.payment.deleteMany.mockResolvedValue({ count: 2 } as never);
  prismaMock.payment.count.mockResolvedValue(0 as never);
  prismaMock.reservationParticipant.updateMany.mockResolvedValue({ count: 1 } as never);
});

describe('releaseCoverageFrom', () => {
  it('ne vise que les couvertures intactes de cet abonnement, sur des créneaux confirmés À VENIR', async () => {
    await releaseCoverageFrom(prismaMock as never, ['sub-1'], FROM);
    expect(prismaMock.payment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        method: 'SUBSCRIPTION',
        sourceSubscriptionId: { in: ['sub-1'] },
        status: 'CAPTURED',
        reservation: { status: 'CONFIRMED', startTime: { gte: FROM } },
      },
    }));
    expect(prismaMock.payment.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['pay-1', 'pay-2'] } } });
  });

  it('une place payée par la seule couverture redevient à régler', async () => {
    await releaseCoverageFrom(prismaMock as never, ['sub-1'], FROM);
    expect(prismaMock.reservationParticipant.updateMany).toHaveBeenCalledWith({
      where: { id: 'part-1', paymentStatus: 'PAID' },
      data: { paymentStatus: 'NONE' },
    });
  });

  it('une place qui a aussi été réglée autrement reste réglée', async () => {
    prismaMock.payment.count.mockResolvedValue(1 as never);
    await releaseCoverageFrom(prismaMock as never, ['sub-1'], FROM);
    expect(prismaMock.reservationParticipant.updateMany).not.toHaveBeenCalled();
  });

  it('rien à retirer : aucune écriture', async () => {
    prismaMock.payment.findMany.mockResolvedValue([] as never);
    expect(await releaseCoverageFrom(prismaMock as never, ['sub-1'], FROM)).toBe(0);
    expect(prismaMock.payment.deleteMany).not.toHaveBeenCalled();
  });

  it('aucun abonnement : aucune lecture', async () => {
    expect(await releaseCoverageFrom(prismaMock as never, [], FROM)).toBe(0);
    expect(prismaMock.payment.findMany).not.toHaveBeenCalled();
  });
});

describe('les chemins qui arrêtent un abonnement retirent ses couvertures à venir', () => {
  beforeEach(() => {
    prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
    prismaMock.payment.findMany.mockResolvedValue([{ id: 'pay-1', participantId: null }] as never);
  });

  it('annulation immédiate par le club', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({ id: 'sub-1', clubId: 'club-1' } as never);
    prismaMock.subscription.update.mockResolvedValue({ id: 'sub-1', status: 'CANCELLED' } as never);
    await new SubscriptionService().cancelSubscription('sub-1', 'club-1');
    expect(prismaMock.payment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ sourceSubscriptionId: { in: ['sub-1'] } }),
    }));
    expect(prismaMock.payment.deleteMany).toHaveBeenCalled();
  });

  it('arrêt programmé : ce qui commence à partir de la date d\'arrêt', async () => {
    const cancelAt = new Date('2026-10-15T00:00:00.000Z');
    prismaMock.subscription.findUnique.mockResolvedValue({
      id: 'sub-1', clubId: 'club-1', userId: 'u1', status: 'ACTIVE', stripeSubscriptionId: null,
      startedAt: new Date('2026-09-01T00:00:00.000Z'), expiresAt: new Date('2027-08-31T00:00:00.000Z'),
      commitmentEndsAt: null, billingMode: 'ONE_OFF', periodMonths: 12, renewalNoticeSentAt: null,
      renewalDeadlineAt: null, freeExitSince: null,
    } as never);
    prismaMock.subscription.update.mockResolvedValue({ id: 'sub-1' } as never);
    await new SubscriptionService().scheduleCancel('sub-1', 'club-1', { cancelAt, actorUserId: 'staff', canForce: true });
    expect(prismaMock.payment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ reservation: { status: 'CONFIRMED', startTime: { gte: cancelAt } } }),
    }));
  });

  it('abonnement supprimé chez Stripe', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([{ id: 'sub-9' }] as never);
    prismaMock.subscription.updateMany.mockResolvedValue({ count: 1 } as never);
    await new SubscriptionBillingService().onStripeSubscriptionDeleted('stripe_sub_9');
    expect(prismaMock.payment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ sourceSubscriptionId: { in: ['sub-9'] } }),
    }));
  });
});
