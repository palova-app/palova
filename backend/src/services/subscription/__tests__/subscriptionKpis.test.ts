import { subscriptionKpis, EXPIRING_SOON_DAYS } from '../subscriptionKpis';

const now = new Date('2026-09-13T12:00:00Z');
const abo = (over: Record<string, unknown> = {}) => ({
  userId: 'u1', status: 'ACTIVE', expiresAt: new Date('2027-01-01T00:00:00Z'),
  periodPriceSnapshot: 30, periodMonths: 1,
  ...over,
}) as Parameters<typeof subscriptionKpis>[0][number];

describe('subscriptionKpis', () => {
  it('ne compte plus une résiliation effective avant le passage du job', () => {
    const result = subscriptionKpis([
      abo({ cancelAt: new Date(now.getTime() - 1) }),
      abo({ cancelAt: now }),
      abo({ userId: 'u2', cancelAt: new Date(now.getTime() + 1) }),
    ], now);
    expect(result.activeCount).toBe(1);
    expect(result.monthlyRevenueCents).toBe(3000);
  });
  // ⚠️ Des ABONNÉS distincts, pas des abonnements : un joueur qui cumule deux formules est
  // un abonné, pas deux.
  it('compte les abonnes distincts', () => {
    expect(subscriptionKpis([abo(), abo()], now).activeCount).toBe(1);
    expect(subscriptionKpis([abo(), abo({ userId: 'u2' })], now).activeCount).toBe(2);
  });

  /**
   * ⚠️ Le prix figé est celui d'une PÉRIODE (1 à 12 mois) : sans la division, une offre
   * annuelle gonflerait le tableau de bord d'un facteur douze.
   */
  it('ramene une offre annuelle au mois', () => {
    expect(subscriptionKpis([abo({ periodPriceSnapshot: 360, periodMonths: 12 })], now).monthlyRevenueCents)
      .toBe(3000);
  });

  it('ne divise jamais par zero', () => {
    expect(subscriptionKpis([abo({ periodPriceSnapshot: 30, periodMonths: 0 })], now).monthlyRevenueCents)
      .toBe(3000);
  });

  it('ecarte un abonnement expire ou annule', () => {
    expect(subscriptionKpis([abo({ expiresAt: new Date('2026-01-01T00:00:00Z') })], now).activeCount).toBe(0);
    expect(subscriptionKpis([abo({ status: 'CANCELLED' })], now).activeCount).toBe(0);
  });

  // ⚠️ PAST_DUE est un statut d'ALERTE, pas un verrou : il n'est pas ACTIVE, donc il ne
  // compte pas ici — le tableau de bord annonce ce que le club encaisse, pas ce qu'il espère.
  it('ne compte pas un impaye comme un abonne actif', () => {
    expect(subscriptionKpis([abo({ status: 'PAST_DUE' })], now).activeCount).toBe(0);
  });

  it('compte ceux qui expirent sous 30 jours', () => {
    expect(subscriptionKpis([abo({ expiresAt: new Date('2026-09-25T00:00:00Z') })], now).expiringSoonCount).toBe(1);
    expect(subscriptionKpis([abo()], now).expiringSoonCount).toBe(0);
    expect(EXPIRING_SOON_DAYS).toBe(30);
  });

  it('rend des zeros sur un club sans abonnement', () => {
    expect(subscriptionKpis([], now)).toEqual({ activeCount: 0, monthlyRevenueCents: 0, expiringSoonCount: 0 });
  });
});
