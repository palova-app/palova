import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';

// Mocks module-scoped STABLES (réutilisés par le describe matchAndNotify de la Task 3) :
// le service fait `new RatingService()` en interne → il FAUT que la factory renvoie
// toujours la même fn, sinon on ne peut pas piloter les niveaux depuis les tests.
const dispatchMock = jest.fn();
const getLevelsBySportMock = jest.fn();
jest.mock('../../notification/dispatcher', () => ({ dispatch: (...a: unknown[]) => dispatchMock(...a) }));
jest.mock('../../rating/rating.service', () => ({
  RatingService: jest.fn().mockImplementation(() => ({ getLevelsBySport: getLevelsBySportMock })),
}));

import { MatchAlertService } from '../matchAlert.service';

const CLUB = { id: 'club-demo', status: 'ACTIVE' } as any;

// ⚠️ Le décor de tout ce fichier est DATÉ : fenêtres et partie du vendredi 2026-08-14 (18h30
// heure de Paris). Sans horloge figée, la suite verdit jusqu'à cette date puis rougit d'elle-même
// le lendemain — `create` refuse une fenêtre déjà passée et `matchAndNotify` rend `[]` sur une
// partie déjà commencée. C'est arrivé le 2026-08-15 : 17 tests rouges d'un coup, sans qu'une
// seule ligne de code métier ait bougé. L'horloge est posée la VEILLE du décor.
// Même convention que `slotAlert.notify.test.ts`, rétablissement porté par le CYCLE (jamais par
// le corps d'un test, qui ne le rejouerait pas s'il meurt en route).
beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-08-13T09:00:00Z'));
});
afterEach(() => { jest.useRealTimers(); });

