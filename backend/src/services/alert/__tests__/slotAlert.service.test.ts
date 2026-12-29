import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';

const dispatchMock = jest.fn();
jest.mock('../../notification/dispatcher', () => ({ dispatch: (...a: unknown[]) => dispatchMock(...a) }));

import { SlotAlertService } from '../slotAlert.service';

const ROW = {
  id: 'sa1', recurring: false,
  windowStart: new Date('2026-08-14T16:00:00Z'), windowEnd: new Date('2026-08-14T19:00:00Z'),
  daysOfWeek: [], fromHm: null, toHm: null, endsAt: null,
};

// ⚠️ Décor DATÉ au 2026-08-14, cf. le même filet en tête de `matchAlert.service.test.ts` :
// sans horloge figée, `create` refuse la fenêtre le lendemain et la suite rougit toute seule.
beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-08-13T09:00:00Z'));
});
afterEach(() => { jest.useRealTimers(); });

describe('SlotAlertService — create (ponctuelle)', () => {
  let service: SlotAlertService;
  beforeEach(() => {
    service = new SlotAlertService();
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE', timezone: 'Europe/Paris' } as never);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as never);
    prismaMock.slotAlert.count.mockResolvedValue(0 as never);
  });

  it('convertit la fenêtre locale du club en UTC', async () => {
    prismaMock.slotAlert.create.mockResolvedValue(ROW as never);

    const created = await service.create('arena', 'u1', { date: '2026-08-14', from: '18:00', to: '21:00' });

    expect(prismaMock.slotAlert.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId: 'u1', clubId: 'club-demo', recurring: false,
        windowStart: new Date('2026-08-14T16:00:00.000Z'),
        windowEnd: new Date('2026-08-14T19:00:00.000Z'),
      }),
    }));
    expect(created).toEqual({
      id: 'sa1', recurring: false,
      windowStart: '2026-08-14T16:00:00.000Z', windowEnd: '2026-08-14T19:00:00.000Z',
      daysOfWeek: [], fromHm: null, toHm: null, endsAt: null,
    });
  });

  it('refuse une fenêtre inversée', async () => {
    await expect(service.create('arena', 'u1', { date: '2026-08-14', from: '21:00', to: '18:00' }))
      .rejects.toThrow('ALERT_WINDOW_INVALID');
  });

  it('refuse une fenêtre déjà passée', async () => {
    await expect(service.create('arena', 'u1', { date: '2020-01-01', from: '18:00', to: '21:00' }))
      .rejects.toThrow('ALERT_WINDOW_INVALID');
  });

  it('refuse au-delà du quota de 3 ponctuelles, avec un code PROPRE', async () => {
    prismaMock.slotAlert.count.mockResolvedValue(3 as never);
    await expect(service.create('arena', 'u1', { date: '2026-08-14', from: '18:00', to: '21:00' }))
      .rejects.toThrow('SLOT_ALERT_LIMIT_REACHED');
  });

  it('refuse un club inconnu ou inactif', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as never);
    await expect(service.create('nope', 'u1', { date: '2026-08-14', from: '18:00', to: '21:00' }))
      .rejects.toThrow('CLUB_NOT_FOUND');
  });

  it('refuse un membre BLOQUÉ', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'BLOCKED' } as never);
    await expect(service.create('arena', 'u1', { date: '2026-08-14', from: '18:00', to: '21:00' }))
      .rejects.toThrow('MEMBERSHIP_BLOCKED');
  });
});

