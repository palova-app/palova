import path from 'path';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { prismaMock } from '../../../__mocks__/prisma';
import { seal } from '../../../utils/secretBox';

jest.mock('../../../email/notifications/access', () => ({ notifyAccessCode: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../../observability/reportError', () => ({ reportError: jest.fn() }));
import { notifyAccessCode } from '../../../email/notifications/access';
import { AccessControlService } from '../accessControl.service';
import { resetNeopTokens } from '../neopProvider';

// Hors de `src` : chargée à l'exécution, sinon la compilation du serveur l'embarquerait.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createFakeNeop, FAKE_LOGIN, FAKE_PASSWORD } = require(path.resolve(__dirname, '../../../../scripts/fake-neop/fakeNeop'));

/* Toute la chaîne contre la fausse serrure, en vrai HTTP ; seule la base est simulée (une
   réservation, son club et son accès, tenus en mémoire). */
const MIN = 60_000;
let fake: any; let server: Server;
let service: AccessControlService; let pending: Array<() => void>;
let resa: any; let config: any; let grant: any;

const view = () => ({ ...resa, resource: { name: 'Terrain 1', clubId: 'c1', club: { accessConfig: config } }, accessGrant: grant && { ...grant } });

beforeEach(async () => {
  process.env.ACCESS_CONTROL_ENABLED = 'true';
  process.env.ACCESS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  resetNeopTokens();
  (notifyAccessCode as jest.Mock).mockClear();
  fake = createFakeNeop({ codeDelayMs: 0 });
  await new Promise<void>((ok) => { server = fake.app.listen(0, '127.0.0.1', () => ok()); });
  process.env.NEOP_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/ext`;

  const start = Date.now() + 60 * MIN;
  resa = { id: 'r1', status: 'CONFIRMED', type: 'COURT', resourceId: 'court-1', startTime: new Date(start), endTime: new Date(start + 90 * MIN) };
  config = { mode: 'NEOP', neopLogin: FAKE_LOGIN, neopPasswordSealed: seal(FAKE_PASSWORD), staticCodeSealed: null, defaultAreaId: '101', courtAreas: { 'court-2': '102' } };
  grant = null;
  pending = [];
  service = new AccessControlService((fn) => { pending.push(fn); });

  prismaMock.reservation.findUnique.mockImplementation((async () => view()) as never);
  prismaMock.accessGrant.create.mockImplementation((async ({ data }: any) => {
    if (grant) throw Object.assign(new Error('unique'), { code: 'P2002' });
    grant = { id: 'g1', status: 'PENDING_CODE', areaId: null, externalId: null, codeSealed: null, validFrom: null, validTo: null, attempts: 0, nextAttemptAt: null, lastError: null, silent: false, ...data };
    return grant;
  }) as never);
  prismaMock.accessGrant.update.mockImplementation((async ({ data }: any) => Object.assign(grant, data)) as never);
  prismaMock.accessGrant.updateMany.mockImplementation((async ({ where, data }: any) => {
    if (where.OR && grant.lockedUntil && grant.lockedUntil >= new Date()) return { count: 0 };
    Object.assign(grant, data); return { count: 1 };
  }) as never);
});
afterEach(async () => {
  delete process.env.ACCESS_CONTROL_ENABLED; delete process.env.ACCESS_ENCRYPTION_KEY; delete process.env.NEOP_BASE_URL;
  server.closeAllConnections();
  await new Promise((ok) => server.close(ok));
});

/** Le délai avant de demander le code est écoulé. */
const codeDue = () => { grant.nextAttemptAt = new Date(Date.now() - 1); };
const book = async () => { await service.sync('r1'); codeDue(); await service.sync('r1'); };
const onLock = () => [...fake.state.accesses.values()] as Array<{ area: number; start: number; end: number; code: string }>;
const lastCode = () => (notifyAccessCode as jest.Mock).mock.calls.at(-1)?.[1] as string;
const at = (t: number) => { fake.state.clockOffsetMin = (t - Date.now()) / MIN; };

describe('du créneau réservé à la porte ouverte', () => {
  it('donne un code qui ouvre 15 min avant et jusqu\'à 10 min après, pas en dehors', async () => {
    await book();
    expect(grant.status).toBe('ACTIVE');
    expect(grant.codeSealed).not.toContain(lastCode());
    const code = lastCode();
    const start = resa.startTime.getTime(); const end = resa.endTime.getTime();
    at(start - 16 * MIN); expect(fake.tryCode(101, code)).toEqual({ open: false, message: 'Trop tôt' });
    at(start - 14 * MIN); expect(fake.tryCode(101, code).open).toBe(true);
    at(end + 9 * MIN); expect(fake.tryCode(101, code).open).toBe(true);
    at(end + 11 * MIN); expect(fake.tryCode(101, code)).toEqual({ open: false, message: 'Trop tard' });
    at(start); expect(fake.tryCode(102, code).open).toBe(false);
  });

  it('attend avant de demander le code, et ne refait rien une fois en règle', async () => {
    await service.sync('r1');
    expect(pending).toHaveLength(1);
    await service.sync('r1');
    expect(grant.status).toBe('PENDING_CODE');
    codeDue(); await service.sync('r1'); await service.sync('r1');
    expect(onLock()).toHaveLength(1);
    expect(notifyAccessCode).toHaveBeenCalledTimes(1);
  });

  it('déplacée : le code n\'ouvre plus qu\'au nouvel horaire', async () => {
    await book();
    resa.startTime = new Date(resa.startTime.getTime() + 24 * 60 * MIN); resa.endTime = new Date(resa.endTime.getTime() + 24 * 60 * MIN);
    await book();
    expect(onLock()).toHaveLength(1);
    expect(onLock()[0].start).toBe(Math.floor((resa.startTime.getTime() - 15 * MIN) / 1000) * 1000);
    expect(notifyAccessCode).toHaveBeenCalledTimes(2);
  });

  it('déplacée vers un terrain d\'une autre porte : l\'ancienne se ferme', async () => {
    await book();
    resa.resourceId = 'court-2';
    await book();
    expect(onLock().map((a) => a.area)).toEqual([102]);
  });

  it('annulée : le code cesse d\'ouvrir', async () => {
    await book();
    resa.status = 'CANCELLED';
    await service.sync('r1');
    expect(onLock()).toHaveLength(0);
    expect(grant).toMatchObject({ status: 'REVOKED', codeSealed: null });
  });

  it('accès effacé à la main sur la serrure : un déplacement en repose un', async () => {
    await book();
    fake.state.accesses.clear();
    resa.endTime = new Date(resa.endTime.getTime() + 30 * MIN);
    await book();
    expect(grant.status).toBe('ACTIVE');
    expect(onLock()).toHaveLength(1);
  });

  it('deux traitements en même temps ne posent qu\'un accès', async () => {
    await Promise.all([service.sync('r1'), service.sync('r1'), service.sync('r1')]);
    expect(onLock()).toHaveLength(1);
  });

  it.each([['cours', { type: 'COACHING' }], ['non confirmée', { status: 'PENDING' }], ['terminée', { endTime: new Date(Date.now() - 60 * MIN) }]])('rien pour une réservation %s', async (_n, patch) => {
    Object.assign(resa, patch);
    await service.sync('r1');
    expect(grant).toBeNull();
  });

  it('club qui n\'a pas voulu prévenir : pas d\'email', async () => {
    await service.sync('r1', true); codeDue(); await service.sync('r1');
    expect(grant.status).toBe('ACTIVE');
    expect(notifyAccessCode).not.toHaveBeenCalled();
  });
});

describe('pannes', () => {
  it('serrure en panne : compte les essais, prévient au 5e, puis repart seule', async () => {
    fake.state.failure = 'error';
    for (let i = 1; i <= 5; i++) { await service.sync('r1'); expect(grant.attempts).toBe(i); }
    expect(grant).toMatchObject({ status: 'FAILED', lastError: 'ACCESS_PROVIDER_UNREACHABLE' });
    fake.state.failure = 'none';
    await book();
    expect(grant).toMatchObject({ status: 'ACTIVE', attempts: 0, lastError: null });
    expect(lastCode()).toMatch(/^\d{4}$/);
  });

  it('code pas encore prêt : réessaie sans reposer d\'accès', async () => {
    fake.state.failure = 'code_not_ready';
    await book();
    expect(grant).toMatchObject({ status: 'PENDING_CODE', lastError: 'ACCESS_CODE_NOT_READY', attempts: 1 });
    fake.state.failure = 'none';
    await service.sync('r1');
    expect(grant.status).toBe('ACTIVE');
    expect(onLock()).toHaveLength(1);
  });

  it('session coupée : se reconnecte sans que personne le voie', async () => {
    await service.sync('r1');
    fake.state.tokens.clear();
    codeDue(); await service.sync('r1');
    expect(grant.status).toBe('ACTIVE');
  });

  it('mauvais mot de passe : le dit, sans le recopier', async () => {
    config.neopPasswordSealed = seal('pas-le-bon');
    await service.sync('r1');
    expect(grant.lastError).toBe('ACCESS_PROVIDER_AUTH');
  });

  it('annulation pendant une panne : le code est retiré à la reprise', async () => {
    await book();
    resa.status = 'CANCELLED'; fake.state.failure = 'error';
    for (let i = 0; i < 5; i++) await service.sync('r1');
    expect(grant.status).toBe('REVOKE_FAILED');
    fake.state.failure = 'none';
    await service.sync('r1');
    expect(onLock()).toHaveLength(0);
  });

  it('la reprise de chaque minute rattrape une réservation oubliée, et respecte l\'attente', async () => {
    prismaMock.reservation.findMany.mockImplementation((async () => [view()]) as never);
    expect(await service.sweep()).toBe(1);
    expect(await service.sweep()).toBe(0);
    codeDue();
    expect(await service.sweep()).toBe(1);
    expect(grant.status).toBe('ACTIVE');
  });
});

describe('ce que voit un joueur', () => {
  beforeEach(() => { prismaMock.reservation.findMany.mockImplementation((async () => [view()]) as never); });

  it('ne cherche que ses propres réservations, place payée', async () => {
    await book();
    const seen = await service.viewsFor(['r1'], 'moi');
    expect(seen.r1).toMatchObject({ status: 'READY', code: lastCode() });
    expect(prismaMock.reservation.findMany.mock.calls[0][0]!.where!.OR).toEqual([
      { userId: 'moi' }, { participants: { some: { userId: 'moi', paymentStatus: { not: 'DUE' } } } },
    ]);
  });
  it('visiteur non connecté : rien, sans même lire la base', async () => {
    expect(await service.viewsFor(['r1'], null)).toEqual({});
    expect(prismaMock.reservation.findMany).not.toHaveBeenCalled();
  });
  it('un code devenu faux après un déplacement n\'est plus montré', async () => {
    await book();
    resa.startTime = new Date(resa.startTime.getTime() + 60 * MIN);
    expect((await service.viewsFor(['r1'], 'moi')).r1).toMatchObject({ status: 'PREPARING', code: null });
  });
  it('code fixe du club', async () => {
    Object.assign(config, { mode: 'STATIC', staticCodeSealed: seal('4242') });
    expect((await service.viewsFor(['r1'], 'moi')).r1).toEqual({ status: 'READY', code: '4242', from: null, to: null });
    await service.sync('r1');
    expect(grant).toBeNull();
  });
});

describe('réglages du gérant', () => {
  beforeEach(() => {
    prismaMock.clubAccessConfig.findUnique.mockImplementation((async () => config) as never);
    prismaMock.clubAccessConfig.upsert.mockImplementation((async ({ update }: any) => { config = { ...update }; return config; }) as never);
    prismaMock.resource.findMany.mockResolvedValue([{ id: 'court-1', name: 'Terrain 1' }] as never);
    prismaMock.accessGrant.findMany.mockResolvedValue([] as never);
  });

  it('ne renvoie ni mot de passe ni code, même chiffrés', async () => {
    config.staticCodeSealed = seal('4242');
    const s = await service.getSettings('c1');
    expect(s).toMatchObject({ hasNeopPassword: true, hasStaticCode: true });
    expect(JSON.stringify(s)).not.toMatch(/sealed|v1:|4242|porte-test/i);
  });
  it('un mot de passe laissé vide garde l\'ancien ; le terrain d\'un autre club est ignoré', async () => {
    const before = config.neopPasswordSealed;
    await service.saveSettings('c1', { neopPassword: '', courtAreas: { 'court-1': '102', ailleurs: '101' } });
    expect(config).toMatchObject({ neopPasswordSealed: before, courtAreas: { 'court-1': '102' } });
  });
  it('refuse un mode incomplet', async () => {
    config = null;
    await expect(service.saveSettings('c1', { mode: 'NEOP' })).rejects.toThrow('ACCESS_CREDENTIALS_REQUIRED');
    await expect(service.saveSettings('c1', { mode: 'NEOP', neopLogin: 'a', neopPassword: 'b' })).rejects.toThrow('ACCESS_AREA_REQUIRED');
    await expect(service.saveSettings('c1', { mode: 'STATIC' })).rejects.toThrow('ACCESS_STATIC_CODE_INVALID');
    await expect(service.saveSettings('c1', { mode: 'AUTRE' })).rejects.toThrow('VALIDATION_ERROR');
  });
  it('liste les portes et essaie une porte', async () => {
    expect(await service.listAreas('c1')).toEqual([{ id: '101', name: 'Entrée principale' }, { id: '102', name: 'Bâtiment B' }]);
    await expect(service.listAreas('c1', { neopLogin: 'x', neopPassword: 'y' })).rejects.toThrow('ACCESS_PROVIDER_AUTH');
    const { code } = await service.testDoor('c1', '101', 0);
    expect(fake.tryCode(101, code).open).toBe(true);
  });
  it('un gérant ne relance pas la réservation d\'un autre club', async () => {
    prismaMock.accessGrant.findFirst.mockResolvedValue(null);
    await expect(service.retry('c1', 'r-autre')).rejects.toThrow('RESERVATION_NOT_FOUND');
  });
});

it('éteint : aucune lecture, aucun appel', async () => {
  delete process.env.ACCESS_CONTROL_ENABLED;
  service.changed('r1', { confirmed: true });
  await service.sync('r1');
  expect(await service.sweep()).toBe(0);
  expect(await service.viewsFor(['r1'], 'moi')).toEqual({});
  await expect(service.getSettings('c1')).rejects.toThrow('ACCESS_DISABLED');
  expect(prismaMock.reservation.findUnique).not.toHaveBeenCalled();
  expect(prismaMock.reservation.findMany).not.toHaveBeenCalled();
});