describe('MatchAlertService — create (ponctuelle)', () => {
  let service: MatchAlertService;
  beforeEach(() => {
    service = new MatchAlertService();
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE', timezone: 'Europe/Paris', levelSystemEnabled: true } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.matchAlert.count.mockResolvedValue(0 as any);
  });

  it('crée une alerte : convertit la fenêtre locale en UTC (fuseau du club)', async () => {
    prismaMock.matchAlert.create.mockResolvedValue({
      id: 'a1', recurring: false,
      windowStart: new Date('2026-08-14T16:00:00Z'), windowEnd: new Date('2026-08-14T19:00:00Z'),
      daysOfWeek: [], fromHm: null, toHm: null, endsAt: null,
      targetLevelMin: null, targetLevelMax: null,
    } as any);

    const created = await service.create('arena', 'u1', { date: '2026-08-14', from: '18:00', to: '21:00' });

    expect(prismaMock.matchAlert.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId: 'u1', clubId: 'club-demo', recurring: false,
        windowStart: new Date('2026-08-14T16:00:00.000Z'),
        windowEnd: new Date('2026-08-14T19:00:00.000Z'),
      }),
    }));
    expect(created).toEqual({
      id: 'a1', recurring: false,
      windowStart: '2026-08-14T16:00:00.000Z', windowEnd: '2026-08-14T19:00:00.000Z',
      daysOfWeek: [], fromHm: null, toHm: null, endsAt: null,
      targetLevelMin: null, targetLevelMax: null,
    });
  });

  it('refuse une fenêtre inversée (to <= from)', async () => {
    await expect(service.create('arena', 'u1', { date: '2026-08-14', from: '21:00', to: '18:00' }))
      .rejects.toThrow('ALERT_WINDOW_INVALID');
  });

  it('refuse une fenêtre déjà passée', async () => {
    await expect(service.create('arena', 'u1', { date: '2020-01-01', from: '18:00', to: '21:00' }))
      .rejects.toThrow('ALERT_WINDOW_INVALID');
  });

  it('refuse au-delà de 3 alertes ponctuelles actives (quota abaissé de 5 à 3)', async () => {
    prismaMock.matchAlert.count.mockResolvedValue(3 as any);
    await expect(service.create('arena', 'u1', { date: '2026-08-14', from: '18:00', to: '21:00' }))
      .rejects.toThrow('ALERT_LIMIT_REACHED');
    expect(prismaMock.matchAlert.count).toHaveBeenCalledWith({
      where: { userId: 'u1', clubId: 'club-demo', recurring: false, windowEnd: { gt: expect.any(Date) } },
    });
  });

  it('refuse un membre BLOCKED', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'BLOCKED' } as any);
    await expect(service.create('arena', 'u1', { date: '2026-08-14', from: '18:00', to: '21:00' }))
      .rejects.toThrow('MEMBERSHIP_BLOCKED');
  });

  it('crée une alerte avec fourchette de niveau (stockée et renvoyée)', async () => {
    prismaMock.matchAlert.create.mockResolvedValue({
      id: 'a1', recurring: false,
      windowStart: new Date('2026-08-14T16:00:00Z'), windowEnd: new Date('2026-08-14T19:00:00Z'),
      daysOfWeek: [], fromHm: null, toHm: null, endsAt: null,
      targetLevelMin: 3, targetLevelMax: 6,
    } as any);

    const created = await service.create('arena', 'u1', { date: '2026-08-14', from: '18:00', to: '21:00', targetLevelMin: 3, targetLevelMax: 6 });

    expect(prismaMock.matchAlert.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ targetLevelMin: 3, targetLevelMax: 6 }),
    }));
    expect(created.targetLevelMin).toBe(3);
    expect(created.targetLevelMax).toBe(6);
  });

  it('refuse une fourchette de niveau invalide (une seule borne / hors 1–8 / min>max)', async () => {
    const base = { date: '2026-08-14', from: '18:00', to: '21:00' };
    await expect(service.create('arena', 'u1', { ...base, targetLevelMin: 3, targetLevelMax: null })).rejects.toThrow('ALERT_LEVEL_INVALID');
    await expect(service.create('arena', 'u1', { ...base, targetLevelMin: 0, targetLevelMax: 5 })).rejects.toThrow('ALERT_LEVEL_INVALID');
    await expect(service.create('arena', 'u1', { ...base, targetLevelMin: 6, targetLevelMax: 3 })).rejects.toThrow('ALERT_LEVEL_INVALID');
  });

  // Défense en profondeur : le client ne propose plus le critère de niveau sur un club sans
  // classement, mais un appel direct poserait un filtre que `matchAndNotify` ignore
  // (`matchOpenToAll` y est vrai) — l'alerte prendrait TOUT en prétendant filtrer.
  // On ignore la fourchette plutôt que de rejeter : l'alerte reste utile, seul son critère
  // impossible tombe.
  it('club sans classement : la fourchette est ignorée, l’alerte est créée sans elle', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE', timezone: 'Europe/Paris', levelSystemEnabled: false } as any);
    prismaMock.matchAlert.create.mockResolvedValue({
      id: 'a1', recurring: false,
      windowStart: new Date('2026-08-14T16:00:00Z'), windowEnd: new Date('2026-08-14T19:00:00Z'),
      daysOfWeek: [], fromHm: null, toHm: null, endsAt: null,
      targetLevelMin: null, targetLevelMax: null,
    } as any);

    await service.create('arena', 'u1', { date: '2026-08-14', from: '18:00', to: '21:00', targetLevelMin: 3, targetLevelMax: 6 });

    expect(prismaMock.matchAlert.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ targetLevelMin: null, targetLevelMax: null }),
    }));
  });

  // Une fourchette INVALIDE reste refusée avant même de regarder le club : on ne veut pas
  // qu'une désactivation transforme une erreur de saisie en silence.
  it('club sans classement : une fourchette invalide est quand même refusée', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE', timezone: 'Europe/Paris', levelSystemEnabled: false } as any);
    await expect(service.create('arena', 'u1', { date: '2026-08-14', from: '18:00', to: '21:00', targetLevelMin: 6, targetLevelMax: 3 }))
      .rejects.toThrow('ALERT_LEVEL_INVALID');
  });
});

