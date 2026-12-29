import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { AvailabilityService } from '../availability.service';
import { _setAvailabilityCacheTtl, _clearAvailabilityCache } from '../availabilityCache';
import { weeklyFromLegacy } from '../openingHours';
import { slotGridError, effectiveSlotStep } from '../slotGrid';

beforeEach(() => { prismaMock.promotion.findMany.mockResolvedValue([] as any); });

/** Sept jours en 8h-22h : le défaut club, qui remplace les ex-openHour/closeHour du terrain. */
const WEEKLY_8_22 = weeklyFromLegacy(8, 22);

describe('AvailabilityService.getClubAvailability', () => {
  let service: AvailabilityService;
  beforeEach(() => {
    service = new AvailabilityService();
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({
      timezone: 'Europe/Paris', offPeakHours: null, weeklyHours: WEEKLY_8_22,
    } as any);
  });

  // ⚠️ `weeklyHours: null` sur le terrain = il HÉRITE du club. Un terrain qui porterait `{}`
  // serait au contraire fermé toute la semaine — ce n'est pas la même chose.
  const clubResource = (id: string) => ({
    id, name: `Terrain ${id}`, attributes: null, price: 25, offPeakPrice: null,
    weeklyHours: null,
    clubSport: { id: 'cs-padel', sport: { key: 'padel', name: 'Padel' } },
  });

  it('filtre les terrains par clubSportId quand fourni', async () => {
    prismaMock.resource.findMany.mockResolvedValue([] as any);

    await service.getClubAvailability('club-1', '2025-06-15', 60, 'cs-padel');

    expect(prismaMock.resource.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ clubId: 'club-1', isActive: true, clubSportId: 'cs-padel' }),
      }),
    );
  });

  it('sans clubSportId : aucun filtre de sport', async () => {
    prismaMock.resource.findMany.mockResolvedValue([] as any);

    await service.getClubAvailability('club-1', '2025-06-15', 60);

    const arg = (prismaMock.resource.findMany as jest.Mock).mock.calls.pop()![0];
    expect(arg.where).not.toHaveProperty('clubSportId');
  });

  it('fini le N+1 : UNE requête réservations groupée, aucune relecture par terrain', async () => {
    prismaMock.resource.findMany.mockResolvedValue([clubResource('r1'), clubResource('r2')] as any);
    prismaMock.reservation.findMany.mockResolvedValue([] as any);

    await service.getClubAvailability('club-1', '2025-06-15', 60);

    expect(prismaMock.reservation.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.reservation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ resourceId: { in: ['r1', 'r2'] } }),
      }),
    );
    expect(prismaMock.resource.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it("les réservations d'un terrain ne bloquent pas les créneaux d'un autre", async () => {
    prismaMock.resource.findMany.mockResolvedValue([clubResource('r1'), clubResource('r2')] as any);
    prismaMock.reservation.findMany.mockResolvedValue([
      { resourceId: 'r1',
        startTime: new Date('2025-06-15T07:00:00.000Z'),  // 9h Paris
        endTime:   new Date('2025-06-15T08:00:00.000Z') },
    ] as any);

    const result = await service.getClubAvailability('club-1', '2025-06-15', 60);

    const r1Slot = result[0].slots.find((s) => s.startTime === '2025-06-15T07:00:00.000Z');
    const r2Slot = result[1].slots.find((s) => s.startTime === '2025-06-15T07:00:00.000Z');
    expect(r1Slot?.available).toBe(false);
    expect(r2Slot?.available).toBe(true);
  });

  it('conserve la forme du payload (resource + slots)', async () => {
    prismaMock.resource.findMany.mockResolvedValue([clubResource('r1')] as any);
    prismaMock.reservation.findMany.mockResolvedValue([] as any);

    const result = await service.getClubAvailability('club-1', '2025-06-15', 60);

    expect(result[0].resource).toEqual({
      id: 'r1', name: 'Terrain r1', attributes: null, price: 25, offPeakPrice: null,
      sport: { key: 'padel', name: 'Padel' }, clubSportId: 'cs-padel', hasProfile: false,
    });
    expect(result[0].slots).toHaveLength(14); // 8h→22h en pas de 60 min
  });

  it('expose hasProfile (dérivé de photoUrl/description/sponsorId) sans jamais renvoyer la description', async () => {
    prismaMock.resource.findMany.mockResolvedValue([
      { id: 'r1', name: 'Court 1', attributes: {}, price: 25, offPeakPrice: null, weeklyHours: null,
        photoUrl: '/uploads/courts/r1.jpg', description: null, sponsorId: null,
        clubSport: { id: 'cs1', sport: { key: 'padel', name: 'Padel' } } },
      { id: 'r2', name: 'Court 2', attributes: {}, price: 25, offPeakPrice: null, weeklyHours: null,
        photoUrl: null, description: null, sponsorId: null,
        clubSport: { id: 'cs1', sport: { key: 'padel', name: 'Padel' } } },
    ] as any);
    prismaMock.reservation.findMany.mockResolvedValue([]);

    const result = await service.getClubAvailability('club-1', '2025-06-15', 90);

    expect(result[0].resource.hasProfile).toBe(true);
    expect(result[1].resource.hasProfile).toBe(false);
    expect((result[0].resource as Record<string, unknown>).description).toBeUndefined();
  });

  it('aucun terrain : renvoie [] sans requête de réservations', async () => {
    prismaMock.resource.findMany.mockResolvedValue([] as any);

    const result = await service.getClubAvailability('club-1', '2025-06-15', 60);

    expect(result).toEqual([]);
    expect(prismaMock.reservation.findMany).not.toHaveBeenCalled();
  });
});

