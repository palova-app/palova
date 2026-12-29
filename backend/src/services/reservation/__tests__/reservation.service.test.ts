import '../../../__mocks__/prisma';
import '../../../__mocks__/redis';
import { DateTime, Settings } from 'luxon';
import { Prisma } from '@prisma/client';
import { prismaMock } from '../../../__mocks__/prisma';
import { redisMock } from '../../../__mocks__/redis';
import { ReservationService } from '../reservation.service';
import { weeklyFromLegacy } from '../openingHours';
import { stripe } from '../../../db/stripe';

/** Sept jours en 8h-22h — l'équivalent exact de l'ancien couple openHour/closeHour. */
const WEEKLY_8_22 = weeklyFromLegacy(8, 22);

jest.mock('../../../db/stripe', () => ({
  stripe: {
    paymentIntents: { retrieve: jest.fn() },
    setupIntents:   { retrieve: jest.fn() },
  },
}));

const mockBroadcast = jest.fn();
const mockBroadcastClub = jest.fn();

jest.mock('../../infra/sse.service', () => ({
  SSEService: { getInstance: jest.fn(() => ({ broadcast: mockBroadcast, broadcastClub: mockBroadcastClub })) },
}));

const mockNotifyPartners = jest.fn();
const mockNotifyAssigned = jest.fn();
const mockNotifyRefunded = jest.fn();
const mockNotifyCancelled = jest.fn();
const mockNotifyActivityCancelled = jest.fn();
const mockNotifyRescheduled = jest.fn();
jest.mock('../../../email/notifications', () => ({
  notifyMatchPartnersInvited: (...a: unknown[]) => mockNotifyPartners(...a),
  notifyReservationMemberAssigned: (...a: unknown[]) => mockNotifyAssigned(...a),
  notifyReservationRefunded: (...a: unknown[]) => mockNotifyRefunded(...a),
  notifyReservationCancelled: (...a: unknown[]) => mockNotifyCancelled(...a),
  notifyActivityCancelledByClub: (...a: unknown[]) => mockNotifyActivityCancelled(...a),
  notifyReservationRescheduled: (...a: unknown[]) => mockNotifyRescheduled(...a),
}));

// Le matcheur d'alertes est câblé aux points de libération/publication (best-effort) :
// on le mocke pour prouver le câblage sans exécuter le vrai service.
const matchAndNotifyMock = jest.fn().mockResolvedValue([]);
jest.mock('../../alert/matchAlert.service', () => ({
  MatchAlertService: jest.fn().mockImplementation(() => ({ matchAndNotify: matchAndNotifyMock })),
}));

// Les alertes de CRÉNEAU sont câblées aux chemins d'annulation (best-effort) : même motif,
// on mocke le service pour prouver le câblage sans exécuter le vrai matcheur.
const notifyFreedSlotsMock = jest.fn().mockResolvedValue([]);
jest.mock('../../alert/slotAlert.service', () => ({
  SlotAlertService: jest.fn().mockImplementation(() => ({ notifyFreedSlots: notifyFreedSlotsMock })),
}));

// Toute écriture qui change une disponibilité doit purger le micro-cache du club
// (sinon la grille Réserver peut servir un créneau fantôme pendant le TTL).
const mockInvalidateAvailability = jest.fn();
jest.mock('../availabilityCache', () => ({
  invalidateClubAvailability: (...a: unknown[]) => mockInvalidateAvailability(...a),
}));

const sseBroadcast = () => mockBroadcast;