describe('MatchAlertService — create (récurrente)', () => {
  let service: MatchAlertService;
  beforeEach(() => {
    service = new MatchAlertService();
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE', timezone: 'Europe/Paris', levelSystemEnabled: true } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.matchAlert.count.mockResolvedValue(0 as any);
  });

  it('crée une alerte récurrente sur plusieurs jours, triés lundi→dimanche', async () => {
    prismaMock.matchAlert.create.mockResolvedValue({
      id: 'a1', recurring: true, windowStart: null, windowEnd: null,
      daysOfWeek: [1, 3], fromHm: '08:00', toHm: '09:00', endsAt: null,
      targetLevelMin: null, targetLevelMax: null,
    } as any);

    const created = await service.create('arena', 'u1', { recurring: true, daysOfWeek: [3, 1], from: '08:00', to: '09:00' });

    expect(prismaMock.matchAlert.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId: 'u1', clubId: 'club-demo', recurring: true,
        daysOfWeek: [1, 3], fromHm: '08:00', toHm: '09:00', endsAt: null,
      }),
    }));
    expect(created).toEqual({
      id: 'a1', recurring: true, windowStart: null, windowEnd: null,
      daysOfWeek: [1, 3], fromHm: '08:00', toHm: '09:00', endsAt: null,
      targetLevelMin: null, targetLevelMax: null,
    });
  });

  it('dédoublonne les jours', async () => {
    prismaMock.matchAlert.create.mockResolvedValue({ id: 'a1', recurring: true, windowStart: null, windowEnd: null, daysOfWeek: [1], fromHm: '08:00', toHm: '09:00', endsAt: null, targetLevelMin: null, targetLevelMax: null } as any);
    await service.create('arena', 'u1', { recurring: true, daysOfWeek: [1, 1, 1], from: '08:00', to: '09:00' });
    expect(prismaMock.matchAlert.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ daysOfWeek: [1] }),
    }));
  });

  it('refuse une liste de jours vide', async () => {
    await expect(service.create('arena', 'u1', { recurring: true, daysOfWeek: [], from: '08:00', to: '09:00' }))
      .rejects.toThrow('ALERT_DAYS_INVALID');
  });

  it('refuse un jour hors 1–7', async () => {
    await expect(service.create('arena', 'u1', { recurring: true, daysOfWeek: [0], from: '08:00', to: '09:00' }))
      .rejects.toThrow('ALERT_DAYS_INVALID');
    await expect(service.create('arena', 'u1', { recurring: true, daysOfWeek: [8], from: '08:00', to: '09:00' }))
      .rejects.toThrow('ALERT_DAYS_INVALID');
  });

  it('refuse to <= from', async () => {
    await expect(service.create('arena', 'u1', { recurring: true, daysOfWeek: [1], from: '09:00', to: '08:00' }))
      .rejects.toThrow('ALERT_WINDOW_INVALID');
  });

  it('accepte une date de fin future', async () => {
    prismaMock.matchAlert.create.mockResolvedValue({
      id: 'a1', recurring: true, windowStart: null, windowEnd: null,
      daysOfWeek: [1], fromHm: '08:00', toHm: '09:00',
      endsAt: new Date('2026-09-30T21:59:59.999Z'), targetLevelMin: null, targetLevelMax: null,
    } as any);
    await service.create('arena', 'u1', { recurring: true, daysOfWeek: [1], from: '08:00', to: '09:00', endsAt: '2026-09-30' });
    expect(prismaMock.matchAlert.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ endsAt: expect.any(Date) }),
    }));
  });

  it('refuse une date de fin déjà passée', async () => {
    await expect(service.create('arena', 'u1', { recurring: true, daysOfWeek: [1], from: '08:00', to: '09:00', endsAt: '2020-01-01' }))
      .rejects.toThrow('ALERT_END_DATE_INVALID');
  });

  it('refuse une date de fin au-delà d\'un an', async () => {
    await expect(service.create('arena', 'u1', { recurring: true, daysOfWeek: [1], from: '08:00', to: '09:00', endsAt: '2028-01-01' }))
      .rejects.toThrow('ALERT_END_DATE_INVALID');
  });

  it('refuse au-delà de 2 alertes récurrentes actives', async () => {
    prismaMock.matchAlert.count.mockResolvedValue(2 as any);
    await expect(service.create('arena', 'u1', { recurring: true, daysOfWeek: [1], from: '08:00', to: '09:00' }))
      .rejects.toThrow('RECURRING_ALERT_LIMIT_REACHED');
    expect(prismaMock.matchAlert.count).toHaveBeenCalledWith({
      where: { userId: 'u1', clubId: 'club-demo', recurring: true, OR: [{ endsAt: null }, { endsAt: { gt: expect.any(Date) } }] },
    });
  });

  it('2 récurrentes actives n\'empêchent pas de créer une ponctuelle (quotas indépendants)', async () => {
    prismaMock.matchAlert.count.mockResolvedValue(2 as any); // 2 < plafond ponctuel (3) : passe
    prismaMock.matchAlert.create.mockResolvedValue({
      id: 'a1', recurring: false, windowStart: new Date('2026-08-14T16:00:00Z'), windowEnd: new Date('2026-08-14T19:00:00Z'),
      daysOfWeek: [], fromHm: null, toHm: null, endsAt: null, targetLevelMin: null, targetLevelMax: null,
    } as any);
    await expect(service.create('arena', 'u1', { date: '2026-08-14', from: '18:00', to: '21:00' })).resolves.toBeDefined();
  });
});

