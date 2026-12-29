import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';

const dispatchMock = jest.fn();
jest.mock('../../notification/dispatcher', () => ({ dispatch: (...a: unknown[]) => dispatchMock(...a) }));
// Le club ne surcharge pas le modèle d'email : `getOverride` toucherait la base pour rien.
jest.mock('../../club/emailTemplate.service', () => ({ emailTemplates: { getOverride: jest.fn().mockResolvedValue(null) } }));

import { SlotAlertService } from '../slotAlert.service';

// Jeudi 13 août 2026, 19h00 → 20h30 heure de Paris (UTC+2 en août).
const START = new Date('2026-08-13T17:00:00Z');
const END   = new Date('2026-08-13T18:30:00Z');
const SLOT  = { resourceId: 'court-1', startTime: START, endTime: END };

const CLUB = {
  id: 'club-demo', name: 'Padel Arena', slug: 'arena', logoUrl: null, logoWideUrl: null,
  accentColor: null, timezone: 'Europe/Paris', address: null, city: null,
  contactPhone: null, contactEmail: null, legalPhone: null, legalEmail: null,
  status: 'ACTIVE', offPeakHours: null, weeklyHours: null,
  publicBookingDays: 7, memberBookingDays: 14,
  bookingReleaseMode: 'ROLLING_SLOT', publicReleaseHour: 0, memberReleaseHour: 0,
};

// Terrain ouvert 8h-22h (repli sur les heures entières, `resolveWeeklyHours`), créneaux de
// 90 min avec des départs toutes les 30 min : 19h00-20h30 est bien une case de la grille.
const RESOURCE = {
  id: 'court-1', name: 'Terrain 1', price: '25', offPeakPrice: null,
  weeklyHours: null, openHour: 8, closeHour: 22, slotStepMin: 30,
  clubSport: { slotStepMin: null, durationsMin: [90], sport: { defaultDurationsMin: [90] } },
};

const ONE_OFF_ALERT = {
  id: 'sa1', userId: 'u1', recurring: false,
  windowStart: new Date('2026-08-13T16:00:00Z'), windowEnd: new Date('2026-08-13T19:00:00Z'),
  daysOfWeek: [], fromHm: null, toHm: null, endsAt: null,
};

const RECURRING_ALERT = {
  id: 'sa2', userId: 'u1', recurring: true, windowStart: null, windowEnd: null,
  daysOfWeek: [4], fromHm: '18:00', toHm: '21:00', endsAt: null,
};

/** Câble tous les mocks Prisma du chemin nominal : 1 alerte, 1 membre actif, rien d'autre.
 *  Chaque test n'a plus qu'à écraser LA ligne qui l'intéresse. */
function happyPath() {
  jest.setSystemTime(new Date('2026-08-10T09:00:00Z')); // 3 jours avant le créneau
  prismaMock.club.findUnique.mockResolvedValue(CLUB as never);
  prismaMock.resource.findMany.mockResolvedValue([RESOURCE] as never);
  prismaMock.slotAlert.findMany.mockResolvedValue([ONE_OFF_ALERT] as never);
  prismaMock.slotAlertHit.findMany.mockResolvedValue([] as never);
  prismaMock.slotAlertHit.createMany.mockResolvedValue({ count: 1 } as never);
  prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'u1', isSubscriber: false }] as never);
  prismaMock.reservation.findMany.mockResolvedValue([] as never);
  prismaMock.promotion.findMany.mockResolvedValue([] as never); // loadActivePromotions : aucune promo
  prismaMock.user.findMany.mockResolvedValue([{ id: 'u1', firstName: 'Marie', email: 'marie@test.fr' }] as never);
}