describe('ReservationService', () => {
  let service: ReservationService;

  beforeEach(() => {
    service = new ReservationService();
    mockBroadcast.mockReset();
    mockBroadcastClub.mockReset();
    mockNotifyPartners.mockReset().mockResolvedValue(undefined);
    mockNotifyAssigned.mockReset().mockResolvedValue(undefined);
    mockNotifyRefunded.mockReset().mockResolvedValue(undefined);
    mockNotifyCancelled.mockReset().mockResolvedValue(undefined);
    mockNotifyActivityCancelled.mockReset().mockResolvedValue(undefined);
    mockNotifyRescheduled.mockReset().mockResolvedValue(undefined);
    matchAndNotifyMock.mockReset().mockResolvedValue([]);
    notifyFreedSlotsMock.mockReset().mockResolvedValue([]);
    mockInvalidateAvailability.mockReset();
    prismaMock.promotion.findMany.mockResolvedValue([] as any);
    // Défaut pour resolveLegalRevision (appelé dès qu'un PI/SI est confirmé avec CGV acceptées) :
    // aucune page CGV publiée, repli sur le modèle Palova, révision résolue à 'rev-1'.
    prismaMock.clubPage.findFirst.mockResolvedValue(null);
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'club-demo', slug: 'padel-arena-paris', name: 'Padel Arena Paris',
      address: '12 rue du Padel', city: 'Paris', legalEntityName: 'Padel Arena SAS',
      legalForm: 'SAS', siret: '90123456700018', vatNumber: null,
      legalRepresentative: 'Jean Dupont', legalEmail: 'contact@padel-arena.fr',
      legalPhone: '0102030405', mediatorName: 'CM2C', mediatorUrl: 'https://cm2c.net',
    } as any);
    prismaMock.clubPageRevision.upsert.mockResolvedValue({ id: 'rev-1' } as any);
  });

  // Créneau de démonstration : demain 10h→11h dans le fuseau du club. `holdSlot` exige
  // désormais une case de la grille AFFICHÉE (durée proposée par le club, alignée depuis
  // l'ouverture 8h) ET un début dans le futur — une date figée finirait par tomber dans le
  // passé et ferait échouer toute la suite avec le temps.
  const nextSlot = (plusDays = 1) => {
    const start = DateTime.now().setZone('Europe/Paris').plus({ days: plusDays })
      .set({ hour: 10, minute: 0, second: 0, millisecond: 0 });
    return { startTime: start.toJSDate(), endTime: start.plus({ minutes: 60 }).toJSDate() };
  };

  const baseParams = {
    resourceId: 'court-1',
    userId:     'user-1',
    ...nextSlot(),
  };

  /** Terrain seedé : actif, ouvert 8h-22h, créneaux d'1 h, club ACTIVE. `holdSlot` lit
   *  désormais isActive, les horaires du jour, les durées du sport et le statut du club.
   *  ⚠️ `weeklyHours: null` sur le TERRAIN = il hérite du club ; `{}` le fermerait. */
  const court = (over: Record<string, unknown> = {}) => ({
    price: 25, clubId: 'club-demo', isActive: true, weeklyHours: null,
    clubSport: { durationsMin: [60], sport: { defaultDurationsMin: [60] } },
    club: {
      status: 'ACTIVE', timezone: 'Europe/Paris', weeklyHours: WEEKLY_8_22,
      publicBookingDays: 7, memberBookingDays: 14,
    },
    ...over,
  });

  describe('holdSlot', () => {
    // holdSlot enveloppe désormais la création résa + participants dans une transaction.
    beforeEach(() => {
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservationParticipant.createMany.mockResolvedValue({ count: 1 } as any);
    });

    it('crée une PENDING reservation si le lock Redis est libre et le créneau disponible', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court() as any);
      prismaMock.reservation.create.mockResolvedValue({
        id: 'res-1', ...baseParams, status: 'PENDING', totalPrice: 25,
        createdAt: new Date(),
      } as any);

      const result = await service.holdSlot(baseParams);

      // Tenue de place posée sur l'INTERVALLE : un script Lua, autant de clés que de cases
      // de 15 min couvertes (1h → 4), toutes sur le même terrain.
      expect(redisMock.eval).toHaveBeenCalledWith(
        expect.stringContaining("redis.call('SET'"),
        4,
        ...Array.from({ length: 4 }, () => expect.stringContaining('lock:resource:{court-1}:')),
        'user-1', '300',
      );
      expect(prismaMock.reservation.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'PENDING', resourceId: 'court-1' }),
        }),
      );
      expect(result.status).toBe('PENDING');
    });

    it('pose le format par défaut du sport : SINGLE au tennis, rien au padel', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      prismaMock.reservation.create.mockResolvedValue({
        id: 'res-1', ...baseParams, status: 'PENDING', totalPrice: 25, createdAt: new Date(),
      } as any);

      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court({
        clubSport: { durationsMin: [60], sport: { key: 'tennis', defaultDurationsMin: [60] } },
      }) as any);
      await service.holdSlot(baseParams);
      expect(prismaMock.reservation.create.mock.calls[0][0].data).toMatchObject({ playFormat: 'SINGLE' });

      // Le padel relit ses participants pour le placement par côté (aucun ⇒ rien à faire).
      prismaMock.reservationParticipant.findMany.mockResolvedValue([] as any);
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court({
        clubSport: { durationsMin: [60], sport: { key: 'padel', defaultDurationsMin: [60] } },
      }) as any);
      await service.holdSlot(baseParams);
      expect(prismaMock.reservation.create.mock.calls[1][0].data.playFormat).toBeNull();
    });

    it('invalide le cache de disponibilités du club après un hold réussi', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court() as any);
      prismaMock.reservation.create.mockResolvedValue({
        id: 'res-1', ...baseParams, status: 'PENDING', totalPrice: 25, createdAt: new Date(),
      } as any);

      await service.holdSlot(baseParams);

      expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
    });

    it('émet slot_held sur le canal club après un hold réussi', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court() as any);
      prismaMock.reservation.create.mockResolvedValue({
        id: 'res-1', ...baseParams, status: 'PENDING', totalPrice: 25, createdAt: new Date(),
      } as any);

      await service.holdSlot(baseParams);

      expect(mockBroadcastClub).toHaveBeenCalledWith('club-demo', expect.objectContaining({ type: 'slot_held', resourceId: 'court-1' }));
    });

    it('lève RATE_LIMITED au-delà de 20 holds/min pour le même joueur, sans tenter le lock', async () => {
      redisMock.incr.mockResolvedValue(21);

      await expect(service.holdSlot(baseParams)).rejects.toThrow('RATE_LIMITED');
      expect(redisMock.eval).not.toHaveBeenCalled();
    });

    it('lève SLOT_ALREADY_HELD si une case de l’intervalle est déjà tenue', async () => {
      redisMock.eval.mockResolvedValue(0);

      await expect(service.holdSlot(baseParams)).rejects.toThrow('SLOT_ALREADY_HELD');
      expect(prismaMock.reservation.count).not.toHaveBeenCalled();
    });

    it('lève SLOT_NOT_AVAILABLE et supprime le lock si conflit DB', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court() as any);
      prismaMock.reservation.count.mockResolvedValue(1);

      await expect(service.holdSlot(baseParams)).rejects.toThrow('SLOT_NOT_AVAILABLE');
      expect(redisMock.del).toHaveBeenCalledWith(
        ...Array.from({ length: 4 }, () => expect.stringContaining('lock:resource:{court-1}:')),
      );
    });

    it('lève BOOKING_TOO_FAR si la date dépasse la fenêtre publique', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court() as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);

      // Vrai créneau de la grille, mais à J+60 : c'est bien la FENÊTRE qui doit refuser,
      // pas la géométrie du créneau (« maintenant + 60 j » tombait à l'heure d'exécution
      // du test, donc souvent hors des heures d'ouverture).
      await expect(service.holdSlot({
        resourceId: 'court-1', userId: 'user-1', ...nextSlot(60),
      })).rejects.toThrow('BOOKING_TOO_FAR');
      expect(prismaMock.reservation.count).not.toHaveBeenCalled();
    });

    // Le créneau demandé était pris tel quel dans le body, sans jamais être confronté à la
    // grille que le serveur sait pourtant produire. Comme le prix est forfaitaire par
    // réservation quelle que soit sa durée, c'était la journée de terrain au prix d'un
    // créneau — et une durée nulle bloquait un créneau qui paraissait libre.
    describe('le créneau doit être une case de la grille affichée', () => {
      const parisSlot = (startHour: number, durationMin: number, plusDays = 1) => {
        const start = DateTime.now().setZone('Europe/Paris').plus({ days: plusDays })
          .set({ hour: startHour, minute: 0, second: 0, millisecond: 0 });
        return { resourceId: 'court-1', userId: 'user-1', startTime: start.toJSDate(), endTime: start.plus({ minutes: durationMin }).toJSDate() };
      };

      beforeEach(() => {
        redisMock.set.mockResolvedValue('OK');
        prismaMock.reservation.count.mockResolvedValue(0);
        prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court() as any);
        prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isSubscriber: false } as any);
      });

      it('refuse la journée entière (8h→20h) au prix d un seul créneau', async () => {
        await expect(service.holdSlot(parisSlot(8, 12 * 60))).rejects.toThrow('VALIDATION_ERROR');
        expect(prismaMock.reservation.create).not.toHaveBeenCalled();
      });

      it('refuse une durée nulle SANS jamais poser de verrou', async () => {
        await expect(service.holdSlot(parisSlot(10, 0))).rejects.toThrow('VALIDATION_ERROR');
        expect(prismaMock.reservation.create).not.toHaveBeenCalled();
        // Le créneau restait bloqué 5 min tout en s'affichant libre. Depuis que le verrou
        // couvre l'intervalle, une durée nulle ne couvre aucune case : rien n'est posé, donc
        // il n'y a plus rien à relâcher.
        expect(redisMock.eval).not.toHaveBeenCalled();
      });

      it('refuse un créneau hors des heures d ouverture du terrain', async () => {
        await expect(service.holdSlot(parisSlot(3, 60))).rejects.toThrow('OUT_OF_HOURS');
        expect(prismaMock.reservation.create).not.toHaveBeenCalled();
      });

      it('refuse un créneau à cheval sur la grille', async () => {
        const s = DateTime.now().setZone('Europe/Paris').plus({ days: 1 })
          .set({ hour: 10, minute: 30, second: 0, millisecond: 0 });
        await expect(service.holdSlot({
          resourceId: 'court-1', userId: 'user-1',
          startTime: s.toJSDate(), endTime: s.plus({ minutes: 60 }).toJSDate(),
        })).rejects.toThrow('OUT_OF_HOURS');
      });

      it('refuse un créneau dans le passé (il échappait aussi au quota)', async () => {
        await expect(service.holdSlot(parisSlot(10, 60, -1))).rejects.toThrow('RESERVATION_IN_PAST');
        expect(prismaMock.reservation.create).not.toHaveBeenCalled();
      });

      it('refuse un terrain désactivé, invisible dans la grille publique', async () => {
        prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court({ isActive: false }) as any);
        await expect(service.holdSlot(parisSlot(10, 60))).rejects.toThrow('RESOURCE_NOT_FOUND');
      });

      it('refuse un terrain dont le club n est pas ACTIVE', async () => {
        prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court({
          club: { status: 'SUSPENDED', timezone: 'Europe/Paris', publicBookingDays: 7, memberBookingDays: 14 },
        }) as any);
        await expect(service.holdSlot(parisSlot(10, 60))).rejects.toThrow('RESOURCE_NOT_FOUND');
      });

      it('accepte une durée proposée par le club autre que 60 min, sur SA grille', async () => {
        prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court({
          clubSport: { durationsMin: [90], sport: { defaultDurationsMin: [60] } },
        }) as any);
        prismaMock.reservation.create.mockResolvedValue({ id: 'res-90', status: 'PENDING', createdAt: new Date(), resourceId: 'court-1', startTime: new Date(), endTime: new Date() } as any);

        // 90 min depuis 8h → 8h, 9h30, 11h : 9h30 est valide, 10h ne l'est pas.
        const s = DateTime.now().setZone('Europe/Paris').plus({ days: 1 })
          .set({ hour: 9, minute: 30, second: 0, millisecond: 0 });
        const r = await service.holdSlot({
          resourceId: 'court-1', userId: 'user-1',
          startTime: s.toJSDate(), endTime: s.plus({ minutes: 90 }).toJSDate(),
        });
        expect(r.status).toBe('PENDING');
      });
    });

    it('lève MEMBERSHIP_BLOCKED si le membre est bloqué par le club', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court() as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'BLOCKED', isSubscriber: false } as any);

      await expect(service.holdSlot(baseParams)).rejects.toThrow('MEMBERSHIP_BLOCKED');
      expect(prismaMock.reservation.count).not.toHaveBeenCalled();
      expect(prismaMock.clubMembership.create).not.toHaveBeenCalled();
    });

    it('crée une adhésion ACTIVE automatiquement au 1er créneau (membre absent)', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court() as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
      prismaMock.reservation.create.mockResolvedValue({ id: 'res-1', ...baseParams, status: 'PENDING', totalPrice: 25, createdAt: new Date() } as any);

      await service.holdSlot(baseParams);

      expect(prismaMock.clubMembership.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ userId: 'user-1', clubId: 'club-demo' }) }),
      );
    });

    it('broadcast slot_held après création réussie', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court() as any);
      prismaMock.reservation.create.mockResolvedValue({
        id: 'res-1', ...baseParams, status: 'PENDING', totalPrice: 25,
        createdAt: new Date(),
      } as any);

      await service.holdSlot(baseParams);

      expect(sseBroadcast()).toHaveBeenCalledWith(
        'court-1',
        expect.objectContaining({ type: 'slot_held', reservationId: 'res-1' }),
      );
    });

    it('applique le tarif heures creuses au total (créneau hors plage pleine)', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      // Creuses 8h-18h le jour DU CRÉNEAU (dérivé, le créneau de démo étant glissant) : 10h
      // Paris y tombe → tarif creux attendu.
      const wd = DateTime.fromJSDate(baseParams.startTime, { zone: 'Europe/Paris' }).weekday;
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court({
        offPeakPrice: 18,
        club: {
          status: 'ACTIVE', timezone: 'Europe/Paris', weeklyHours: WEEKLY_8_22,
          offPeakHours: { [wd]: [{ start: 8, end: 18 }] },
          publicBookingDays: 7, memberBookingDays: 14,
        },
      }) as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isSubscriber: false } as any);
      prismaMock.reservation.create.mockResolvedValue({ id: 'res-1', ...baseParams, status: 'PENDING', totalPrice: 18, createdAt: new Date() } as any);

      await service.holdSlot(baseParams);

      const arg = (prismaMock.reservation.create as jest.Mock).mock.calls[0][0];
      expect(Number(arg.data.totalPrice)).toBe(18); // prix du créneau creux
    });

    it('holdSlot applique une promo % au totalPrice stocké', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(court() as any);
      prismaMock.promotion.findMany.mockResolvedValue([
        { name: 'Été', kind: 'PERCENT', percentOff: 20, fixedPrice: null, windowStart: null, windowEnd: null, resources: [] },
      ] as any);

      let createdData: any;
      prismaMock.reservation.create.mockImplementation((async (args: any) => { createdData = args.data; return { id: 'res-1', ...args.data }; }) as any);
      prismaMock.reservationParticipant.createMany.mockResolvedValue({ count: 1 } as any);

      await service.holdSlot(baseParams);

      // 25€ − 20% = 20.00
      expect(Number(createdData.totalPrice)).toBe(20);
    });

    // --- Multi-joueurs : partenaires, visibilité, partage du montant ---

    const mockDoubleResource = (over: Record<string, unknown> = {}) =>
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(
        court({ attributes: { format: 'double' }, ...over }) as any);

    it('crée les lignes participant (organisateur + partenaire), 10 € par place (ici 25 € ÷ 4 = 6,25), visibilité PUBLIC', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      mockDoubleResource();
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isSubscriber: false } as any);
      prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'user-2' }] as any);
      prismaMock.reservation.create.mockResolvedValue({ id: 'res-1', ...baseParams, status: 'PENDING', totalPrice: 25, visibility: 'PUBLIC', createdAt: new Date() } as any);

      await service.holdSlot({ ...baseParams, partnerUserIds: ['user-2'], visibility: 'PUBLIC' });

      expect(prismaMock.reservation.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ status: 'PENDING', visibility: 'PUBLIC' }),
      }));
      const rows = (prismaMock.reservationParticipant.createMany as jest.Mock).mock.calls[0][0].data as any[];
      expect(rows).toHaveLength(2);
      const org = rows.find((r) => r.isOrganizer);
      const partner = rows.find((r) => !r.isOrganizer);
      expect(org.userId).toBe('user-1');
      expect(org.reservationId).toBe('res-1');
      expect(partner.userId).toBe('user-2');
      expect(Number(org.share)).toBe(18.75);
      expect(Number(partner.share)).toBe(6.25);
    });

    it('crée un seul participant organisateur (part = total) quand il n y a pas de partenaire', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      mockDoubleResource();
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isSubscriber: false } as any);
      prismaMock.reservation.create.mockResolvedValue({ id: 'res-1', ...baseParams, status: 'PENDING', totalPrice: 25, createdAt: new Date() } as any);

      await service.holdSlot(baseParams);

      const rows = (prismaMock.reservationParticipant.createMany as jest.Mock).mock.calls[0][0].data as any[];
      expect(rows).toHaveLength(1);
      expect(rows[0]).toEqual(expect.objectContaining({ userId: 'user-1', isOrganizer: true, reservationId: 'res-1' }));
      expect(Number(rows[0].share)).toBe(25);
      // sans partenaire on n'interroge pas l'annuaire des membres
      expect(prismaMock.clubMembership.findMany).not.toHaveBeenCalled();
    });

    it('répartit le reste au centime à l organisateur (3 joueurs sur 4 places, 25 € → 6,25 par invité, 12,50 pour l organisateur)', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      mockDoubleResource();
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isSubscriber: false } as any);
      prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'user-2' }, { userId: 'user-3' }] as any);
      prismaMock.reservation.create.mockResolvedValue({ id: 'res-1', ...baseParams, status: 'PENDING', totalPrice: 25, createdAt: new Date() } as any);

      await service.holdSlot({ ...baseParams, partnerUserIds: ['user-2', 'user-3'] });

      const rows = (prismaMock.reservationParticipant.createMany as jest.Mock).mock.calls[0][0].data as any[];
      const org = rows.find((r) => r.isOrganizer);
      const partners = rows.filter((r) => !r.isOrganizer);
      expect(Number(org.share)).toBe(12.5);
      expect(partners.map((p) => Number(p.share))).toEqual([6.25, 6.25]);
      // somme des parts == total
      expect(rows.reduce((s, r) => s + Number(r.share), 0)).toBeCloseTo(25, 2);
    });

    it('lève TOO_MANY_PLAYERS sur un terrain single (max 2 joueurs) et relâche le lock', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      mockDoubleResource({ attributes: { format: 'single' } });
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isSubscriber: false } as any);

      await expect(service.holdSlot({ ...baseParams, partnerUserIds: ['user-2', 'user-3'] }))
        .rejects.toThrow('TOO_MANY_PLAYERS');
      expect(redisMock.del).toHaveBeenCalled();
      expect(prismaMock.reservation.create).not.toHaveBeenCalled();
    });

    it('lève TOO_MANY_PLAYERS au-delà de 4 joueurs sur un double', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      mockDoubleResource();
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isSubscriber: false } as any);

      await expect(service.holdSlot({ ...baseParams, partnerUserIds: ['user-2', 'user-3', 'user-4', 'user-5'] }))
        .rejects.toThrow('TOO_MANY_PLAYERS');
      expect(prismaMock.reservation.create).not.toHaveBeenCalled();
    });

    it('lève PARTNER_NOT_MEMBER si un partenaire n est pas membre actif du club', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      mockDoubleResource();
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isSubscriber: false } as any);
      prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'user-2' }] as any); // user-3 absent

      await expect(service.holdSlot({ ...baseParams, partnerUserIds: ['user-2', 'user-3'] }))
        .rejects.toThrow('PARTNER_NOT_MEMBER');
      expect(prismaMock.reservation.create).not.toHaveBeenCalled();
    });

    it('lève PARTNER_DUPLICATE si l organisateur ou un doublon figure dans les partenaires', async () => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      mockDoubleResource();
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isSubscriber: false } as any);

      await expect(service.holdSlot({ ...baseParams, partnerUserIds: ['user-1'] }))
        .rejects.toThrow('PARTNER_DUPLICATE');
      await expect(service.holdSlot({ ...baseParams, partnerUserIds: ['user-2', 'user-2'] }))
        .rejects.toThrow('PARTNER_DUPLICATE');
      expect(prismaMock.reservation.create).not.toHaveBeenCalled();
    });
  });

  describe('cancelReservation', () => {
    it('annule une réservation CONFIRMED et broadcast slot_released', async () => {
      const future = new Date(Date.now() + 3_600_000);
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', resourceId: 'court-1', userId: 'user-1', status: 'CONFIRMED',
        startTime: future, endTime: new Date(future.getTime() + 3_600_000),
        resource: { clubId: 'club-demo', club: { cancellationCutoffHours: 0, refundOnCancelWithinCutoff: false } },
      } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'res-1', status: 'CANCELLED', resourceId: 'court-1',
        startTime: future, endTime: new Date(future.getTime() + 3_600_000),
      } as any);
      redisMock.del.mockResolvedValue(1);

      await service.cancelReservation('res-1', 'user-1');

      expect(prismaMock.reservation.update).toHaveBeenCalledWith({
        where: { id: 'res-1' },
        data: { status: 'CANCELLED', cancelledAt: expect.any(Date) },
      });
      expect(sseBroadcast()).toHaveBeenCalledWith(
        'court-1',
        expect.objectContaining({ type: 'slot_released' }),
      );
    });

    it("invalide le cache de disponibilités du club à l'annulation", async () => {
      const future = new Date(Date.now() + 3_600_000);
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', resourceId: 'court-1', userId: 'user-1', status: 'CONFIRMED',
        startTime: future, endTime: new Date(future.getTime() + 3_600_000),
        resource: { clubId: 'club-demo', club: { cancellationCutoffHours: 0, refundOnCancelWithinCutoff: false } },
      } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'res-1', status: 'CANCELLED', resourceId: 'court-1',
        startTime: future, endTime: new Date(future.getTime() + 3_600_000),
      } as any);
      redisMock.del.mockResolvedValue(1);

      await service.cancelReservation('res-1', 'user-1');

      expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
    });

    it("émet slot_released sur le canal club à l'annulation", async () => {
      const future = new Date(Date.now() + 3_600_000);
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', resourceId: 'court-1', userId: 'user-1', status: 'CONFIRMED',
        startTime: future, endTime: new Date(future.getTime() + 3_600_000),
        resource: { clubId: 'club-demo', club: { cancellationCutoffHours: 0, refundOnCancelWithinCutoff: false } },
      } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'res-1', status: 'CANCELLED', resourceId: 'court-1',
        startTime: future, endTime: new Date(future.getTime() + 3_600_000),
      } as any);
      redisMock.del.mockResolvedValue(1);

      await service.cancelReservation('res-1', 'user-1');

      expect(mockBroadcastClub).toHaveBeenCalledWith('club-demo', expect.objectContaining({ type: 'slot_released' }));
    });

    it('lève CANCELLATION_TOO_LATE après le délai du club', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', resourceId: 'court-1', userId: 'user-1', status: 'CONFIRMED',
        startTime: new Date(Date.now() + 3_600_000),       // début dans 1h
        endTime:   new Date(Date.now() + 7_200_000),
        resource: { clubId: 'club-demo', club: { cancellationCutoffHours: 2, refundOnCancelWithinCutoff: false } }, // clôture 2h avant → déjà fermé
      } as any);

      await expect(service.cancelReservation('res-1', 'user-1')).rejects.toThrow('CANCELLATION_TOO_LATE');
    });

    it('libère un hold PENDING même dans la fenêtre d\'annulation (abandon du checkout)', async () => {
      const soon = new Date(Date.now() + 3_600_000); // début dans 1h
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'hold-1', resourceId: 'court-1', userId: 'user-1', status: 'PENDING',
        startTime: soon, endTime: new Date(soon.getTime() + 3_600_000),
        // cutoff 24h → une résa CONFIRMED serait « trop tard », mais un hold PENDING doit toujours se libérer
        resource: { clubId: 'club-demo', club: { cancellationCutoffHours: 24, refundOnCancelWithinCutoff: false } },
      } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'hold-1', status: 'CANCELLED', resourceId: 'court-1',
        startTime: soon, endTime: new Date(soon.getTime() + 3_600_000),
      } as any);
      redisMock.del.mockResolvedValue(1);

      await service.cancelReservation('hold-1', 'user-1');

      expect(prismaMock.reservation.update).toHaveBeenCalledWith({
        where: { id: 'hold-1' },
        data: { status: 'CANCELLED', cancelledAt: expect.any(Date) },
      });
      expect(sseBroadcast()).toHaveBeenCalledWith(
        'court-1',
        expect.objectContaining({ type: 'slot_released' }),
      );
    });

    it('lève UNAUTHORIZED si userId ne correspond pas', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', userId: 'user-other', status: 'CONFIRMED',
      } as any);

      await expect(service.cancelReservation('res-1', 'user-1')).rejects.toThrow('UNAUTHORIZED');
    });

    it('lève ALREADY_CANCELLED si déjà annulée', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', userId: 'user-1', status: 'CANCELLED',
      } as any);

      await expect(service.cancelReservation('res-1', 'user-1')).rejects.toThrow('ALREADY_CANCELLED');
    });

    it('lève RESERVATION_NOT_FOUND si inexistante', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(null);

      await expect(service.cancelReservation('res-99', 'user-1')).rejects.toThrow('RESERVATION_NOT_FOUND');
    });
  });

  describe('annulation → alerte de créneau', () => {
    const future = new Date(Date.now() + 3 * 3_600_000);
    const futureEnd = new Date(future.getTime() + 3_600_000);

    const cancellable = (status: string) => ({
      id: 'res-1', userId: 'user-1', resourceId: 'court-1', status,
      startTime: future, endTime: futureEnd,
      resource: { clubId: 'club-demo', club: { cancellationCutoffHours: 0, refundOnCancelWithinCutoff: false } },
      lesson: null,
    });

    beforeEach(() => {
      prismaMock.reservation.update.mockResolvedValue({ id: 'res-1' } as any);
      prismaMock.payment.findMany.mockResolvedValue([] as any);
      redisMock.del.mockResolvedValue(1);
    });

    it("une annulation CONFIRMED déclenche l'alerte, en excluant le titulaire et l'annulateur", async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(cancellable('CONFIRMED') as any);

      await service.cancelReservation('res-1', 'user-1');

      expect(notifyFreedSlotsMock).toHaveBeenCalledWith(
        'club-demo',
        [{ resourceId: 'court-1', startTime: future, endTime: futureEnd }],
        { excludeUserIds: ['user-1', 'user-1'] },
      );
    });

    it("un hold PENDING abandonné ne déclenche RIEN (le créneau n'avait jamais été vendu)", async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(cancellable('PENDING') as any);

      await service.cancelReservation('res-1', 'user-1');

      expect(notifyFreedSlotsMock).not.toHaveBeenCalled();
    });

    it("une annulation par le CLUB déclenche l'alerte, en excluant quand même le titulaire", async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...cancellable('CONFIRMED'), userId: 'autre-user' } as any);

      await service.adminCancelReservation('res-1', 'club-demo');

      expect(notifyFreedSlotsMock).toHaveBeenCalledWith(
        'club-demo',
        [{ resourceId: 'court-1', startTime: future, endTime: futureEnd }],
        { excludeUserIds: ['autre-user', undefined] },
      );
    });

    it("la fermeture de compte est couverte SANS branchement propre (annulation mutualisée)", async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        { id: 'res-1', resourceId: 'court-1', startTime: future, endTime: futureEnd, status: 'CONFIRMED', userId: 'user-1', resource: { clubId: 'club-demo' } },
      ] as any);

      await service.cancelFutureReservationsForUser('user-1');

      expect(notifyFreedSlotsMock).toHaveBeenCalledTimes(1);
      expect(notifyFreedSlotsMock).toHaveBeenCalledWith(
        'club-demo',
        [{ resourceId: 'court-1', startTime: future, endTime: futureEnd }],
        { excludeUserIds: ['user-1', 'user-1'] },
      );
    });
  });

  describe('adminCancelReservation — alwaysRefund', () => {
    const setup = (cutoffHours: number, refundWithin: boolean) => {
      const start = new Date(Date.now() + 60 * 60 * 1000); // dans 1 h → hors fenêtre si cutoff = 24
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'r1', resourceId: 'court-1', userId: 'user-1', status: 'CONFIRMED',
        startTime: start, endTime: new Date(start.getTime() + 90 * 60 * 1000),
        resource: { clubId: 'club-demo', club: { cancellationCutoffHours: cutoffHours, refundOnCancelWithinCutoff: refundWithin } },
        lesson: null,
      } as any);
      prismaMock.reservation.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED', resourceId: 'court-1', startTime: start, endTime: start } as any);
      prismaMock.payment.findMany.mockResolvedValue([
        { id: 'pay-1', amount: new Prisma.Decimal(25), refundedAmount: new Prisma.Decimal(0), method: 'CARD', participantId: null },
      ] as any);
      redisMock.del.mockResolvedValue(1);
    };

    it('sans le drapeau, respecte la politique du club (aucun remboursement hors fenetre)', async () => {
      const { RefundService } = require('../../caisse/refund.service');
      const spy = jest.spyOn(RefundService.prototype, 'refund').mockResolvedValue({ id: 'ref-x' } as any);
      setup(24, true);
      const res = await service.adminCancelReservation('r1', 'club-demo');
      expect(res.refunded).toEqual([]);
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });

    it('avec alwaysRefund, rembourse meme hors fenetre d annulation', async () => {
      const { RefundService } = require('../../caisse/refund.service');
      const spy = jest.spyOn(RefundService.prototype, 'refund').mockResolvedValue({ id: 'ref-1' } as any);
      setup(24, true);
      const res = await service.adminCancelReservation('r1', 'club-demo', { alwaysRefund: true });
      expect(res.refunded).toHaveLength(1);
      expect(res.refunded[0]).toEqual(expect.objectContaining({ paymentId: 'pay-1' }));
      spy.mockRestore();
    });

    it('avec alwaysRefund, rembourse meme si le club ne rembourse jamais', async () => {
      const { RefundService } = require('../../caisse/refund.service');
      const spy = jest.spyOn(RefundService.prototype, 'refund').mockResolvedValue({ id: 'ref-2' } as any);
      setup(0, false);
      const res = await service.adminCancelReservation('r1', 'club-demo', { alwaysRefund: true });
      expect(res.refunded).toHaveLength(1);
      spy.mockRestore();
    });
  });

  describe('adminCancelReservation (isolation multi-tenant)', () => {
    it('annule une résa d un AUTRE user du même club + redis.del + broadcast slot_released', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', resourceId: 'court-1', userId: 'autre-user', status: 'CONFIRMED',
        startTime: baseParams.startTime, endTime: baseParams.endTime,
        resource: { clubId: 'club-demo', club: { cancellationCutoffHours: 0, refundOnCancelWithinCutoff: false } },
      } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'res-1', status: 'CANCELLED', resourceId: 'court-1',
        startTime: baseParams.startTime, endTime: baseParams.endTime,
      } as any);
      redisMock.del.mockResolvedValue(1);

      await service.adminCancelReservation('res-1', 'club-demo');

      expect(prismaMock.reservation.update).toHaveBeenCalledWith({
        where: { id: 'res-1' },
        data: { status: 'CANCELLED', cancelledAt: expect.any(Date) },
      });
      expect(redisMock.del).toHaveBeenCalled();
      expect(sseBroadcast()).toHaveBeenCalledWith(
        'court-1', expect.objectContaining({ type: 'slot_released' }),
      );
    });

    it('lève CLUB_MISMATCH si la résa appartient à un autre club', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', resourceId: 'court-1', status: 'CONFIRMED', resource: { clubId: 'autre-club' },
      } as any);

      await expect(service.adminCancelReservation('res-1', 'club-demo')).rejects.toThrow('CLUB_MISMATCH');
      expect(prismaMock.reservation.update).not.toHaveBeenCalled();
    });

    it('lève ALREADY_CANCELLED si déjà annulée', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', status: 'CANCELLED', resource: { clubId: 'club-demo' },
      } as any);

      await expect(service.adminCancelReservation('res-1', 'club-demo')).rejects.toThrow('ALREADY_CANCELLED');
    });

    it('lève RESERVATION_NOT_FOUND si inexistante', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(null);

      await expect(service.adminCancelReservation('res-x', 'club-demo')).rejects.toThrow('RESERVATION_NOT_FOUND');
    });
  });

  describe('adminCancelReservation — lesson notification', () => {
    it('appelle notifyActivityCancelledByClub lesson si la résa porte un cours', async () => {
      redisMock.del.mockResolvedValue(1);
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-lesson',
        userId: 'user-1',
        status: 'CONFIRMED',
        resourceId: 'court-1',
        startTime: new Date('2025-07-01T10:00:00Z'),
        endTime:   new Date('2025-07-01T11:00:00Z'),
        totalPrice: new Prisma.Decimal(0),
        resource: { clubId: 'club-demo', club: { cancellationCutoffHours: 0, refundOnCancelWithinCutoff: false } },
        lesson: { id: 'lesson-42' },
      } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'res-lesson', status: 'CANCELLED', resourceId: 'court-1',
        startTime: new Date('2025-07-01T10:00:00Z'), endTime: new Date('2025-07-01T11:00:00Z'),
        cancelledAt: new Date(),
      } as any);

      await service.adminCancelReservation('res-lesson', 'club-demo');

      expect(mockNotifyActivityCancelled).toHaveBeenCalledWith('lesson', 'lesson-42');
    });

    it('n appelle PAS notifyActivityCancelledByClub si la résa n a pas de cours', async () => {
      redisMock.del.mockResolvedValue(1);
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-no-lesson',
        userId: 'user-1',
        status: 'CONFIRMED',
        resourceId: 'court-1',
        startTime: new Date('2025-07-01T10:00:00Z'),
        endTime:   new Date('2025-07-01T11:00:00Z'),
        totalPrice: new Prisma.Decimal(0),
        resource: { clubId: 'club-demo', club: { cancellationCutoffHours: 0, refundOnCancelWithinCutoff: false } },
        lesson: null,
      } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'res-no-lesson', status: 'CANCELLED', resourceId: 'court-1',
        startTime: new Date('2025-07-01T10:00:00Z'), endTime: new Date('2025-07-01T11:00:00Z'),
        cancelledAt: new Date(),
      } as any);

      await service.adminCancelReservation('res-no-lesson', 'club-demo');

      expect(mockNotifyActivityCancelled).not.toHaveBeenCalled();
    });
  });

  describe('adminCreateReservation', () => {
    const base = {
      clubId: 'club-demo', resourceId: 'court-1', date: '2026-06-15',
      startTime: '18:00', endTime: '19:00', type: 'EVENT' as const,
    };
    const mockResource = () => prismaMock.resource.findUnique.mockResolvedValue(
      { clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
    // La création rend la forme ENRICHIE : elle relit la réservation après le commit.
    const mockReload = () => prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'r-new', type: 'EVENT', totalPrice: '0', priceSet: false,
      startTime: new Date(), endTime: new Date(),
      resource: { id: 'court-1', name: 'Court 1', price: '20', offPeakPrice: null, clubId: 'club-demo', club: { offPeakHours: null, timezone: 'Europe/Paris' } },
      user: null, payments: [], participants: [],
    } as any);

    it('crée un événement CONFIRMED sans membre (userId null) + broadcast slot_confirmed', async () => {
      mockResource(); mockReload();
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservation.count.mockResolvedValue(0 as any);
      prismaMock.reservation.create.mockResolvedValue({ id: 'r-new', resourceId: 'court-1', startTime: new Date(), endTime: new Date() } as any);

      const res = await service.adminCreateReservation({ ...base, title: 'Maintenance' });

      expect(prismaMock.reservation.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ status: 'CONFIRMED', type: 'EVENT', userId: null, title: 'Maintenance', resourceId: 'court-1' }),
      }));
      expect(sseBroadcast()).toHaveBeenCalledWith('court-1', expect.objectContaining({ type: 'slot_confirmed', reservationId: 'r-new' }));
      expect(res.id).toBe('r-new');
    });

    describe('simple ou double', () => {
      const tennisCourt = (format?: string) => prismaMock.resource.findUnique.mockResolvedValue({
        clubId: 'club-demo', attributes: format ? { format } : null,
        clubSport: { sport: { key: 'tennis' } }, club: { timezone: 'Europe/Paris' },
      } as any);
      const ready = () => {
        mockReload();
        prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
        prismaMock.reservation.count.mockResolvedValue(0 as any);
        prismaMock.reservation.create.mockResolvedValue({ id: 'r-new', resourceId: 'court-1', startTime: new Date(), endTime: new Date() } as any);
      };

      it('un COURT de tennis sans choix prend le défaut du sport (SINGLE)', async () => {
        tennisCourt(); ready();
        await service.adminCreateReservation({ ...base, type: 'COURT' });
        expect(prismaMock.reservation.create.mock.calls[0][0].data).toMatchObject({ playFormat: 'SINGLE' });
      });

      it('le club peut poser DOUBLE', async () => {
        tennisCourt(); ready();
        await service.adminCreateReservation({ ...base, type: 'COURT', playFormat: 'DOUBLE' });
        expect(prismaMock.reservation.create.mock.calls[0][0].data).toMatchObject({ playFormat: 'DOUBLE' });
      });

      it('refuse DOUBLE sur un court « single », et tout choix hors COURT, avant d’écrire', async () => {
        tennisCourt('single'); ready();
        await expect(service.adminCreateReservation({ ...base, type: 'COURT', playFormat: 'DOUBLE' }))
          .rejects.toThrow('VALIDATION_ERROR');
        tennisCourt();
        await expect(service.adminCreateReservation({ ...base, type: 'EVENT', playFormat: 'DOUBLE' }))
          .rejects.toThrow('VALIDATION_ERROR');
        expect(prismaMock.reservation.create).not.toHaveBeenCalled();
      });
    });

    it('invalide le cache de disponibilités du club après création', async () => {
      mockResource(); mockReload();
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservation.count.mockResolvedValue(0 as any);
      prismaMock.reservation.create.mockResolvedValue({ id: 'r-new', resourceId: 'court-1', startTime: new Date(), endTime: new Date() } as any);

      await service.adminCreateReservation({ ...base, title: 'Maintenance' });

      expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
    });

    it('émet slot_confirmed sur le canal club après création', async () => {
      mockResource(); mockReload();
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservation.count.mockResolvedValue(0 as any);
      prismaMock.reservation.create.mockResolvedValue({ id: 'r-new', resourceId: 'court-1', startTime: new Date(), endTime: new Date() } as any);

      await service.adminCreateReservation({ ...base, title: 'Maintenance' });

      expect(mockBroadcastClub).toHaveBeenCalledWith('club-demo', expect.objectContaining({ type: 'slot_confirmed', reservationId: 'r-new' }));
    });

    it('rattache le membre quand memberUserId est fourni et membre du club', async () => {
      mockResource(); mockReload();
      prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'm1', status: 'ACTIVE' } as any);
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservation.count.mockResolvedValue(0 as any);
      prismaMock.reservation.create.mockResolvedValue({ id: 'r-new', resourceId: 'court-1', startTime: new Date(), endTime: new Date() } as any);

      await service.adminCreateReservation({ ...base, type: 'COURT', memberUserId: 'user-9' });

      expect(prismaMock.reservation.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ userId: 'user-9', type: 'COURT' }),
      }));
    });

    it('lève VALIDATION_ERROR si le membre n appartient pas au club', async () => {
      mockResource();
      prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
      await expect(service.adminCreateReservation({ ...base, memberUserId: 'user-x' })).rejects.toThrow('VALIDATION_ERROR');
    });

    it('lève RESOURCE_NOT_FOUND si la ressource n existe pas', async () => {
      prismaMock.resource.findUnique.mockResolvedValue(null as any);
      await expect(service.adminCreateReservation(base)).rejects.toThrow('RESOURCE_NOT_FOUND');
    });

    it('lève CLUB_MISMATCH si la ressource est d un autre club', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'autre', club: { timezone: 'Europe/Paris' } } as any);
      await expect(service.adminCreateReservation(base)).rejects.toThrow('CLUB_MISMATCH');
    });

    it('lève VALIDATION_ERROR si fin <= début', async () => {
      mockResource();
      await expect(service.adminCreateReservation({ ...base, startTime: '19:00', endTime: '18:00' })).rejects.toThrow('VALIDATION_ERROR');
    });

    it('lève SLOT_NOT_AVAILABLE si chevauchement', async () => {
      mockResource(); mockReload();
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservation.count.mockResolvedValue(1 as any);
      await expect(service.adminCreateReservation(base)).rejects.toThrow('SLOT_NOT_AVAILABLE');
      expect(prismaMock.reservation.create).not.toHaveBeenCalled();
    });

    it('lève VALIDATION_ERROR si le prix est négatif', async () => {
      mockResource();
      await expect(service.adminCreateReservation({ ...base, price: -5 })).rejects.toThrow('VALIDATION_ERROR');
    });

    it('lève VALIDATION_ERROR si début == fin', async () => {
      mockResource();
      await expect(service.adminCreateReservation({ ...base, startTime: '18:00', endTime: '18:00' })).rejects.toThrow('VALIDATION_ERROR');
    });
  });

  describe('adminRescheduleReservation', () => {
    const reschedule = {
      clubId: 'club-demo', reservationId: 'res-1', resourceId: 'court-2',
      date: '2026-06-16', startTime: '18:00', endTime: '19:30',
    };
    const existing = () => ({
      id: 'res-1', resourceId: 'court-1', status: 'CONFIRMED',
      startTime: new Date('2026-06-15T16:00:00.000Z'), endTime: new Date('2026-06-15T17:00:00.000Z'),
      resource: { clubId: 'club-demo' },
    });
    const mockTarget = () => prismaMock.resource.findUnique.mockResolvedValue(
      { clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);

    it('déplace la résa (nouveau terrain + horaire) et diffuse released (ancien) + confirmed (nouveau)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(existing() as any);
      mockTarget();
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservation.count.mockResolvedValue(0 as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'res-1', resourceId: 'court-2',
        startTime: new Date('2026-06-16T16:00:00.000Z'), endTime: new Date('2026-06-16T17:30:00.000Z'),
      } as any);

      const res = await service.adminRescheduleReservation(reschedule);

      expect(prismaMock.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'res-1' },
        data: expect.objectContaining({ resourceId: 'court-2' }),
      }));
      expect(sseBroadcast()).toHaveBeenCalledWith('court-1', expect.objectContaining({ type: 'slot_released', reservationId: 'res-1' }));
      expect(sseBroadcast()).toHaveBeenCalledWith('court-2', expect.objectContaining({ type: 'slot_confirmed', reservationId: 'res-1' }));
      expect(mockNotifyRescheduled).toHaveBeenCalledWith('res-1', {
        startTime: expect.any(Date), endTime: expect.any(Date),
      });
      expect(res.resourceId).toBe('court-2');
    });

    it('invalide le cache de disponibilités du club après déplacement', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(existing() as any);
      mockTarget();
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservation.count.mockResolvedValue(0 as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'res-1', resourceId: 'court-2',
        startTime: new Date('2026-06-16T16:00:00.000Z'), endTime: new Date('2026-06-16T17:30:00.000Z'),
      } as any);

      await service.adminRescheduleReservation(reschedule);

      expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
    });

    it('émet released + confirmed sur le canal club après déplacement', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(existing() as any);
      mockTarget();
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservation.count.mockResolvedValue(0 as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'res-1', resourceId: 'court-2',
        startTime: new Date('2026-06-16T16:00:00.000Z'), endTime: new Date('2026-06-16T17:30:00.000Z'),
      } as any);

      await service.adminRescheduleReservation(reschedule);

      expect(mockBroadcastClub).toHaveBeenCalledWith('club-demo', expect.objectContaining({ type: 'slot_released' }));
      expect(mockBroadcastClub).toHaveBeenCalledWith('club-demo', expect.objectContaining({ type: 'slot_confirmed' }));
    });

    it('le conflit exclut la résa elle-même (déplacer sur son propre créneau fonctionne)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(existing() as any);
      mockTarget();
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservation.count.mockResolvedValue(0 as any);
      prismaMock.reservation.update.mockResolvedValue({ id: 'res-1', resourceId: 'court-2', startTime: new Date(), endTime: new Date() } as any);

      await service.adminRescheduleReservation(reschedule);

      expect(prismaMock.reservation.count).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ id: { not: 'res-1' } }),
      }));
    });

    it('lève SLOT_NOT_AVAILABLE si une AUTRE résa occupe la cible', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(existing() as any);
      mockTarget();
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservation.count.mockResolvedValue(1 as any);

      await expect(service.adminRescheduleReservation(reschedule)).rejects.toThrow('SLOT_NOT_AVAILABLE');
      expect(prismaMock.reservation.update).not.toHaveBeenCalled();
    });

    it('lève RESERVATION_NOT_FOUND si la résa n existe pas', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(null as any);
      await expect(service.adminRescheduleReservation(reschedule)).rejects.toThrow('RESERVATION_NOT_FOUND');
    });

    it('lève CLUB_MISMATCH si la résa est d un autre club', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...existing(), resource: { clubId: 'autre-club' } } as any);
      await expect(service.adminRescheduleReservation(reschedule)).rejects.toThrow('CLUB_MISMATCH');
    });

    it('lève ALREADY_CANCELLED si la résa est déjà annulée', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...existing(), status: 'CANCELLED' } as any);
      await expect(service.adminRescheduleReservation(reschedule)).rejects.toThrow('ALREADY_CANCELLED');
    });

    it('lève RESOURCE_NOT_FOUND si le terrain cible n existe pas', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(existing() as any);
      prismaMock.resource.findUnique.mockResolvedValue(null as any);
      await expect(service.adminRescheduleReservation(reschedule)).rejects.toThrow('RESOURCE_NOT_FOUND');
    });

    it('lève CLUB_MISMATCH si le terrain cible est d un autre club', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(existing() as any);
      prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'autre-club', club: { timezone: 'Europe/Paris' } } as any);
      await expect(service.adminRescheduleReservation(reschedule)).rejects.toThrow('CLUB_MISMATCH');
    });

    it('lève VALIDATION_ERROR si fin <= début', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(existing() as any);
      mockTarget();
      await expect(service.adminRescheduleReservation({ ...reschedule, startTime: '19:00', endTime: '18:00' })).rejects.toThrow('VALIDATION_ERROR');
    });

    // ⚠️ L'ancien créneau redevient libre : c'est le même événement qu'une annulation, et il
    // doit donc porter les MÊMES exclusions. Sans elles, le titulaire qu'on vient de déplacer
    // reçoit « un créneau s'est libéré » pour son propre ancien créneau.
    it("n'alerte pas le titulaire déplacé sur son propre ancien créneau", async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...existing(), userId: 'u-titulaire' } as any);
      mockTarget();
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservation.count.mockResolvedValue(0 as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'res-1', resourceId: 'court-2', startTime: new Date(), endTime: new Date(),
      } as any);

      await service.adminRescheduleReservation(reschedule);

      expect(notifyFreedSlotsMock).toHaveBeenCalledWith(
        'club-demo',
        [{ resourceId: 'court-1', startTime: existing().startTime, endTime: existing().endTime }],
        { excludeUserIds: ['u-titulaire'] },
      );
    });

    // ⚠️ Une PENDING est le tunnel de paiement d'un joueur, ouvert pour 10 min au plus. La
    // déplacer échangeait le créneau SOUS SES PIEDS : `confirmReservation` relit la résa, donc
    // il payait un horaire qu'il n'avait pas choisi. Le verrou Redis restait par-dessus le
    // marché sur l'ANCIEN intervalle (créneau affiché libre mais `/hold` en SLOT_ALREADY_HELD),
    // et le nouveau n'en avait aucun. Rien à réparer : ce déplacement n'a jamais été légitime,
    // et la tenue de place expire toute seule.
    it('refuse de déplacer une tenue de place PENDING', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...existing(), status: 'PENDING' } as any);
      mockTarget();

      await expect(service.adminRescheduleReservation(reschedule)).rejects.toThrow('RESERVATION_NOT_CONFIRMED');
      expect(prismaMock.reservation.update).not.toHaveBeenCalled();
      expect(notifyFreedSlotsMock).not.toHaveBeenCalled();
    });

    it("un échec de l'email de notification n'empêche pas le déplacement (best-effort)", async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(existing() as any);
      mockTarget();
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservation.count.mockResolvedValue(0 as any);
      prismaMock.reservation.update.mockResolvedValue({ id: 'res-1', resourceId: 'court-2', startTime: new Date(), endTime: new Date() } as any);
      mockNotifyRescheduled.mockRejectedValue(new Error('smtp down'));

      const res = await service.adminRescheduleReservation(reschedule);
      expect(res.id).toBe('res-1');
    });
  });

  describe('quotas de réservation (holdSlot)', () => {
    const tz = 'Europe/Paris';
    // Créneau à venir : J+2 à 10h locale (durée 1h) — dans la fenêtre de résa.
    const futureSlot = (plusDays = 2, hour = 10, minutes = 60) => {
      const start = DateTime.now().setZone(tz).plus({ days: plusDays }).set({ hour, minute: 0, second: 0, millisecond: 0 });
      return { startTime: start.toJSDate(), endTime: start.plus({ minutes }).toJSDate() };
    };
    const mockClub = (bookingQuotas: unknown, offPeakHours: unknown = null) => {
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue({
        price: 25, offPeakPrice: 18, clubId: 'club-demo',
        isActive: true, weeklyHours: null,
        clubSport: { durationsMin: [60], sport: { defaultDurationsMin: [60] } },
        club: {
          status: 'ACTIVE', timezone: tz, offPeakHours, weeklyHours: WEEKLY_8_22,
          publicBookingDays: 30, memberBookingDays: 60, bookingQuotas,
        },
      } as any);
    };
    const QUOTAS = { model: 'UPCOMING', subscriber: { peak: 3, offPeak: null }, nonSubscriber: { peak: 1, offPeak: null } };

    beforeEach(() => {
      redisMock.set.mockResolvedValue('OK');
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservationParticipant.createMany.mockResolvedValue({ count: 1 } as any);
      prismaMock.reservation.count.mockResolvedValue(0);
      prismaMock.reservation.create.mockResolvedValue({ id: 'res-q', status: 'PENDING', ...futureSlot(), resourceId: 'court-1', createdAt: new Date() } as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isSubscriber: false } as any);
    });

    it('UPCOMING : non-abonné à la limite pleine → QUOTA_PEAK_REACHED et lock relâché', async () => {
      mockClub(QUOTAS);
      prismaMock.reservation.findMany.mockResolvedValue([futureSlot(3)] as any); // 1 résa pleine à venir

      await expect(service.holdSlot({ resourceId: 'court-1', userId: 'user-1', ...futureSlot() }))
        .rejects.toThrow('QUOTA_PEAK_REACHED');
      expect(redisMock.del).toHaveBeenCalled();
      expect(prismaMock.reservation.create).not.toHaveBeenCalled();
    });

    it('UPCOMING : l abonné a son propre jeu de limites (3 pleines)', async () => {
      mockClub(QUOTAS);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isSubscriber: true } as any);
      prismaMock.reservation.findMany.mockResolvedValue([futureSlot(3), futureSlot(4)] as any); // 2 < 3

      await service.holdSlot({ resourceId: 'court-1', userId: 'user-1', ...futureSlot() });
      expect(prismaMock.reservation.create).toHaveBeenCalled();
    });

    it('limite 0 → bloqué sans même compter', async () => {
      mockClub({ ...QUOTAS, nonSubscriber: { peak: 0, offPeak: null } });

      await expect(service.holdSlot({ resourceId: 'court-1', userId: 'user-1', ...futureSlot() }))
        .rejects.toThrow('QUOTA_PEAK_REACHED');
      expect(prismaMock.reservation.findMany).not.toHaveBeenCalled();
    });

    it('limite null = illimité : pas de comptage pour la classe creuse', async () => {
      // Tout le jour du créneau en creuses → classe OFF_PEAK, limite offPeak null.
      const wd = DateTime.now().setZone(tz).plus({ days: 2 }).weekday;
      mockClub(QUOTAS, { [wd]: [{ start: 0, end: 24 }] });

      await service.holdSlot({ resourceId: 'court-1', userId: 'user-1', ...futureSlot() });
      expect(prismaMock.reservation.findMany).not.toHaveBeenCalled();
      expect(prismaMock.reservation.create).toHaveBeenCalled();
    });

    it('seules les résas de la même classe comptent (une creuse ne consomme pas le quota plein)', async () => {
      // Créneau demandé J+2 (tout plein) ; résa existante J+3 entièrement creuse.
      const wd3 = DateTime.now().setZone(tz).plus({ days: 3 }).weekday;
      mockClub({ ...QUOTAS, nonSubscriber: { peak: 1, offPeak: null } }, { [wd3]: [{ start: 0, end: 24 }] });
      prismaMock.reservation.findMany.mockResolvedValue([futureSlot(3)] as any); // creuse → ne compte pas

      await service.holdSlot({ resourceId: 'court-1', userId: 'user-1', ...futureSlot(2) });
      expect(prismaMock.reservation.create).toHaveBeenCalled();
    });

    it('WEEKLY : fenêtre = semaine calendaire lun-dim du créneau, fuseau club', async () => {
      mockClub({ ...QUOTAS, model: 'WEEKLY' });
      prismaMock.reservation.findMany.mockResolvedValue([] as any);
      const slot = futureSlot(2);

      await service.holdSlot({ resourceId: 'court-1', userId: 'user-1', ...slot });

      const arg = (prismaMock.reservation.findMany as jest.Mock).mock.calls[0][0];
      const weekStart = DateTime.fromJSDate(slot.startTime).setZone(tz).startOf('week');
      expect(arg.where.startTime.gte).toEqual(weekStart.toJSDate());
      expect(arg.where.startTime.lt).toEqual(weekStart.plus({ days: 7 }).toJSDate());
      expect(arg.where.type).toBe('COURT');
      expect(arg.where.resource).toEqual({ clubId: 'club-demo' });
    });

    it('pas de quotas configurés → aucun comptage', async () => {
      mockClub(null);
      await service.holdSlot({ resourceId: 'court-1', userId: 'user-1', ...futureSlot() });
      expect(prismaMock.reservation.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getMyQuotaStatus', () => {
    const tz = 'Europe/Paris';
    const futureSlot = (plusDays = 2, hour = 10, minutes = 60) => {
      const start = DateTime.now().setZone(tz).plus({ days: plusDays }).set({ hour, minute: 0, second: 0, millisecond: 0 });
      return { startTime: start.toJSDate(), endTime: start.plus({ minutes }).toJSDate() };
    };
    const mockClub = (bookingQuotas: unknown, offPeakHours: unknown = null) => {
      prismaMock.club.findUnique.mockResolvedValue({
        id: 'club-demo', status: 'ACTIVE', timezone: tz, offPeakHours, bookingQuotas,
      } as any);
    };
    const QUOTAS = { model: 'UPCOMING', subscriber: { peak: 5, offPeak: 3 }, nonSubscriber: { peak: 2, offPeak: 1 } };

    beforeEach(() => {
      prismaMock.clubMembership.findUnique.mockResolvedValue({ isSubscriber: false } as any);
      prismaMock.reservation.findMany.mockResolvedValue([] as any);
    });

    it('UPCOMING : compte les résas à venir par classe, jeu non-abonné', async () => {
      mockClub(QUOTAS);
      prismaMock.reservation.findMany.mockResolvedValue([futureSlot(3), futureSlot(4)] as any); // 2 pleines à venir

      const status = await service.getMyQuotaStatus('demo', 'user-1');

      expect(status).toEqual({ model: 'UPCOMING', peak: { used: 2, limit: 2 }, offPeak: { used: 0, limit: 1 } });
      const arg = (prismaMock.reservation.findMany as jest.Mock).mock.calls[0][0];
      expect(arg.where.startTime).toEqual({ gt: expect.any(Date) });
    });

    it('abonné → prend le jeu de limites abonné', async () => {
      mockClub(QUOTAS);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ isSubscriber: true } as any);

      const status = await service.getMyQuotaStatus('demo', 'user-1');
      expect(status).toEqual({ model: 'UPCOMING', peak: { used: 0, limit: 5 }, offPeak: { used: 0, limit: 3 } });
    });

    it('WEEKLY : fenêtre = semaine calendaire courante (fuseau club)', async () => {
      mockClub({ ...QUOTAS, model: 'WEEKLY' });

      await service.getMyQuotaStatus('demo', 'user-1');

      const arg = (prismaMock.reservation.findMany as jest.Mock).mock.calls[0][0];
      const weekStart = DateTime.now().setZone(tz).startOf('week');
      expect(arg.where.startTime.gte).toEqual(weekStart.toJSDate());
      expect(arg.where.startTime.lt).toEqual(weekStart.plus({ days: 7 }).toJSDate());
    });

    it('pas de membership → traité comme non-abonné (pas d erreur)', async () => {
      mockClub(QUOTAS);
      prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);

      const status = await service.getMyQuotaStatus('demo', 'user-1');
      expect(status).toEqual({ model: 'UPCOMING', peak: { used: 0, limit: 2 }, offPeak: { used: 0, limit: 1 } });
    });

    it('quotas désactivés → null, aucun comptage', async () => {
      mockClub(null);
      const status = await service.getMyQuotaStatus('demo', 'user-1');
      expect(status).toBeNull();
      expect(prismaMock.reservation.findMany).not.toHaveBeenCalled();
    });

    it('classe illimitée masquée ; les deux illimitées → null', async () => {
      // Non-abonné avec peak limité, offPeak illimité → offPeak masqué.
      mockClub({ model: 'UPCOMING', subscriber: { peak: null, offPeak: null }, nonSubscriber: { peak: 2, offPeak: null } });
      expect(await service.getMyQuotaStatus('demo', 'user-1')).toEqual({ model: 'UPCOMING', peak: { used: 0, limit: 2 }, offPeak: null });

      // Abonné : tout illimité → null global, sans comptage.
      jest.clearAllMocks();
      mockClub({ model: 'UPCOMING', subscriber: { peak: null, offPeak: null }, nonSubscriber: { peak: 2, offPeak: null } });
      prismaMock.clubMembership.findUnique.mockResolvedValue({ isSubscriber: true } as any);
      expect(await service.getMyQuotaStatus('demo', 'user-1')).toBeNull();
      expect(prismaMock.reservation.findMany).not.toHaveBeenCalled();
    });

    it('club introuvable / inactif → CLUB_NOT_FOUND', async () => {
      prismaMock.club.findUnique.mockResolvedValue(null as any);
      await expect(service.getMyQuotaStatus('demo', 'user-1')).rejects.toThrow('CLUB_NOT_FOUND');
    });
  });

  describe('listClubReservations', () => {
    beforeEach(() => {
      prismaMock.club.findUniqueOrThrow.mockResolvedValue({
        timezone: 'Europe/Paris', offPeakHours: null, weeklyHours: null,
      } as any);
      // Capacité du jour : lue seulement quand `date` est fourni, mais mockée pour tous
      // les tests du describe — un findMany non mocké rendrait `undefined`.
      prismaMock.resource.findMany.mockResolvedValue([] as any);
    });

    it('filtre par club/ressource/statut et calcule le résumé (total dû / encaissé / reste)', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        { id: 'r1', status: 'CONFIRMED', totalPrice: 25,   payments: [{ amount: 25 }] },
        { id: 'r2', status: 'PENDING',   totalPrice: 37.5, payments: [] },
        { id: 'r3', status: 'CANCELLED', totalPrice: 20,   payments: [{ amount: 20 }] },
      ] as any);

      const result = await service.listClubReservations({
        clubId: 'club-demo', resourceId: 'court-1', status: 'CONFIRMED',
      });

      expect(prismaMock.reservation.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          resource: { clubId: 'club-demo' }, resourceId: 'court-1', status: 'CONFIRMED',
        }),
      }));
      // Total dû exclut les annulées : 25 + 37.5 = 62.50
      expect(result.summary.total).toBe('62.50');
      // Encaissé = somme des paiements des non-annulées : 25 (r1)
      expect(result.summary.paid).toBe('25.00');
      expect(result.summary.outstanding).toBe('37.50');
      // paidAmount par réservation
      expect(result.reservations[0].paidAmount).toBe('25.00');
    });

    it('inclut le coach du cours (lesson.coach) — affiché dans la modale planning', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'r1', status: 'CONFIRMED', totalPrice: 30, payments: [],
          lesson: { id: 'lesson-1', capacity: 4, lessonKind: 'COLLECTIVE', coach: { name: 'Lucas Moreau', photoUrl: null } },
        },
      ] as any);

      const result = await service.listClubReservations({ clubId: 'club-demo' });

      expect((result.reservations[0].lesson as any).coach).toEqual({ name: 'Lucas Moreau', photoUrl: null });
      const arg = (prismaMock.reservation.findMany as jest.Mock).mock.calls[0][0];
      expect(arg.include.lesson.select.coach.select).toEqual({ name: true, photoUrl: true });
    });

    it('applique le filtre de jour quand date est fournie', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([] as any);

      await service.listClubReservations({ clubId: 'club-demo', date: '2026-06-01' });

      const arg = (prismaMock.reservation.findMany as jest.Mock).mock.calls[0][0];
      expect(arg.where.startTime).toBeDefined();
      expect(arg.where.endTime).toBeDefined();
    });

    // ⚠️ En UTC, un club à Paris perdait ses réservations de 22h à minuit et héritait de
    // celles de la veille : des totaux faux tous les soirs, et un taux d'occupation
    // absurde une fois divisé par une capacité comptée en heures locales.
    it('borne la journée au fuseau du CLUB, pas en UTC', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([] as any);

      await service.listClubReservations({ clubId: 'club-demo', date: '2026-08-12' });

      const arg = (prismaMock.reservation.findMany as jest.Mock).mock.calls[0][0];
      // 12 août 2026 à Paris = UTC+2 : la journée locale court de 22h UTC la veille à 22h UTC.
      expect(arg.where.endTime.gt).toEqual(new Date('2026-08-11T22:00:00.000Z'));
      expect(arg.where.startTime.lt).toEqual(new Date('2026-08-12T22:00:00.000Z'));
    });

    // ⚠️ `plus({ days: 1 })`, jamais `plus({ hours: 24 })` : le 25 octobre 2026 (retour à
    // l'heure d'hiver) fait 25 heures à Paris. Une addition en heures raterait la dernière.
    it('un jour de changement d heure ne fait pas 24 heures', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([] as any);

      await service.listClubReservations({ clubId: 'club-demo', date: '2026-10-25' });

      const arg = (prismaMock.reservation.findMany as jest.Mock).mock.calls[0][0];
      expect(arg.where.endTime.gt).toEqual(new Date('2026-10-24T22:00:00.000Z'));
      expect(arg.where.startTime.lt).toEqual(new Date('2026-10-25T23:00:00.000Z'));
    });

    it('expose la part payée / le reste dû par participant', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'r1', status: 'CONFIRMED', type: 'COURT', totalPrice: 24,
          startTime: new Date('2026-06-11T14:00:00Z'), endTime: new Date('2026-06-11T15:00:00Z'),
          resource: { id: 'c1', name: 'T1', price: 24, offPeakPrice: null },
          participants: [
            { id: 'pp1', userId: 'u1', share: '12', user: { firstName: 'A', lastName: 'B' } },
            { id: 'pp2', userId: 'u2', share: '12', user: { firstName: 'C', lastName: 'D' } },
          ],
          payments: [
            { id: 'x1', amount: 12, participantId: 'pp1' },
            { id: 'x2', amount: 5, participantId: 'pp2' },
          ],
        },
      ] as any);

      const result = await service.listClubReservations({ clubId: 'club-demo' });

      const parts = result.reservations[0].participants;
      expect(parts).toHaveLength(2);
      expect(parts.find((p: any) => p.id === 'pp1')).toEqual(expect.objectContaining({ paid: '12.00', outstanding: '0.00' }));
      expect(parts.find((p: any) => p.id === 'pp2')).toEqual(expect.objectContaining({ paid: '5.00', outstanding: '7.00' }));
    });

    it('paidAmount net du remboursement (refundedAmount sur le paiement)', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'r1', status: 'CONFIRMED', type: 'COURT', totalPrice: 20,
          startTime: new Date('2026-06-11T14:00:00Z'), endTime: new Date('2026-06-11T15:00:00Z'),
          resource: { id: 'c1', name: 'T1', price: 20, offPeakPrice: null },
          participants: [],
          payments: [{ id: 'x1', amount: 20, refundedAmount: 8, participantId: null }],
        },
      ] as any);

      const result = await service.listClubReservations({ clubId: 'club-demo' });

      expect(result.reservations[0].paidAmount).toBe('12.00');
    });

    it('dueAmount : repli tarif terrain pour une COURT sans prix, outstanding clampé par résa', async () => {
      // Jeudi 11/06/2026, creuses 8h-17h → 16h-17h locale est creuse (créneau à 30 €).
      prismaMock.club.findUniqueOrThrow.mockResolvedValue({
        timezone: 'Europe/Paris', offPeakHours: { 4: [{ start: 8, end: 17 }] },
      } as any);
      const res = { id: 'c1', name: 'T1', price: 52, offPeakPrice: 30 };
      prismaMock.reservation.findMany.mockResolvedValue([
        { id: 'r1', status: 'CONFIRMED', type: 'COURT', totalPrice: 0,
          startTime: new Date('2026-06-11T14:00:00Z'), endTime: new Date('2026-06-11T15:00:00Z'),
          resource: res, payments: [] },
        // surpayée (due 25, payé 30) : ne doit pas masquer le dû de r1
        { id: 'r2', status: 'CONFIRMED', type: 'COURT', totalPrice: 25,
          startTime: new Date('2026-06-11T16:00:00Z'), endTime: new Date('2026-06-11T17:00:00Z'),
          resource: res, payments: [{ amount: 30 }] },
        { id: 'r3', status: 'CONFIRMED', type: 'EVENT', totalPrice: 0,
          startTime: new Date('2026-06-11T16:00:00Z'), endTime: new Date('2026-06-11T18:00:00Z'),
          resource: res, payments: [] },
      ] as any);

      const result = await service.listClubReservations({ clubId: 'club-demo' });

      expect(result.reservations[0].dueAmount).toBe('30.00'); // tarif creux 1h
      expect(result.reservations[2].dueAmount).toBe('0.00');  // EVENT libre
      expect(result.summary.total).toBe('55.00');             // 30 + 25 + 0
      expect(result.summary.paid).toBe('30.00');
      expect(result.summary.outstanding).toBe('30.00');       // max(0,30-0) + max(0,25-30) + 0
    });

    describe('capacité du jour (taux d occupation du tableau de bord)', () => {
      // Mercredi 12 août 2026 → weekday Luxon 3.
      const MERCREDI = '2026-08-12';

      it('somme les minutes ouvrables des terrains ACTIFS', async () => {
        prismaMock.club.findUniqueOrThrow.mockResolvedValue({
          timezone: 'Europe/Paris', offPeakHours: null,
          weeklyHours: { 3: { open: '08:00', close: '22:00' } },
        } as any);
        prismaMock.resource.findMany.mockResolvedValue([
          { weeklyHours: null, openHour: 8, closeHour: 22 },
          { weeklyHours: null, openHour: 8, closeHour: 22 },
        ] as any);
        prismaMock.reservation.findMany.mockResolvedValue([] as any);

        const result = await service.listClubReservations({ clubId: 'club-demo', date: MERCREDI });

        expect(result.summary.capacityMinutes).toBe(2 * 14 * 60);
        // ⚠️ Terrains ACTIFS seulement : un court fermé pour travaux n'est pas de la
        // capacité invendue, il n'est pas en vente.
        const arg = (prismaMock.resource.findMany as jest.Mock).mock.calls[0][0];
        expect(arg.where).toEqual(expect.objectContaining({ clubId: 'club-demo', isActive: true }));
      });

      it('les horaires propres d un terrain priment sur ceux du club', async () => {
        prismaMock.club.findUniqueOrThrow.mockResolvedValue({
          timezone: 'Europe/Paris', offPeakHours: null,
          weeklyHours: { 3: { open: '08:00', close: '22:00' } },
        } as any);
        prismaMock.resource.findMany.mockResolvedValue([
          { weeklyHours: { 3: { open: '10:00', close: '12:00' } }, openHour: 8, closeHour: 22 },
        ] as any);
        prismaMock.reservation.findMany.mockResolvedValue([] as any);

        const result = await service.listClubReservations({ clubId: 'club-demo', date: MERCREDI });

        expect(result.summary.capacityMinutes).toBe(120);
      });

      // ⚠️ Le filet de `resolveWeeklyHours` : sur une base migrée mais pas encore remplie par
      // `backfillWeeklyHours` — la production d'aujourd'hui — une capacité à 0 rendrait le
      // taux d'occupation infini ou muet, sans que rien ne l'explique.
      it('base sans weeklyHours nulle part → repli sur openHour/closeHour, jamais 0', async () => {
        prismaMock.club.findUniqueOrThrow.mockResolvedValue({
          timezone: 'Europe/Paris', offPeakHours: null, weeklyHours: null,
        } as any);
        prismaMock.resource.findMany.mockResolvedValue([
          { weeklyHours: null, openHour: 9, closeHour: 21 },
        ] as any);
        prismaMock.reservation.findMany.mockResolvedValue([] as any);

        const result = await service.listClubReservations({ clubId: 'club-demo', date: MERCREDI });

        expect(result.summary.capacityMinutes).toBe(12 * 60);
      });

      it('jour fermé → capacité nulle (l absence est la seule représentation du fermé)', async () => {
        prismaMock.club.findUniqueOrThrow.mockResolvedValue({
          timezone: 'Europe/Paris', offPeakHours: null,
          weeklyHours: { 1: { open: '08:00', close: '22:00' } }, // lundi seulement
        } as any);
        prismaMock.resource.findMany.mockResolvedValue([
          { weeklyHours: null, openHour: 8, closeHour: 22 },
        ] as any);
        prismaMock.reservation.findMany.mockResolvedValue([] as any);

        const result = await service.listClubReservations({ clubId: 'club-demo', date: MERCREDI });

        expect(result.summary.capacityMinutes).toBe(0);
      });

      it('soldMinutes compte les non-annulées, jamais les annulées', async () => {
        prismaMock.club.findUniqueOrThrow.mockResolvedValue({
          timezone: 'Europe/Paris', offPeakHours: null,
          weeklyHours: { 3: { open: '08:00', close: '22:00' } },
        } as any);
        prismaMock.resource.findMany.mockResolvedValue([
          { weeklyHours: null, openHour: 8, closeHour: 22 },
        ] as any);
        prismaMock.reservation.findMany.mockResolvedValue([
          { id: 'r1', status: 'CONFIRMED', type: 'COURT', totalPrice: 25, payments: [], participants: [],
            resource: { id: 'c1', name: 'T1', price: 25, offPeakPrice: null },
            startTime: new Date('2026-08-12T08:00:00Z'), endTime: new Date('2026-08-12T09:30:00Z') },
          { id: 'r2', status: 'CANCELLED', type: 'COURT', totalPrice: 25, payments: [], participants: [],
            resource: { id: 'c1', name: 'T1', price: 25, offPeakPrice: null },
            startTime: new Date('2026-08-12T10:00:00Z'), endTime: new Date('2026-08-12T11:30:00Z') },
        ] as any);

        const result = await service.listClubReservations({ clubId: 'club-demo', date: MERCREDI });

        expect(result.summary.soldMinutes).toBe(90);
      });

      it('sans date : ni capacité ni minutes vendues, et aucun findMany de terrains', async () => {
        prismaMock.reservation.findMany.mockResolvedValue([] as any);

        const result = await service.listClubReservations({ clubId: 'club-demo' });

        expect(result.summary.capacityMinutes).toBe(0);
        expect(prismaMock.resource.findMany).not.toHaveBeenCalled();
      });
    });
  });

  describe('confirmReservation avec paymentSource', () => {
    const pendingResa = () => ({
      id: 'res-1', userId: 'user-1', status: 'PENDING', createdAt: new Date(),
      resourceId: 'court-1', startTime: new Date(), endTime: new Date(),
      totalPrice: 25, resource: { clubId: 'club-demo' },
    });

    const mockHappyTx = () => {
      prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
      (prismaMock.$queryRaw as jest.Mock)
        .mockResolvedValueOnce([{ id: 'res-1', status: 'PENDING', resource_id: 'court-1', start_time: new Date(), end_time: new Date() }])
        .mockResolvedValueOnce([{ count: 0n }]);
    };

    it('consomme le package et crée le paiement quand paymentSource est fourni', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResa() as any);
      mockHappyTx();
      prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-1', clubId: 'club-demo', userId: 'user-1', kind: 'ENTRIES' } as any);
      prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as any);
      prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'res-1', resourceId: 'court-1', status: 'CONFIRMED',
        startTime: new Date(), endTime: new Date(),
      } as any);

      await service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-1' } });

      expect(prismaMock.memberPackage.updateMany).toHaveBeenCalled();
      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ method: 'PACK_CREDIT', sourcePackageId: 'pkg-1', reservationId: 'res-1' }),
      }));
    });

    it('invalide le cache de disponibilités du club après confirmation', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResa() as any);
      mockHappyTx();
      prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-1', clubId: 'club-demo', userId: 'user-1', kind: 'ENTRIES' } as any);
      prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as any);
      prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'res-1', resourceId: 'court-1', status: 'CONFIRMED',
        startTime: new Date(), endTime: new Date(),
      } as any);

      await service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-1' } });

      expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
    });

    it('émet slot_confirmed sur le canal club après confirmation', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResa() as any);
      mockHappyTx();
      prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-1', clubId: 'club-demo', userId: 'user-1', kind: 'ENTRIES' } as any);
      prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as any);
      prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'res-1', resourceId: 'court-1', status: 'CONFIRMED',
        startTime: new Date(), endTime: new Date(),
      } as any);

      await service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-1' } });

      expect(mockBroadcastClub).toHaveBeenCalledWith('club-demo', expect.objectContaining({ type: 'slot_confirmed' }));
    });

    it('solde insuffisant → INSUFFICIENT_BALANCE et la résa reste PENDING', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResa() as any);
      mockHappyTx();
      prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-1', clubId: 'club-demo', userId: 'user-1', kind: 'ENTRIES' } as any);
      prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 0 } as any);

      await expect(service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-1' } }))
        .rejects.toThrow('INSUFFICIENT_BALANCE');
      expect(prismaMock.reservation.update).not.toHaveBeenCalled();
    });

    it('refuse le package d’un autre joueur ou d’un autre club', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResa() as any);
      mockHappyTx();
      prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-1', clubId: 'autre-club', userId: 'user-1', kind: 'ENTRIES' } as any);

      await expect(service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-1' } }))
        .rejects.toThrow('PACKAGE_NOT_FOUND');
    });

    it('attribue le paiement par carnet au participant organisateur', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResa() as any);
      mockHappyTx();
      prismaMock.reservationParticipant.findFirst.mockResolvedValue({ id: 'org-p' } as any);
      prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-1', clubId: 'club-demo', userId: 'user-1', kind: 'ENTRIES' } as any);
      prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as any);
      prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);
      prismaMock.reservation.update.mockResolvedValue({ id: 'res-1', resourceId: 'court-1', status: 'CONFIRMED', startTime: new Date(), endTime: new Date() } as any);

      await service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-1' } });

      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ participantId: 'org-p', sourcePackageId: 'pkg-1' }),
      }));
    });

    it('notifie les partenaires après la confirmation (best-effort)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResa() as any);
      mockHappyTx();
      prismaMock.reservation.update.mockResolvedValue({ id: 'res-1', resourceId: 'court-1', status: 'CONFIRMED', startTime: new Date(), endTime: new Date() } as any);

      await service.confirmReservation('res-1', 'user-1');

      expect(mockNotifyPartners).toHaveBeenCalledWith('res-1');
    });

    it('un échec de notification ne fait pas échouer la confirmation', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResa() as any);
      mockHappyTx();
      prismaMock.reservation.update.mockResolvedValue({ id: 'res-1', resourceId: 'court-1', status: 'CONFIRMED', startTime: new Date(), endTime: new Date() } as any);
      mockNotifyPartners.mockRejectedValue(new Error('SMTP down'));

      const r = await service.confirmReservation('res-1', 'user-1');
      expect(r.status).toBe('CONFIRMED');
    });
  });

  describe('confirmReservation -- verification Stripe', () => {
    // Metadata que le serveur pose LUI-MÊME à la création du PI (stripe.service.ts) : c'est
    // le lien qui rattache un paiement à une réservation précise. Un vrai PI en porte
    // toujours ; les tests doivent donc les simuler, sinon ils valident un cas impossible.
    const PI_META = { reservationId: 'res-1', clubId: 'club-demo' };

    const pendingResaWithStripe = (clubOverrides: Record<string, unknown> = {}) => ({
      id: 'res-1', userId: 'user-1', status: 'PENDING', createdAt: new Date(),
      resourceId: 'court-1', startTime: new Date(), endTime: new Date(),
      totalPrice: 25,
      resource: {
        clubId: 'club-demo',
        club: {
          requireOnlinePayment: false,
          requireCardFingerprint: false,
          stripeAccountId: null,
          ...clubOverrides,
        },
      },
    });

    const mockHappyTx = () => {
      prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
      (prismaMock.$queryRaw as jest.Mock)
        .mockResolvedValueOnce([{ id: 'res-1', status: 'PENDING', resource_id: 'court-1', start_time: new Date(), end_time: new Date() }])
        .mockResolvedValueOnce([{ count: 0n }]);
      prismaMock.reservation.update.mockResolvedValue({ id: 'res-1', resourceId: 'court-1', status: 'CONFIRMED', startTime: new Date(), endTime: new Date() } as any);
    };

    it('leve ONLINE_PAYMENT_REQUIRED si requireOnlinePayment=true sans stripePaymentIntentId', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireOnlinePayment: true, stripeAccountId: 'acct_1' }) as any);

      await expect(service.confirmReservation('res-1', 'user-1', {}))
        .rejects.toThrow('ONLINE_PAYMENT_REQUIRED');
    });

    it('leve PAYMENT_NOT_SUCCEEDED si le PI Stripe n est pas succeeded', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireOnlinePayment: true, stripeAccountId: 'acct_1' }) as any);
      (stripe.paymentIntents.retrieve as jest.Mock).mockResolvedValue({ status: 'requires_payment_method', payment_method: null });

      await expect(service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_xxx', cgvAccepted: true }))
        .rejects.toThrow('PAYMENT_NOT_SUCCEEDED');
    });

    it('confirme avec PI succeeded et cree un Payment ONLINE', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireOnlinePayment: true, stripeAccountId: 'acct_1' }) as any);
      // `amount` est toujours présent sur un vrai PaymentIntent : sans lui le montant encaissé
      // serait inconnu, et aucun Payment ne doit alors être écrit.
      (stripe.paymentIntents.retrieve as jest.Mock).mockResolvedValue({ status: 'succeeded', payment_method: 'pm_xxx', amount: 2500, metadata: PI_META });
      prismaMock.clubStripeCustomer.updateMany.mockResolvedValue({ count: 1 } as any);
      mockHappyTx();
      prismaMock.reservationParticipant.findFirst.mockResolvedValue({ id: 'org-p' } as any);
      prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-online-1' } as any);

      await service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_xxx', cgvAccepted: true });

      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ method: 'ONLINE', stripePaymentIntentId: 'pi_xxx' }),
      }));
    });

    it('le Payment ONLINE enregistre le montant RÉELLEMENT encaissé (la part), pas le total', async () => {
      // totalPrice=25 mais le PI n'a encaissé que la part (1000 cents = 10 €).
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireOnlinePayment: true, stripeAccountId: 'acct_1' }) as any);
      (stripe.paymentIntents.retrieve as jest.Mock).mockResolvedValue({ status: 'succeeded', payment_method: 'pm_xxx', amount_received: 1000, amount: 2500, metadata: PI_META });
      prismaMock.clubStripeCustomer.updateMany.mockResolvedValue({ count: 1 } as any);
      mockHappyTx();
      prismaMock.reservationParticipant.findFirst.mockResolvedValue({ id: 'org-p' } as any);
      prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-online-1' } as any);

      await service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_xxx', cgvAccepted: true });

      const arg = (prismaMock.payment.create as jest.Mock).mock.calls[0][0];
      expect(arg.data.method).toBe('ONLINE');
      expect(Number(arg.data.amount)).toBe(10); // 1000 cents encaissés, PAS le total 25
    });

    it('Payment ONLINE : repli sur amount si amount_received absent', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireOnlinePayment: true, stripeAccountId: 'acct_1' }) as any);
      (stripe.paymentIntents.retrieve as jest.Mock).mockResolvedValue({ status: 'succeeded', payment_method: 'pm_xxx', amount: 2500, metadata: PI_META });
      prismaMock.clubStripeCustomer.updateMany.mockResolvedValue({ count: 1 } as any);
      mockHappyTx();
      prismaMock.reservationParticipant.findFirst.mockResolvedValue({ id: 'org-p' } as any);
      prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-online-1' } as any);

      await service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_xxx', cgvAccepted: true });

      const arg = (prismaMock.payment.create as jest.Mock).mock.calls[0][0];
      expect(Number(arg.data.amount)).toBe(25);
    });

    it('Payment ONLINE : le frais de réservation en ligne Palova reste HORS du montant du club', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireOnlinePayment: true, stripeAccountId: 'acct_1' }) as any);
      (stripe.paymentIntents.retrieve as jest.Mock).mockResolvedValue({
        status: 'succeeded', payment_method: 'pm_xxx', amount_received: 2540, amount: 2540,
        metadata: { ...PI_META, platformFeeCents: '40', clubAmountCents: '2500', places: '4' },
      });
      prismaMock.clubStripeCustomer.updateMany.mockResolvedValue({ count: 1 } as any);
      mockHappyTx();
      prismaMock.reservationParticipant.findFirst.mockResolvedValue({ id: 'org-p' } as any);
      prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-online-1' } as any);

      await service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_xxx', cgvAccepted: true });

      const arg = (prismaMock.payment.create as jest.Mock).mock.calls[0][0];
      expect(Number(arg.data.amount)).toBe(25);
      expect(arg.data.platformFeeCents).toBe(40);
    });

    // Un identifiant de PaymentIntent ne vaut PREUVE de paiement qu'une fois vérifié auprès
    // de Stripe. Sans compte connecté aucune vérification n'est possible : on refusait
    // pourtant seulement la VÉRIFICATION, pas l'ÉCRITURE — une chaîne inventée suffisait
    // donc à faire apparaître la réservation comme soldée en caisse.
    it('refuse un stripePaymentIntentId quand le club n a PAS de compte Stripe connecté', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ stripeAccountId: null }) as any);
      (stripe.paymentIntents.retrieve as jest.Mock).mockClear(); // ce describe ne réinitialise pas les mocks Stripe
      mockHappyTx();

      await expect(service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_inventé', cgvAccepted: true }))
        .rejects.toThrow('STRIPE_NOT_CONFIGURED');

      expect(stripe.paymentIntents.retrieve).not.toHaveBeenCalled();
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    // Le PI doit désigner CETTE réservation : sinon on paie une part sur un créneau creux,
    // on annule cette résa (le webhook n'a alors rien consommé), et on présente le même
    // identifiant pour confirmer un créneau prime-time.
    it('refuse un PI qui désigne une AUTRE réservation', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireOnlinePayment: true, stripeAccountId: 'acct_1' }) as any);
      (stripe.paymentIntents.retrieve as jest.Mock).mockResolvedValue({
        status: 'succeeded', payment_method: 'pm_xxx', amount: 500,
        metadata: { reservationId: 'res-pas-cher', clubId: 'club-demo' },
      });
      mockHappyTx();

      await expect(service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_xxx', cgvAccepted: true }))
        .rejects.toThrow('PAYMENT_INTENT_MISMATCH');

      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('refuse un PI encaissé sur un AUTRE club', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireOnlinePayment: true, stripeAccountId: 'acct_1' }) as any);
      (stripe.paymentIntents.retrieve as jest.Mock).mockResolvedValue({
        status: 'succeeded', payment_method: 'pm_xxx', amount: 2500,
        metadata: { reservationId: 'res-1', clubId: 'club-autre' },
      });
      mockHappyTx();

      await expect(service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_xxx', cgvAccepted: true }))
        .rejects.toThrow('PAYMENT_INTENT_MISMATCH');

      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('leve CARD_FINGERPRINT_REQUIRED si requireCardFingerprint=true sans stripeSetupIntentId', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireCardFingerprint: true, stripeAccountId: 'acct_1' }) as any);

      await expect(service.confirmReservation('res-1', 'user-1', {}))
        .rejects.toThrow('CARD_FINGERPRINT_REQUIRED');
    });

    it('leve CARD_FINGERPRINT_REQUIRED si une carte est sur fichier mais defaultPaymentMethodId=null', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireCardFingerprint: true, stripeAccountId: 'acct_1' }) as any);
      prismaMock.clubStripeCustomer.findUnique.mockResolvedValue({ defaultPaymentMethodId: null } as any);

      await expect(service.confirmReservation('res-1', 'user-1', {}))
        .rejects.toThrow('CARD_FINGERPRINT_REQUIRED');
    });

    it('ne lève PAS CARD_FINGERPRINT_REQUIRED si le club a déjà la carte du joueur (defaultPaymentMethodId)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireCardFingerprint: true, stripeAccountId: 'acct_1' }) as any);
      prismaMock.clubStripeCustomer.findUnique.mockResolvedValue({ defaultPaymentMethodId: 'pm_saved' } as any);
      mockHappyTx();

      await service.confirmReservation('res-1', 'user-1', {});

      const arg = (prismaMock.reservation.update as jest.Mock).mock.calls[0][0];
      expect(arg.data.status).toBe('CONFIRMED');
    });

    it('leve CARD_FINGERPRINT_REQUIRED sur un prepaye qui ne regle que la part', async () => {
      // ⚠️ Ce test disait l'inverse jusqu'au 2026-08-12 : « prépayé (carnet/porte-monnaie) ⇒
      // pas de risque de no-show, empreinte jamais requise ». Faux dès que le prépayé ne règle
      // qu'une part (le défaut, scope 'share' implicite ici) — il reste 18,75 € dus sur 25 €.
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireCardFingerprint: true, stripeAccountId: 'acct_1' }) as any);
      prismaMock.clubStripeCustomer.findUnique.mockResolvedValue({ defaultPaymentMethodId: null } as any);
      prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-1', clubId: 'club-demo', userId: 'user-1', kind: 'ENTRIES' } as any);

      await expect(
        service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-1' } }),
      ).rejects.toThrow('CARD_FINGERPRINT_REQUIRED');
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    describe('le prépayé règle une PART (2026-08-12)', () => {
      // totalPrice: 25 (fixture pendingResaWithStripe), aucun format/sportKey ⇒ capacité 4
      // par défaut (capacityFor) ⇒ part = round(2500 / 4) = 625 centimes = 6,25 €.
      const setupWallet = () => {
        prismaMock.reservationParticipant.findFirst.mockResolvedValue({ id: 'org-p' } as any);
        prismaMock.memberPackage.findUnique.mockResolvedValue({
          id: 'pkg-2', clubId: 'club-demo', userId: 'user-1', kind: 'WALLET',
        } as any);
        prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as any);
        prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
        prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);
      };

      it('porte-monnaie par défaut : consomme la PART, pas le total', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireCardFingerprint: false, stripeAccountId: null }) as any);
        mockHappyTx();
        setupWallet();

        await service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-2' } });

        expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({ method: 'WALLET', amount: new Prisma.Decimal(6.25) }),
        }));
      });

      it("porte-monnaie scope: 'full' : consomme le TOTAL", async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireCardFingerprint: false, stripeAccountId: null }) as any);
        mockHappyTx();
        setupWallet();

        await service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-2', scope: 'full' } });

        expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({ amount: new Prisma.Decimal(25) }),
        }));
      });

      it('carnet : 1 entrée consommée, et le Payment vaut la PART (pas le total)', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireCardFingerprint: false, stripeAccountId: null }) as any);
        mockHappyTx();
        prismaMock.reservationParticipant.findFirst.mockResolvedValue({ id: 'org-p' } as any);
        prismaMock.memberPackage.findUnique.mockResolvedValue({
          id: 'pkg-1', clubId: 'club-demo', userId: 'user-1', kind: 'ENTRIES',
        } as any);
        prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as any);
        prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
        prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);

        await service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-1' } });

        expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({ method: 'PACK_CREDIT', amount: new Prisma.Decimal(6.25) }),
        }));
      });

      it("carnet + scope: 'full' : refuse, une entrée ne se fractionne pas", async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireCardFingerprint: false, stripeAccountId: null }) as any);
        mockHappyTx();
        prismaMock.memberPackage.findUnique.mockResolvedValue({
          id: 'pkg-1', clubId: 'club-demo', userId: 'user-1', kind: 'ENTRIES',
        } as any);

        await expect(
          service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-1', scope: 'full' } }),
        ).rejects.toThrow('VALIDATION_ERROR');
        expect(prismaMock.payment.create).not.toHaveBeenCalled();
      });
    });

    describe('empreinte des que du du reste (2026-08-12)', () => {
      const sansCarte = () => prismaMock.clubStripeCustomer.findUnique.mockResolvedValue({ defaultPaymentMethodId: null } as any);

      // ⚠️ Décision d'Emil (2026-08-12) : le réglage club `requireCardFingerprint` reste le
      // PORTAIL. La règle du reste dû ne s'applique qu'aux clubs qui ont explicitement coché
      // « exiger une empreinte » — elle corrige le TROU (le prépayé partiel contournait le
      // réglage), elle n'étend pas sa portée à tous les clubs Stripe actifs.
      it('exige l empreinte quand un prepaye ne regle que la part, sur un club qui l exige', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireCardFingerprint: true, stripeAccountId: 'acct_1' }) as any);
        prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-2', clubId: 'club-demo', userId: 'user-1', kind: 'WALLET' } as any);
        sansCarte();

        await expect(
          service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-2' } }),
        ).rejects.toThrow('CARD_FINGERPRINT_REQUIRED');
        expect(prismaMock.payment.create).not.toHaveBeenCalled();
      });

      it("n'exige rien si le club n'a jamais active l'empreinte — le reglage reste le portail", async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireCardFingerprint: false, stripeAccountId: 'acct_1' }) as any);
        mockHappyTx();
        prismaMock.reservationParticipant.findFirst.mockResolvedValue({ id: 'org-p' } as any);
        prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-2', clubId: 'club-demo', userId: 'user-1', kind: 'WALLET' } as any);
        prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as any);
        prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
        prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);
        sansCarte();

        // Même une part (pas 'full') : le club n'a rien activé, aucune empreinte à exiger.
        await expect(
          service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-2' } }),
        ).resolves.toBeDefined();
      });

      it("n'exige RIEN quand le porte-monnaie regle tout le terrain, meme si le club l'exige", async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireCardFingerprint: true, stripeAccountId: 'acct_1' }) as any);
        mockHappyTx();
        prismaMock.reservationParticipant.findFirst.mockResolvedValue({ id: 'org-p' } as any);
        prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-2', clubId: 'club-demo', userId: 'user-1', kind: 'WALLET' } as any);
        prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as any);
        prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
        prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);
        sansCarte();

        await expect(
          service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-2', scope: 'full' } }),
        ).resolves.toBeDefined();
      });

      it("n'exige rien sur un club sans Stripe — on ne demande pas ce qui n'existe pas", async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireCardFingerprint: true, stripeAccountId: null }) as any);
        mockHappyTx();
        sansCarte();

        await expect(service.confirmReservation('res-1', 'user-1')).resolves.toBeDefined();
      });
    });

    it('confirme avec PI + cgvAccepted=true et enregistre cgvAcceptedAt + cgvRevisionId', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireOnlinePayment: true, stripeAccountId: 'acct_1' }) as any);
      (stripe.paymentIntents.retrieve as jest.Mock).mockResolvedValue({ status: 'succeeded', payment_method: 'pm_xxx', amount: 2500, metadata: PI_META });
      prismaMock.clubStripeCustomer.updateMany.mockResolvedValue({ count: 1 } as any);
      mockHappyTx();
      prismaMock.reservationParticipant.findFirst.mockResolvedValue({ id: 'org-p' } as any);
      prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-online-1' } as any);
      // resolveLegalRevision (aucune page CGV publiée → repli modèle Palova → 'rev-1') est mocké
      // par défaut dans le beforeEach du describe racine.

      await service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_xxx', cgvAccepted: true });

      expect(prismaMock.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ status: 'CONFIRMED', cgvAcceptedAt: expect.any(Date), cgvRevisionId: 'rev-1' }),
      }));
    });

    it('webhook confirms with CGV already recorded before payment and preserves its revision', async () => {
      const acceptedAt = new Date('2026-09-01T12:00:00Z');
      prismaMock.reservation.findUnique.mockResolvedValue({ ...pendingResaWithStripe({ requireOnlinePayment: true, stripeAccountId: 'acct_1' }), cgvAcceptedAt: acceptedAt, cgvRevisionId: 'rev-before-payment' } as any);
      (stripe.paymentIntents.retrieve as jest.Mock).mockResolvedValue({ status: 'succeeded', payment_method: 'pm_xxx', amount: 2500, metadata: PI_META });
      mockHappyTx(); prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
      await service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_xxx' });
      expect(prismaMock.reservation.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'CONFIRMED', cgvAcceptedAt: acceptedAt, cgvRevisionId: 'rev-before-payment' }) }));
    });

    it('client confirmation after webhook returns the same paid reservation without another payment', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...pendingResaWithStripe(), status: 'CONFIRMED' } as any);
      prismaMock.payment.findFirst.mockResolvedValue({ id: 'already-paid' } as any);
      const result = await service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_xxx' });
      expect(result.status).toBe('CONFIRMED'); expect(prismaMock.payment.create).not.toHaveBeenCalled();
      expect(prismaMock.payment.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ reservationId: 'res-1', stripePaymentIntentId: 'pi_xxx', status: 'CAPTURED' }) }));
    });

    it('concurrent webhook confirmation reuses the captured payment after locking', async () => {
      const pending = { ...pendingResaWithStripe({ requireOnlinePayment: true, stripeAccountId: 'acct_1' }), cgvAcceptedAt: new Date(), cgvRevisionId: 'rev-before-payment' };
      prismaMock.reservation.findUnique.mockResolvedValue(pending as any);
      (stripe.paymentIntents.retrieve as jest.Mock).mockResolvedValue({ status: 'succeeded', amount: 2500, metadata: PI_META });
      prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
      (prismaMock.$queryRaw as jest.Mock).mockResolvedValueOnce([{ id: 'res-1', status: 'CONFIRMED' }]);
      prismaMock.payment.findFirst.mockResolvedValue({ id: 'paid-by-webhook' } as any);
      prismaMock.reservation.findUniqueOrThrow.mockResolvedValue({ ...pending, status: 'CONFIRMED' } as any);
      const result = await service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_xxx' });
      expect(result.status).toBe('CONFIRMED');
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
      expect(prismaMock.reservation.update).not.toHaveBeenCalled();
      expect(mockNotifyPartners).not.toHaveBeenCalled();
    });

    it('confirmed reservation rejects an unrelated payment intent', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...pendingResaWithStripe(), status: 'CONFIRMED' } as any);
      prismaMock.payment.findFirst.mockResolvedValue(null);
      await expect(service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_other' })).rejects.toThrow('RESERVATION_NOT_PENDING');
    });

    it('leve CGV_NOT_ACCEPTED avec un PI mais cgvAccepted absent (ne confirme pas)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireOnlinePayment: true, stripeAccountId: 'acct_1' }) as any);

      await expect(service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_xxx' }))
        .rejects.toThrow('CGV_NOT_ACCEPTED');
      expect(prismaMock.reservation.update).not.toHaveBeenCalled();
    });

    it('leve CGV_NOT_ACCEPTED avec un PI mais cgvAccepted=false', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireOnlinePayment: true, stripeAccountId: 'acct_1' }) as any);

      await expect(service.confirmReservation('res-1', 'user-1', { stripePaymentIntentId: 'pi_xxx', cgvAccepted: false }))
        .rejects.toThrow('CGV_NOT_ACCEPTED');
    });

    it('leve CGV_NOT_ACCEPTED avec un SetupIntent sans cgvAccepted (l empreinte exige aussi les CGV)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe({ requireCardFingerprint: true, stripeAccountId: 'acct_1' }) as any);

      await expect(service.confirmReservation('res-1', 'user-1', { stripeSetupIntentId: 'seti_xxx' }))
        .rejects.toThrow('CGV_NOT_ACCEPTED');
    });

    it('« régler au club » (aucun intent, aucun cgvAccepted) confirme sans cgvAcceptedAt', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pendingResaWithStripe() as any);
      mockHappyTx();

      await service.confirmReservation('res-1', 'user-1', {});

      const arg = (prismaMock.reservation.update as jest.Mock).mock.calls[0][0];
      expect(arg.data.status).toBe('CONFIRMED');
      expect(arg.data.cgvAcceptedAt).toBeUndefined();
    });
  });

  describe('addPayment étendu (caisse)', () => {
    const resa = { id: 'res-1', userId: 'user-1', resource: { clubId: 'club-1' } };
    // Résa avec prix et contexte tarifaire complet (jeudi 11/06/2026, 16h-17h à Paris).
    const pricedResa = (over: Record<string, unknown> = {}) => ({
      id: 'res-1', userId: 'user-1', type: 'COURT', totalPrice: '52',
      startTime: new Date('2026-06-11T14:00:00Z'), endTime: new Date('2026-06-11T15:00:00Z'),
      resource: {
        clubId: 'club-1', price: '52', offPeakPrice: null,
        club: { offPeakHours: null, timezone: 'Europe/Paris' },
      },
      ...over,
    });
    const paidSoFar = (amount: number) =>
      prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount } } as any);

    beforeEach(() => {
      prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
      paidSoFar(0);
      prismaMock.refund.aggregate.mockResolvedValue({ _sum: { amount: new Prisma.Decimal(0) } } as any);
      prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
    });

    it('VOUCHER : référence optionnelle, pose voucherStatus PENDING_REIMBURSEMENT', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-0' } as any);

      await service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 25, method: 'VOUCHER' });
      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ method: 'VOUCHER', voucherRef: null, voucherStatus: 'PENDING_REIMBURSEMENT' }),
      }));

      prismaMock.payment.create.mockClear();
      await service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 25, method: 'VOUCHER', voucherRef: 'ANCV-42', voucherIssuer: 'ANCV' });
      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ method: 'VOUCHER', voucherRef: 'ANCV-42', voucherStatus: 'PENDING_REIMBURSEMENT', clubId: 'club-1' }),
      }));
    });

    it('MEMBER : enregistre un encaissement couvert par l’abonnement', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pricedResa() as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-m' } as any);

      await service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 52, method: 'MEMBER' });
      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ method: 'MEMBER' }),
      }));
    });

    it('refuse un encaissement qui dépasse le prix de la résa', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pricedResa() as any);
      paidSoFar(39);

      await expect(service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 26, method: 'CASH' }))
        .rejects.toThrow('PAYMENT_EXCEEDS_DUE');
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('accepte un encaissement qui complète exactement le prix', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pricedResa() as any);
      paidSoFar(39);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-3' } as any);

      await service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 13, method: 'CASH' });
      expect(prismaMock.payment.create).toHaveBeenCalled();
    });

    it('résa COURT sans prix : plafond = tarif du terrain, heures creuses comprises', async () => {
      // Jeudi (weekday 4), 16h locale : heures creuses 8h–17h → créneau creux à 30 €.
      prismaMock.reservation.findUnique.mockResolvedValue(pricedResa({
        totalPrice: '0',
        resource: {
          clubId: 'club-1', price: '52', offPeakPrice: '30',
          club: { offPeakHours: { 4: [{ start: 8, end: 17 }] }, timezone: 'Europe/Paris' },
        },
      }) as any);

      await expect(service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 40, method: 'CASH' }))
        .rejects.toThrow('PAYMENT_EXCEEDS_DUE');

      prismaMock.payment.create.mockResolvedValue({ id: 'pay-4' } as any);
      await service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 30, method: 'CASH' });
      expect(prismaMock.payment.create).toHaveBeenCalled();
    });

    it('EVENT sans prix : pas de plafond', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pricedResa({ type: 'EVENT', totalPrice: '0' }) as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-5' } as any);

      await service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 999, method: 'CASH' });
      expect(prismaMock.payment.create).toHaveBeenCalled();
    });

    it('PACK_CREDIT : consomme 1 entrée et crée le paiement dans une transaction', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa as any);
      prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-1', clubId: 'club-1', userId: 'user-1', kind: 'ENTRIES' } as any);
      prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-2' } as any);

      await service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 25, method: 'PACK_CREDIT', sourcePackageId: 'pkg-1' });

      expect(prismaMock.memberPackage.updateMany).toHaveBeenCalled();
      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ method: 'PACK_CREDIT', sourcePackageId: 'pkg-1' }),
      }));
    });

    it('WALLET : solde insuffisant → INSUFFICIENT_BALANCE, aucun paiement créé', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa as any);
      prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-2', clubId: 'club-1', userId: 'user-1', kind: 'WALLET' } as any);
      prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 0 } as any);

      await expect(service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 25, method: 'WALLET', sourcePackageId: 'pkg-2' }))
        .rejects.toThrow('INSUFFICIENT_BALANCE');
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('refuse un package d’un autre membre que celui de la résa', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa as any);
      prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-1', clubId: 'club-1', userId: 'autre-user', kind: 'ENTRIES' } as any);
      await expect(service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 25, method: 'PACK_CREDIT', sourcePackageId: 'pkg-1' }))
        .rejects.toThrow('PACKAGE_NOT_FOUND');
    });

    it('refuse PACK_CREDIT sur un porte-monnaie (kind mismatch)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa as any);
      prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-2', clubId: 'club-1', userId: 'user-1', kind: 'WALLET' } as any);
      await expect(service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 25, method: 'PACK_CREDIT', sourcePackageId: 'pkg-2' }))
        .rejects.toThrow('VALIDATION_ERROR');
    });

    it('persiste createdByUserId quand fourni', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'r1', totalPrice: new Prisma.Decimal(20), type: 'COURT',
        startTime: new Date(), endTime: new Date(),
        resource: { clubId: 'club-1', price: new Prisma.Decimal(20), offPeakPrice: null, club: { offPeakHours: null, timezone: 'Europe/Paris' } },
      } as any);
      prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: new Prisma.Decimal(0) } } as any);
      prismaMock.refund.aggregate.mockResolvedValue({ _sum: { amount: new Prisma.Decimal(0) } } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);

      await service.addPayment({ reservationId: 'r1', clubId: 'club-1', amount: 10, method: 'CASH', createdByUserId: 'staff-9' });
      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ createdByUserId: 'staff-9' }),
      }));
    });

    it('pose receiptNo sur le paiement (non-prépayé)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(pricedResa() as any);
      prismaMock.clubCounter.upsert.mockResolvedValue({ value: 3 } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-rno' } as any);

      await service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 10, method: 'CASH' });

      expect(prismaMock.clubCounter.upsert).toHaveBeenCalledWith(expect.objectContaining({
        where: { clubId_kind: { clubId: 'club-1', kind: 'RECEIPT' } },
      }));
      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ receiptNo: 3 }),
      }));
    });

    it('plafond NET : un remboursement rouvre du dû encaissable', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'r1', totalPrice: new Prisma.Decimal(20), type: 'COURT',
        startTime: new Date(), endTime: new Date(),
        resource: { clubId: 'club-1', price: new Prisma.Decimal(20), offPeakPrice: null, club: { offPeakHours: null, timezone: 'Europe/Paris' } },
      } as any);
      prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: new Prisma.Decimal(20) } } as any);
      prismaMock.refund.aggregate.mockResolvedValue({ _sum: { amount: new Prisma.Decimal(8) } } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-2' } as any);

      await expect(service.addPayment({ reservationId: 'r1', clubId: 'club-1', amount: 8, method: 'CASH' })).resolves.toBeDefined();
      await expect(service.addPayment({ reservationId: 'r1', clubId: 'club-1', amount: 9, method: 'CASH' })).rejects.toThrow('PAYMENT_EXCEEDS_DUE');
    });
  });

  describe('addPayment par participant (Phase 3)', () => {
    const resa = { id: 'res-1', userId: 'user-1', resource: { clubId: 'club-1' } };
    const participant = (over: Record<string, unknown> = {}) =>
      prismaMock.reservationParticipant.findUnique.mockResolvedValue({ id: 'pp1', reservationId: 'res-1', userId: 'user-2', share: '12', ...over } as any);
    const paidByParticipant = (amount: number) =>
      prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount } } as any);

    beforeEach(() => {
      prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
      prismaMock.reservation.findUnique.mockResolvedValue(resa as any);
      paidByParticipant(0);
      prismaMock.refund.aggregate.mockResolvedValue({ _sum: { amount: new Prisma.Decimal(0) } } as any);
      prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
    });

    it('attribue le paiement au participant et plafonne à SA part', async () => {
      participant();
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-pp' } as any);

      await service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 12, method: 'CASH', participantId: 'pp1' });

      expect(prismaMock.payment.aggregate).toHaveBeenCalledWith(expect.objectContaining({ where: { participantId: 'pp1' } }));
      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ participantId: 'pp1', method: 'CASH' }),
      }));
    });

    it('refuse un encaissement qui dépasse la part du participant', async () => {
      participant({ share: '12' });
      paidByParticipant(10);
      await expect(service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 5, method: 'CASH', participantId: 'pp1' }))
        .rejects.toThrow('PAYMENT_EXCEEDS_DUE');
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('refuse aussi quand le TERRAIN est soldé, avec un code DISTINCT (2026-08-17)', async () => {
      // ⚠️ L'organisateur a réglé les 25 € du terrain ; la part de l'arrivant vaut toujours
      // 6,25 € (`share` n'est jamais réécrite). Le club n'est créancier que du terrain : sur le
      // seul plafond de la part, la caisse encaissait 31,25 € pour un terrain à 25 €.
      // Le code est distinct pour que le comptoir n'annonce pas « dépasse la part du joueur ».
      prismaMock.reservation.findUnique.mockResolvedValue({ ...resa, totalPrice: '25.00', type: 'COURT' } as any);
      participant({ share: '6.25' });
      prismaMock.payment.aggregate.mockImplementation(((args: any) =>
        Promise.resolve(args?.where?.participantId ? { _sum: { amount: 0 } } : { _sum: { amount: 25 } })) as any);

      await expect(service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 6.25, method: 'CASH', participantId: 'pp1' }))
        .rejects.toThrow('PAYMENT_EXCEEDS_RESERVATION_DUE');
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('laisse passer une part quand le terrain n est PAS soldé', async () => {
      // Garde de non-vacuité du test ci-dessus : même montage, terrain payé à 10 € seulement.
      prismaMock.reservation.findUnique.mockResolvedValue({ ...resa, totalPrice: '25.00', type: 'COURT' } as any);
      participant({ share: '6.25' });
      prismaMock.payment.aggregate.mockImplementation(((args: any) =>
        Promise.resolve(args?.where?.participantId ? { _sum: { amount: 0 } } : { _sum: { amount: 10 } })) as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-pp' } as any);

      await service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 6.25, method: 'CASH', participantId: 'pp1' });

      expect(prismaMock.payment.create).toHaveBeenCalled();
    });

    it('montant TAPÉ au comptoir (overShare) : un joueur peut payer plus que sa part, jamais plus que le terrain', async () => {
      // Décision du 2026-09-28 : « le 2ᵉ joueur veut payer 12 au lieu de 10 ».
      prismaMock.reservation.findUnique.mockResolvedValue({ ...resa, totalPrice: '40.00', type: 'COURT' } as any);
      participant({ share: '10' });
      prismaMock.payment.aggregate.mockImplementation(((args: any) =>
        Promise.resolve(args?.where?.participantId ? { _sum: { amount: 0 } } : { _sum: { amount: 0 } })) as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-12' } as any);

      await service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 12, method: 'CASH', participantId: 'pp1', overShare: true });
      expect(prismaMock.payment.create).toHaveBeenCalled();

      // Le plafond du TERRAIN, lui, tient toujours.
      prismaMock.payment.create.mockClear();
      prismaMock.payment.aggregate.mockImplementation(((args: any) =>
        Promise.resolve(args?.where?.participantId ? { _sum: { amount: 0 } } : { _sum: { amount: 35 } })) as any);
      await expect(service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 12, method: 'CASH', participantId: 'pp1', overShare: true }))
        .rejects.toThrow('PAYMENT_EXCEEDS_RESERVATION_DUE');
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('sans overShare, dépasser la part reste refusé (le défaut ne bouge pas)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...resa, totalPrice: '40.00', type: 'COURT' } as any);
      participant({ share: '10' });
      prismaMock.payment.aggregate.mockImplementation((() => Promise.resolve({ _sum: { amount: 0 } })) as any);
      await expect(service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 12, method: 'CASH', participantId: 'pp1' }))
        .rejects.toThrow('PAYMENT_EXCEEDS_DUE');
    });

    it('lève PARTICIPANT_NOT_FOUND si le participant est d une autre résa', async () => {
      participant({ reservationId: 'autre-res' });
      await expect(service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 12, method: 'CASH', participantId: 'pp1' }))
        .rejects.toThrow('PARTICIPANT_NOT_FOUND');
    });

    it('carnet : le package doit appartenir à l utilisateur du participant', async () => {
      participant({ userId: 'user-2' });
      prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-1', clubId: 'club-1', userId: 'autre', kind: 'ENTRIES' } as any);
      await expect(service.addPayment({ reservationId: 'res-1', clubId: 'club-1', amount: 12, method: 'PACK_CREDIT', sourcePackageId: 'pkg-1', participantId: 'pp1' }))
        .rejects.toThrow('PACKAGE_NOT_FOUND');
    });
  });

  describe('mapReservation — le dû par joueur est plafonné au reste dû du terrain', () => {
    const resaSoldeeParLOrganisateur = () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', totalPrice: new Prisma.Decimal(40), type: 'COURT',
        startTime: new Date('2026-09-01T10:00:00Z'), endTime: new Date('2026-09-01T11:30:00Z'),
        resource: { id: 'court-1', name: 'Court 1', price: new Prisma.Decimal(40), offPeakPrice: null, clubId: 'club-1' },
        user: { id: 'u1', firstName: 'Marc', lastName: 'D', email: 'm@x.fr' },
        // L'organisateur a réglé LE TERRAIN ENTIER (40 €).
        payments: [{
          id: 'pay-1', amount: new Prisma.Decimal(40), refundedAmount: new Prisma.Decimal(0),
          method: 'WALLET', payerName: 'Marc D', note: null, createdAt: new Date(), participantId: 'pp-org', receiptNo: 1,
        }],
        participants: [
          { id: 'pp-org', userId: 'u1', share: new Prisma.Decimal(10), isOrganizer: true,  user: { firstName: 'Marc',   lastName: 'D' } },
          { id: 'pp-2',   userId: 'u2', share: new Prisma.Decimal(10), isOrganizer: false, user: { firstName: 'Sophie', lastName: 'L' } },
        ],
        lesson: null,
      } as any);
      prismaMock.club.findUniqueOrThrow.mockResolvedValue({ timezone: 'Europe/Paris', offPeakHours: null } as any);
    };

    it('un arrivant sur un terrain soldé ne doit rien', async () => {
      resaSoldeeParLOrganisateur();
      const r: any = await (service as any).loadClubReservation('res-1', 'club-1');
      const sophie = r.participants.find((p: any) => p.id === 'pp-2');
      expect(sophie.outstanding).toBe('0.00');
    });

    it("l'organisateur qui a trop payé n'apparaît pas en dette non plus", async () => {
      resaSoldeeParLOrganisateur();
      const r: any = await (service as any).loadClubReservation('res-1', 'club-1');
      const marc = r.participants.find((p: any) => p.id === 'pp-org');
      expect(marc.outstanding).toBe('0.00');
    });

    it("un encaissement au comptoir SANS joueur attaché éteint quand même la dette", async () => {
      // Cas courant du comptoir : Payment sans participantId. Avant le plafond global, chaque
      // joueur restait affiché « doit 10 € » alors que le terrain était payé.
      resaSoldeeParLOrganisateur();
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', totalPrice: new Prisma.Decimal(40), type: 'COURT',
        startTime: new Date('2026-09-01T10:00:00Z'), endTime: new Date('2026-09-01T11:30:00Z'),
        resource: { id: 'court-1', name: 'Court 1', price: new Prisma.Decimal(40), offPeakPrice: null, clubId: 'club-1' },
        user: { id: 'u1', firstName: 'Marc', lastName: 'D', email: 'm@x.fr' },
        payments: [{
          id: 'pay-1', amount: new Prisma.Decimal(40), refundedAmount: new Prisma.Decimal(0),
          method: 'CASH', payerName: null, note: null, createdAt: new Date(), participantId: null, receiptNo: 2,
        }],
        participants: [
          { id: 'pp-org', userId: 'u1', share: new Prisma.Decimal(10), isOrganizer: true,  user: { firstName: 'Marc',   lastName: 'D' } },
          { id: 'pp-2',   userId: 'u2', share: new Prisma.Decimal(10), isOrganizer: false, user: { firstName: 'Sophie', lastName: 'L' } },
        ],
        lesson: null,
      } as any);
      const r: any = await (service as any).loadClubReservation('res-1', 'club-1');
      expect(r.participants.every((p: any) => p.outstanding === '0.00')).toBe(true);
    });

    it('sans aucun paiement, chacun doit toujours sa part', async () => {
      resaSoldeeParLOrganisateur();
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', totalPrice: new Prisma.Decimal(40), type: 'COURT',
        startTime: new Date('2026-09-01T10:00:00Z'), endTime: new Date('2026-09-01T11:30:00Z'),
        resource: { id: 'court-1', name: 'Court 1', price: new Prisma.Decimal(40), offPeakPrice: null, clubId: 'club-1' },
        user: { id: 'u1', firstName: 'Marc', lastName: 'D', email: 'm@x.fr' },
        payments: [],
        participants: [
          { id: 'pp-org', userId: 'u1', share: new Prisma.Decimal(10), isOrganizer: true,  user: { firstName: 'Marc',   lastName: 'D' } },
          { id: 'pp-2',   userId: 'u2', share: new Prisma.Decimal(10), isOrganizer: false, user: { firstName: 'Sophie', lastName: 'L' } },
        ],
        lesson: null,
      } as any);
      const r: any = await (service as any).loadClubReservation('res-1', 'club-1');
      expect(r.participants.map((p: any) => p.outstanding)).toEqual(['10.00', '10.00']);
    });
  });

  describe('loadClubReservation (relecture après mutation) — lesson.coach', () => {
    it('inclut le coach dans la sélection lesson et le restitue', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', resource: { clubId: 'club-1', price: 25, offPeakPrice: null },
        payments: [], participants: [],
        lesson: { id: 'lesson-1', capacity: 4, lessonKind: 'COLLECTIVE', coach: { name: 'Lucas Moreau', photoUrl: null } },
      } as any);
      prismaMock.club.findUniqueOrThrow.mockResolvedValue({ timezone: 'Europe/Paris', offPeakHours: null } as any);

      const result = await (service as any).loadClubReservation('res-1', 'club-1');

      expect((result.lesson as any)?.coach).toEqual({ name: 'Lucas Moreau', photoUrl: null });
      const arg = (prismaMock.reservation.findUnique as jest.Mock).mock.calls[0][0];
      expect(arg.include.lesson.select.coach.select).toEqual({ name: true, photoUrl: true });
    });
  });

  describe('assignReservationMember', () => {
    const resa = { id: 'res-1', resource: { clubId: 'club-1' } };

    it('affecte un membre actif à la résa et renvoie la forme enrichie', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...resa, participants: [] } as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb-1', status: 'ACTIVE' } as any);
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservation.update.mockResolvedValue({ id: 'res-1', userId: 'user-1' } as any);
      const loadSpy = jest.spyOn(service as any, 'loadClubReservation')
        .mockResolvedValue({ id: 'res-1', resource: { name: 'Padel int 1' } } as any);

      const result = await service.assignReservationMember('res-1', 'club-1', 'user-1');

      expect(prismaMock.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'res-1' }, data: { userId: 'user-1' },
      }));
      // Régression : renvoyer la ligne brute (sans `resource`) cassait le rendu caisse/planning.
      expect(loadSpy).toHaveBeenCalledWith('res-1', 'club-1');
      expect(result).toEqual({ id: 'res-1', resource: { name: 'Padel int 1' } });
    });

    it('refuse un joueur non membre (MEMBER_NOT_FOUND)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
      await expect(service.assignReservationMember('res-1', 'club-1', 'user-1')).rejects.toThrow('MEMBER_NOT_FOUND');
    });

    it('refuse un membre bloqué (MEMBER_NOT_FOUND)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb-1', status: 'BLOCKED' } as any);
      await expect(service.assignReservationMember('res-1', 'club-1', 'user-1')).rejects.toThrow('MEMBER_NOT_FOUND');
    });

    it("refuse une résa d'un autre club (CLUB_MISMATCH)", async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ id: 'res-1', resource: { clubId: 'autre' } } as any);
      await expect(service.assignReservationMember('res-1', 'club-1', 'user-1')).rejects.toThrow('CLUB_MISMATCH');
    });

    it('refuse une résa inconnue (RESERVATION_NOT_FOUND)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(null as any);
      await expect(service.assignReservationMember('res-1', 'club-1', 'user-1')).rejects.toThrow('RESERVATION_NOT_FOUND');
    });
  });

  describe('addReservationParticipant', () => {
    const resa = (over: any = {}) => ({
      id: 'res-1', userId: 'user-1', type: 'COURT', totalPrice: 25,
      startTime: new Date('2025-06-15T08:00:00.000Z'), endTime: new Date('2025-06-15T09:00:00.000Z'),
      resource: { clubId: 'club-1', attributes: { format: 'double' }, price: 25, offPeakPrice: null, club: { offPeakHours: null, timezone: 'Europe/Paris' } },
      ...over,
    });

    beforeEach(() => {
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb-1', status: 'ACTIVE' } as any);
      // Le service lit la place SORTANTE avant la transaction, pour ranger ce qu'elle avait
      // payé entre « argent » (transféré au remplaçant) et « avantage » (rendu à l'ancien) —
      // cf. `paymentOwnership.ts`. Défaut : une place de partenaire sans aucun paiement.
      prismaMock.reservationParticipant.findUnique.mockResolvedValue({
        id: 'p2', isOrganizer: false, payments: [],
      } as any);
      jest.spyOn(service as any, 'loadClubReservation').mockResolvedValue({ id: 'res-1' } as any);
    });

    it("matérialise l'organisateur quand aucune ligne participant", async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([] as any);

      await service.addReservationParticipant('res-1', 'club-1', 'user-2');

      expect(prismaMock.reservationParticipant.createMany).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({ userId: 'user-1', isOrganizer: true }),
          expect.objectContaining({ userId: 'user-2', isOrganizer: false }),
        ]),
      }));
    });

    it('ajoute un 2e partenaire et recalcule les parts (par place : 6,25 le nouvel invité, 12,50 l organisateur)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);

      await service.addReservationParticipant('res-1', 'club-1', 'user-3');

      const u1 = prismaMock.reservationParticipant.update.mock.calls.map((c: any) => c[0]).find((u: any) => u.where.id === 'p1');
      expect(Number(u1.data.share)).toBeCloseTo(12.5, 2);
      const created = prismaMock.reservationParticipant.create.mock.calls[0][0] as any;
      expect(created.data.userId).toBe('user-3');
      expect(Number(created.data.share)).toBeCloseTo(6.25, 2);
    });

    it('no-op si le membre est déjà participant', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);

      await service.addReservationParticipant('res-1', 'club-1', 'user-2');

      expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
      expect(prismaMock.reservationParticipant.createMany).not.toHaveBeenCalled();
    });

    it('refuse au-delà de la capacité (TOO_MANY_PLAYERS, single)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa({
        resource: { clubId: 'club-1', attributes: { format: 'single' }, price: 25, offPeakPrice: null, club: { offPeakHours: null, timezone: 'Europe/Paris' } },
      }) as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);
      await expect(service.addReservationParticipant('res-1', 'club-1', 'user-3')).rejects.toThrow('TOO_MANY_PLAYERS');
    });

    // ⚠️ `capacityOf`, jamais `playerCount`, sur ce chemin multi-sports : `playerCount` est de
    // sémantique padel (tout ce qui n'est pas `single` vaut 4) et laissait poser QUATRE joueurs
    // sur un court de tennis, dont le DTO et la grille n'annoncent que deux places.
    it('refuse un 3e joueur sur un court de tennis, même déclaré « double »', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa({
        resource: {
          clubId: 'club-1', attributes: { format: 'double' }, price: 25, offPeakPrice: null,
          clubSport: { sport: { key: 'tennis' } },
          club: { offPeakHours: null, timezone: 'Europe/Paris' },
        },
      }) as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);
      await expect(service.addReservationParticipant('res-1', 'club-1', 'user-3')).rejects.toThrow('TOO_MANY_PLAYERS');
    });

    it('refuse un membre bloqué (MEMBER_NOT_FOUND)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb-1', status: 'BLOCKED' } as any);
      await expect(service.addReservationParticipant('res-1', 'club-1', 'user-3')).rejects.toThrow('MEMBER_NOT_FOUND');
    });

    it('refuse sans membre principal et sans participants (RESERVATION_HAS_NO_MEMBER)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa({ userId: null }) as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([] as any);
      await expect(service.addReservationParticipant('res-1', 'club-1', 'user-2')).rejects.toThrow('RESERVATION_HAS_NO_MEMBER');
    });

    it("refuse une résa d'un autre club (CLUB_MISMATCH)", async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa({ resource: { clubId: 'autre' } }) as any);
      await expect(service.addReservationParticipant('res-1', 'club-1', 'user-2')).rejects.toThrow('CLUB_MISMATCH');
    });
  });

  describe('removeReservationParticipant', () => {
    const resa = (over: any = {}) => ({
      id: 'res-1', userId: 'user-1', type: 'COURT', totalPrice: 25,
      startTime: new Date('2025-06-15T08:00:00.000Z'), endTime: new Date('2025-06-15T09:00:00.000Z'),
      resource: { clubId: 'club-1', price: 25, offPeakPrice: null, club: { offPeakHours: null, timezone: 'Europe/Paris' } },
      ...over,
    });

    beforeEach(() => {
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      jest.spyOn(service as any, 'loadClubReservation').mockResolvedValue({ id: 'res-1' } as any);
    });

    it('retire un partenaire et recalcule les survivants (l organisateur reprend la place libérée : 18,75)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
        { id: 'p3', userId: 'user-3', isOrganizer: false },
      ] as any);

      await service.removeReservationParticipant('res-1', 'club-1', 'p3');

      expect(prismaMock.reservationParticipant.delete).toHaveBeenCalledWith({ where: { id: 'p3' } });
      const u1 = prismaMock.reservationParticipant.update.mock.calls.map((c: any) => c[0]).find((u: any) => u.where.id === 'p1');
      expect(Number(u1.data.share)).toBeCloseTo(18.75, 2);
    });

    it('conserve les paiements du joueur retiré (aucun payment.delete)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);

      await service.removeReservationParticipant('res-1', 'club-1', 'p2');

      expect(prismaMock.reservationParticipant.delete).toHaveBeenCalledWith({ where: { id: 'p2' } });
      expect(prismaMock.payment.delete).not.toHaveBeenCalled();
    });

    it("refuse de retirer l'organisateur s'il reste d'autres joueurs (CANNOT_REMOVE_ORGANIZER)", async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);
      await expect(service.removeReservationParticipant('res-1', 'club-1', 'p1')).rejects.toThrow('CANNOT_REMOVE_ORGANIZER');
    });

    it('descendre à 1 participant : il devient organisateur avec le dû complet', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);

      await service.removeReservationParticipant('res-1', 'club-1', 'p2');

      const u1 = prismaMock.reservationParticipant.update.mock.calls.map((c: any) => c[0]).find((u: any) => u.where.id === 'p1');
      expect(u1.data.isOrganizer).toBe(true);
      expect(Number(u1.data.share)).toBeCloseTo(25, 2);
    });

    it('refuse un participant inconnu (PARTICIPANT_NOT_FOUND)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([{ id: 'p1', userId: 'user-1', isOrganizer: true }] as any);
      await expect(service.removeReservationParticipant('res-1', 'club-1', 'pX')).rejects.toThrow('PARTICIPANT_NOT_FOUND');
    });

    it("refuse une résa d'un autre club (CLUB_MISMATCH)", async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa({ resource: { clubId: 'autre' } }) as any);
      await expect(service.removeReservationParticipant('res-1', 'club-1', 'p1')).rejects.toThrow('CLUB_MISMATCH');
    });
  });

  describe('changeReservationParticipant', () => {
    const resa = (over: any = {}) => ({
      id: 'res-1', userId: 'user-1', type: 'COURT', totalPrice: 25,
      startTime: new Date('2025-06-15T08:00:00.000Z'), endTime: new Date('2025-06-15T09:00:00.000Z'),
      resource: { clubId: 'club-1', attributes: { format: 'double' }, price: 25, offPeakPrice: null, club: { offPeakHours: null, timezone: 'Europe/Paris' } },
      ...over,
    });

    beforeEach(() => {
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb-1', status: 'ACTIVE' } as any);
      // Le service lit la place SORTANTE avant la transaction, pour ranger ce qu'elle avait
      // payé entre « argent » (transféré au remplaçant) et « avantage » (rendu à l'ancien) —
      // cf. `paymentOwnership.ts`. Défaut : une place de partenaire sans aucun paiement.
      prismaMock.reservationParticipant.findUnique.mockResolvedValue({
        id: 'p2', isOrganizer: false, payments: [],
      } as any);
      jest.spyOn(service as any, 'loadClubReservation').mockResolvedValue({ id: 'res-1' } as any);
    });

    it('remplace un partenaire : supprime l\'ancien, crée le nouveau, recalcule les parts (par place : 6,25 le remplaçant, 18,75 l organisateur)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);

      await service.changeReservationParticipant('res-1', 'club-1', 'p2', 'user-3');

      expect(prismaMock.reservationParticipant.delete).toHaveBeenCalledWith({ where: { id: 'p2' } });
      const created = prismaMock.reservationParticipant.create.mock.calls[0][0] as any;
      expect(created.data.userId).toBe('user-3');
      expect(Number(created.data.share)).toBeCloseTo(6.25, 2);
      const u1 = prismaMock.reservationParticipant.update.mock.calls.map((c: any) => c[0]).find((u: any) => u.where.id === 'p1');
      expect(Number(u1.data.share)).toBeCloseTo(18.75, 2);
    });

    it("ne supprime pas les paiements de l'ancien joueur (participantId → null via SetNull)", async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);

      await service.changeReservationParticipant('res-1', 'club-1', 'p2', 'user-3');

      expect(prismaMock.payment.delete).not.toHaveBeenCalled();
    });

    it("refuse de remplacer l'organisateur (CANNOT_REMOVE_ORGANIZER)", async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);
      await expect(service.changeReservationParticipant('res-1', 'club-1', 'p1', 'user-3')).rejects.toThrow('CANNOT_REMOVE_ORGANIZER');
    });

    it('refuse un nouveau membre déjà présent (PARTNER_DUPLICATE)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
        { id: 'p3', userId: 'user-3', isOrganizer: false },
      ] as any);
      await expect(service.changeReservationParticipant('res-1', 'club-1', 'p2', 'user-3')).rejects.toThrow('PARTNER_DUPLICATE');
    });

    it('no-op si le nouveau joueur est déjà celui de la ligne', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);

      await service.changeReservationParticipant('res-1', 'club-1', 'p2', 'user-2');

      expect(prismaMock.reservationParticipant.delete).not.toHaveBeenCalled();
      expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
    });

    /**
     * « Comment je change un joueur quand il est encaissé ? » — signalé au comptoir.
     * L'argent suit la PLACE, l'avantage suit la PERSONNE (`paymentOwnership.ts`).
     */
    describe('ce que le remplacé avait payé', () => {
      const withPayments = (payments: unknown[]) => {
        prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
        prismaMock.reservationParticipant.findMany.mockResolvedValue([
          { id: 'p1', userId: 'user-1', isOrganizer: true },
          { id: 'p2', userId: 'user-2', isOrganizer: false },
        ] as any);
        prismaMock.reservationParticipant.findUnique.mockResolvedValue({ id: 'p2', isOrganizer: false, payments } as any);
        prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p-new' } as any);
      };

      it('TRANSFÈRE l’argent à la nouvelle place — sans ça, SetNull le rendait orphelin', async () => {
        withPayments([{ id: 'pay-cash', method: 'CASH', amount: '12.50', refundedAmount: '0' }]);
        const refund = jest.spyOn((service as any).refundService, 'refund').mockResolvedValue({} as any);

        await service.changeReservationParticipant('res-1', 'club-1', 'p2', 'user-3');

        expect(prismaMock.payment.updateMany).toHaveBeenCalledWith({
          where: { id: { in: ['pay-cash'] } }, data: { participantId: 'p-new' },
        });
        expect(refund).not.toHaveBeenCalled();   // le club a l'argent : rien à rendre
      });

      it('REND l’avantage à celui qui part, et ne le transfère pas', async () => {
        withPayments([{ id: 'pay-sub', method: 'SUBSCRIPTION', amount: '12.50', refundedAmount: '0' }]);
        const refund = jest.spyOn((service as any).refundService, 'refund').mockResolvedValue({} as any);

        await service.changeReservationParticipant('res-1', 'club-1', 'p2', 'user-3');

        expect(refund).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay-sub', amount: 12.5, clubId: 'club-1' }));
        expect(prismaMock.payment.updateMany).not.toHaveBeenCalled();
      });

      // ⚠️ Le remboursement part AVANT la transaction : si le remplacement échoue ensuite, on
      // obtient « une place redevenue due » — visible et rattrapable — plutôt qu'une résa qui
      // PARAÎT payée par un avantage que plus personne ne porte.
      it('rend l’avantage AVANT d’ouvrir la transaction', async () => {
        withPayments([{ id: 'pay-sub', method: 'SUBSCRIPTION', amount: '12.50', refundedAmount: '0' }]);
        const order: string[] = [];
        jest.spyOn((service as any).refundService, 'refund').mockImplementation(async () => { order.push('refund'); return {} as any; });
        (prismaMock.$transaction as jest.Mock).mockImplementation(async (cb: any) => { order.push('tx'); return cb(prismaMock); });

        await service.changeReservationParticipant('res-1', 'club-1', 'p2', 'user-3');

        expect(order).toEqual(['refund', 'tx']);
      });

      it('ne touche pas à un paiement déjà remboursé', async () => {
        withPayments([{ id: 'pay-old', method: 'CASH', amount: '12.50', refundedAmount: '12.50' }]);
        const refund = jest.spyOn((service as any).refundService, 'refund').mockResolvedValue({} as any);

        await service.changeReservationParticipant('res-1', 'club-1', 'p2', 'user-3');

        expect(refund).not.toHaveBeenCalled();
        expect(prismaMock.payment.updateMany).not.toHaveBeenCalled();
      });
    });

    it('refuse un membre bloqué (MEMBER_NOT_FOUND)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb-1', status: 'BLOCKED' } as any);
      await expect(service.changeReservationParticipant('res-1', 'club-1', 'p2', 'user-3')).rejects.toThrow('MEMBER_NOT_FOUND');
    });

    it('refuse un participant inconnu (PARTICIPANT_NOT_FOUND)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([{ id: 'p1', userId: 'user-1', isOrganizer: true }] as any);
      await expect(service.changeReservationParticipant('res-1', 'club-1', 'pX', 'user-3')).rejects.toThrow('PARTICIPANT_NOT_FOUND');
    });

    it("refuse une résa d'un autre club (CLUB_MISMATCH)", async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa({ resource: { clubId: 'autre' } }) as any);
      await expect(service.changeReservationParticipant('res-1', 'club-1', 'p2', 'user-3')).rejects.toThrow('CLUB_MISMATCH');
    });
  });

  describe('getOwnReservationPlayers', () => {
    it('propage le pseudo des joueurs', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', userId: 'user-1',
        resource: { attributes: { format: 'double' }, clubSport: { sport: { key: 'padel' } } },
        participants: [
          { id: 'p1', userId: 'user-1', isOrganizer: true,  share: 25, team: null, user: { firstName: 'Emil', lastName: 'N', avatarUrl: null, pseudo: 'padlo' } },
          { id: 'p2', userId: 'user-2', isOrganizer: false, share: 0,  team: null, user: { firstName: 'Sam',  lastName: 'P', avatarUrl: null, pseudo: null } },
        ],
      } as any);

      const out = await service.getOwnReservationPlayers('res-1', 'user-1');

      expect(out.participants[0]).toMatchObject({ pseudo: 'padlo' });
      expect(out.participants[1]).toMatchObject({ pseudo: null });
    });

    it('renvoie capacité + joueurs (avec avatarUrl) pour le propriétaire', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', userId: 'user-1',
        resource: { attributes: { format: 'double' }, clubSport: { sport: { key: 'padel' } } },
        participants: [
          { id: 'p1', userId: 'user-1', isOrganizer: true,  share: 25, team: null, user: { firstName: 'Emil', lastName: 'N', avatarUrl: '/uploads/avatars/emil.png' } },
          { id: 'p2', userId: 'user-2', isOrganizer: false, share: 0,  team: null, user: { firstName: 'Sam',  lastName: 'P', avatarUrl: null } },
        ],
      } as any);

      const out = await service.getOwnReservationPlayers('res-1', 'user-1');

      expect(out.capacity).toBe(4);
      expect(out.participants).toHaveLength(2);
      expect(out.participants[0]).toMatchObject({ id: 'p1', isOrganizer: true, firstName: 'Emil', share: '25.00', avatarUrl: '/uploads/avatars/emil.png', team: 1 });
      expect(out.participants[1].avatarUrl).toBeNull();
    });

    it('expose la place G/D concrète (slot explicite honoré, les autres comblés)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', userId: 'user-1',
        resource: { attributes: { format: 'double' }, clubSport: { sport: { key: 'padel' } } },
        participants: [
          { id: 'p1', userId: 'user-1', isOrganizer: true,  share: 25, team: 1, slot: 1,    user: { firstName: 'Emil', lastName: 'N', avatarUrl: null } },
          { id: 'p2', userId: 'user-2', isOrganizer: false, share: 0,  team: 1, slot: null, user: { firstName: 'Sam',  lastName: 'P', avatarUrl: null } },
        ],
      } as any);

      const out = await service.getOwnReservationPlayers('res-1', 'user-1');

      expect(out.participants[0]).toMatchObject({ id: 'p1', team: 1, slot: 1 });  // D explicite
      expect(out.participants[1]).toMatchObject({ id: 'p2', team: 1, slot: 0 }); // comble G
    });

    // ⚠️ La dérivation d'équipes suit `sportHasTeams`, PAS `sportHasOpenMatches` : le squash
    // oppose deux camps sans entrer dans /parties. Sur l'ancien prédicat, ses deux joueurs
    // sortaient `team: null` et le mini-terrain client les posait du MÊME côté (`team ?? 1`).
    it('squash : deux camps, alors même qu il n a pas de parties ouvertes', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', userId: 'user-1',
        resource: { attributes: {}, clubSport: { sport: { key: 'squash' } } },
        participants: [
          { id: 'p1', userId: 'user-1', isOrganizer: true,  share: 20, team: null, slot: null, user: { firstName: 'Emil', lastName: 'N', avatarUrl: null } },
          { id: 'p2', userId: 'user-2', isOrganizer: false, share: 0,  team: null, slot: null, user: { firstName: 'Sam',  lastName: 'P', avatarUrl: null } },
        ],
      } as any);

      const out = await service.getOwnReservationPlayers('res-1', 'user-1');

      expect(out.capacity).toBe(2);
      expect(out.participants.map((p: any) => p.team)).toEqual([1, 2]);
    });

    // Non-vacuité : la liste reste EXPLICITE. Un sport qui n'oppose pas deux camps garde
    // `team: null`, et le client lui sert une liste plate.
    it('sport hors catalogue d opposition : aucune équipe dérivée', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', userId: 'user-1',
        resource: { attributes: {}, clubSport: { sport: { key: 'fitness' } } },
        participants: [
          { id: 'p1', userId: 'user-1', isOrganizer: true,  share: 20, team: null, slot: null, user: { firstName: 'Emil', lastName: 'N', avatarUrl: null } },
          { id: 'p2', userId: 'user-2', isOrganizer: false, share: 0,  team: null, slot: null, user: { firstName: 'Sam',  lastName: 'P', avatarUrl: null } },
        ],
      } as any);

      const out = await service.getOwnReservationPlayers('res-1', 'user-1');

      expect(out.participants.map((p: any) => p.team)).toEqual([null, null]);
    });

    it('lève UNAUTHORIZED si ce n est pas le propriétaire', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', userId: 'autre', resource: { attributes: {}, clubSport: { sport: { key: 'padel' } } }, participants: [],
      } as any);
      await expect(service.getOwnReservationPlayers('res-1', 'user-1')).rejects.toThrow('UNAUTHORIZED');
    });

    it('lève RESERVATION_NOT_FOUND si inexistante', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(null);
      await expect(service.getOwnReservationPlayers('res-x', 'user-1')).rejects.toThrow('RESERVATION_NOT_FOUND');
    });
  });

  describe('listUserReservations', () => {
    const baseReservation = () => ({
      id: 'res-1', startTime: new Date('2026-06-16T15:00:00Z'), endTime: new Date('2026-06-16T16:30:00Z'),
      status: 'CONFIRMED', totalPrice: 25, userId: 'user-1', resourceId: 'court-1', type: 'COURT',
      resource: {
        id: 'court-1', name: 'Terrain 2', attributes: { format: 'double' },
        clubSport: { sport: { key: 'padel', name: 'Padel' } },
        club: { name: 'Bordeaux Pala', slug: 'bordeaux-pala', timezone: 'Europe/Paris', playerChangeCutoffHours: null, cancellationCutoffHours: null },
      },
      participants: [
        { id: 'p1', userId: 'user-1', isOrganizer: true,  team: null, user: { firstName: 'Emil', lastName: 'N', avatarUrl: '/uploads/avatars/emil.png' } },
        { id: 'p2', userId: 'user-2', isOrganizer: false, team: null, user: { firstName: 'Sam',  lastName: 'P', avatarUrl: null } },
      ],
    });

    it('propage le pseudo du participant', async () => {
      const r = baseReservation();
      (r.participants[0].user as any).pseudo = 'padlo';
      prismaMock.reservation.findMany.mockResolvedValue([r] as any);
      prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-padel', key: 'padel' }] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([] as any);

      const out = await service.listUserReservations('user-1');

      expect(out[0].participants.find((p) => p.userId === 'user-1')).toMatchObject({ pseudo: 'padlo' });
    });

    it('mappe participants (avec avatarUrl) + capacity et n expose pas attributes', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation()] as any);
      prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-padel', key: 'padel' }] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([] as any);

      const out = await service.listUserReservations('user-1');

      expect(out).toHaveLength(1);
      expect(out[0].capacity).toBe(4);
      // 2 participants sur 4 places (double) → tous assignés à l'équipe 1 (half=2, aucun dépassement),
      // places G/D comblées dans l'ordre d'arrivée (slot 0 puis 1).
      expect(out[0].participants).toEqual([
        { id: 'p1', userId: 'user-1', isOrganizer: true,  firstName: 'Emil', lastName: 'N', avatarUrl: '/uploads/avatars/emil.png', level: null, team: 1, slot: 0, playingSide: null },
        { id: 'p2', userId: 'user-2', isOrganizer: false, firstName: 'Sam',  lastName: 'P', avatarUrl: null, level: null, team: 1, slot: 1, playingSide: null },
      ]);
      expect(out[0].resource.name).toBe('Terrain 2');
      expect((out[0].resource as any).attributes).toBeUndefined();
      expect((out[0].resource as any).clubSport).toBeUndefined();
      expect((out[0].resource as any).sport).toEqual({ key: 'padel', name: 'Padel' });
    });

    it('demande accentColor du club et le laisse passer dans le DTO (marqueur multi-clubs)', async () => {
      const row = baseReservation();
      (row.resource.club as any).accentColor = '#ff7a4d';
      prismaMock.reservation.findMany.mockResolvedValue([row] as any);
      prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-padel', key: 'padel' }] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([] as any);

      const out = await service.listUserReservations('user-1');

      expect((out[0].resource.club as any).accentColor).toBe('#ff7a4d');
      const calls = (prismaMock.reservation.findMany as jest.Mock).mock.calls;
      const args = calls[calls.length - 1][0] as any;
      expect(args.include.resource.select.club.select.accentColor).toBe(true);
    });

    it('expose visibility et la fourchette de niveau (partie ouverte)', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        { ...baseReservation(), visibility: 'PUBLIC', targetLevelMin: 2, targetLevelMax: 5 },
      ] as any);
      prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-padel', key: 'padel' }] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([] as any);

      const out = await service.listUserReservations('user-1');

      expect((out[0] as any).visibility).toBe('PUBLIC');
      expect((out[0] as any).targetLevelMin).toBe(2);
      expect((out[0] as any).targetLevelMax).toBe(5);
    });

    it('ajoute level sur les participants qui ont un rating', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation()] as any);
      prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-padel', key: 'padel' }] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([
        { userId: 'user-1', sportId: 'sport-padel', displayLevel: 4, rd: 80, isProvisional: false },
      ] as any);

      const out = await service.listUserReservations('user-1');

      expect(out[0].participants[0].level).toEqual({ level: 4, tier: 'Intermédiaire', isProvisional: false, reliability: 93 });
      expect(out[0].participants[1].level).toBeNull();
    });

    it('retourne level null pour tous les participants quand aucun rating', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation()] as any);
      prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-padel', key: 'padel' }] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([] as any);

      const out = await service.listUserReservations('user-1');

      expect(out[0].participants.every((p: any) => p.level === null)).toBe(true);
    });

    it('attribue le niveau au sport de CHAQUE réservation (multi-sport)', async () => {
      const resaPadel = {
        id: 'res-padel', startTime: new Date('2026-06-16T15:00:00Z'), endTime: new Date('2026-06-16T16:30:00Z'),
        status: 'CONFIRMED', totalPrice: 25, userId: 'user-1', resourceId: 'court-padel', type: 'COURT',
        resource: {
          id: 'court-padel', name: 'Court Padel', attributes: { format: 'double' },
          clubSport: { sport: { key: 'padel' } },
          club: { name: 'Club A', slug: 'club-a', timezone: 'Europe/Paris', playerChangeCutoffHours: null, cancellationCutoffHours: null },
        },
        participants: [
          { id: 'pp1', userId: 'user-1', isOrganizer: true, team: null, user: { firstName: 'Emil', lastName: 'N', avatarUrl: null } },
        ],
      };
      const resaTennis = {
        id: 'res-tennis', startTime: new Date('2026-06-17T10:00:00Z'), endTime: new Date('2026-06-17T11:00:00Z'),
        status: 'CONFIRMED', totalPrice: 20, userId: 'user-1', resourceId: 'court-tennis', type: 'COURT',
        resource: {
          id: 'court-tennis', name: 'Court Tennis', attributes: { format: 'single' },
          clubSport: { sport: { key: 'tennis' } },
          club: { name: 'Club B', slug: 'club-b', timezone: 'Europe/Paris', playerChangeCutoffHours: null, cancellationCutoffHours: null },
        },
        participants: [
          { id: 'pt1', userId: 'user-1', isOrganizer: true, team: null, user: { firstName: 'Emil', lastName: 'N', avatarUrl: null } },
        ],
      };

      prismaMock.reservation.findMany.mockResolvedValue([resaPadel, resaTennis] as any);
      prismaMock.sport.findMany.mockResolvedValue([
        { id: 'sport-padel',  key: 'padel' },
        { id: 'sport-tennis', key: 'tennis' },
      ] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([
        { userId: 'user-1', sportId: 'sport-padel',  displayLevel: 5, rd: 80,  isProvisional: false },
        { userId: 'user-1', sportId: 'sport-tennis', displayLevel: 3, rd: 350, isProvisional: true  },
      ] as any);

      const out = await service.listUserReservations('user-1');

      expect(out).toHaveLength(2);
      // Résa padel → niveau padel (5 = Confirmé)
      expect(out[0].participants[0].level).toEqual({ level: 5, tier: 'Confirmé', isProvisional: false, reliability: 93 });
      // Résa tennis → niveau tennis (3 = Élémentaire)
      expect(out[1].participants[0].level).toEqual({ level: 3, tier: 'Élémentaire', isProvisional: true, reliability: 50 });
    });

    it('ne plante pas quand une réservation n a pas de participants', async () => {
      const resaVide = {
        id: 'res-vide', startTime: new Date('2026-06-18T09:00:00Z'), endTime: new Date('2026-06-18T10:00:00Z'),
        status: 'CONFIRMED', totalPrice: 15, userId: 'user-1', resourceId: 'court-1', type: 'COURT',
        resource: {
          id: 'court-1', name: 'Court Solo', attributes: null,
          clubSport: { sport: { key: 'padel' } },
          club: { name: 'Club A', slug: 'club-a', timezone: 'Europe/Paris', playerChangeCutoffHours: null, cancellationCutoffHours: null },
        },
        participants: [],
      };
      prismaMock.reservation.findMany.mockResolvedValue([resaVide] as any);
      prismaMock.sport.findMany.mockResolvedValue([] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([] as any);

      const out = await service.listUserReservations('user-1');

      expect(out).toHaveLength(1);
      expect(out[0].participants).toEqual([]);
    });

    it('attribue une équipe (1/2) aux participants d\'une résa padel comme d\'une résa tennis', async () => {
      const resaPadel = {
        id: 'res-padel', startTime: new Date('2026-06-20T10:00:00Z'), endTime: new Date('2026-06-20T11:00:00Z'),
        status: 'CONFIRMED', totalPrice: 25, userId: 'user-1', resourceId: 'court-padel', type: 'COURT',
        resource: {
          id: 'court-padel', name: 'Court Padel', attributes: { format: 'double' },
          clubSport: { sport: { key: 'padel', name: 'Padel' } },
          club: { name: 'Club Padel', slug: 'club-padel', timezone: 'Europe/Paris', playerChangeCutoffHours: null, cancellationCutoffHours: null },
        },
        participants: [
          { id: 'tp1', userId: 'user-1', isOrganizer: true,  team: null, user: { firstName: 'Emil', lastName: 'N', avatarUrl: null } },
          { id: 'tp2', userId: 'user-2', isOrganizer: false, team: null, user: { firstName: 'Sam',  lastName: 'P', avatarUrl: null } },
        ],
      };
      const resaTennis = {
        id: 'res-tennis2', startTime: new Date('2026-06-21T10:00:00Z'), endTime: new Date('2026-06-21T11:00:00Z'),
        status: 'CONFIRMED', totalPrice: 20, userId: 'user-1', resourceId: 'court-tennis2', type: 'COURT',
        resource: {
          id: 'court-tennis2', name: 'Court Tennis', attributes: { format: 'single' },
          clubSport: { sport: { key: 'tennis', name: 'Tennis' } },
          club: { name: 'Club Tennis', slug: 'club-tennis', timezone: 'Europe/Paris', playerChangeCutoffHours: null, cancellationCutoffHours: null },
        },
        participants: [
          // slot 0 volontaire : hors padel, la valeur en base est écrasée à null au mapping.
          { id: 'tt1', userId: 'user-1', isOrganizer: true, team: null, slot: 0, user: { firstName: 'Emil', lastName: 'N', avatarUrl: null } },
        ],
      };

      prismaMock.reservation.findMany.mockResolvedValue([resaPadel, resaTennis] as any);
      prismaMock.sport.findMany.mockResolvedValue([
        { id: 'sport-padel',  key: 'padel' },
        { id: 'sport-tennis', key: 'tennis' },
      ] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([] as any);

      const list = await service.listUserReservations('user-1');
      const padel = list.find((r) => (r.resource as any).sport.key === 'padel');
      const tennis = list.find((r) => (r.resource as any).sport.key === 'tennis');

      expect(padel).toBeTruthy();
      for (const p of padel!.participants) {
        expect([1, 2]).toContain(p.team);
        expect([0, 1]).toContain(p.slot); // place G/D concrète en padel
      }
      // ⚠️ Depuis le 2026-08-22, le TENNIS a lui aussi ses équipes dérivées : sans elles, le
      // miroir client (`matchSlots.ts`) retombe sur `team ?? 1` et poserait les deux joueurs
      // d'un simple du MÊME côté du mini-terrain. La place (`slot`) existe mais reste inerte —
      // `MatchTeams` masque les repères G/D dès que la moitié vaut 1, et `setMyReservationSlot`
      // refuse tout sport hors padel (`SLOT_NOT_APPLICABLE`).
      expect(tennis).toBeTruthy();
      for (const p of tennis!.participants) {
        expect([1, 2]).toContain(p.team);
      }
    });

    /**
     * ⚠️ Le prédicat de dérivation est `sportHasTeams`, PAS `sportHasOpenMatches` (rectifié le
     * 2026-08-23). Le badminton oppose deux camps sans entrer dans /parties : il a donc bien des
     * équipes. Ce test portait sur lui et gardait donc la MAUVAISE frontière — la vraie est la
     * liste explicite : un sport qui n'oppose personne (salle, mur d'entraînement) reste à
     * `team: null`, et le client lui sert une liste plate.
     */
    const resaSport = (key: string, name: string) => ({
      id: 'res-x', startTime: new Date('2026-06-22T10:00:00Z'), endTime: new Date('2026-06-22T11:00:00Z'),
      status: 'CONFIRMED', totalPrice: 12, userId: 'user-1', resourceId: 'court-x', type: 'COURT',
      resource: {
        id: 'court-x', name, attributes: { format: 'double' },
        clubSport: { sport: { key, name } },
        club: { name: 'Club B', slug: 'club-b', timezone: 'Europe/Paris', playerChangeCutoffHours: null, cancellationCutoffHours: null },
      },
      participants: [
        { id: 'xp1', userId: 'user-1', isOrganizer: true,  team: null, slot: null, user: { firstName: 'Emil', lastName: 'N', avatarUrl: null } },
        { id: 'xp2', userId: 'user-2', isOrganizer: false, team: null, slot: null, user: { firstName: 'Sam',  lastName: 'P', avatarUrl: null } },
      ],
    });

    it('badminton : places DÉRIVÉES, alors qu’il n’a pas de parties ouvertes', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([resaSport('badminton', 'Badminton')] as any);
      prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-bad', key: 'badminton' }] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([] as any);

      const list = await service.listUserReservations('user-1');
      // ⚠️ Un badminton `double` fait 4 places : les deux joueurs remplissent l'équipe 1 avant
      // qu'on entame la 2 — même règle de remplissage qu'un padel à 2 joueurs sur 4, et c'est
      // bien ce qu'il faut afficher (deux coéquipiers, deux places libres en face). Ce qui
      // change, c'est qu'ils ne sortent plus à `null` : le mini-terrain a de quoi les poser.
      expect(list[0].participants.map((p: any) => p.team)).toEqual([1, 1]);
      expect(list[0].participants.map((p: any) => p.slot)).toEqual([0, 1]);
    });

    it('un sport qui n’oppose pas deux camps n’a ni équipe ni place', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([resaSport('fitness', 'Fitness')] as any);
      prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-fit', key: 'fitness' }] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([] as any);

      const list = await service.listUserReservations('user-1');
      for (const p of list[0].participants) {
        expect(p.team).toBeNull();
        expect(p.slot).toBeNull();
      }
    });

    it('borne la requête à 500 réservations (garde-fou anti-croissance illimitée)', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation()] as any);
      prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-padel', key: 'padel' }] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([] as any);

      await service.listUserReservations('user-1');

      expect(prismaMock.reservation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 500 }),
      );
    });

    const lastWhere = () => {
      const calls = (prismaMock.reservation.findMany as jest.Mock).mock.calls;
      return (calls[calls.length - 1][0] as any).where;
    };
    const runWith = async (rows: any[], viewer = 'user-1') => {
      prismaMock.reservation.findMany.mockResolvedValue(rows as any);
      prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-padel', key: 'padel' }] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([] as any);
      return service.listUserReservations(viewer);
    };

    it('couvre aussi les créneaux où le joueur n est que participant (partie rejointe, invitation)', async () => {
      await runWith([baseReservation()]);

      // Sans la branche `participants`, une partie rejointe (qui ne crée qu'un
      // ReservationParticipant) n'apparaîtrait dans aucun agenda.
      expect(lastWhere().OR).toEqual([
        { userId: 'user-1' },
        { participants: { some: { userId: 'user-1' } } },
      ]);
    });

    it('borne la fenêtre temporelle HORS du OR (sinon les deux branches perdent leur index)', async () => {
      await runWith([baseReservation()]);

      const where = lastWhere();
      expect(where.startTime.gte).toBeInstanceOf(Date);
      // ~12 mois en arrière, tolérance large pour ne pas dépendre de l'horloge du test.
      const days = (Date.now() - where.startTime.gte.getTime()) / 86_400_000;
      expect(days).toBeGreaterThan(360);
      expect(days).toBeLessThan(370);
      // La borne ne doit surtout pas être répétée dans les branches du OR.
      for (const branch of where.OR) expect(branch.startTime).toBeUndefined();
    });

    it('expose viewerIsOrganizer=true pour le titulaire', async () => {
      const out = await runWith([baseReservation()], 'user-1');
      expect(out[0].viewerIsOrganizer).toBe(true);
    });

    it('expose viewerIsOrganizer=false pour un simple joueur, même marqué isOrganizer côté participant', async () => {
      // Piège volontaire : ReservationParticipant.isOrganizer est un AUTRE flag que
      // Reservation.userId — seul ce dernier autorise annuler/éditer les joueurs.
      const row = baseReservation();
      row.participants[1] = { ...row.participants[1], isOrganizer: true } as any;

      const out = await runWith([row], 'user-2');

      expect(out[0].viewerIsOrganizer).toBe(false);
    });

    it('expose la part du joueur courant (myShare), pas seulement le total', async () => {
      const row = baseReservation();
      row.participants[0] = { ...row.participants[0], share: 12.5 } as any;
      row.participants[1] = { ...row.participants[1], share: 6.25 } as any;

      const out = await runWith([row], 'user-2');

      expect(out[0].myShare).toBe(6.25);
      expect(Number(out[0].totalPrice)).toBe(25);
      const calls = (prismaMock.reservation.findMany as jest.Mock).mock.calls;
      expect((calls[calls.length - 1][0] as any).include.participants.select.share).toBe(true);
    });

    it('myShare null quand le viewer n est pas dans les participants (titulaire sans ligne)', async () => {
      const row = baseReservation();
      row.participants = [row.participants[1]] as any; // user-2 seul
      const out = await runWith([row], 'user-1');
      expect(out[0].myShare).toBeNull();
    });

    it('ne renvoie qu une ligne quand le joueur est à la fois titulaire ET participant', async () => {
      // `some` compile en EXISTS : Prisma ne duplique pas la ligne, aucun dédoublonnage manuel
      // ne doit être ajouté (il masquerait une vraie régression de la requête).
      const out = await runWith([baseReservation()], 'user-1');
      expect(out).toHaveLength(1);
    });

    it('projette explicitement le DTO et ne laisse fuiter aucun champ interne', async () => {
      const row = {
        ...baseReservation(),
        notes: 'code portail 1234', seriesId: 'series-9', cgvAcceptedAt: new Date(), createdAt: new Date(),
      };

      const out = await runWith([row], 'user-2');

      // Un spread `...rest` enverrait ces champs à un joueur non titulaire.
      for (const leaked of ['notes', 'seriesId', 'cgvAcceptedAt', 'createdAt', 'userId', 'resourceId', 'type']) {
        expect((out[0] as any)[leaked]).toBeUndefined();
      }
      expect(out[0].id).toBe('res-1');
      expect(out[0].status).toBe('CONFIRMED');
    });
  });

  describe('addOwnReservationParticipant', () => {
    const future = new Date(Date.now() + 24 * 3_600_000);
    const resa = (over: any = {}) => ({
      id: 'res-1', userId: 'user-1', status: 'CONFIRMED', type: 'COURT', totalPrice: 25,
      startTime: future, endTime: new Date(future.getTime() + 3_600_000),
      resource: { clubId: 'club-1', attributes: { format: 'double' }, price: 25, offPeakPrice: null, club: { offPeakHours: null, timezone: 'Europe/Paris', playerChangeCutoffHours: 0 } },
      ...over,
    });

    beforeEach(() => {
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb-1', status: 'ACTIVE' } as any);
      jest.spyOn(service as any, 'getOwnReservationPlayers').mockResolvedValue({ id: 'res-1', capacity: 4, participants: [] } as any);
    });

    it('ajoute un joueur pour le propriétaire (organisateur matérialisé)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([] as any);

      await service.addOwnReservationParticipant('res-1', 'user-1', 'user-2');

      expect(prismaMock.reservationParticipant.createMany).toHaveBeenCalled();
    });

    it('lève UNAUTHORIZED si ce n est pas le propriétaire', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa({ userId: 'autre' }) as any);
      await expect(service.addOwnReservationParticipant('res-1', 'user-1', 'user-2')).rejects.toThrow('UNAUTHORIZED');
    });

    it('lève RESERVATION_NOT_ACTIVE si la résa n est pas CONFIRMED', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa({ status: 'PENDING' }) as any);
      await expect(service.addOwnReservationParticipant('res-1', 'user-1', 'user-2')).rejects.toThrow('RESERVATION_NOT_ACTIVE');
    });

    it('lève PLAYER_CHANGE_TOO_LATE après le délai', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(
        resa({ startTime: new Date(Date.now() - 3_600_000) }) as any,
      );
      await expect(service.addOwnReservationParticipant('res-1', 'user-1', 'user-2')).rejects.toThrow('PLAYER_CHANGE_TOO_LATE');
    });

    // ⚠️ Trou trouvé en prod le 2026-08-18 : ce chemin (l'organisateur compose son terrain
    // depuis Mon agenda / l'écran de succès, et le comptoir) ne regardait PAS le genre de la
    // partie, là où son jumeau `addOpenMatchPlayer` (/parties) le gardait déjà.
    describe('partie genrée', () => {
      const male = (id: string, team: number) => ({ id: `p-${id}`, userId: id, isOrganizer: id === 'user-1', team, slot: null, user: { sex: 'MALE' } });

      it('mixte : place l’entrant sur l’équipe où son sexe manque', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(resa({ matchGender: 'MIXED' }) as any);
        prismaMock.reservationParticipant.findMany.mockResolvedValue([male('user-1', 1)] as any);
        prismaMock.user.findUnique.mockResolvedValue({ sex: 'MALE' } as any);

        await service.addOwnReservationParticipant('res-1', 'user-1', 'user-2');

        expect(prismaMock.reservationParticipant.create).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({ userId: 'user-2', team: 2 }),
        }));
      });

      it('mixte : refuse un entrant qu’aucune équipe ne peut accueillir (GENDER_TEAM_FULL)', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(resa({ matchGender: 'MIXED' }) as any);
        prismaMock.reservationParticipant.findMany.mockResolvedValue([male('user-1', 1), male('user-3', 2)] as any);
        prismaMock.user.findUnique.mockResolvedValue({ sex: 'MALE' } as any);

        await expect(service.addOwnReservationParticipant('res-1', 'user-1', 'user-2'))
          .rejects.toThrow('GENDER_TEAM_FULL');
      });

      it('mixte : refuse un membre dont le sexe n’est pas renseigné (SEX_REQUIRED)', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(resa({ matchGender: 'MIXED' }) as any);
        prismaMock.reservationParticipant.findMany.mockResolvedValue([male('user-1', 1)] as any);
        prismaMock.user.findUnique.mockResolvedValue({ sex: null } as any);

        await expect(service.addOwnReservationParticipant('res-1', 'user-1', 'user-2'))
          .rejects.toThrow('SEX_REQUIRED');
      });

      // ⚠️ Décision d'Emil (2026-08-19) : la place VISÉE est jugée telle quelle. Placer
      // l'arrivant sur l'autre équipe « pour que ça marche » cachait la règle au lieu de
      // l'enseigner, et laissait croire à un bug quand la paire n'était pas celle voulue.
      it('mixte : la place VISÉE est jugée telle quelle - refus, jamais un placement en face', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(resa({ matchGender: 'MIXED' }) as any);
        prismaMock.reservationParticipant.findMany.mockResolvedValue([male('user-1', 1)] as any);
        prismaMock.user.findUnique.mockResolvedValue({ sex: 'MALE' } as any);

        await expect(service.addOwnReservationParticipant('res-1', 'user-1', 'user-2', { team: 1 }))
          .rejects.toThrow('GENDER_TEAM_FULL');
        expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
      });

      it('mixte : une place visée compatible est écrite telle quelle', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(resa({ matchGender: 'MIXED' }) as any);
        prismaMock.reservationParticipant.findMany.mockResolvedValue([male('user-1', 1)] as any);
        prismaMock.user.findUnique.mockResolvedValue({ sex: 'MALE' } as any);

        await service.addOwnReservationParticipant('res-1', 'user-1', 'user-2', { team: 2, slot: 1 });

        expect(prismaMock.reservationParticipant.create).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({ userId: 'user-2', team: 2, slot: 1 }),
        }));
      });

      it('féminine : refuse un homme (GENDER_NOT_FEMALE)', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(resa({ matchGender: 'WOMEN' }) as any);
        prismaMock.reservationParticipant.findMany.mockResolvedValue([
          { id: 'p-1', userId: 'user-1', isOrganizer: true, team: 1, slot: null, user: { sex: 'FEMALE' } },
        ] as any);
        prismaMock.user.findUnique.mockResolvedValue({ sex: 'MALE' } as any);

        await expect(service.addOwnReservationParticipant('res-1', 'user-1', 'user-2'))
          .rejects.toThrow('GENDER_NOT_FEMALE');
      });

      it('partie sans genre : rien ne change (aucune équipe imposée)', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
        prismaMock.reservationParticipant.findMany.mockResolvedValue([male('user-1', 1)] as any);

        await service.addOwnReservationParticipant('res-1', 'user-1', 'user-2');

        const call = prismaMock.reservationParticipant.create.mock.calls.at(-1)![0] as any;
        expect(call.data.team).toBeUndefined();
      });
    });
  });

  describe('removeOwnReservationParticipant', () => {
    const future = new Date(Date.now() + 24 * 3_600_000);
    const resa = (over: any = {}) => ({
      id: 'res-1', userId: 'user-1', status: 'CONFIRMED', type: 'COURT', totalPrice: 25,
      startTime: future, endTime: new Date(future.getTime() + 3_600_000),
      resource: { clubId: 'club-1', price: 25, offPeakPrice: null, club: { offPeakHours: null, timezone: 'Europe/Paris', playerChangeCutoffHours: 0 } },
      ...over,
    });

    beforeEach(() => {
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      jest.spyOn(service as any, 'getOwnReservationPlayers').mockResolvedValue({ id: 'res-1', capacity: 4, participants: [] } as any);
    });

    it('retire un joueur pour le propriétaire', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);

      await service.removeOwnReservationParticipant('res-1', 'user-1', 'p2');

      expect(prismaMock.reservationParticipant.delete).toHaveBeenCalledWith({ where: { id: 'p2' } });
    });

    it('lève UNAUTHORIZED si ce n est pas le propriétaire', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa({ userId: 'autre' }) as any);
      await expect(service.removeOwnReservationParticipant('res-1', 'user-1', 'p2')).rejects.toThrow('UNAUTHORIZED');
    });

    it('déclenche matchAndNotify après un retrait (place libérée → alertes horaires)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(resa() as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'user-1', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);

      await service.removeOwnReservationParticipant('res-1', 'user-1', 'p2');

      expect(matchAndNotifyMock).toHaveBeenCalledWith('res-1');
    });
  });

  describe('setReservationTeams', () => {
    const reservationId = 'res-1';
    const ownerUserId = 'user-1';
    const p2 = 'user-2';

    beforeEach(() => {
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      jest.spyOn(service as any, 'getOwnReservationPlayers').mockResolvedValue({ id: reservationId, capacity: 4, participants: [] } as any);
    });

    it('persiste les équipes pour le propriétaire d’une résa padel', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: reservationId, userId: ownerUserId, resource: { attributes: { format: 'double' } },
      } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: ownerUserId },
        { id: 'p2', userId: p2 },
      ] as any);

      await service.setReservationTeams(reservationId, ownerUserId, { [ownerUserId]: 2, [p2]: 1 });

      const u1 = prismaMock.reservationParticipant.update.mock.calls.map((c: any) => c[0]).find((u: any) => u.where.id === 'p1');
      const u2 = prismaMock.reservationParticipant.update.mock.calls.map((c: any) => c[0]).find((u: any) => u.where.id === 'p2');
      expect(u1.data.team).toBe(2);
      expect(u2.data.team).toBe(1);
    });

    it('persiste aussi les places G/D quand slots est fourni', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: reservationId, userId: ownerUserId, resource: { attributes: { format: 'double' } },
      } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: ownerUserId },
        { id: 'p2', userId: p2 },
      ] as any);

      await service.setReservationTeams(reservationId, ownerUserId,
        { [ownerUserId]: 2, [p2]: 1 }, { [ownerUserId]: 1, [p2]: 0 });

      const u1 = prismaMock.reservationParticipant.update.mock.calls.map((c: any) => c[0]).find((u: any) => u.where.id === 'p1');
      const u2 = prismaMock.reservationParticipant.update.mock.calls.map((c: any) => c[0]).find((u: any) => u.where.id === 'p2');
      expect(u1.data).toEqual({ team: 2, slot: 1 });
      expect(u2.data).toEqual({ team: 1, slot: 0 });
    });

    it('refuse un non-propriétaire (UNAUTHORIZED)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: reservationId, userId: ownerUserId, resource: { attributes: { format: 'double' } },
      } as any);
      await expect(service.setReservationTeams(reservationId, p2, { [ownerUserId]: 1, [p2]: 2 }))
        .rejects.toThrow('UNAUTHORIZED');
    });

    // ⚠️ Trou trouvé en prod le 2026-08-18 : ce mini-terrain permettait de réunir deux joueurs
    // du même sexe dans une équipe d'une partie MIXTE, alors que son jumeau de /parties
    // (`OpenMatchService.setTeams`) refusait déjà exactement le même geste.
    it('mixte : refuse de réunir deux joueurs du même sexe dans une équipe', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: reservationId, userId: ownerUserId, matchGender: 'MIXED', resource: { attributes: { format: 'double' } },
      } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: ownerUserId, user: { sex: 'MALE' } },
        { id: 'p2', userId: p2, user: { sex: 'MALE' } },
      ] as any);

      await expect(service.setReservationTeams(reservationId, ownerUserId, { [ownerUserId]: 1, [p2]: 1 }))
        .rejects.toThrow('GENDER_TEAM_FULL');
    });

    it('mixte : accepte un homme et une femme par équipe', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: reservationId, userId: ownerUserId, matchGender: 'MIXED', resource: { attributes: { format: 'double' } },
      } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: ownerUserId, user: { sex: 'MALE' } },
        { id: 'p2', userId: p2, user: { sex: 'FEMALE' } },
      ] as any);

      await service.setReservationTeams(reservationId, ownerUserId, { [ownerUserId]: 1, [p2]: 1 });

      expect(prismaMock.reservationParticipant.update).toHaveBeenCalled();
    });
  });

  describe('setReservationVisibility', () => {
    const reservationId = 'res-1';
    const ownerUserId = 'user-1';
    const future = () => new Date(Date.now() + 48 * 3600 * 1000);
    const past = () => new Date(Date.now() - 3600 * 1000);
    const row = (over: any = {}) => ({
      id: reservationId, userId: ownerUserId, status: 'CONFIRMED', startTime: future(),
      resource: { clubSport: { sport: { key: 'padel' } }, club: { levelSystemEnabled: true } }, ...over,
    });
    /** Même résa, dans un club qui a coupé le classement. */
    const rowNoLevel = (over: any = {}) => row({
      resource: { clubSport: { sport: { key: 'padel' } }, club: { levelSystemEnabled: false } }, ...over,
    });

    // La bascule écrit désormais dans une transaction Serializable (verrou + relecture
    // fraîche des participants) : sans ce passe-plat, $transaction ne rappelle jamais le
    // callback et `updated` reste undefined.
    beforeEach(() => {
      prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
      prismaMock.reservationParticipant.findMany.mockResolvedValue([]);
    });

    it('ouvre une résa padel confirmée future en PUBLIC avec la fourchette de niveau', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row() as any);
      prismaMock.reservation.update.mockResolvedValue({ id: reservationId, visibility: 'PUBLIC', targetLevelMin: 2, targetLevelMax: 5 } as any);

      const out = await service.setReservationVisibility(reservationId, ownerUserId, { visibility: 'PUBLIC', targetLevelMin: 2, targetLevelMax: 5 });

      expect(prismaMock.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ visibility: 'PUBLIC', targetLevelMin: 2, targetLevelMax: 5 }),
      }));
      expect(out.visibility).toBe('PUBLIC');
    });

    // CAUSE RACINE des bornes qui survivaient à la désactivation : l'écriture était gatée sur
    // le SPORT (`sportHasLevels`), jamais sur le réglage du club. D'où des fourchettes en base
    // qui ressortaient ensuite dans la carte OG, l'agenda, les avertissements de join…
    it('club sans classement : la fourchette demandée n’est pas écrite', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(rowNoLevel() as any);
      prismaMock.reservation.update.mockResolvedValue({ id: reservationId, visibility: 'PUBLIC', targetLevelMin: null, targetLevelMax: null } as any);

      await service.setReservationVisibility(reservationId, ownerUserId, { visibility: 'PUBLIC', targetLevelMin: 2, targetLevelMax: 5 });

      expect(prismaMock.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ targetLevelMin: null, targetLevelMax: null }),
      }));
    });

    // ⚠️ Le genre est un axe INDÉPENDANT du classement : il partageait la même variable que la
    // fourchette (`keepLevel`), donc gater naïvement l'aurait effacé aussi. Deux variables.
    it('club sans classement : le genre de la partie est CONSERVÉ', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(rowNoLevel({ participants: [] }) as any);
      prismaMock.reservation.update.mockResolvedValue({ id: reservationId, visibility: 'PUBLIC', matchGender: 'MIXED' } as any);

      await service.setReservationVisibility(reservationId, ownerUserId, { visibility: 'PUBLIC', matchGender: 'MIXED' });

      expect(prismaMock.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ matchGender: 'MIXED' }),
      }));
    });

    it('efface la fourchette de niveau en repassant PRIVATE', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({ visibility: 'PUBLIC' }) as any);
      prismaMock.reservation.update.mockResolvedValue({ id: reservationId, visibility: 'PRIVATE', targetLevelMin: null, targetLevelMax: null } as any);

      await service.setReservationVisibility(reservationId, ownerUserId, { visibility: 'PRIVATE' });

      expect(prismaMock.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ visibility: 'PRIVATE', targetLevelMin: null, targetLevelMax: null }),
      }));
    });

    it('refuse un non-propriétaire (UNAUTHORIZED)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row() as any);
      await expect(service.setReservationVisibility(reservationId, 'autre', { visibility: 'PUBLIC' }))
        .rejects.toThrow('UNAUTHORIZED');
    });

    it('refuse une résa non confirmée (RESERVATION_NOT_ACTIVE)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({ status: 'PENDING' }) as any);
      await expect(service.setReservationVisibility(reservationId, ownerUserId, { visibility: 'PUBLIC' }))
        .rejects.toThrow('RESERVATION_NOT_ACTIVE');
    });

    it('refuse une résa passée (RESERVATION_IN_PAST)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({ startTime: past() }) as any);
      await expect(service.setReservationVisibility(reservationId, ownerUserId, { visibility: 'PUBLIC' }))
        .rejects.toThrow('RESERVATION_IN_PAST');
    });

    // 2026-08-22 : le tennis a des parties ouvertes, le refus porte donc sur un sport qui n'en
    // a pas. Code d'erreur historique conservé (les clients le mappent déjà).
    it('refuse PUBLIC sur un sport sans parties ouvertes (OPEN_MATCH_PADEL_ONLY)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({ resource: { clubSport: { sport: { key: 'badminton' } } } }) as any);
      await expect(service.setReservationVisibility(reservationId, ownerUserId, { visibility: 'PUBLIC' }))
        .rejects.toThrow('OPEN_MATCH_PADEL_ONLY');
    });

    it('accepte PUBLIC au tennis, mais efface la fourchette de niveau et le genre', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({ resource: { clubSport: { sport: { key: 'tennis' } } } }) as any);
      prismaMock.match.findFirst.mockResolvedValue(null as any);
      prismaMock.reservation.update.mockResolvedValue({ id: reservationId, visibility: 'PUBLIC', targetLevelMin: null, targetLevelMax: null } as any);
      await service.setReservationVisibility(reservationId, ownerUserId, {
        visibility: 'PUBLIC', targetLevelMin: 3, targetLevelMax: 5, matchGender: 'MIXED',
      });
      expect(prismaMock.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          visibility: 'PUBLIC', targetLevelMin: null, targetLevelMax: null, matchGender: null,
        }),
      }));
    });

    it('transmet competitive=false à update', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({ competitive: true }) as any);
      prismaMock.match.findFirst.mockResolvedValue(null as any);
      prismaMock.reservation.update.mockResolvedValue({ id: reservationId, visibility: 'PUBLIC', targetLevelMin: null, targetLevelMax: null, competitive: false } as any);
      await service.setReservationVisibility(reservationId, ownerUserId, { visibility: 'PUBLIC', competitive: false });
      expect(prismaMock.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ competitive: false }),
      }));
    });

    it('refuse le changement de type si un résultat existe déjà (MATCH_ALREADY_RECORDED)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({ competitive: true }) as any);
      prismaMock.match.findFirst.mockResolvedValue({ id: 'm1' } as any);
      await expect(service.setReservationVisibility(reservationId, ownerUserId, { visibility: 'PUBLIC', competitive: false }))
        .rejects.toThrow('MATCH_ALREADY_RECORDED');
    });

    it('autorise un appel qui ne change PAS competitive même avec un résultat', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({ competitive: true }) as any);
      prismaMock.match.findFirst.mockResolvedValue({ id: 'm1' } as any);
      prismaMock.reservation.update.mockResolvedValue({ id: reservationId, visibility: 'PUBLIC', targetLevelMin: null, targetLevelMax: null, competitive: true } as any);
      await expect(service.setReservationVisibility(reservationId, ownerUserId, { visibility: 'PUBLIC', competitive: true }))
        .resolves.toBeDefined();
    });

    it('écrit matchGender en PUBLIC quand les participants sont conformes (toutes femmes)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({
        resource: { clubSport: { sport: { key: 'padel' } }, attributes: { format: 'double' }, club: { levelSystemEnabled: true } },
        totalPrice: '20.00',
        participants: [
          { userId: 'user-1', team: 1, user: { sex: 'FEMALE' } },
          { userId: 'user-2', team: 2, user: { sex: 'FEMALE' } },
        ],
      }) as any);
      // Rows relues sous transaction : id/isOrganizer, distinctes du snapshot de validation
      // ci-dessus — sans elles (et sans `totalPrice`), le recalcul de parts tournait dans le
      // vide (0 ligne relue) et une régression y aurait été invisible.
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p-1', isOrganizer: true },
        { id: 'p-2', isOrganizer: false },
      ] as any);
      prismaMock.reservation.update.mockResolvedValue({ id: reservationId, visibility: 'PUBLIC', matchGender: 'WOMEN' } as any);

      const out = await service.setReservationVisibility(reservationId, ownerUserId, { visibility: 'PUBLIC', matchGender: 'WOMEN' });

      expect(prismaMock.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ matchGender: 'WOMEN' }),
      }));
      expect(out.matchGender).toBe('WOMEN');
      const shares = Object.fromEntries(
        prismaMock.reservationParticipant.update.mock.calls.map(([args]: any[]) => [args.where.id, String(args.data.share)]),
      );
      // Gelé (PUBLIC), capacité 4 (double) : 20 / 4 = 5, l'organisateur absorbe le reste.
      expect(shares).toEqual({ 'p-1': '15', 'p-2': '5' });
    });

    // ⚠️ Le panneau republie TOUT l'état à chaque geste (curseur de niveau débouncé, bascule
    // Classée/Amicale…). Revalider un genre INCHANGÉ condamnait le panneau entier dès qu'un
    // roster avait dérivé : plus moyen de toucher au niveau, ni de revenir à « Ouverte à tous ».
    // Constaté en prod le 2026-08-18 (500 à chaque appel). La conformité se garde à l'ENTRÉE
    // des joueurs, pas à la republication.
    it('genre INCHANGÉ : ne revalide pas les joueurs présents', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({
        matchGender: 'MIXED',
        resource: { clubSport: { sport: { key: 'padel' } }, attributes: { format: 'double' }, club: { levelSystemEnabled: true } },
        participants: [
          { id: 'p1', userId: ownerUserId, isOrganizer: true, team: 1, user: { sex: 'MALE' } },
          { id: 'p2', userId: 'user-2', isOrganizer: false, team: 1, user: { sex: 'MALE' } },
        ],
      }) as any);
      prismaMock.reservation.update.mockResolvedValue({ id: reservationId, visibility: 'PUBLIC', matchGender: 'MIXED' } as any);

      await expect(service.setReservationVisibility(reservationId, ownerUserId, {
        visibility: 'PUBLIC', matchGender: 'MIXED', targetLevelMin: 3, targetLevelMax: 5,
      })).resolves.toBeDefined();
    });

    it('refuse si un participant présent ne correspond pas (GENDER_PARTICIPANTS_CONFLICT)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({
        resource: { clubSport: { sport: { key: 'padel' } }, attributes: { format: 'double' }, club: { levelSystemEnabled: true } },
        participants: [
          { userId: 'user-1', team: 1, user: { sex: 'FEMALE' } },
          { userId: 'user-2', team: 2, user: { sex: 'MALE' } },
        ],
      }) as any);
      await expect(service.setReservationVisibility(reservationId, ownerUserId, { visibility: 'PUBLIC', matchGender: 'WOMEN' }))
        .rejects.toThrow('GENDER_PARTICIPANTS_CONFLICT');
    });

    it('efface matchGender en repassant PRIVATE', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({ visibility: 'PUBLIC' }) as any);
      prismaMock.reservation.update.mockResolvedValue({ id: reservationId, visibility: 'PRIVATE', matchGender: null } as any);

      const out = await service.setReservationVisibility(reservationId, ownerUserId, { visibility: 'PRIVATE', matchGender: 'WOMEN' });

      expect(out.matchGender).toBeNull();
      expect(prismaMock.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ matchGender: null }),
      }));
    });
  });

  describe('bascule de visibilité et parts', () => {
    const armer = (visibiliteActuelle: 'PRIVATE' | 'PUBLIC') => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'res-1', userId: 'org', status: 'CONFIRMED', visibility: visibiliteActuelle,
        startTime: new Date(Date.now() + 48 * 3_600_000), totalPrice: '25.00', competitive: true,
        resource: {
          attributes: { format: 'double' },
          clubSport: { sport: { key: 'padel' } },
          club: { levelSystemEnabled: true },
        },
        participants: [
          { id: 'p-org', userId: 'org', isOrganizer: true, team: null, user: { sex: null } },
          { id: 'p-a', userId: 'a', isOrganizer: false, team: null, user: { sex: null } },
        ],
      } as any);
      prismaMock.reservation.update.mockResolvedValue({ id: 'res-1' } as any);
      // Écriture des parts désormais faite sous transaction : $transaction doit rappeler son
      // callback, et la liste relue « sous verrou » (`findMany`) doit refléter le même effectif
      // que le snapshot ci-dessus (aucun join/leave concurrent dans ces tests).
      prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p-org', isOrganizer: true },
        { id: 'p-a', isOrganizer: false },
      ] as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
    };

    it('ouvrir aux membres gèle les parts sur la capacité', async () => {
      armer('PRIVATE');
      await service.setReservationVisibility('res-1', 'org', { visibility: 'PUBLIC' });

      const parts = Object.fromEntries(
        prismaMock.reservationParticipant.update.mock.calls
          .map(([args]: any[]) => [args.where.id, String(args.data.share)]),
      );
      expect(parts).toEqual({ 'p-org': '18.75', 'p-a': '6.25' });
    });

    it('refermer la partie garde la part PAR PLACE (le modèle est le même des deux côtés)', async () => {
      armer('PUBLIC');
      await service.setReservationVisibility('res-1', 'org', { visibility: 'PRIVATE' });

      const parts = Object.fromEntries(
        prismaMock.reservationParticipant.update.mock.calls
          .map(([args]: any[]) => [args.where.id, String(args.data.share)]),
      );
      // Terrain à 25 € pour 4 places : 6,25 l'invité, 18,75 l'organisateur (places vides comprises).
      expect(parts).toEqual({ 'p-org': '18.75', 'p-a': '6.25' });
    });
  });

  describe('assertMembershipAndWindow — heure d\'ouverture', () => {
    beforeEach(() => {
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservationParticipant.createMany.mockResolvedValue({ count: 1 } as any);
      redisMock.set.mockResolvedValue('OK');
      prismaMock.reservation.count.mockResolvedValue(0);
      prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
      prismaMock.reservation.create.mockResolvedValue({
        id: 'res-x', status: 'PENDING', totalPrice: 25, createdAt: new Date(),
        startTime: new Date(), endTime: new Date(),
      } as any);
    });
    afterEach(() => { Settings.now = () => Date.now(); });

    const clubWith = (over: Record<string, unknown>) => ({
      price: 25, clubId: 'club-demo',
      isActive: true, weeklyHours: null,
      clubSport: { durationsMin: [60], sport: { defaultDurationsMin: [60] } },
      club: {
        status: 'ACTIVE', timezone: 'Europe/Paris', weeklyHours: WEEKLY_8_22,
        publicBookingDays: 7, memberBookingDays: 14,
        bookingReleaseMode: 'DAY_AT_HOUR', publicReleaseHour: 0, memberReleaseHour: 0, ...over,
      },
    });

    it('DAY_AT_HOUR : refuse la journée lointaine AVANT l\'heure de release', async () => {
      Settings.now = () => new Date('2026-06-15T04:00:00.000Z').getTime(); // 06:00 Paris < 8h
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(
        clubWith({ bookingReleaseMode: 'DAY_AT_HOUR', publicReleaseHour: 8 }) as any);
      const start = new Date('2026-06-22T09:00:00.000Z'); // J+7
      await expect(service.holdSlot({
        resourceId: 'court-1', userId: 'user-1', startTime: start, endTime: new Date(start.getTime() + 3_600_000),
      })).rejects.toThrow('BOOKING_TOO_FAR');
    });

    it('DAY_AT_HOUR : ouvre la journée lointaine APRÈS l\'heure de release', async () => {
      Settings.now = () => new Date('2026-06-15T07:00:00.000Z').getTime(); // 09:00 Paris ≥ 8h
      prismaMock.resource.findUniqueOrThrow.mockResolvedValue(
        clubWith({ bookingReleaseMode: 'DAY_AT_HOUR', publicReleaseHour: 8 }) as any);
      const start = new Date('2026-06-22T09:00:00.000Z'); // J+7
      const r = await service.holdSlot({
        resourceId: 'court-1', userId: 'user-1', startTime: start, endTime: new Date(start.getTime() + 3_600_000),
      });
      expect(r.status).toBe('PENDING');
    });
  });

  describe('remboursement à l\'annulation (Phase 2)', () => {
    beforeEach(() => {
      prismaMock.payment.findMany.mockResolvedValue([] as any);
      redisMock.del.mockResolvedValue(1);
    });

    it('politique off : refund non appelé, refunded vide', async () => {
      const { RefundService } = require('../../caisse/refund.service');
      const spy = jest.spyOn(RefundService.prototype, 'refund').mockResolvedValue({ id: 'ref-x' } as any);
      const future = new Date(Date.now() + 48 * 3_600_000);
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'r1', userId: 'u1', status: 'CONFIRMED',
        startTime: future, endTime: new Date(future.getTime() + 3_600_000), resourceId: 'res-1',
        resource: { clubId: 'club-1', club: { cancellationCutoffHours: 24, refundOnCancelWithinCutoff: false } },
      } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'r1', status: 'CANCELLED', resourceId: 'res-1', startTime: future, endTime: future,
      } as any);

      const out = await service.cancelReservation('r1', 'u1');

      expect(spy).not.toHaveBeenCalled();
      expect(out.refunded).toHaveLength(0);
      spy.mockRestore();
    });

    it('politique on + dans la fenêtre + paiement CASH : rembourse', async () => {
      const { RefundService } = require('../../caisse/refund.service');
      const spy = jest.spyOn(RefundService.prototype, 'refund').mockResolvedValue({ id: 'ref-1' } as any);
      const future = new Date(Date.now() + 48 * 3_600_000);
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'r1', userId: 'u1', status: 'CONFIRMED',
        startTime: future, endTime: new Date(future.getTime() + 3_600_000), resourceId: 'res-1',
        resource: { clubId: 'club-1', club: { cancellationCutoffHours: 24, refundOnCancelWithinCutoff: true } },
      } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'r1', status: 'CANCELLED', resourceId: 'res-1', startTime: future, endTime: future,
      } as any);
      prismaMock.payment.findMany.mockResolvedValue([
        { id: 'pay-1', amount: new Prisma.Decimal(20), refundedAmount: new Prisma.Decimal(0), method: 'CASH' },
      ] as any);

      const out = await service.cancelReservation('r1', 'u1');

      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay-1', amount: 20, method: 'CASH' }));
      expect(out.refunded).toHaveLength(1);
      expect(out.refunded[0]).toMatchObject({ paymentId: 'pay-1', amount: '20.00', method: 'CASH' });
      spy.mockRestore();
    });

    it('politique on + paiement PACK_CREDIT : rembourse (recrédit géré par RefundService)', async () => {
      const { RefundService } = require('../../caisse/refund.service');
      const spy = jest.spyOn(RefundService.prototype, 'refund').mockResolvedValue({ id: 'ref-2' } as any);
      const future = new Date(Date.now() + 48 * 3_600_000);
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'r2', userId: 'u1', status: 'CONFIRMED',
        startTime: future, endTime: new Date(future.getTime() + 3_600_000), resourceId: 'res-1',
        resource: { clubId: 'club-1', club: { cancellationCutoffHours: 24, refundOnCancelWithinCutoff: true } },
      } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'r2', status: 'CANCELLED', resourceId: 'res-1', startTime: future, endTime: future,
      } as any);
      prismaMock.payment.findMany.mockResolvedValue([
        { id: 'pay-2', amount: new Prisma.Decimal(15), refundedAmount: new Prisma.Decimal(0), method: 'PACK_CREDIT' },
      ] as any);

      const out = await service.cancelReservation('r2', 'u1');

      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay-2', amount: 15, method: 'PACK_CREDIT' }));
      expect(out.refunded).toHaveLength(1);
      spy.mockRestore();
    });

    it('politique on mais hors fenêtre (adminCancel après délai) : refund non appelé', async () => {
      const { RefundService } = require('../../caisse/refund.service');
      const spy = jest.spyOn(RefundService.prototype, 'refund').mockResolvedValue({ id: 'ref-x' } as any);
      const soon = new Date(Date.now() + 1 * 3_600_000);
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'r3', userId: 'u1', status: 'CONFIRMED',
        startTime: soon, endTime: new Date(soon.getTime() + 3_600_000), resourceId: 'res-1',
        resource: { clubId: 'club-1', club: { cancellationCutoffHours: 2, refundOnCancelWithinCutoff: true } },
      } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'r3', status: 'CANCELLED', resourceId: 'res-1', startTime: soon, endTime: soon,
      } as any);
      prismaMock.payment.findMany.mockResolvedValue([
        { id: 'pay-3', amount: new Prisma.Decimal(20), refundedAmount: new Prisma.Decimal(0), method: 'CASH' },
      ] as any);

      const out = await service.adminCancelReservation('r3', 'club-1');

      expect(spy).not.toHaveBeenCalled();
      expect(out.refunded).toHaveLength(0);
      spy.mockRestore();
    });

    it('best-effort : un remboursement qui échoue ne fait pas échouer l\'annulation', async () => {
      const { RefundService } = require('../../caisse/refund.service');
      const spy = jest.spyOn(RefundService.prototype, 'refund').mockRejectedValue(new Error('ALREADY_REFUNDED'));
      const future = new Date(Date.now() + 48 * 3_600_000);
      prismaMock.reservation.findUnique.mockResolvedValue({
        id: 'r4', userId: 'u1', status: 'CONFIRMED',
        startTime: future, endTime: new Date(future.getTime() + 3_600_000), resourceId: 'res-1',
        resource: { clubId: 'club-1', club: { cancellationCutoffHours: 24, refundOnCancelWithinCutoff: true } },
      } as any);
      prismaMock.reservation.update.mockResolvedValue({
        id: 'r4', status: 'CANCELLED', resourceId: 'res-1', startTime: future, endTime: future,
      } as any);
      prismaMock.payment.findMany.mockResolvedValue([
        { id: 'pay-4', amount: new Prisma.Decimal(20), refundedAmount: new Prisma.Decimal(0), method: 'CASH' },
      ] as any);

      const out = await service.cancelReservation('r4', 'u1');

      expect(out.status).toBe('CANCELLED');
      expect(out.refunded).toHaveLength(0);
      spy.mockRestore();
    });
  });

  describe('annulation par l’organisateur : les participants sont toujours remboursés', () => {
    let refundMock: jest.SpyInstance;

    beforeEach(() => {
      const { RefundService } = require('../../caisse/refund.service');
      refundMock = jest.spyOn(RefundService.prototype, 'refund').mockResolvedValue({ id: 'ref-p' } as any);
    });

    afterEach(() => {
      refundMock.mockRestore();
    });

    const armerAnnulationTardive = () => {
      // Hors délai (2 h avant, cutoff 24 h) ET politique de remboursement du club désactivée.
      prismaMock.payment.findMany.mockResolvedValue([
        { id: 'pay-org', amount: '6.25', refundedAmount: '0', method: 'ONLINE', participantId: 'p-org' },
        { id: 'pay-a', amount: '6.25', refundedAmount: '0', method: 'ONLINE', participantId: 'p-a' },
      ] as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p-org', isOrganizer: true, userId: 'u-org' },
        { id: 'p-a', isOrganizer: false, userId: 'u-a' },
      ] as any);
    };

    it('rembourse la part d’un joueur qui avait rejoint, même hors délai', async () => {
      armerAnnulationTardive();
      const svc = new ReservationService() as any;
      await svc.autoRefundOnCancel('res-1', 'club-1', new Date(Date.now() + 2 * 3_600_000),
        { cancellationCutoffHours: 24, refundOnCancelWithinCutoff: false });

      expect(refundMock).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay-a' }));
    });

    it('ne rembourse pas l’organisateur hors délai : c’est sa décision et sa politique', async () => {
      armerAnnulationTardive();
      const svc = new ReservationService() as any;
      await svc.autoRefundOnCancel('res-1', 'club-1', new Date(Date.now() + 2 * 3_600_000),
        { cancellationCutoffHours: 24, refundOnCancelWithinCutoff: false });

      expect(refundMock).not.toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay-org' }));
    });

    it('la part remboursée d’un joueur porte SON userId, pas celui du créateur de la partie', async () => {
      armerAnnulationTardive();
      const svc = new ReservationService() as any;
      const refunded = await svc.autoRefundOnCancel('res-1', 'club-1', new Date(Date.now() + 2 * 3_600_000),
        { cancellationCutoffHours: 24, refundOnCancelWithinCutoff: false });

      expect(refunded).toHaveLength(1);
      expect(refunded[0]).toMatchObject({ paymentId: 'pay-a', recipientUserId: 'u-a' });
      expect(refunded[0].recipientUserId).not.toBe('u-org');
    });

    it('dans la fenêtre : le remboursement de l’organisateur ne porte AUCUN recipientUserId (⇒ le titulaire)', async () => {
      prismaMock.payment.findMany.mockResolvedValue([
        { id: 'pay-org', amount: '6.25', refundedAmount: '0', method: 'ONLINE', participantId: 'p-org' },
      ] as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p-org', isOrganizer: true, userId: 'u-org' },
      ] as any);
      const svc = new ReservationService() as any;
      const refunded = await svc.autoRefundOnCancel('res-1', 'club-1', new Date(Date.now() + 48 * 3_600_000),
        { cancellationCutoffHours: 24, refundOnCancelWithinCutoff: true });

      expect(refunded).toHaveLength(1);
      expect(refunded[0].recipientUserId).toBeNull();
    });

    describe('frais de réservation en ligne : gardé seulement si le payeur annule lui-même', () => {
      const armerDansLaFenetre = () => {
        prismaMock.payment.findMany.mockResolvedValue([
          { id: 'pay-org', amount: '6.25', refundedAmount: '0', method: 'ONLINE', participantId: 'p-org' },
          { id: 'pay-a', amount: '6.25', refundedAmount: '0', method: 'ONLINE', participantId: 'p-a' },
        ] as any);
        prismaMock.reservationParticipant.findMany.mockResolvedValue([
          { id: 'p-org', isOrganizer: true, userId: 'u-org' },
          { id: 'p-a', isOrganizer: false, userId: 'u-a' },
        ] as any);
      };
      const club = { cancellationCutoffHours: 24, refundOnCancelWithinCutoff: true };
      const later = () => new Date(Date.now() + 48 * 3_600_000);

      it('l’organisateur annule : Palova garde le frais sur SON paiement ; le participant récupère tout', async () => {
        armerDansLaFenetre();
        const svc = new ReservationService() as any;
        await svc.autoRefundOnCancel('res-1', 'club-1', later(), club);
        expect(refundMock).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay-org', feeRefund: 'keep' }));
        expect(refundMock).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay-a', feeRefund: 'return' }));
      });

      it('le club annule : tout le monde récupère tout', async () => {
        armerDansLaFenetre();
        const svc = new ReservationService() as any;
        await svc.autoRefundOnCancel('res-1', 'club-1', later(), club, { byClub: true });
        expect(refundMock).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay-org', feeRefund: 'return' }));
        expect(refundMock).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay-a', feeRefund: 'return' }));
      });
    });
  });

  describe('confirmReservation — couverture abonnement', () => {
    let service: ReservationService;
    const baseRes = {
      id: 'res-1', userId: 'user-1', status: 'PENDING', createdAt: new Date(), totalPrice: '52.00',
      startTime: new Date('2026-07-01T08:00:00Z'), endTime: new Date('2026-07-01T09:30:00Z'),
      resource: {
        clubId: 'club-1',
        attributes: { format: 'double' }, // padel double → capacité 4
        club: { requireOnlinePayment: false, requireCardFingerprint: false, stripeAccountId: null, offPeakHours: null, timezone: 'Europe/Paris' },
        clubSport: { sport: { key: 'padel' } },
      },
    };
    beforeEach(() => {
      service = new ReservationService();
      prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
      prismaMock.$queryRaw.mockResolvedValue([{ id: 'res-1', status: 'PENDING', resource_id: 'court-1', start_time: baseRes.startTime, end_time: baseRes.endTime }] as any);
      prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
      prismaMock.reservationParticipant.findFirst.mockResolvedValue({ id: 'part-1' } as any);
      prismaMock.reservation.update.mockResolvedValue({ id: 'res-1', status: 'CONFIRMED', resourceId: 'court-1', startTime: baseRes.startTime, endTime: baseRes.endTime } as any);
      prismaMock.payment.count.mockResolvedValue(0);
    });

    // off=null → tout en heures pleines : on rend le créneau « creux » en passant offPeakHours
    // qui couvre 8h-22h pour ce test d'INCLUDED.
    const offAll = { '3': [{ start: 8, end: 22 }] }; // 2026-07-01 = mercredi (weekday Luxon 3)

    it('créneau creux + abo INCLUDED → Payment SUBSCRIPTION = la PART du joueur (52 ÷ 4 = 13), pas le total', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...baseRes, resource: { ...baseRes.resource, club: { ...baseRes.resource.club, offPeakHours: offAll } } } as any);
      prismaMock.subscription.findUnique.mockResolvedValue({
        id: 'sub-1', userId: 'user-1', clubId: 'club-1', status: 'ACTIVE', expiresAt: new Date(Date.now() + 1e9),
        sportKeys: ['padel'], offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
      } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);

      await service.confirmReservation('res-1', 'user-1', { paymentSource: { subscriptionId: 'sub-1' } });

      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ method: 'SUBSCRIPTION', sourceSubscriptionId: 'sub-1', amount: expect.anything() }),
      }));
      const amount = Number((prismaMock.payment.create.mock.calls[0][0].data as any).amount);
      expect(amount).toBe(13);
    });

    it('créneau plein + abo offPeakOnly → SUBSCRIPTION_NOT_APPLICABLE', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(baseRes as any); // offPeakHours null → plein
      prismaMock.subscription.findUnique.mockResolvedValue({
        id: 'sub-1', userId: 'user-1', clubId: 'club-1', status: 'ACTIVE', expiresAt: new Date(Date.now() + 1e9),
        sportKeys: ['padel'], offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
      } as any);
      await expect(service.confirmReservation('res-1', 'user-1', { paymentSource: { subscriptionId: 'sub-1' } }))
        .rejects.toThrow('SUBSCRIPTION_NOT_APPLICABLE');
    });

    // PAST_DUE est un statut d'ALERTE (relance Stripe en cours), pas un verrou d'accès :
    // `expiresAt` reste le seul juge de la date. Une période DÉJÀ RÉGLÉE ne doit pas être
    // coupée au premier échec de prélèvement — elle s'éteint d'elle-même faute de prolongation.
    describe('couverture par abonnement — statut PAST_DUE', () => {
      const sub = (over: Record<string, unknown>) => ({
        id: 'sub-1', userId: 'user-1', clubId: 'club-1',
        sportKeys: ['padel'], offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null,
        dailyCap: null, weeklyCap: null, ...over,
      });
      const confirmWithSubscription = () => {
        prismaMock.reservation.findUnique.mockResolvedValue({
          ...baseRes, resource: { ...baseRes.resource, club: { ...baseRes.resource.club, offPeakHours: offAll } },
        } as any);
        prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);
        return service.confirmReservation('res-1', 'user-1', { paymentSource: { subscriptionId: 'sub-1' } });
      };

      it('un abonnement PAST_DUE dont la période court encore couvre toujours', async () => {
        prismaMock.subscription.findUnique.mockResolvedValue(
          sub({ status: 'PAST_DUE', expiresAt: new Date(Date.now() + 86_400_000) }) as any,
        );
        await expect(confirmWithSubscription()).resolves.toBeDefined();
        expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({ method: 'SUBSCRIPTION', sourceSubscriptionId: 'sub-1' }),
        }));
      });

      it('un abonnement PAST_DUE expiré ne couvre plus', async () => {
        prismaMock.subscription.findUnique.mockResolvedValue(
          sub({ status: 'PAST_DUE', expiresAt: new Date(Date.now() - 86_400_000) }) as any,
        );
        await expect(confirmWithSubscription()).rejects.toThrow('SUBSCRIPTION_NOT_FOUND');
      });

      it('un abonnement CANCELLED ne couvre jamais, même dans sa période', async () => {
        prismaMock.subscription.findUnique.mockResolvedValue(
          sub({ status: 'CANCELLED', expiresAt: new Date(Date.now() + 86_400_000) }) as any,
        );
        await expect(confirmWithSubscription()).rejects.toThrow('SUBSCRIPTION_NOT_FOUND');
      });

      // `scheduleCancel` laisse le statut à ACTIVE et pose seulement `cancelAt` : sans ce
      // rapprochement, un arrêt programmé sur une offre à paiement unique n'éteignait rien et
      // le membre continuait de réserver gratuitement jusqu'au bout de sa période payée.
      it('un arrêt programmé PASSÉ n’ouvre plus de droits, même avec une période très longue', async () => {
        prismaMock.subscription.findUnique.mockResolvedValue(
          sub({
            status: 'ACTIVE',
            expiresAt: new Date(Date.now() + 365 * 86_400_000),
            cancelAt: new Date(Date.now() - 86_400_000),
          }) as any,
        );
        await expect(confirmWithSubscription()).rejects.toThrow('SUBSCRIPTION_NOT_FOUND');
      });

      it('un arrêt programmé FUTUR laisse couvrir jusque-là', async () => {
        prismaMock.subscription.findUnique.mockResolvedValue(
          sub({
            status: 'ACTIVE',
            expiresAt: new Date(Date.now() + 365 * 86_400_000),
            cancelAt: new Date(Date.now() + 86_400_000),
          }) as any,
        );
        await expect(confirmWithSubscription()).resolves.toBeDefined();
        expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({ method: 'SUBSCRIPTION', sourceSubscriptionId: 'sub-1' }),
        }));
      });
    });

    it('plafond jour atteint → SUBSCRIPTION_CAP_REACHED', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...baseRes, resource: { ...baseRes.resource, club: { ...baseRes.resource.club, offPeakHours: offAll } } } as any);
      prismaMock.subscription.findUnique.mockResolvedValue({
        id: 'sub-1', userId: 'user-1', clubId: 'club-1', status: 'ACTIVE', expiresAt: new Date(Date.now() + 1e9),
        sportKeys: ['padel'], offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null, dailyCap: 1, weeklyCap: null,
      } as any);
      prismaMock.payment.count.mockResolvedValue(1); // déjà 1 couverte ce jour
      await expect(service.confirmReservation('res-1', 'user-1', { paymentSource: { subscriptionId: 'sub-1' } }))
        .rejects.toThrow('SUBSCRIPTION_CAP_REACHED');
    });

    it('paymentSource abonnement couvrant → pas de ONLINE_PAYMENT_REQUIRED même si le club impose le paiement en ligne', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        ...baseRes,
        resource: { ...baseRes.resource, club: { ...baseRes.resource.club, offPeakHours: offAll, requireOnlinePayment: true } },
      } as any);
      prismaMock.subscription.findUnique.mockResolvedValue({
        id: 'sub-1', userId: 'user-1', clubId: 'club-1', status: 'ACTIVE', expiresAt: new Date(Date.now() + 1e9),
        sportKeys: ['padel'], offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
      } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);

      const r = await service.confirmReservation('res-1', 'user-1', { paymentSource: { subscriptionId: 'sub-1' } });

      expect(r.status).toBe('CONFIRMED');
      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ method: 'SUBSCRIPTION', sourceSubscriptionId: 'sub-1' }),
      }));
    });

    it('paymentSource carnet/porte-monnaie → pas de ONLINE_PAYMENT_REQUIRED même si le club impose le paiement en ligne', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        ...baseRes,
        resource: { ...baseRes.resource, club: { ...baseRes.resource.club, requireOnlinePayment: true } },
      } as any);
      prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'pkg-1', clubId: 'club-1', userId: 'user-1', kind: 'ENTRIES' } as any);
      prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-2' } as any);

      const r = await service.confirmReservation('res-1', 'user-1', { paymentSource: { packageId: 'pkg-1' } });

      expect(r.status).toBe('CONFIRMED');
      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ method: 'PACK_CREDIT', sourcePackageId: 'pkg-1' }),
      }));
    });

    it('sans paymentSource ni PI, le paiement en ligne imposé bloque toujours (ONLINE_PAYMENT_REQUIRED)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        ...baseRes,
        resource: { ...baseRes.resource, club: { ...baseRes.resource.club, requireOnlinePayment: true } },
      } as any);
      await expect(service.confirmReservation('res-1', 'user-1', {}))
        .rejects.toThrow('ONLINE_PAYMENT_REQUIRED');
    });
  });

  describe('autoApplySubscriptionCoverage', () => {
    // 2026-07-01 = mercredi (weekday Luxon 3), 8h-9h UTC → entièrement en heures creuses.
    const club = { offPeakHours: { '3': [{ start: 8, end: 22 }] }, timezone: 'Europe/Paris' };
    const baseReservation = (over: Record<string, unknown> = {}) => ({
      id: 'r1', userId: 'user-1', totalPrice: '20.00',
      startTime: new Date('2026-07-01T08:00:00Z'), endTime: new Date('2026-07-01T09:00:00Z'),
      resource: { price: '20.00', offPeakPrice: null, clubSport: { sport: { key: 'padel' } }, club },
      participants: [] as unknown[],
      payments: [] as unknown[],
      ...over,
    });
    const activeSub = (over: Record<string, unknown> = {}) => ({
      id: 'sub-1', userId: 'user-1', clubId: 'club-1', status: 'ACTIVE', expiresAt: new Date(Date.now() + 1e9),
      sportKeys: ['padel'], offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
      ...over,
    });

    beforeEach(() => {
      prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
      prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
      prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 0 } } as any);
      prismaMock.refund.aggregate.mockResolvedValue({ _sum: { amount: 0 } } as any);
      prismaMock.payment.count.mockResolvedValue(0);
      prismaMock.subscription.findMany.mockResolvedValue([] as any);
      prismaMock.reservation.findMany.mockResolvedValue([] as any);
    });

    it('résa à titulaire seul + abo INCLUDED couvrant → SUBSCRIPTION = UNE part (20 ÷ 4 = 5), jamais le total', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation()] as any);
      prismaMock.subscription.findMany.mockResolvedValue([activeSub()] as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);

      const out = await service.autoApplySubscriptionCoverage('club-1', '2026-07-01');

      expect(out.applied).toBe(1);
      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ reservationId: 'r1', participantId: null, method: 'SUBSCRIPTION', sourceSubscriptionId: 'sub-1' }),
      }));
      const amount = Number((prismaMock.payment.create.mock.calls[0][0].data as any).amount);
      expect(amount).toBe(5); // padel double, capacité 4 → une part = 20 ÷ 4
    });

    it('par participant : chaque place vérifiée séparément, seul le joueur abonné est couvert', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation({
        userId: null,
        participants: [
          { id: 'pp1', userId: 'user-1', share: '10.00' },
          { id: 'pp2', userId: 'user-2', share: '10.00' },
        ],
      })] as any);
      prismaMock.subscription.findMany.mockResolvedValue([activeSub({ userId: 'user-1' })] as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);

      const out = await service.autoApplySubscriptionCoverage('club-1', '2026-07-01');

      expect(out.applied).toBe(1);
      expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ participantId: 'pp1', method: 'SUBSCRIPTION' }),
      }));
      expect(prismaMock.payment.create).not.toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ participantId: 'pp2' }),
      }));
      // Une seule part couverte (20 ÷ 4 = 5), pas la part réelle de 10 € du joueur.
      const amount = Number((prismaMock.payment.create.mock.calls[0][0].data as any).amount);
      expect(amount).toBe(5);
    });

    it('abo DISCOUNT → remise sur UNE part seulement (50 % de 20 ÷ 4 = 2,5), le reste reste dû', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation()] as any);
      prismaMock.subscription.findMany.mockResolvedValue([activeSub({ benefit: 'DISCOUNT', discountPercent: 50 })] as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);

      const out = await service.autoApplySubscriptionCoverage('club-1', '2026-07-01');

      expect(out.applied).toBe(1);
      const amount = Number((prismaMock.payment.create.mock.calls[0][0].data as any).amount);
      expect(amount).toBe(2.5); // 50 % d'UNE part (5 €), pas 50 % du total
    });

    it('place déjà réglée → ignorée, aucune requête d\'abonnement', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation({
        payments: [{ amount: '20.00', refundedAmount: '0.00', participantId: null }],
      })] as any);

      const out = await service.autoApplySubscriptionCoverage('club-1', '2026-07-01');

      expect(out.applied).toBe(0);
      expect(prismaMock.subscription.findMany).not.toHaveBeenCalled();
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('résa déjà soldée par des paiements ANONYMES → aucune place couverte (jamais de sur-encaissement)', async () => {
      // La part du participant n'a aucun paiement lié, mais la résa est intégralement réglée
      // au comptoir (paiements sans participantId) : il n'y a plus rien à couvrir.
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation({
        userId: null,
        participants: [{ id: 'pp1', userId: 'user-1', share: '20.00' }],
        payments: [{ amount: '20.00', refundedAmount: '0.00', participantId: null }],
      })] as any);
      prismaMock.subscription.findMany.mockResolvedValue([activeSub()] as any);

      const out = await service.autoApplySubscriptionCoverage('club-1', '2026-07-01');

      expect(out.applied).toBe(0);
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('part déjà réglée TOUS MOYENS confondus (CB/espèces) → aucun complément d\'abonnement', async () => {
      // Le joueur a payé SA part (20 ÷ 4 = 5 €) en espèces : l'abonnement (avantage personnel)
      // n'a plus rien à couvrir — sinon il financerait invisiblement la place d'un autre joueur
      // (place « réglée » sans paiement propre, encaissée « à distance »).
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation({
        userId: null,
        participants: [{ id: 'pp1', userId: 'user-1', share: '20.00' }],
        payments: [{ amount: '5.00', refundedAmount: '0.00', participantId: 'pp1', method: 'CASH' }],
      })] as any);
      prismaMock.subscription.findMany.mockResolvedValue([activeSub()] as any);
      prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 5 } } as any);

      const out = await service.autoApplySubscriptionCoverage('club-1', '2026-07-01');

      expect(out.applied).toBe(0);
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('part partiellement payée (2 €) → l\'abo complète jusqu\'à UNE part (3 €), pas plus', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation({
        userId: null,
        participants: [{ id: 'pp1', userId: 'user-1', share: '20.00' }],
        payments: [{ amount: '2.00', refundedAmount: '0.00', participantId: 'pp1', method: 'CASH' }],
      })] as any);
      prismaMock.subscription.findMany.mockResolvedValue([activeSub()] as any);
      prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 2 } } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);

      const out = await service.autoApplySubscriptionCoverage('club-1', '2026-07-01');

      expect(out.applied).toBe(1);
      const amount = Number((prismaMock.payment.create.mock.calls[0][0].data as any).amount);
      expect(amount).toBe(3); // 5 (part nominale) − 2 (déjà payé sur la place)
    });

    it('titulaire dont la part est réglée (paiement anonyme au comptoir) → aucun complément', async () => {
      // Attribution haut-en-bas des paiements anonymes (miroir de slotStatuses) : les 5 €
      // encaissés couvrent la place du titulaire → son abonnement n'a rien à compléter.
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation({
        payments: [{ amount: '5.00', refundedAmount: '0.00', participantId: null, method: 'CASH' }],
      })] as any);
      prismaMock.subscription.findMany.mockResolvedValue([activeSub()] as any);
      prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 5 } } as any);

      const out = await service.autoApplySubscriptionCoverage('club-1', '2026-07-01');

      expect(out.applied).toBe(0);
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('part d\'abonnement déjà posée au booking → PAS de complément par le balayage (une seule part max)', async () => {
      // Résa jouée en solo : share 20 €, mais l'abo a déjà couvert UNE part (5 €) à la réservation.
      // Le balayage ne doit RIEN ajouter — sinon il compléterait jusqu'à couvrir tout le court.
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation({
        userId: null,
        participants: [{ id: 'pp1', userId: 'user-1', share: '20.00' }],
        payments: [{ amount: '5.00', refundedAmount: '0.00', participantId: 'pp1', method: 'SUBSCRIPTION' }],
      })] as any);
      prismaMock.subscription.findMany.mockResolvedValue([activeSub()] as any);
      prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 5 } } as any);

      const out = await service.autoApplySubscriptionCoverage('club-1', '2026-07-01');

      expect(out.applied).toBe(0);
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('17 € déjà encaissés sur 20 → la part du titulaire est couverte, l\'abo ne règle PAS le reliquat des autres', async () => {
      // Le reste (3 €) appartient aux autres joueurs : l'abonnement du titulaire (avantage
      // personnel, une part max) ne doit jamais servir à solder la place de quelqu'un d'autre.
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation({
        payments: [{ amount: '17.00', refundedAmount: '0.00', participantId: null, method: 'CASH' }],
      })] as any);
      prismaMock.subscription.findMany.mockResolvedValue([activeSub()] as any);
      prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 17 } } as any);

      const out = await service.autoApplySubscriptionCoverage('club-1', '2026-07-01');

      expect(out.applied).toBe(0);
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('heures pleines + abo offPeakOnly → non couvert, rien créé', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation({
        resource: { price: '20.00', offPeakPrice: null, clubSport: { sport: { key: 'padel' } }, club: { offPeakHours: null, timezone: 'Europe/Paris' } },
      })] as any);
      prismaMock.subscription.findMany.mockResolvedValue([activeSub()] as any);

      const out = await service.autoApplySubscriptionCoverage('club-1', '2026-07-01');

      expect(out.applied).toBe(0);
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('plafond jour atteint → rien créé', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation()] as any);
      prismaMock.subscription.findMany.mockResolvedValue([activeSub({ dailyCap: 1 })] as any);
      prismaMock.payment.count.mockResolvedValue(1);

      const out = await service.autoApplySubscriptionCoverage('club-1', '2026-07-01');

      expect(out.applied).toBe(0);
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('aucun abonnement pour le joueur → rien créé', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([baseReservation()] as any);

      const out = await service.autoApplySubscriptionCoverage('club-1', '2026-07-01');

      expect(out.applied).toBe(0);
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('filtre sur le jour, les résa COURT confirmées uniquement', async () => {
      await service.autoApplySubscriptionCoverage('club-1', '2026-07-01');

      const arg = (prismaMock.reservation.findMany as jest.Mock).mock.calls[0][0];
      expect(arg.where.startTime).toBeDefined();
      expect(arg.where.endTime).toBeDefined();
      expect(arg.where.type).toBe('COURT');
      expect(arg.where.status).toBe('CONFIRMED');
    });
  });

  describe('applyHoldSetup', () => {
    const baseReservation = {
      id: 'res-1', userId: 'user-1', status: 'PENDING',
      createdAt: new Date(), totalPrice: 20,
      resource: { clubId: 'club-1', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel' } }, club: { levelSystemEnabled: true } },
    };

    it('remplace les participants et met à jour visibilité/niveau', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(baseReservation as any);
      prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'user-2' }] as any);
      const tx = {
        // `findMany`/`update` : le placement par côté déclaré relit les participants juste
        // après leur création (spec 2026-08-15). Aucun participant remonté ⇒ il ne fait rien.
        reservationParticipant: {
          deleteMany: jest.fn(), createMany: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]), update: jest.fn(),
        },
        reservation: { update: jest.fn().mockResolvedValue({ id: 'res-1', status: 'PENDING' }) },
      };
      (prismaMock.$transaction as jest.Mock).mockImplementation(async (fn: any) => fn(tx));

      await service.applyHoldSetup('res-1', 'user-1', {
        partnerUserIds: ['user-2'], visibility: 'PUBLIC',
        targetLevelMin: 3, targetLevelMax: 5,
      });

      expect(tx.reservationParticipant.deleteMany).toHaveBeenCalledWith({ where: { reservationId: 'res-1' } });
      expect(tx.reservationParticipant.createMany).toHaveBeenCalled();
      expect(tx.reservationParticipant.createMany.mock.calls[0][0].data).toHaveLength(2);
      expect(tx.reservationParticipant.createMany.mock.calls[0][0].data[0]).toMatchObject({ isOrganizer: true });
      expect(tx.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'res-1' },
        data: expect.objectContaining({ visibility: 'PUBLIC', targetLevelMin: 3, targetLevelMax: 5 }),
      }));
    });

    it('transmet competitive à update', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(baseReservation as any);
      prismaMock.clubMembership.findMany.mockResolvedValue([] as any);
      const tx = {
        reservationParticipant: { deleteMany: jest.fn(), createMany: jest.fn(), findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
        reservation: { update: jest.fn().mockResolvedValue({ id: 'res-1' }) },
      };
      (prismaMock.$transaction as jest.Mock).mockImplementation(async (fn: any) => fn(tx));

      await service.applyHoldSetup('res-1', 'user-1', { visibility: 'PUBLIC', competitive: false });

      expect(tx.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ competitive: false }),
      }));
    });

    it('persiste les équipes fournies (padel double)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(baseReservation as any);
      prismaMock.clubMembership.findMany.mockResolvedValue(
        [{ userId: 'user-2' }, { userId: 'user-3' }, { userId: 'user-4' }] as any,
      );
      const tx = {
        reservationParticipant: {
          deleteMany: jest.fn(),
          createMany: jest.fn(),
          findMany: jest.fn().mockResolvedValue([
            { id: 'p-org', userId: 'user-1' },
            { id: 'p-2',   userId: 'user-2' },
            { id: 'p-3',   userId: 'user-3' },
            { id: 'p-4',   userId: 'user-4' },
          ]),
          update: jest.fn(),
        },
        reservation: { update: jest.fn().mockResolvedValue({ id: 'res-1', status: 'PENDING' }) },
      };
      (prismaMock.$transaction as jest.Mock).mockImplementation(async (fn: any) => fn(tx));

      await service.applyHoldSetup('res-1', 'user-1', {
        partnerUserIds: ['user-2', 'user-3', 'user-4'], visibility: 'PUBLIC',
        teams: { 'user-1': 1, 'user-2': 2, 'user-3': 1, 'user-4': 2 },
      });

      // best-effort : un update par participant, p-2 (user-2) → équipe 2.
      expect(tx.reservationParticipant.update).toHaveBeenCalledWith({ where: { id: 'p-2' }, data: { team: 2 } });
      expect(tx.reservationParticipant.update).toHaveBeenCalledWith({ where: { id: 'p-3' }, data: { team: 1 } });
    });

    it('persiste les places fournies (slots best-effort : valide gardé, invalide ignoré, jamais d\'échec)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(baseReservation as any);
      prismaMock.clubMembership.findMany.mockResolvedValue(
        [{ userId: 'user-2' }, { userId: 'user-3' }, { userId: 'user-4' }] as any,
      );
      const tx = {
        reservationParticipant: {
          deleteMany: jest.fn(),
          createMany: jest.fn(),
          findMany: jest.fn().mockResolvedValue([
            { id: 'p-org', userId: 'user-1' },
            { id: 'p-2',   userId: 'user-2' },
            { id: 'p-3',   userId: 'user-3' },
            { id: 'p-4',   userId: 'user-4' },
          ]),
          update: jest.fn(),
        },
        reservation: { update: jest.fn().mockResolvedValue({ id: 'res-1', status: 'PENDING' }) },
      };
      (prismaMock.$transaction as jest.Mock).mockImplementation(async (fn: any) => fn(tx));

      await service.applyHoldSetup('res-1', 'user-1', {
        partnerUserIds: ['user-2', 'user-3', 'user-4'], visibility: 'PUBLIC',
        teams: { 'user-1': 1, 'user-2': 1, 'user-3': 2, 'user-4': 2 },
        // double → half = 2 : 5 et -1 hors [0, 2[ → ignorés (team seule persistée)
        slots: { 'user-1': 0, 'user-2': 1, 'user-3': 5, 'user-4': -1 },
      });

      expect(tx.reservationParticipant.update).toHaveBeenCalledWith({ where: { id: 'p-org' }, data: { team: 1, slot: 0 } });
      expect(tx.reservationParticipant.update).toHaveBeenCalledWith({ where: { id: 'p-2' }, data: { team: 1, slot: 1 } });
      expect(tx.reservationParticipant.update).toHaveBeenCalledWith({ where: { id: 'p-3' }, data: { team: 2 } });
      expect(tx.reservationParticipant.update).toHaveBeenCalledWith({ where: { id: 'p-4' }, data: { team: 2 } });
    });

    it('hors padel : ignore la fourchette de niveau (targetLevel forcé à null)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        ...baseReservation,
        resource: { clubId: 'club-1', attributes: { format: 'double' }, clubSport: { sport: { key: 'tennis' } } },
      } as any);
      prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'user-2' }] as any);
      const tx = {
        // `findMany`/`update` : le placement par côté déclaré relit les participants juste
        // après leur création (spec 2026-08-15). Aucun participant remonté ⇒ il ne fait rien.
        reservationParticipant: {
          deleteMany: jest.fn(), createMany: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]), update: jest.fn(),
        },
        reservation: { update: jest.fn().mockResolvedValue({ id: 'res-1', status: 'PENDING' }) },
      };
      (prismaMock.$transaction as jest.Mock).mockImplementation(async (fn: any) => fn(tx));

      // visibilité PRIVATE : PUBLIC est désormais réservé au padel (OPEN_MATCH_PADEL_ONLY,
      // testé à part) ; ici on isole le comportement « hors padel → niveau forcé à null ».
      await service.applyHoldSetup('res-1', 'user-1', {
        partnerUserIds: ['user-2'], visibility: 'PRIVATE',
        targetLevelMin: 3, targetLevelMax: 5,
      });

      expect(tx.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'res-1' },
        data: expect.objectContaining({ visibility: 'PRIVATE', targetLevelMin: null, targetLevelMax: null }),
      }));
    });

    it('rejette TOO_MANY_PLAYERS au-delà de la capacité du terrain', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(baseReservation as any);
      prismaMock.clubMembership.findMany.mockResolvedValue(
        [{ userId: 'u2' }, { userId: 'u3' }, { userId: 'u4' }, { userId: 'u5' }] as any,
      );
      await expect(service.applyHoldSetup('res-1', 'user-1', {
        partnerUserIds: ['u2', 'u3', 'u4', 'u5'],
      })).rejects.toThrow('TOO_MANY_PLAYERS');
    });

    // Simple ou double (2026-09-28) : tennis, badminton, pickleball se jouent à 2 ou à 4 sur le
    // même court. Le choix du joueur fixe la capacité, donc le prix d'une place.
    describe('simple ou double', () => {
      const tennis = (over: Record<string, unknown> = {}) => ({
        ...baseReservation, totalPrice: 10, playFormat: 'SINGLE',
        resource: { clubId: 'club-1', attributes: null, clubSport: { sport: { key: 'tennis' } }, club: { levelSystemEnabled: true } },
        ...over,
      });
      const txFor = () => ({
        reservationParticipant: { deleteMany: jest.fn(), createMany: jest.fn(), findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
        reservation: { update: jest.fn().mockResolvedValue({ id: 'res-1' }) },
      });

      it('DOUBLE sur un court à 10 € : la place vaut 2,50 €, l’organisateur porte les 3 autres', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(tennis() as any);
        prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'user-2' }] as any);
        const tx = txFor();
        (prismaMock.$transaction as jest.Mock).mockImplementation(async (fn: any) => fn(tx));

        await service.applyHoldSetup('res-1', 'user-1', { partnerUserIds: ['user-2'], playFormat: 'DOUBLE' });

        const rows = tx.reservationParticipant.createMany.mock.calls[0][0].data;
        expect(rows.map((r: any) => Number(r.share))).toEqual([7.5, 2.5]);
        expect(tx.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({ playFormat: 'DOUBLE' }),
        }));
      });

      it('sans choix, garde le format posé à la tenue de place (SINGLE : 5 € la place)', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(tennis() as any);
        prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'user-2' }] as any);
        const tx = txFor();
        (prismaMock.$transaction as jest.Mock).mockImplementation(async (fn: any) => fn(tx));

        await service.applyHoldSetup('res-1', 'user-1', { partnerUserIds: ['user-2'] });

        const rows = tx.reservationParticipant.createMany.mock.calls[0][0].data;
        expect(rows.map((r: any) => Number(r.share))).toEqual([5, 5]);
      });

      it('SINGLE refuse un 3ᵉ joueur (TOO_MANY_PLAYERS)', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(tennis() as any);
        prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'u2' }, { userId: 'u3' }] as any);
        await expect(service.applyHoldSetup('res-1', 'user-1', { partnerUserIds: ['u2', 'u3'], playFormat: 'SINGLE' }))
          .rejects.toThrow('TOO_MANY_PLAYERS');
      });

      it('refuse un choix sur le padel (VALIDATION_ERROR)', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(baseReservation as any);
        await expect(service.applyHoldSetup('res-1', 'user-1', { playFormat: 'SINGLE' }))
          .rejects.toThrow('VALIDATION_ERROR');
      });

      it('refuse DOUBLE sur un court « single » (VALIDATION_ERROR)', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(tennis({
          resource: { clubId: 'club-1', attributes: { format: 'single' }, clubSport: { sport: { key: 'tennis' } }, club: { levelSystemEnabled: true } },
        }) as any);
        await expect(service.applyHoldSetup('res-1', 'user-1', { playFormat: 'DOUBLE' }))
          .rejects.toThrow('VALIDATION_ERROR');
      });
    });

    it('refuse si la résa n est pas PENDING', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...baseReservation, status: 'CONFIRMED' } as any);
      await expect(service.applyHoldSetup('res-1', 'user-1', { visibility: 'PRIVATE' }))
        .rejects.toThrow('RESERVATION_NOT_PENDING');
    });

    it('refuse si la résa appartient à un autre joueur', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...baseReservation, userId: 'other' } as any);
      await expect(service.applyHoldSetup('res-1', 'user-1', { visibility: 'PRIVATE' }))
        .rejects.toThrow('UNAUTHORIZED');
    });

    it('refuse si la résa est introuvable', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(null as any);
      await expect(service.applyHoldSetup('res-1', 'user-1', { visibility: 'PRIVATE' }))
        .rejects.toThrow('RESERVATION_NOT_FOUND');
    });

    // Depuis le 2026-08-22 le TENNIS a des parties ouvertes (`sportHasOpenMatches`) : le refus
    // ne porte plus sur « pas du padel » mais sur « pas un sport à parties ouvertes ». Le code
    // d'erreur historique est conservé, les clients le mappent déjà.
    it('refuse une partie ouverte (PUBLIC) sur un sport sans parties ouvertes', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        ...baseReservation,
        resource: { clubId: 'club-1', attributes: { format: 'double' }, clubSport: { sport: { key: 'badminton' } } },
      } as any);
      prismaMock.clubMembership.findMany.mockResolvedValue([] as any);
      await expect(
        service.applyHoldSetup('res-1', 'user-1', { visibility: 'PUBLIC' }),
      ).rejects.toThrow('OPEN_MATCH_PADEL_ONLY');
    });

    it('autorise une partie privée (PRIVATE) sur un court non-padel', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        ...baseReservation,
        resource: { clubId: 'club-1', attributes: { format: 'double' }, clubSport: { sport: { key: 'tennis' } } },
      } as any);
      prismaMock.clubMembership.findMany.mockResolvedValue([] as any);
      const tx = {
        // `findMany`/`update` : le placement par côté déclaré relit les participants juste
        // après leur création (spec 2026-08-15). Aucun participant remonté ⇒ il ne fait rien.
        reservationParticipant: {
          deleteMany: jest.fn(), createMany: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]), update: jest.fn(),
        },
        reservation: { update: jest.fn().mockResolvedValue({ id: 'res-1', status: 'PENDING' }) },
      };
      (prismaMock.$transaction as jest.Mock).mockImplementation(async (fn: any) => fn(tx));
      await expect(
        service.applyHoldSetup('res-1', 'user-1', { visibility: 'PRIVATE' }),
      ).resolves.toMatchObject({ id: 'res-1' });
    });

    // Le cœur du lot « cherche un partenaire au tennis » : PUBLIC accepté, mais NI fourchette
    // de niveau NI genre — les deux restent padel (le Glicko ne note pas le tennis, et « mixte »
    // sur un simple mettrait l'homme et la femme face à face).
    it('autorise une partie ouverte (PUBLIC) au TENNIS, sans niveau ni genre', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({
        ...baseReservation,
        resource: {
          clubId: 'club-1', attributes: { format: 'double' },
          clubSport: { sport: { key: 'tennis' } },
          club: { levelSystemEnabled: true },
        },
      } as any);
      prismaMock.clubMembership.findMany.mockResolvedValue([] as any);
      const tx = {
        reservationParticipant: {
          deleteMany: jest.fn(), createMany: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]), update: jest.fn(),
        },
        reservation: { update: jest.fn().mockResolvedValue({ id: 'res-1', status: 'PENDING' }) },
      };
      (prismaMock.$transaction as jest.Mock).mockImplementation(async (fn: any) => fn(tx));

      await service.applyHoldSetup('res-1', 'user-1', {
        visibility: 'PUBLIC', targetLevelMin: 3, targetLevelMax: 5, matchGender: 'MIXED',
      });

      expect(tx.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          visibility: 'PUBLIC', targetLevelMin: null, targetLevelMax: null, matchGender: null,
        }),
      }));
    });

    it('écrit matchGender quand PUBLIC + padel (organisatrice femme)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(baseReservation as any);
      prismaMock.user.findMany.mockResolvedValue([{ id: 'user-1', sex: 'FEMALE' }] as any);
      const tx = {
        reservationParticipant: { deleteMany: jest.fn(), createMany: jest.fn(), findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
        reservation: { update: jest.fn().mockResolvedValue({ id: 'res-1' }) },
      };
      (prismaMock.$transaction as jest.Mock).mockImplementation(async (fn: any) => fn(tx));

      await service.applyHoldSetup('res-1', 'user-1', { visibility: 'PUBLIC', matchGender: 'WOMEN' });

      expect(tx.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ matchGender: 'WOMEN' }),
      }));
    });

    // Code DÉDIÉ (pas le conflit générique) : quand c'est l'organisateur lui-même qui ne
    // peut pas jouer une partie féminine, « les joueurs déjà présents ne correspondent
    // pas » ne lui dit rien — il est seul sur sa réservation.
    it('Féminine : organisateur homme refusé (GENDER_ORGANIZER_NOT_FEMALE)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(baseReservation as any);
      prismaMock.user.findMany.mockResolvedValue([{ id: 'user-1', sex: 'MALE' }] as any);

      await expect(service.applyHoldSetup('res-1', 'user-1', { visibility: 'PUBLIC', matchGender: 'WOMEN' }))
        .rejects.toThrow('GENDER_ORGANIZER_NOT_FEMALE');
    });

    // (Le cas « organisatrice OK mais partenaire homme → conflit générique » est couvert au
    // niveau de la fonction pure, cf. matchTeams.test.ts — ici il ne testerait que le
    // mock Prisma de la validation des partenaires.)

    it('PRIVATE : matchGender forcé à null', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(baseReservation as any);
      const tx = {
        reservationParticipant: { deleteMany: jest.fn(), createMany: jest.fn(), findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
        reservation: { update: jest.fn().mockResolvedValue({ id: 'res-1' }) },
      };
      (prismaMock.$transaction as jest.Mock).mockImplementation(async (fn: any) => fn(tx));

      await service.applyHoldSetup('res-1', 'user-1', { visibility: 'PRIVATE', matchGender: 'WOMEN' });

      expect(tx.reservation.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ matchGender: null }),
      }));
    });
  });

  describe('parts d’une réservation privée — PAR PLACE (décision du 2026-09-28)', () => {
    it('divise par les PLACES du terrain : l’organisateur porte les places vides', async () => {
      // Padel double à 40 € : l'invité doit 10 €, l'organisateur 30 € (sa place + 2 vides).
      const svc = new ReservationService() as any;
      const rows = svc.splitShares('org', ['ami'], 4000, { capacity: 4, whole: false });
      expect(rows.map((r: any) => String(r.share))).toEqual(['30', '10']);
    });

    it('la part d’un invité ne bouge pas quand un autre arrive (l’ordre d’arrivée ne fait plus le prix)', async () => {
      const svc = new ReservationService() as any;
      const deux = svc.splitShares('org', ['a'], 4000, { capacity: 4, whole: false });
      const quatre = svc.splitShares('org', ['a', 'b', 'c'], 4000, { capacity: 4, whole: false });
      expect(String(deux[1].share)).toBe('10');
      expect(quatre.map((r: any) => String(r.share))).toEqual(['10', '10', '10', '10']);
    });

    it('l’organisateur garde le reste au centime', async () => {
      const svc = new ReservationService() as any;
      const rows = svc.splitShares('org', ['a', 'b'], 2000, { capacity: 3, whole: false });
      expect(rows.map((r: any) => String(r.share))).toEqual(['6.68', '6.66', '6.66']);
    });

    it('loué en entier (simulateur) : l’organisateur doit tout', async () => {
      const svc = new ReservationService() as any;
      const rows = svc.splitShares('org', ['a'], 4500, { capacity: 4, whole: true });
      expect(rows.map((r: any) => String(r.share))).toEqual(['45', '0']);
    });
  });
});

