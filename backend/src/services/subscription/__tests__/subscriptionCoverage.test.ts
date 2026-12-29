import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { subscriptionCapReached, pickCoveringSubscription } from '../subscriptionCoverage';

const sub = (over: Record<string, unknown> = {}) => ({
  id: 'sub-1',
  sportKeys: ['padel'],
  offPeakOnly: false,
  benefit: 'INCLUDED' as const,
  discountPercent: null,
  dailyCap: null,
  weeklyCap: null,
  ...over,
});

const slot = (over: Record<string, unknown> = {}) => ({
  sportKey: 'padel',
  isOffPeak: false,
  nominalShareCents: 950,
  startTime: new Date('2026-08-20T10:00:00.000Z'),
  timezone: 'Europe/Paris',
  reservationId: 'r-courante',
  ...over,
});

describe('subscriptionCapReached', () => {
  it('ne compte RIEN quand l abonnement n a aucun plafond', async () => {
    expect(await subscriptionCapReached(prismaMock as never, sub(), slot())).toBe(false);
    expect(prismaMock.payment.count).not.toHaveBeenCalled();
  });

  it('écarte les couvertures REMBOURSÉES et les réservations ANNULÉES du comptage', async () => {
    // ⚠️ LE trou : sans ces deux filtres, un abonné « 1 par jour » qui annule sa réservation
    // (le Payment SUBSCRIPTION lui survit, autoRefundOnCancel ne rembourse jamais cette
    // méthode) ou qui quitte une partie ouverte (couverture, elle, remboursée) brûlait son
    // droit du jour et se voyait réclamer le plein tarif au créneau suivant.
    prismaMock.payment.count.mockResolvedValue(0 as never);

    await subscriptionCapReached(prismaMock as never, sub({ dailyCap: 1 }), slot());

    const where = (prismaMock.payment.count as jest.Mock).mock.calls[0][0].where;
    expect(where.status).toEqual({ in: ['CAPTURED', 'PARTIALLY_REFUNDED'] });
    expect(where.reservation.status).toBe('CONFIRMED');
    expect(where.reservation.id).toEqual({ not: 'r-courante' });
  });

  it('déclare le plafond atteint quand le quota du jour est consommé', async () => {
    prismaMock.payment.count.mockResolvedValue(1 as never);
    expect(await subscriptionCapReached(prismaMock as never, sub({ dailyCap: 1 }), slot())).toBe(true);
  });

  it('laisse passer tant que le quota du jour n est pas atteint', async () => {
    prismaMock.payment.count.mockResolvedValue(0 as never);
    expect(await subscriptionCapReached(prismaMock as never, sub({ dailyCap: 2 }), slot())).toBe(false);
  });

  it('compte le plafond hebdomadaire dans le fuseau du CLUB', async () => {
    // Dimanche 23h30 à Paris = dimanche 21h30 UTC : la semaine ISO du club est celle qui
    // s'achève, pas celle qu'un calcul en UTC ferait commencer.
    prismaMock.payment.count.mockResolvedValue(0 as never);
    await subscriptionCapReached(
      prismaMock as never,
      sub({ weeklyCap: 3 }),
      slot({ startTime: new Date('2026-08-23T21:30:00.000Z') }),
    );
    const where = (prismaMock.payment.count as jest.Mock).mock.calls[0][0].where;
    expect(where.reservation.startTime.gte.toISOString()).toBe('2026-08-16T22:00:00.000Z');
  });
});

describe('pickCoveringSubscription', () => {
  const args = (over: Record<string, unknown> = {}) => ({
    clubId: 'club-demo', userId: 'user-3', ...slot(), ...over,
  });

  it('rend l abonnement qui couvre la place, et ce qu il couvre', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([sub()] as never);

    const out = await pickCoveringSubscription(prismaMock as never, args());

    expect(out).toEqual({ subscription: expect.objectContaining({ id: 'sub-1' }), coverCents: 950 });
  });

  it('n applique JAMAIS un abonnement d un autre sport', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([sub({ sportKeys: ['squash'] })] as never);
    expect(await pickCoveringSubscription(prismaMock as never, args())).toBeNull();
  });

  it('n applique pas un abonnement heures creuses sur un créneau plein tarif', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([sub({ offPeakOnly: true })] as never);
    expect(await pickCoveringSubscription(prismaMock as never, args({ isOffPeak: false }))).toBeNull();
  });

  it('ne couvre qu une PART de remise pour un abonnement DISCOUNT', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([
      sub({ benefit: 'DISCOUNT', discountPercent: 50 }),
    ] as never);
    expect(await pickCoveringSubscription(prismaMock as never, args())).toEqual(
      expect.objectContaining({ coverCents: 475 }),
    );
  });

  it('passe au suivant quand le plafond du premier est atteint', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([
      sub({ id: 'sub-plein', dailyCap: 1 }),
      sub({ id: 'sub-libre' }),
    ] as never);
    prismaMock.payment.count.mockResolvedValue(1 as never);

    const out = await pickCoveringSubscription(prismaMock as never, args());

    expect(out?.subscription.id).toBe('sub-libre');
  });

  it('ne couvre rien quand il n y a rien à couvrir', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([sub()] as never);
    expect(await pickCoveringSubscription(prismaMock as never, args({ nominalShareCents: 0 }))).toBeNull();
    expect(prismaMock.subscription.findMany).not.toHaveBeenCalled();
  });

  it('survit à un findMany non mocké (suites existantes) sans lever', async () => {
    expect(await pickCoveringSubscription(prismaMock as never, args())).toBeNull();
  });
});