// Rush de minuit : sur un hit de cache, la grille ne doit pas être re-sérialisée ni re-hachée.
// Le profil CPU du 8 août mettait `stringify` d'Express en tête des postes applicatifs
// (~13 % du temps total), devant Prisma — d'où la mise en cache de la réponse elle-même.
describe('getClubAvailabilityResponseBySlug — réponse pré-sérialisée', () => {
  it('renvoie exactement la même chaîne et le même ETag sur un hit (aucune re-sérialisation)', async () => {
    _setAvailabilityCacheTtl(5_000);
    _clearAvailabilityCache();
    const svc = new AvailabilityService();
    const spy = jest.spyOn(svc, 'getClubAvailability').mockResolvedValue([{ resource: { id: 'r1' }, slots: [] }] as never);
    prismaMock.club.findUnique.mockResolvedValue({ id: 'c1', status: 'ACTIVE' } as never);

    const a = await svc.getClubAvailabilityResponseBySlug('demo', '2026-08-10', 90);
    const b = await svc.getClubAvailabilityResponseBySlug('demo', '2026-08-10', 90);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(b.json).toBe(a.json);   // identité, pas égalité : la chaîne n'a pas été refabriquée
    expect(b.etag).toBe(a.etag);
    expect(JSON.parse(a.json)).toEqual([{ resource: { id: 'r1' }, slots: [] }]);
    expect(a.etag).toMatch(/^(W\/)?"/);
    _setAvailabilityCacheTtl(0);
  });
});

/**
 * Pas de grille : tous les combien un créneau peut COMMENCER.
 *
 * ⚠️ Ces cas gardent le JUMELAGE des deux grilles — ce qui est affiché ici doit être accepté
 * par `slotGridError` (cf. le describe « accord des deux grilles » de slotGrid.test.ts).
 */
describe('AvailabilityService — pas de la grille', () => {
  let service: AvailabilityService;
  beforeEach(() => {
    service = new AvailabilityService();
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({
      timezone: 'Europe/Paris', offPeakHours: null, weeklyHours: WEEKLY_8_22,
    } as any);
    prismaMock.reservation.findMany.mockResolvedValue([] as any);
  });

  const resourceWithStep = (slotStepMin: number | null, clubSportStep: number | null = null) => ({
    id: 'r1', name: 'Terrain r1', attributes: null, price: 25, offPeakPrice: null,
    weeklyHours: null, slotStepMin,
    clubSport: { id: 'cs-padel', slotStepMin: clubSportStep, sport: { key: 'padel', name: 'Padel' } },
  });

  const startsAt = (slots: { startTime: string }[]) =>
    slots.map((s) => s.startTime.slice(11, 16));

  it('sans pas réglé : les créneaux s’enchaînent (8h, 9h30, 11h… pour 1h30)', async () => {
    prismaMock.resource.findMany.mockResolvedValue([resourceWithStep(null)] as any);

    const [{ slots }] = await service.getClubAvailability('club-1', '2026-08-10', 90);

    // 06:00Z = 8h Paris. 8h→22h en 1h30 consécutives = 9 créneaux.
    expect(startsAt(slots).slice(0, 3)).toEqual(['06:00', '07:30', '09:00']);
    expect(slots).toHaveLength(9);
  });

  it('pas de 30 min : les départs s’échelonnent et les créneaux se chevauchent', async () => {
    prismaMock.resource.findMany.mockResolvedValue([resourceWithStep(30)] as any);

    const [{ slots }] = await service.getClubAvailability('club-1', '2026-08-10', 90);

    expect(startsAt(slots).slice(0, 4)).toEqual(['06:00', '06:30', '07:00', '07:30']);
    // Dernier départ possible : 20h30 Paris pour finir à 22h.
    expect(startsAt(slots).at(-1)).toBe('18:30');
    expect(slots).toHaveLength(26);
  });

  it('le pas du terrain l’emporte sur celui du sport-de-club', async () => {
    prismaMock.resource.findMany.mockResolvedValue([resourceWithStep(60, 30)] as any);

    const [{ slots }] = await service.getClubAvailability('club-1', '2026-08-10', 90);

    expect(startsAt(slots).slice(0, 3)).toEqual(['06:00', '07:00', '08:00']);
  });

  it('à défaut, le pas du sport-de-club s’applique', async () => {
    prismaMock.resource.findMany.mockResolvedValue([resourceWithStep(null, 30)] as any);

    const [{ slots }] = await service.getClubAvailability('club-1', '2026-08-10', 90);

    expect(startsAt(slots).slice(0, 2)).toEqual(['06:00', '06:30']);
  });

  // ⚠️ Le cœur du chevauchement : UNE réservation en condamne plusieurs.
  it('une réservation rend indisponible TOUT créneau qui la chevauche', async () => {
    prismaMock.resource.findMany.mockResolvedValue([resourceWithStep(30)] as any);
    prismaMock.reservation.findMany.mockResolvedValue([
      { resourceId: 'r1',
        startTime: new Date('2026-08-10T07:00:00.000Z'),   // 9h Paris
        endTime:   new Date('2026-08-10T08:30:00.000Z') }, // 10h30 Paris
    ] as any);

    const [{ slots }] = await service.getClubAvailability('club-1', '2026-08-10', 90);
    const busy = slots.filter((s) => !s.available).map((s) => s.startTime.slice(11, 16));

    // Départs de 05:30 (déborde avant l'ouverture, absent) à 08:30 : tous ceux qui touchent
    // [07:00, 08:30) sont pris — 06:00 finit à 07:30, il chevauche.
    expect(busy).toEqual(['06:00', '06:30', '07:00', '07:30', '08:00']);
    expect(slots.find((s) => s.startTime.endsWith('08:30:00.000Z'))?.available).toBe(true);
  });
});

/**
 * ⚠️ LE test des deux grilles jumelles : tout créneau AFFICHÉ doit être réservable, et rien
 * d'autre ne doit l'être. Une divergence rend soit un créneau visible non réservable, soit —
 * bien pire — un créneau invisible réservable par requête forgée.
 */
describe('accord des deux grilles (lecture ↔ écriture)', () => {
  const service = new AvailabilityService();

  beforeEach(() => {
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({
      timezone: 'Europe/Paris', offPeakHours: null, weeklyHours: WEEKLY_8_22,
    } as any);
    prismaMock.reservation.findMany.mockResolvedValue([] as any);
  });

  it.each([
    ['sans pas réglé', null, 90],
    ['pas de 30 min', 30, 90],
    ['pas de 60 min pour 1 h', 60, 60],
    ['pas plus LONG que la durée (trous voulus)', 120, 60],
  ])('%s : chaque créneau affiché est accepté par slotGridError', async (_label, step, duration) => {
    prismaMock.resource.findMany.mockResolvedValue([{
      id: 'r1', name: 'T1', attributes: null, price: 25, offPeakPrice: null,
      weeklyHours: null, slotStepMin: step,
      clubSport: { id: 'cs', slotStepMin: null, sport: { key: 'padel', name: 'Padel' } },
    }] as any);

    const [{ slots }] = await service.getClubAvailability('club-1', '2026-08-10', duration);
    expect(slots.length).toBeGreaterThan(0);

    for (const s of slots) {
      expect(slotGridError({
        startTime: new Date(s.startTime), endTime: new Date(s.endTime),
        weeklyHours: WEEKLY_8_22, timezone: 'Europe/Paris',
        allowedDurationsMin: [duration],
        slotStepMin: effectiveSlotStep(step, null, duration),
      })).toBeNull();
    }
  });

  it('un départ HORS grille est refusé, même bien dans les heures d’ouverture', () => {
    // Pas de 30 min : 8h15 ne tombe sur aucune case, alors que 8h et 8h30 en sont.
    const at = (hhmm: string) => new Date(`2026-08-10T${hhmm}:00.000Z`);
    expect(slotGridError({
      startTime: at('06:15'), endTime: at('07:45'),
      weeklyHours: WEEKLY_8_22, timezone: 'Europe/Paris',
      allowedDurationsMin: [90], slotStepMin: 30,
    })).toBe('OUT_OF_HOURS');
  });
});