describe('cancelFutureReservationsForUser', () => {
  it('annule chaque résa future (CONFIRMED/PENDING) de l organisateur', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([
      { id: 'r1', resourceId: 'res-1', startTime: new Date(Date.now() + 86400000), endTime: new Date(Date.now() + 90000000), resource: { clubId: 'club-a' } },
      { id: 'r2', resourceId: 'res-2', startTime: new Date(Date.now() + 172800000), endTime: new Date(Date.now() + 176400000), resource: { clubId: 'club-b' } },
    ] as any);
    prismaMock.reservation.update.mockResolvedValue({ id: 'r1' } as any);

    const n = await new ReservationService().cancelFutureReservationsForUser('u1');
    expect(n).toBe(2);
    expect(prismaMock.reservation.update).toHaveBeenCalledTimes(2);
    expect(prismaMock.reservation.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: 'u1', status: { in: ['CONFIRMED', 'PENDING'] } }),
    }));
    // Résas dans deux clubs → les deux caches de disponibilités sont purgés.
    expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-a');
    expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-b');
  });
});

describe('placement par cote declare (spec 2026-08-15)', () => {
  let svc: ReservationService;
  beforeEach(() => {
    jest.clearAllMocks();
    svc = new ReservationService();
  });

  it('pose la place de chacun selon son cote a la creation (padel double)', async () => {
    // Organisateur qui joue a DROITE, partenaire qui joue a GAUCHE : l'organisateur doit
    // atterrir en D (slot 1) et non plus en G par defaut.
    prismaMock.reservationParticipant.findMany.mockResolvedValue([
      { id: 'p1', userId: 'orga', team: null, slot: null, user: { playingSide: 'RIGHT' } },
      { id: 'p2', userId: 'ami', team: null, slot: null, user: { playingSide: 'LEFT' } },
    ] as never);

    await svc.applySidePlacementForTest(prismaMock as never, 'r1', 'padel', 4);

    expect(prismaMock.reservationParticipant.update).toHaveBeenCalledWith({
      where: { id: 'p1' }, data: { team: 1, slot: 1 },
    });
    expect(prismaMock.reservationParticipant.update).toHaveBeenCalledWith({
      where: { id: 'p2' }, data: { team: 1, slot: 0 },
    });
  });

  it('ne touche a rien hors padel', async () => {
    prismaMock.reservationParticipant.findMany.mockResolvedValue([
      { id: 'p1', userId: 'orga', team: null, slot: null, user: { playingSide: 'LEFT' } },
    ] as never);
    await svc.applySidePlacementForTest(prismaMock as never, 'r1', 'tennis', 4);
    expect(prismaMock.reservationParticipant.update).not.toHaveBeenCalled();
  });

  it('ne touche a rien en padel single (pas de places G/D)', async () => {
    prismaMock.reservationParticipant.findMany.mockResolvedValue([
      { id: 'p1', userId: 'orga', team: null, slot: null, user: { playingSide: 'LEFT' } },
    ] as never);
    await svc.applySidePlacementForTest(prismaMock as never, 'r1', 'padel', 2);
    expect(prismaMock.reservationParticipant.update).not.toHaveBeenCalled();
  });

  it('respecte une place deja posee et place les autres autour', async () => {
    prismaMock.reservationParticipant.findMany.mockResolvedValue([
      { id: 'p1', userId: 'orga', team: 1, slot: 0, user: { playingSide: 'RIGHT' } },
      { id: 'p2', userId: 'ami', team: 1, slot: null, user: { playingSide: 'LEFT' } },
    ] as never);
    await svc.applySidePlacementForTest(prismaMock as never, 'r1', 'padel', 4);
    // p1 garde sa place posee (0) : on ne redeplace jamais un joueur deja place.
    expect(prismaMock.reservationParticipant.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'p1' } }),
    );
    expect(prismaMock.reservationParticipant.update).toHaveBeenCalledWith({
      where: { id: 'p2' }, data: { team: 1, slot: 1 },
    });
  });

  it('un joueur sans cote declare est place en dernier, apres ceux qui en ont un', async () => {
    prismaMock.reservationParticipant.findMany.mockResolvedValue([
      { id: 'p1', userId: 'peu-importe', team: null, slot: null, user: { playingSide: null } },
      { id: 'p2', userId: 'gaucher', team: null, slot: null, user: { playingSide: 'LEFT' } },
    ] as never);
    await svc.applySidePlacementForTest(prismaMock as never, 'r1', 'padel', 4);
    expect(prismaMock.reservationParticipant.update).toHaveBeenCalledWith({
      where: { id: 'p2' }, data: { team: 1, slot: 0 },
    });
    expect(prismaMock.reservationParticipant.update).toHaveBeenCalledWith({
      where: { id: 'p1' }, data: { team: 1, slot: 1 },
    });
  });
});