describe('SlotAlertService — create (récurrente)', () => {
  let service: SlotAlertService;
  beforeEach(() => {
    service = new SlotAlertService();
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE', timezone: 'Europe/Paris' } as never);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as never);
    prismaMock.slotAlert.count.mockResolvedValue(0 as never);
    prismaMock.slotAlert.create.mockResolvedValue({
      id: 'sa2', recurring: true, windowStart: null, windowEnd: null,
      daysOfWeek: [1, 3], fromHm: '18:00', toHm: '21:00', endsAt: null,
    } as never);
  });

  it('trie et dédoublonne les jours, stocke les heures locales telles quelles', async () => {
    await service.create('arena', 'u1', { recurring: true, daysOfWeek: [3, 1, 3], from: '18:00', to: '21:00' });
    expect(prismaMock.slotAlert.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ recurring: true, daysOfWeek: [1, 3], fromHm: '18:00', toHm: '21:00', endsAt: null }),
    }));
  });

  it('refuse une liste de jours vide ou hors 1..7', async () => {
    await expect(service.create('arena', 'u1', { recurring: true, daysOfWeek: [], from: '18:00', to: '21:00' }))
      .rejects.toThrow('ALERT_DAYS_INVALID');
    await expect(service.create('arena', 'u1', { recurring: true, daysOfWeek: [0], from: '18:00', to: '21:00' }))
      .rejects.toThrow('ALERT_DAYS_INVALID');
  });

  it("refuse une date de fin passée ou au-delà d'un an", async () => {
    await expect(service.create('arena', 'u1', { recurring: true, daysOfWeek: [1], from: '18:00', to: '21:00', endsAt: '2020-01-01' }))
      .rejects.toThrow('ALERT_END_DATE_INVALID');
  });

  it('refuse au-delà du quota de 2 récurrentes, avec un code PROPRE et DISTINCT', async () => {
    prismaMock.slotAlert.count.mockResolvedValue(2 as never);
    await expect(service.create('arena', 'u1', { recurring: true, daysOfWeek: [1], from: '18:00', to: '21:00' }))
      .rejects.toThrow('RECURRING_SLOT_ALERT_LIMIT_REACHED');
  });

  it('les deux compteurs sont INDÉPENDANTS : la requête de quota filtre sur `recurring`', async () => {
    await service.create('arena', 'u1', { recurring: true, daysOfWeek: [1], from: '18:00', to: '21:00' });
    expect(prismaMock.slotAlert.count).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ recurring: true }),
    }));
  });
});

describe('SlotAlertService — liste, suppression, purges', () => {
  let service: SlotAlertService;
  beforeEach(() => {
    service = new SlotAlertService();
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE', timezone: 'Europe/Paris' } as never);
  });

  it('ne liste que les alertes encore actives du joueur sur ce club', async () => {
    prismaMock.slotAlert.findMany.mockResolvedValue([ROW] as never);
    const rows = await service.listMine('arena', 'u1');
    expect(rows).toHaveLength(1);
    const where = (prismaMock.slotAlert.findMany as jest.Mock).mock.calls[0][0].where;
    expect(where.clubId).toBe('club-demo');
    expect(where.userId).toBe('u1');
  });

  it("la suppression est bornée au joueur ET au club (pas d'alerte d'autrui)", async () => {
    prismaMock.slotAlert.deleteMany.mockResolvedValue({ count: 1 } as never);
    await service.remove('arena', 'u1', 'sa1');
    expect(prismaMock.slotAlert.deleteMany).toHaveBeenCalledWith({
      where: { id: 'sa1', userId: 'u1', clubId: 'club-demo' },
    });
  });

  it('purgeExpired ne touche JAMAIS une récurrente sans date de fin', async () => {
    prismaMock.slotAlert.deleteMany.mockResolvedValue({ count: 2 } as never);
    await service.purgeExpired();
    const where = (prismaMock.slotAlert.deleteMany as jest.Mock).mock.calls[0][0].where;
    // Les deux branches ciblent une borne `lt` : Prisma exclut naturellement les NULL.
    expect(where.OR).toEqual([
      { recurring: false, windowEnd: { lt: expect.any(Date) } },
      { recurring: true, endsAt: { lt: expect.any(Date) } },
    ]);
  });

  it('purgeStaleHits borne les traces à 30 jours après le créneau', async () => {
    prismaMock.slotAlertHit.deleteMany.mockResolvedValue({ count: 5 } as never);
    const before = Date.now();
    await service.purgeStaleHits();
    const cutoff = (prismaMock.slotAlertHit.deleteMany as jest.Mock).mock.calls[0][0].where.startTime.lt as Date;
    const ageDays = (before - cutoff.getTime()) / 86_400_000;
    expect(ageDays).toBeGreaterThan(29.9);
    expect(ageDays).toBeLessThan(30.1);
  });
});
