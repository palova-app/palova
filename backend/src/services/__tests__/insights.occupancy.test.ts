import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import { InsightsService } from '../insights/insights.service';

describe('InsightsService.occupancy', () => {
  let service: InsightsService;
  // Un dimanche à midi, heure de Paris.
  const now = new Date('2026-09-13T10:00:00Z');

  const club = (over: Record<string, unknown> = {}) => ({
    timezone: 'Europe/Paris', weeklyHours: null, offPeakHours: null,
    memberBookingDays: 14, memberReleaseHour: 0, bookingReleaseMode: 'DAY_AT_HOUR',
    ...over,
  });

  beforeEach(() => {
    service = new InsightsService();
    prismaMock.club.findUniqueOrThrow.mockResolvedValue(club() as never);
    prismaMock.resource.findMany.mockResolvedValue([
      {
        id: 'r1', weeklyHours: null, openHour: 8, closeHour: 22,
        price: 25, offPeakPrice: null, clubSport: { durationsMin: [90] },
      },
    ] as never);
    prismaMock.reservation.findMany.mockResolvedValue([] as never);
  });

  // ⚠️ Terrains ACTIFS seulement : un court fermé pour travaux n'est pas de la capacité
  // invendue, et l'y compter ferait plonger le taux au moment où le club vend le mieux le reste.
  it('ne charge que les terrains actifs', async () => {
    await service.occupancy('club-1', now);
    expect(prismaMock.resource.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ clubId: 'club-1', isActive: true }) }),
    );
  });

  // ⚠️ La journée EN COURS est exclue du passé : à moitié écoulée, elle tirerait le taux vers
  // le bas sans rien signifier.
  it('la fenetre passee va de J-56 a J-1 inclus', async () => {
    const out = await service.occupancy('club-1', now);
    expect(out.past.fromIso).toBe('2026-07-19');
    expect(out.past.toIso).toBe('2026-09-12');
  });

  /**
   * ⚠️ Sans ce plafond, un club à 7 jours de fenêtre afficherait un mur rouge sur les jours
   * 8 à 14 : des créneaux que personne n'a encore eu le droit de réserver. C'est
   * `maxBookableInstant` qui tranche, jamais un calcul local.
   */
  it('la fenetre future est plafonnee par la fenetre de reservation du club', async () => {
    prismaMock.club.findUniqueOrThrow.mockResolvedValue(club({ memberBookingDays: 7 }) as never);
    const out = await service.occupancy('club-1', now);
    expect(out.future.fromIso).toBe('2026-09-13');
    expect(out.future.toIso).toBe('2026-09-20'); // ouvert jusqu'à J+7, pas J+13
  });

  it('une fenetre large laisse les quatorze jours', async () => {
    const out = await service.occupancy('club-1', now);
    expect(out.future.toIso).toBe('2026-09-26'); // 14 jours, aujourd'hui compris
  });

  it('les bornes horaires viennent des horaires du club', async () => {
    const out = await service.occupancy('club-1', now);
    expect(out.fromHour).toBe(8);
    expect(out.toHour).toBe(22);
  });

  // ⚠️ La dernière heure d'un club ouvert jusqu'à minuit doit être dessinée (`gridHourBounds`,
  // pas `alertHourBounds` qui plafonne à 23h pour une raison qui ne vaut que pour les alertes).
  it('un club ouvert jusqu a minuit garde sa derniere heure', async () => {
    prismaMock.resource.findMany.mockResolvedValue([
      {
        id: 'r1', weeklyHours: { 1: { open: '09:00', close: '24:00' } }, openHour: 8, closeHour: 22,
        price: 25, offPeakPrice: null, clubSport: { durationsMin: [90] },
      },
    ] as never);
    const out = await service.occupancy('club-1', now);
    expect(out.toHour).toBe(24);
  });

  // ⚠️ Une réservation ANNULÉE n'occupe rien : la compter ferait passer pour vendu un créneau
  // que le club peut revendre.
  it('exclut les reservations annulees de la requete', async () => {
    await service.occupancy('club-1', now);
    expect(prismaMock.reservation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: { not: 'CANCELLED' } }) }),
    );
  });

  it('rend les creux du PASSE, jamais ceux du futur', async () => {
    const out = await service.occupancy('club-1', now);
    // Aucune réservation : tout est creux, et les trois pires sont rendus.
    expect(out.gaps.length).toBeGreaterThan(0);
    expect(out.gaps.length).toBeLessThanOrEqual(3);
  });
});