describe('changeReservationParticipant - place du remplace (spec 2026-08-15)', () => {
  let svc: ReservationService;
  const arrange = (participants: unknown[]) => {
    jest.clearAllMocks();
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'r1', userId: 'orga', type: 'COURT', totalPrice: new Prisma.Decimal(40),
      startTime: new Date(Date.now() + 3_600_000), endTime: new Date(Date.now() + 9_000_000),
      resource: {
        clubId: 'club-1', attributes: { format: 'double' },
        price: new Prisma.Decimal(40), offPeakPrice: null,
        club: { offPeakHours: null, timezone: 'Europe/Paris' },
      },
    } as never);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as never);
    prismaMock.reservationParticipant.findMany.mockResolvedValue(participants as never);
    // Lecture de la place sortante (classement argent / avantage) — `arrange` fait
    // `clearAllMocks`, le mock du describe parent ne survit donc pas jusqu'ici.
    prismaMock.reservationParticipant.findUnique.mockResolvedValue({
      id: 'p2', isOrganizer: false, payments: [],
    } as never);
    (prismaMock.$transaction as jest.Mock).mockImplementation(async (cb: any) => cb(prismaMock));
  };

  beforeEach(() => { svc = new ReservationService(); });

  it('le remplacant herite de la place et de l equipe du remplace', async () => {
    // Le remplace occupait l equipe 2, place D (slot 1).
    arrange([
      { id: 'p1', userId: 'orga', isOrganizer: true, team: 1, slot: 0 },
      { id: 'p2', userId: 'parti', isOrganizer: false, team: 2, slot: 1 },
    ]);

    await svc.changeReservationParticipant('r1', 'club-1', 'p2', 'nouveau');

    expect(prismaMock.reservationParticipant.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ team: 2, slot: 1 }) }),
    );
  });

  it('sans place explicite chez le remplace, on ne fige rien', async () => {
    arrange([
      { id: 'p1', userId: 'orga', isOrganizer: true, team: null, slot: null },
      { id: 'p2', userId: 'parti', isOrganizer: false, team: null, slot: null },
    ]);

    await svc.changeReservationParticipant('r1', 'club-1', 'p2', 'nouveau');

    expect(prismaMock.reservationParticipant.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.not.objectContaining({ slot: expect.anything() }) }),
    );
  });
});