describe('MatchAlertService — listMine / remove', () => {
  let service: MatchAlertService;
  beforeEach(() => {
    service = new MatchAlertService();
    prismaMock.club.findUnique.mockResolvedValue(CLUB);
  });

  it('listMine renvoie ponctuelles et récurrentes actives', async () => {
    prismaMock.matchAlert.findMany.mockResolvedValue([
      { id: 'a1', recurring: false, windowStart: new Date('2026-08-14T16:00:00Z'), windowEnd: new Date('2026-08-14T19:00:00Z'), daysOfWeek: [], fromHm: null, toHm: null, endsAt: null, targetLevelMin: null, targetLevelMax: null },
      { id: 'a2', recurring: true, windowStart: null, windowEnd: null, daysOfWeek: [1], fromHm: '08:00', toHm: '09:00', endsAt: null, targetLevelMin: null, targetLevelMax: null },
    ] as any);

    const list = await service.listMine('arena', 'u1');

    expect(prismaMock.matchAlert.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        clubId: 'club-demo', userId: 'u1',
        OR: [
          { recurring: false, windowEnd: { gt: expect.any(Date) } },
          { recurring: true, OR: [{ endsAt: null }, { endsAt: { gt: expect.any(Date) } }] },
        ],
      },
      orderBy: { createdAt: 'asc' },
    }));
    expect(list).toHaveLength(2);
    expect(list[1]).toEqual({ id: 'a2', recurring: true, windowStart: null, windowEnd: null, daysOfWeek: [1], fromHm: '08:00', toHm: '09:00', endsAt: null, targetLevelMin: null, targetLevelMax: null });
  });

  it('remove ne supprime que sa propre alerte (idempotent)', async () => {
    prismaMock.matchAlert.deleteMany.mockResolvedValue({ count: 1 } as any);
    const r = await service.remove('arena', 'u1', 'a1');
    expect(prismaMock.matchAlert.deleteMany).toHaveBeenCalledWith({ where: { id: 'a1', userId: 'u1', clubId: 'club-demo' } });
    expect(r).toEqual({ ok: true });
  });
});

