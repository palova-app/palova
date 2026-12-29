import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import { InsightsService } from '../insights/insights.service';
import { PlatformBillingService } from '../platformBilling/platformBilling.service';

describe('InsightsService.members', () => {
  const now = new Date('2026-09-13T12:00:00Z');
  const JOUR = 86_400_000;
  let actifs: jest.SpyInstance;

  const vide = () => {
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({ timezone: 'Europe/Paris' } as never);
    prismaMock.reservation.findMany.mockResolvedValue([] as never);
    prismaMock.reservation.findFirst.mockResolvedValue(null as never);
    prismaMock.reservation.count.mockResolvedValue(0 as never);
    prismaMock.clubMembership.count.mockResolvedValue(0 as never);
    prismaMock.subscription.findMany.mockResolvedValue([] as never);
    prismaMock.payment.count.mockResolvedValue(0 as never);
    prismaMock.user.findMany.mockResolvedValue([] as never);
  };

  beforeEach(() => {
    vide();
    actifs = jest.spyOn(PlatformBillingService.prototype, 'countActiveMembers').mockResolvedValue(0);
  });
  afterEach(() => actifs.mockRestore());

  /**
   * ⚠️ Le nombre de « membres actifs 90 j » est celui de la FACTURATION Palova, jamais un
   * recalcul : sa définition est bien plus large que « a réservé » (inscriptions tournoi,
   * event, cours, achat de carnet ou d'abonnement, réservations futures comprises). Un chiffre
   * inférieur ici ferait lire au club deux valeurs contradictoires de ce qu'il paie.
   */
  it('ne recalcule pas les membres actifs 90 j', async () => {
    actifs.mockResolvedValue(42);
    const out = await new InsightsService().members('club-1', now);
    expect(actifs).toHaveBeenCalledWith('club-1', now);
    expect(out.activeMembers90d).toBe(42);
  });

  // ⚠️ Dénominateur nul ⇒ `null`, jamais 0 : « 0 % d'annulation » sur zéro réservation se
  // lirait comme une performance.
  it('taux d annulation null quand rien n a ete reserve', async () => {
    const out = await new InsightsService().members('club-1', now);
    expect(out.cancelRate).toBeNull();
  });

  it('taux d annulation sur les reservations de la fenetre', async () => {
    // 1er count = annulées, 2e = confirmées (ordre du Promise.all du service).
    prismaMock.reservation.count
      .mockResolvedValueOnce(2 as never)
      .mockResolvedValueOnce(8 as never);
    const out = await new InsightsService().members('club-1', now);
    expect(out.cancelRate).toBe(0.2);
  });

  // ⚠️ Fenêtre CONTIGUË : douze entrées même si le club n'a joué que deux mois.
  it('rend 12 mois de « ont joue », les vides a zero', async () => {
    const out = await new InsightsService().members('club-1', now);
    expect(out.playedByMonth).toHaveLength(12);
    expect(out.playedByMonth.every((m) => m.players === 0)).toBe(true);
  });

  // ⚠️ Un club sans recul ne nomme personne.
  it('un club jeune ne designe aucun decrocheur', async () => {
    prismaMock.reservation.findFirst.mockResolvedValue({ startTime: new Date(now.getTime() - 30 * JOUR) } as never);
    const out = await new InsightsService().members('club-1', now);
    expect(out.young).toBe(true);
    expect(out.churned).toEqual([]);
  });

  it('nomme les decrocheurs en une seule requete de noms', async () => {
    prismaMock.reservation.findFirst.mockResolvedValue({ startTime: new Date(now.getTime() - 400 * JOUR) } as never);
    const resas = [40, 55, 70, 85, 100, 115].map((j, i) => ({
      id: `r${i}`, userId: 'u1', startTime: new Date(now.getTime() - j * JOUR),
      participants: [{ id: `p${i}`, userId: 'u1', isOrganizer: true }],
      payments: [{ amount: 25, method: 'CASH', participantId: null, refunds: [] }],
    }));
    // 1re requête = la lourde (fenêtre d'observation), 2e = la légère (12 mois).
    prismaMock.reservation.findMany
      .mockResolvedValueOnce(resas as never)
      .mockResolvedValueOnce([] as never);
    prismaMock.user.findMany.mockResolvedValue([{ id: 'u1', firstName: 'Adam', lastName: 'Bernard' }] as never);

    const out = await new InsightsService().members('club-1', now);
    expect(out.churned).toHaveLength(1);
    expect(out.churned[0]).toMatchObject({ userId: 'u1', firstName: 'Adam', lastName: 'Bernard', visits: 6 });
    expect(prismaMock.user.findMany).toHaveBeenCalledTimes(1);
  });

  // ⚠️ Sans décrocheur, on ne part pas chercher des noms pour rien.
  it('aucune requete de noms quand personne ne decroche', async () => {
    const out = await new InsightsService().members('club-1', now);
    expect(out.churned).toEqual([]);
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
  });

  it('rend les KPI d abonnement du module partage', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([
      { userId: 'u1', status: 'ACTIVE', expiresAt: new Date('2027-01-01'), periodPriceSnapshot: 30, periodMonths: 1 },
    ] as never);
    const out = await new InsightsService().members('club-1', now);
    expect(out.subscriptions).toEqual({ activeCount: 1, monthlyRevenueCents: 3000, expiringSoonCount: 0 });
  });
});