describe('setMyReservationSlot - je change de cote (spec 2026-08-15)', () => {
  let svc: ReservationService;
  const arrange = (parts: unknown[], over: Record<string, unknown> = {}) => {
    jest.clearAllMocks();
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'r1', startTime: new Date(Date.now() + 3_600_000),
      resource: { attributes: { format: 'double' }, clubSport: { sport: { key: 'padel' } } },
      participants: parts,
      ...over,
    } as never);
    prismaMock.reservationParticipant.findMany.mockResolvedValue(parts as never);
    (prismaMock.$transaction as jest.Mock).mockImplementation(async (cb: any) => cb(prismaMock));
  };

  beforeEach(() => { svc = new ReservationService(); });

  it('deplace le joueur vers une place libre de son equipe', async () => {
    arrange([{ id: 'p1', userId: 'moi', team: 1, slot: 0 }]);
    await svc.setMyReservationSlot('r1', 'moi', 1);
    expect(prismaMock.reservationParticipant.update).toHaveBeenCalledWith({
      where: { id: 'p1' }, data: { team: 1, slot: 1 },
    });
  });

  it('echange avec le partenaire quand la place est occupee', async () => {
    arrange([
      { id: 'p1', userId: 'moi', team: 1, slot: 0 },
      { id: 'p2', userId: 'partenaire', team: 1, slot: 1 },
    ]);
    await svc.setMyReservationSlot('r1', 'moi', 1);
    expect(prismaMock.reservationParticipant.update).toHaveBeenCalledWith({
      where: { id: 'p1' }, data: { team: 1, slot: 1 },
    });
    expect(prismaMock.reservationParticipant.update).toHaveBeenCalledWith({
      where: { id: 'p2' }, data: { team: 1, slot: 0 },
    });
  });

  it('ne touche JAMAIS a l equipe adverse', async () => {
    arrange([
      { id: 'p1', userId: 'moi', team: 1, slot: 0 },
      { id: 'p3', userId: 'adversaire', team: 2, slot: 1 },
    ]);
    await svc.setMyReservationSlot('r1', 'moi', 1);
    const updates = (prismaMock.reservationParticipant.update as jest.Mock).mock.calls;
    const adverse = updates.find((c) => c[0].where.id === 'p3');
    expect(adverse[0].data.team).toBe(2);
    expect(adverse[0].data.slot).toBe(1);
  });

  it('refuse un non-participant', async () => {
    arrange([{ id: 'p1', userId: 'moi', team: 1, slot: 0 }]);
    await expect(svc.setMyReservationSlot('r1', 'intrus', 1)).rejects.toThrow('NOT_A_PARTICIPANT');
  });

  it('refuse une place hors plage', async () => {
    arrange([{ id: 'p1', userId: 'moi', team: 1, slot: 0 }]);
    await expect(svc.setMyReservationSlot('r1', 'moi', 5)).rejects.toThrow('TEAM_INVALID');
  });

  it('refuse une partie deja commencee', async () => {
    arrange([{ id: 'p1', userId: 'moi', team: 1, slot: 0 }], { startTime: new Date(Date.now() - 60_000) });
    await expect(svc.setMyReservationSlot('r1', 'moi', 1)).rejects.toThrow('MATCH_IN_PAST');
  });

  it('refuse hors padel', async () => {
    jest.clearAllMocks();
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'r1', startTime: new Date(Date.now() + 3_600_000),
      resource: { attributes: { format: 'double' }, clubSport: { sport: { key: 'tennis' } } },
      participants: [{ id: 'p1', userId: 'moi', team: 1, slot: 0 }],
    } as never);
    await expect(svc.setMyReservationSlot('r1', 'moi', 1)).rejects.toThrow('SLOT_NOT_APPLICABLE');
  });

  it('ne fait rien quand le joueur est deja a la place demandee', async () => {
    arrange([{ id: 'p1', userId: 'moi', team: 1, slot: 1 }]);
    await svc.setMyReservationSlot('r1', 'moi', 1);
    expect(prismaMock.reservationParticipant.update).not.toHaveBeenCalled();
  });
});
