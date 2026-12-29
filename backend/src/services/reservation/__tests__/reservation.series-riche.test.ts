import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { ReservationService } from '../reservation.service';

jest.mock('../availabilityCache', () => ({ invalidateClubAvailability: jest.fn() }));
jest.mock('../../infra/sse.service', () => ({
  SSEService: { getInstance: jest.fn(() => ({ broadcast: jest.fn(), broadcastClub: jest.fn() })) },
}));

const base = {
  clubId: 'club-demo', resourceId: 'c1', type: 'COURT' as const,
  weekday: 1, startLocal: '18:00', durationMin: 90,
  startDate: '2026-03-02', endDate: '2026-03-23',
};

function harness(): ReservationService {
  const service = new ReservationService();
  prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
  prismaMock.clubMembership.findUnique.mockResolvedValue({ userId: 'u-holder', clubId: 'club-demo' } as any);
  prismaMock.reservationSeries.create.mockResolvedValue({ id: 'srv-1' } as any);
  prismaMock.reservation.count.mockResolvedValue(0 as any);
  let n = 0;
  (prismaMock.reservation.create as any).mockImplementation(async () => ({ id: `r${++n}` }));
  return service;
}

/** Les données réellement écrites sur la ligne de série. */
const seriesData = () => (prismaMock.reservationSeries.create as jest.Mock).mock.calls[0][0].data;
/** Les données de la PREMIÈRE séance créée. */
const firstSeance = () => (prismaMock.reservation.create as jest.Mock).mock.calls[0][0].data;

describe('adminCreateSeries — la récurrence riche', () => {
  let service: ReservationService;
  beforeEach(() => { service = harness(); });

  // ⚠️ `weekdays` est la SEULE colonne lue ; `weekday` survit mais DÉRIVÉE d'elle, au même
  // endroit. Deux écritures dérivées l'une de l'autre sont tenables, deux lectures non.
  it('persiste les jours cochés, et dérive l ancienne colonne du premier', async () => {
    await service.adminCreateSeries({ ...base, weekdays: [3, 1], endDate: '2026-03-11' });
    expect(seriesData().weekdays).toEqual([1, 3]);
    expect(seriesData().weekday).toBe(1);
  });

  it('un appelant historique, qui ne passe que `weekday`, se comporte comme avant', async () => {
    const res = await service.adminCreateSeries(base);
    expect(seriesData().weekdays).toEqual([1]);
    expect(seriesData().freq).toBe('WEEKLY');
    expect(res.created).toBe(4);
  });

  it('une semaine sur deux saute bien une semaine', async () => {
    const res = await service.adminCreateSeries({ ...base, freq: 'BIWEEKLY', endDate: '2026-04-06' });
    expect(seriesData().freq).toBe('BIWEEKLY');
    expect(res.created).toBe(3);
  });

  // ⚠️ `endDate` reste la vérité de « jusqu'où va la série » — l'annulation et les exclusions la
  // lisent. Une fin par NOMBRE la DÉRIVE de la dernière occurrence réellement calculée.
  it('une fin par NOMBRE dérive la date de fin de la dernière séance', async () => {
    const res = await service.adminCreateSeries({ ...base, endDate: '', endCount: 3 });
    expect(res.created).toBe(3);
    expect(seriesData().endCount).toBe(3);
    expect((seriesData().endDate as Date).toISOString()).toBe('2026-03-16T00:00:00.000Z');
  });

  it('une date décochée dans l aperçu est sautée', async () => {
    const res = await service.adminCreateSeries({ ...base, skipDates: ['2026-03-09'] });
    expect(res.created).toBe(3);
    expect(res.skipped).toContainEqual({ start: '2026-03-09', reason: 'EXCLUDED_PERIOD' });
  });
});

describe('adminCreateSeries — la location fixe à l année', () => {
  let service: ReservationService;
  beforeEach(() => { service = harness(); });

  // ⚠️ Le trou d'origine : chaque séance naissait `userId: null`, `totalPrice: 0` — donc
  // rattachée à personne et invisible à la caisse. Une location à l'année était impossible.
  it('reporte le titulaire, le prix et la note sur CHAQUE séance', async () => {
    await service.adminCreateSeries({
      ...base, memberUserId: 'u-holder', price: 32, notes: 'Clé au comptoir',
    });
    expect(firstSeance().userId).toBe('u-holder');
    expect(String(firstSeance().totalPrice)).toBe('32');
    expect(firstSeance().priceSet).toBe(true);
    expect(firstSeance().notes).toBe('Clé au comptoir');
    // La série elle-même les porte aussi : c'est elle qu'on rouvrira pour prolonger.
    expect(seriesData().userId).toBe('u-holder');
    expect(seriesData().priceSet).toBe(true);
  });

  // ⚠️ Même règle que la création unitaire : `priceSet` dit que le prix a été DÉCIDÉ. Sans lui,
  // 0 € voudrait dire « personne n'a rempli le champ » et le tarif reviendrait à la lecture.
  it('sans prix saisi, priceSet reste faux — le repli tarif continue de jouer', async () => {
    await service.adminCreateSeries(base);
    expect(firstSeance().priceSet).toBe(false);
  });

  it('« offert » écrit 0 € DÉCIDÉ, et son motif dans la note', async () => {
    await service.adminCreateSeries({ ...base, free: { reason: 'Partenaire' } });
    expect(String(firstSeance().totalPrice)).toBe('0');
    expect(firstSeance().priceSet).toBe(true);
    expect(firstSeance().notes).toBe('Offert — Partenaire');
  });

  it('« offert » ET un prix est une saisie incohérente, refusée avant toute écriture', async () => {
    await expect(service.adminCreateSeries({ ...base, free: { reason: 'x' }, price: 20 }))
      .rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.reservationSeries.create).not.toHaveBeenCalled();
  });

  it('un titulaire qui n est pas adhérent du club est refusé', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    await expect(service.adminCreateSeries({ ...base, memberUserId: 'u-inconnu' }))
      .rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.reservationSeries.create).not.toHaveBeenCalled();
  });
});