describe('MatchAlertService — purges', () => {
  let service: MatchAlertService;
  beforeEach(() => { service = new MatchAlertService(); });

  it('purgeExpired supprime les ponctuelles expirées et les récurrentes dont endsAt est dépassée (jamais celles à endsAt null)', async () => {
    prismaMock.matchAlert.deleteMany.mockResolvedValue({ count: 2 } as any);
    const count = await service.purgeExpired();
    expect(prismaMock.matchAlert.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { recurring: false, windowEnd: { lt: expect.any(Date) } },
          { recurring: true, endsAt: { lt: expect.any(Date) } },
        ],
      },
    });
    expect(count).toBe(2);
  });

  it('purgeStaleHits supprime les hits dont la partie est terminée depuis plus de 30 jours', async () => {
    prismaMock.matchAlertHit.deleteMany.mockResolvedValue({ count: 3 } as any);
    const count = await service.purgeStaleHits();
    expect(prismaMock.matchAlertHit.deleteMany).toHaveBeenCalledWith({
      where: { reservation: { endTime: { lt: expect.any(Date) } } },
    });
    expect(count).toBe(3);
  });
});

const CLUB_FULL = {
  id: 'club-demo', name: 'Padel Arena', slug: 'arena', logoUrl: null, accentColor: '#d6ff3f',
  timezone: 'Europe/Paris', address: null, city: null, contactPhone: null, contactEmail: null,
};

// Partie PUBLIC/CONFIRMED padel, format double (4 joueurs), 1 participant → 3 places.
// startTime 18:30, endTime 20:00 (heure du club Europe/Paris = UTC+2 → 16:30/18:00 UTC).
// Le select du matcheur charge resource.name + resource.club (EMAIL_CLUB_SELECT) → fixture complète.
function joinableMatch(overrides: Record<string, unknown> = {}) {
  return {
    id: 'res-1', status: 'CONFIRMED', visibility: 'PUBLIC',
    startTime: new Date('2026-08-14T16:30:00Z'), endTime: new Date('2026-08-14T18:00:00Z'),
    targetLevelMin: 2, targetLevelMax: 5,
    resource: { clubId: 'club-demo', name: 'Court 1', attributes: { format: 'double' }, club: CLUB_FULL, clubSport: { sport: { key: 'padel' } } },
    participants: [{ userId: 'orga' }],
    ...overrides,
  };
}
// Alerte de u1 couvrant 18:00–21:00 (club) = 16:00–19:00 UTC → contient la partie.
const alertRow = (id: string, userId: string) => ({
  id, userId, windowStart: new Date('2026-08-14T16:00:00Z'), windowEnd: new Date('2026-08-14T19:00:00Z'),
  targetLevelMin: null as number | null, targetLevelMax: null as number | null,
});
// Variante avec fourchette de niveau propre à l'alerte.
const rangedAlert = (id: string, userId: string, min: number, max: number) => ({ ...alertRow(id, userId), targetLevelMin: min, targetLevelMax: max });