describe('SlotAlertService.notifyFreedSlots', () => {
  let service: SlotAlertService;
  beforeEach(() => {
    jest.useFakeTimers();
    dispatchMock.mockReset();
    service = new SlotAlertService();
    happyPath();
  });
  // ⚠️ Le rétablissement appartient au CYCLE, pas au corps du test : un test à faux timers qui
  // meurt en cours de route contaminerait sinon tout le fichier.
  afterEach(() => { jest.useRealTimers(); });

  // ⚠️ Un intervalle libéré n'est pas forcément une case de la grille : un gestionnaire bloque
  // un terrain 8h→20h pour un événement (`adminCreateReservation` accepte n'importe quelles
  // heures), puis annule. L'email annonçait alors « Terrain 1 — de 08:00 à 20:00, 25 € » : une
  // offre qui n'existe nulle part, au prix forfaitaire d'UN créneau, avec un lien profond que
  // la grille ne sait pas résoudre.
  describe('un intervalle libéré est confronté à la grille avant d’être annoncé', () => {
    it('un blocage de 12 h est annoncé en créneaux réellement vendables', async () => {
      // 8h → 20h heure de Paris. La fenêtre de l'alerte (18h→21h) en retient deux :
      // 18h00-19h30 et 18h30-20h00.
      await service.notifyFreedSlots('club-demo', [{
        resourceId: 'court-1',
        startTime: new Date('2026-08-13T06:00:00Z'),
        endTime: new Date('2026-08-13T18:00:00Z'),
      }]);
      const arg = dispatchMock.mock.calls[0][0];
      expect(arg.data.startTime).toBe('2026-08-13T16:00:00.000Z'); // 18h00, pas 8h00
      expect(arg.data.count).toBe(2);
      expect(arg.body).toContain('Un autre créneau');
    });

    it('un intervalle qui n’ouvre aucune case ne prévient personne', async () => {
      // 45 min : plus court que la seule durée vendue (90 min).
      const notified = await service.notifyFreedSlots('club-demo', [{
        resourceId: 'court-1',
        startTime: new Date('2026-08-13T17:00:00Z'),
        endTime: new Date('2026-08-13T17:45:00Z'),
      }]);
      expect(notified).toEqual([]);
      expect(dispatchMock).not.toHaveBeenCalled();
    });

    it('la trace de déduplication porte la case annoncée, pas l’intervalle brut', async () => {
      await service.notifyFreedSlots('club-demo', [{
        resourceId: 'court-1',
        startTime: new Date('2026-08-13T06:00:00Z'),
        endTime: new Date('2026-08-13T18:00:00Z'),
      }]);
      const rows = (prismaMock.slotAlertHit.createMany as jest.Mock).mock.calls[0][0].data;
      expect(rows.map((r: { startTime: Date }) => r.startTime.toISOString()))
        .toEqual(['2026-08-13T16:00:00.000Z', '2026-08-13T16:30:00.000Z']);
    });
  });

  it("prévient le titulaire d'une alerte couvrante", async () => {
    const notified = await service.notifyFreedSlots('club-demo', [SLOT]);
    expect(notified).toEqual(['u1']);
    expect(dispatchMock).toHaveBeenCalledTimes(1);
    const arg = dispatchMock.mock.calls[0][0];
    expect(arg.userId).toBe('u1');
    expect(arg.category).toBe('MY_GAMES');
    expect(arg.type).toBe('slot.alert');
    expect(arg.url).toContain('/reserver?resource=court-1');
    expect(arg.body).toContain('Terrain 1');
    expect(arg.body).toContain('25 €');
  });

  it("une fenêtre plus COURTE que le créneau retient quand même : seul le début compte", async () => {
    // Créneau 18h→19h30 locales, alerte posée sur 18h→19h. Sous l'ancienne règle de contenance
    // (héritée des alertes de parties) elle ne sonnait JAMAIS, en silence — c'est le piège que
    // ce changement supprime. Ne pas remettre la contenance ici.
    const creneau = {
      resourceId: 'court-1',
      startTime: new Date('2026-08-13T16:00:00Z'), // 18h00 locales
      endTime: new Date('2026-08-13T17:30:00Z'),   // 19h30 locales
    };
    prismaMock.slotAlert.findMany.mockResolvedValue([{
      ...ONE_OFF_ALERT,
      windowStart: new Date('2026-08-13T16:00:00Z'), // 18h
      windowEnd: new Date('2026-08-13T17:00:00Z'),   // 19h
    }] as never);

    expect(await service.notifyFreedSlots('club-demo', [creneau])).toEqual(['u1']);
  });

  it("FILTRE 1 — celui qui vient d'annuler n'est pas prévenu", async () => {
    const notified = await service.notifyFreedSlots('club-demo', [SLOT], { excludeUserIds: ['u1'] });
    expect(notified).toEqual([]);
    expect(dispatchMock).not.toHaveBeenCalled();
  });

  it("FILTRE 2 — celui qui a déjà une réservation sur ce créneau n'est pas prévenu", async () => {
    prismaMock.reservation.findMany.mockResolvedValue([
      { userId: 'u1', startTime: START, endTime: END, participants: [] },
    ] as never);
    expect(await service.notifyFreedSlots('club-demo', [SLOT])).toEqual([]);
  });

  it("FILTRE 2 bis — vaut aussi quand il n'est que PARTICIPANT du créneau", async () => {
    prismaMock.reservation.findMany.mockResolvedValue([
      { userId: 'autre', startTime: START, endTime: END, participants: [{ userId: 'u1' }] },
    ] as never);
    expect(await service.notifyFreedSlots('club-demo', [SLOT])).toEqual([]);
  });

  it("FILTRE 3 — hors de SA fenêtre de réservation, le non-abonné n'est pas prévenu…", async () => {
    // Créneau à 12 jours : fenêtre publique 7 j, fenêtre abonné 14 j.
    jest.setSystemTime(new Date('2026-08-01T09:00:00Z'));
    expect(await service.notifyFreedSlots('club-demo', [SLOT])).toEqual([]);
  });

  it("FILTRE 3 bis — …mais l'ABONNÉ, lui, l'est (c'est l'avance qu'il paie)", async () => {
    jest.setSystemTime(new Date('2026-08-01T09:00:00Z'));
    prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'u1', isSubscriber: true }] as never);
    expect(await service.notifyFreedSlots('club-demo', [SLOT])).toEqual(['u1']);
  });

  it("FILTRE 4 — un créneau déjà signalé à cette alerte ne l'est jamais deux fois", async () => {
    prismaMock.slotAlertHit.findMany.mockResolvedValue([
      { alertId: 'sa1', resourceId: 'court-1', startTime: START },
    ] as never);
    expect(await service.notifyFreedSlots('club-demo', [SLOT])).toEqual([]);
  });

  it('un membre non ACTIVE (retiré, bloqué) ne reçoit rien', async () => {
    prismaMock.clubMembership.findMany.mockResolvedValue([] as never);
    expect(await service.notifyFreedSlots('club-demo', [SLOT])).toEqual([]);
  });

  it('ignore un créneau déjà passé', async () => {
    jest.setSystemTime(new Date('2026-08-20T09:00:00Z'));
    expect(await service.notifyFreedSlots('club-demo', [SLOT])).toEqual([]);
    expect(prismaMock.slotAlert.findMany).not.toHaveBeenCalled();
  });

  it('ignore un terrain désactivé ou d’un autre club (absent de la requête filtrée)', async () => {
    prismaMock.resource.findMany.mockResolvedValue([] as never);
    expect(await service.notifyFreedSlots('club-demo', [SLOT])).toEqual([]);
  });

  it("GROUPAGE — 3 créneaux libérés d'un coup = UN seul message, pas trois", async () => {
    const s2 = { resourceId: 'court-1', startTime: new Date('2026-08-20T17:00:00Z'), endTime: new Date('2026-08-20T18:30:00Z') };
    const s3 = { resourceId: 'court-1', startTime: new Date('2026-08-27T17:00:00Z'), endTime: new Date('2026-08-27T18:30:00Z') };
    // Alerte récurrente : tous les jeudis 18h-21h, elle couvre les trois.
    prismaMock.slotAlert.findMany.mockResolvedValue([RECURRING_ALERT] as never);
    prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'u1', isSubscriber: true }] as never);
    // Fenêtre abonné élargie à 30 j : sinon le 3e jeudi (27/08, à 17 j) tomberait sous le
    // filtre 3 et on ne testerait plus le groupage mais la fenêtre de réservation.
    prismaMock.club.findUnique.mockResolvedValue({ ...CLUB, memberBookingDays: 30 } as never);

    const notified = await service.notifyFreedSlots('club-demo', [SLOT, s2, s3]);

    expect(notified).toEqual(['u1']);
    expect(dispatchMock).toHaveBeenCalledTimes(1);
    expect(dispatchMock.mock.calls[0][0].body).toMatch(/2 autres créneaux/);
    // …et une trace par créneau, pour que chacun ne re-sonne jamais.
    expect(prismaMock.slotAlertHit.createMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.arrayContaining([
        expect.objectContaining({ alertId: 'sa2', resourceId: 'court-1', startTime: START }),
        expect.objectContaining({ alertId: 'sa2', resourceId: 'court-1', startTime: s2.startTime }),
        expect.objectContaining({ alertId: 'sa2', resourceId: 'court-1', startTime: s3.startTime }),
      ]),
      skipDuplicates: true,
    }));
  });

  it('un club hors Europe/Paris compare bien en heure MURALE locale', async () => {
    // Même instant : 13h00 jeudi à New York → hors de la fenêtre récurrente 18h-21h.
    prismaMock.club.findUnique.mockResolvedValue({ ...CLUB, timezone: 'America/New_York' } as never);
    prismaMock.slotAlert.findMany.mockResolvedValue([RECURRING_ALERT] as never);
    expect(await service.notifyFreedSlots('club-demo', [SLOT])).toEqual([]);
  });

  it("un envoi qui échoue ne fait pas tomber les autres destinataires", async () => {
    prismaMock.slotAlert.findMany.mockResolvedValue([
      ONE_OFF_ALERT, { ...ONE_OFF_ALERT, id: 'sa9', userId: 'u2' },
    ] as never);
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { userId: 'u1', isSubscriber: false }, { userId: 'u2', isSubscriber: false },
    ] as never);
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'u1', firstName: 'Marie', email: 'marie@test.fr' },
      { id: 'u2', firstName: 'Paul', email: 'paul@test.fr' },
    ] as never);
    dispatchMock.mockRejectedValueOnce(new Error('SMTP down'));

    expect(await service.notifyFreedSlots('club-demo', [SLOT])).toEqual(['u2']);
  });
});