describe('MatchAlertService.matchAndNotify', () => {
  let service: MatchAlertService;
  beforeEach(() => {
    service = new MatchAlertService();
    dispatchMock.mockReset().mockResolvedValue(undefined);
    getLevelsBySportMock.mockReset().mockResolvedValue({});
    prismaMock.reservation.findUnique.mockResolvedValue(joinableMatch() as any);
    prismaMock.matchAlert.findMany.mockResolvedValue([alertRow('a1', 'u1')] as any);
    prismaMock.matchAlertHit.findMany.mockResolvedValue([] as any);
    prismaMock.matchAlertHit.createMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'u1' }] as any);
    // Le matcheur charge firstName/email des destinataires retenus : renvoie un user par id demandé.
    prismaMock.user.findMany.mockImplementation((args: any) =>
      Promise.resolve((args.where.id.in as string[]).map((id) => ({ id, firstName: id, email: `${id}@x.fr` }))) as any);
  });

  it('notifie le titulaire d\'une alerte in-range et crée le hit', async () => {
    getLevelsBySportMock.mockResolvedValue({ 'u1:padel': { level: 3 } }); // dans [2,5]
    const notified = await service.matchAndNotify('res-1');
    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'u1', category: 'MY_GAMES', type: 'open_match.alert', clubId: 'club-demo',
    }));
    expect(prismaMock.matchAlertHit.createMany).toHaveBeenCalledWith(expect.objectContaining({
      data: [{ alertId: 'a1', reservationId: 'res-1' }], skipDuplicates: true,
    }));
    expect(notified).toEqual(['u1']);
  });

  it('la requête est bornée sur le DÉBUT de la partie, jamais sur sa fin', async () => {
    getLevelsBySportMock.mockResolvedValue({ 'u1:padel': { level: 3 } });
    await service.matchAndNotify('res-1');
    const where = (prismaMock.matchAlert.findMany as jest.Mock).mock.calls[0][0].where;
    // ⚠️ `gte: startTime` et non `gte: endTime` : une alerte retient ce qui COMMENCE dans sa
    // fenêtre. Avec l'ancienne borne, toute fenêtre plus courte que la partie était muette.
    expect(where.OR[0]).toEqual({
      recurring: false,
      windowStart: { lte: new Date('2026-08-14T16:30:00Z') },
      windowEnd: { gte: new Date('2026-08-14T16:30:00Z') },
    });
  });

  it("une fenêtre plus COURTE que la partie notifie quand même : seul le début compte", async () => {
    // Partie 18h30→20h locales, alerte 18h→19h : refusée sous l'ancienne contenance. C'est le
    // cas signalé par Emil (« 21h → 22h » pour une partie de 21h à 22h30), aggravé par le
    // plafond de la grille : aucune fenêtre ne pouvait couvrir une partie finissant tard.
    prismaMock.matchAlert.findMany.mockResolvedValue([{
      ...alertRow('a1', 'u1'),
      windowStart: new Date('2026-08-14T16:00:00Z'), // 18h
      windowEnd: new Date('2026-08-14T17:00:00Z'),   // 19h
    }] as any);
    getLevelsBySportMock.mockResolvedValue({ 'u1:padel': { level: 3 } });
    expect(await service.matchAndNotify('res-1')).toEqual(['u1']);
  });

  it('partie sans fourchette (ouverte à tous) → notifie même un joueur non calibré', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue(joinableMatch({ targetLevelMin: null, targetLevelMax: null }) as any);
    getLevelsBySportMock.mockResolvedValue({}); // niveau inconnu
    const notified = await service.matchAndNotify('res-1');
    expect(notified).toEqual(['u1']);
  });

  it('partie avec fourchette → exclut le niveau hors fourchette', async () => {
    getLevelsBySportMock.mockResolvedValue({ 'u1:padel': { level: 7 } }); // hors [2,5]
    const notified = await service.matchAndNotify('res-1');
    expect(dispatchMock).not.toHaveBeenCalled();
    expect(notified).toEqual([]);
  });

  it('exclut l\'organisateur / un participant déjà présent', async () => {
    prismaMock.matchAlert.findMany.mockResolvedValue([alertRow('a1', 'orga')] as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'orga' }] as any);
    getLevelsBySportMock.mockResolvedValue({ 'orga:padel': { level: 3 } });
    const notified = await service.matchAndNotify('res-1');
    expect(notified).toEqual([]);
  });

  it('exclut une alerte déjà notifiée (hit existant)', async () => {
    prismaMock.matchAlertHit.findMany.mockResolvedValue([{ alertId: 'a1' }] as any);
    getLevelsBySportMock.mockResolvedValue({ 'u1:padel': { level: 3 } });
    const notified = await service.matchAndNotify('res-1');
    expect(dispatchMock).not.toHaveBeenCalled();
    expect(notified).toEqual([]);
  });

  it('exclut un membre non ACTIVE (BLOCKED / absent de la requête ACTIVE)', async () => {
    prismaMock.clubMembership.findMany.mockResolvedValue([] as any); // aucun ACTIVE
    getLevelsBySportMock.mockResolvedValue({ 'u1:padel': { level: 3 } });
    const notified = await service.matchAndNotify('res-1');
    expect(notified).toEqual([]);
  });

  it('ne fait rien si la partie est complète', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue(joinableMatch({
      participants: [{ userId: 'a' }, { userId: 'b' }, { userId: 'c' }, { userId: 'd' }],
    }) as any);
    const notified = await service.matchAndNotify('res-1');
    expect(prismaMock.matchAlert.findMany).not.toHaveBeenCalled();
    expect(notified).toEqual([]);
  });

  it('ne fait rien pour une partie non joignable (PRIVATE / non-padel / passée)', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue(joinableMatch({ visibility: 'PRIVATE' }) as any);
    expect(await service.matchAndNotify('res-1')).toEqual([]);
    prismaMock.reservation.findUnique.mockResolvedValue(joinableMatch({ resource: { clubId: 'club-demo', attributes: { format: 'double' }, clubSport: { sport: { key: 'tennis' } } } }) as any);
    expect(await service.matchAndNotify('res-1')).toEqual([]);
    prismaMock.reservation.findUnique.mockResolvedValue(joinableMatch({ startTime: new Date('2000-01-01T10:00:00Z') }) as any);
    expect(await service.matchAndNotify('res-1')).toEqual([]);
  });

  it('un utilisateur avec 2 alertes couvrantes → notifié une seule fois, 2 hits', async () => {
    prismaMock.matchAlert.findMany.mockResolvedValue([alertRow('a1', 'u1'), alertRow('a2', 'u1')] as any);
    getLevelsBySportMock.mockResolvedValue({ 'u1:padel': { level: 3 } });
    const notified = await service.matchAndNotify('res-1');
    expect(dispatchMock).toHaveBeenCalledTimes(1);
    expect(prismaMock.matchAlertHit.createMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.arrayContaining([{ alertId: 'a1', reservationId: 'res-1' }, { alertId: 'a2', reservationId: 'res-1' }]),
    }));
    expect(notified).toEqual(['u1']);
  });

  it('best-effort : un échec de dispatch pour un destinataire ne casse pas les autres', async () => {
    prismaMock.matchAlert.findMany.mockResolvedValue([alertRow('a1', 'u1'), alertRow('a2', 'u2')] as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'u1' }, { userId: 'u2' }] as any);
    getLevelsBySportMock.mockResolvedValue({ 'u1:padel': { level: 3 }, 'u2:padel': { level: 3 } });
    dispatchMock.mockImplementation((a: { userId: string }) => a.userId === 'u1' ? Promise.reject(new Error('SMTP')) : Promise.resolve());
    const notified = await service.matchAndNotify('res-1');
    expect(dispatchMock).toHaveBeenCalledTimes(2);
    expect(notified).toContain('u2');
  });

  it('alerte AVEC fourchette chevauchant la partie → notifie (peu importe le niveau du joueur)', async () => {
    // Partie [2,5] × alerte [4,6] → se chevauchent. Niveau joueur inconnu → n'intervient pas.
    prismaMock.matchAlert.findMany.mockResolvedValue([rangedAlert('a1', 'u1', 4, 6)] as any);
    getLevelsBySportMock.mockResolvedValue({});
    const notified = await service.matchAndNotify('res-1');
    expect(notified).toEqual(['u1']);
  });

  it('alerte AVEC fourchette disjointe de la partie → ne notifie pas', async () => {
    // Partie [2,5] × alerte [6,8] → disjointes ; un niveau in-range ne compte pas (l'alerte a sa propre fourchette).
    prismaMock.matchAlert.findMany.mockResolvedValue([rangedAlert('a1', 'u1', 6, 8)] as any);
    getLevelsBySportMock.mockResolvedValue({ 'u1:padel': { level: 3 } });
    const notified = await service.matchAndNotify('res-1');
    expect(dispatchMock).not.toHaveBeenCalled();
    expect(notified).toEqual([]);
  });

  it('partie ouverte à tous + alerte AVEC fourchette → notifie (open-to-all prime)', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue(joinableMatch({ targetLevelMin: null, targetLevelMax: null }) as any);
    prismaMock.matchAlert.findMany.mockResolvedValue([rangedAlert('a1', 'u1', 6, 8)] as any);
    getLevelsBySportMock.mockResolvedValue({});
    const notified = await service.matchAndNotify('res-1');
    expect(notified).toEqual(['u1']);
  });
});

describe('MatchAlertService.matchAndNotify — alertes récurrentes', () => {
  let service: MatchAlertService;
  // joinableMatch() : startTime 2026-08-14T16:30Z = vendredi 18:30 Paris (été, UTC+2).
  const recurringRow = (id: string, userId: string, overrides: Record<string, unknown> = {}) => ({
    id, userId, targetLevelMin: null as number | null, targetLevelMax: null as number | null,
    recurring: true, daysOfWeek: [5], fromHm: '18:00', toHm: '21:00', endsAt: null as Date | null,
    ...overrides,
  });
  beforeEach(() => {
    service = new MatchAlertService();
    dispatchMock.mockReset().mockResolvedValue(undefined);
    getLevelsBySportMock.mockReset().mockResolvedValue({});
    prismaMock.reservation.findUnique.mockResolvedValue(joinableMatch() as any);
    prismaMock.matchAlertHit.findMany.mockResolvedValue([] as any);
    prismaMock.matchAlertHit.createMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'u1' }] as any);
    prismaMock.user.findMany.mockImplementation((args: any) =>
      Promise.resolve((args.where.id.in as string[]).map((id) => ({ id, firstName: id, email: `${id}@x.fr` }))) as any);
  });

  it('une récurrente couvrant le jour/heure de la partie notifie', async () => {
    prismaMock.matchAlert.findMany.mockResolvedValue([recurringRow('a1', 'u1')] as any);
    getLevelsBySportMock.mockResolvedValue({ 'u1:padel': { level: 3 } });
    const notified = await service.matchAndNotify('res-1');
    expect(notified).toEqual(['u1']);
    expect(prismaMock.matchAlertHit.createMany).toHaveBeenCalledWith(expect.objectContaining({
      data: [{ alertId: 'a1', reservationId: 'res-1' }],
    }));
  });

  it('mauvais jour de la semaine → ne notifie pas', async () => {
    prismaMock.matchAlert.findMany.mockResolvedValue([recurringRow('a1', 'u1', { daysOfWeek: [1] })] as any);
    getLevelsBySportMock.mockResolvedValue({ 'u1:padel': { level: 3 } });
    expect(await service.matchAndNotify('res-1')).toEqual([]);
    expect(dispatchMock).not.toHaveBeenCalled();
  });

  it('endsAt déjà dépassée à la date de CETTE partie → ne notifie pas', async () => {
    prismaMock.matchAlert.findMany.mockResolvedValue([recurringRow('a1', 'u1', { endsAt: new Date('2026-08-01T00:00:00Z') })] as any);
    getLevelsBySportMock.mockResolvedValue({ 'u1:padel': { level: 3 } });
    expect(await service.matchAndNotify('res-1')).toEqual([]);
  });

  it('une récurrente ET une ponctuelle couvrant la même partie pour le même joueur → une seule notification', async () => {
    prismaMock.matchAlert.findMany.mockResolvedValue([recurringRow('a1', 'u1'), alertRow('a2', 'u1')] as any);
    getLevelsBySportMock.mockResolvedValue({ 'u1:padel': { level: 3 } });
    const notified = await service.matchAndNotify('res-1');
    expect(dispatchMock).toHaveBeenCalledTimes(1);
    expect(notified).toEqual(['u1']);
    expect(prismaMock.matchAlertHit.createMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.arrayContaining([{ alertId: 'a1', reservationId: 'res-1' }, { alertId: 'a2', reservationId: 'res-1' }]),
    }));
  });
});
