import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
jest.mock('../../notification/dispatcher', () => ({ dispatchWithResult: jest.fn() }));
import { dispatchWithResult } from '../../notification/dispatcher';
import { BroadcastService, normalizeBroadcastChannels } from '../broadcast.service';
import { broadcastTarget, broadcastUrl, broadcastEmailCapacity } from '../broadcastPolicy';

const dispatch = dispatchWithResult as jest.Mock;
const service = new BroadcastService();
const club = { name: 'Padel Arena', slug: 'padel-arena', logoUrl: null, accentColor: '#1a2b3c',
  address: '12 rue du Padel', city: 'Paris', contactPhone: '01 23 45 67 89', contactEmail: 'contact@arena.fr' };
const member = (id: string, email = id + '@example.org') => ({
  userId: id, user: { id, email, firstName: 'Ines', lastName: 'Andre' },
});
const input = { title: 'Bonjour {{prenom}}', bodyHtml: '<p>Bienvenue <strong>{{nom}}</strong></p>' };
const created = { inApp: 'CREATED', email: 'SKIPPED', push: 'SKIPPED' };

beforeEach(() => {
  dispatch.mockReset(); dispatch.mockResolvedValue(created);
  prismaMock.club.findUniqueOrThrow.mockResolvedValue(club as never);
  prismaMock.clubMembership.findMany.mockResolvedValue([member('u1'), member('u2')] as never);
  prismaMock.clubBroadcast.create.mockResolvedValue({ id: 'bc-1' } as never);
  prismaMock.clubBroadcast.update.mockResolvedValue({} as never);
  prismaMock.clubBroadcastRecipient.update.mockResolvedValue({} as never);
  prismaMock.notificationPreference.findMany.mockResolvedValue([]);
  prismaMock.pushSubscription.findMany.mockResolvedValue([]);
});

describe('fermeture email et validation', () => {
  it('refuse un email explicite avant toute écriture et tout dispatch', async () => {
    await expect(service.send('c1', 'staff', { ...input, channels: { email: true } }))
      .rejects.toThrow('BROADCAST_EMAIL_DISABLED');
    expect(prismaMock.clubBroadcast.create).not.toHaveBeenCalled();
    expect(prismaMock.clubMembership.findMany).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
  it('un ancien client sans canaux ne peut plus déclencher un email', async () => {
    await service.send('c1', 'staff', input);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      email: null, allowChannels: { email: false, inapp: true, push: true },
    }));
    expect(normalizeBroadcastChannels()).toEqual({ email: false, inApp: true, push: true });
  });
  it.each([
    { title: '', bodyHtml: '<p>Texte</p>' },
    { title: 'T', bodyHtml: '<p> </p>' },
    { title: 'T', bodyHtml: '<img src="/uploads/email-images/x.png">' },
    { title: 'T'.repeat(201), bodyHtml: '<p>Texte</p>' },
    { ...input, channels: { email: false, inApp: false } },
    { ...input, url: 'javascript:alert(1)' },
    { ...input, recipientUserIds: 'all' },
    { ...input, channels: { email: 'false' } },
  ])('refuse les données invalides sans persister', async (bad) => {
    await expect(service.send('c1', 'staff', bad as never)).rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.clubBroadcast.create).not.toHaveBeenCalled();
  });
  it('une sélection vide reste vide et ne cible jamais tous les membres', async () => {
    prismaMock.clubMembership.findMany.mockResolvedValue([]);
    await expect(service.send('c1', 'staff', { ...input, recipientUserIds: [] })).rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.clubMembership.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { clubId: 'c1', status: 'ACTIVE', userId: { in: [] } },
    }));
    expect(dispatch).not.toHaveBeenCalled();
  });
  it('déduplique et intersecte toujours les identifiants avec les membres actifs du club', async () => {
    await service.send('c1', 'staff', { ...input, recipientUserIds: ['u1', 'u1', 'outside'] });
    expect(prismaMock.clubMembership.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { clubId: 'c1', status: 'ACTIVE', userId: { in: ['u1', 'outside'] } },
    }));
  });
  it('couple le push à la cloche et refuse des canaux non booléens', () => {
    expect(normalizeBroadcastChannels({ inApp: false, push: true }).push).toBe(false);
    expect(() => normalizeBroadcastChannels([] as never)).toThrow('VALIDATION_ERROR');
    expect(broadcastTarget(null)).toBeNull();
    expect(broadcastTarget([])).toEqual([]);
    expect(() => broadcastTarget([42] as never)).toThrow('VALIDATION_ERROR');
    expect(broadcastUrl('https://example.org/info')).toBe('https://example.org/info');
  });
});

describe('suivi des notifications', () => {
  it('persiste atomiquement la cible et le message assaini ; personnalise chaque notification', async () => {
    const result = await service.send('c1', 'staff', { ...input, bodyHtml: input.bodyHtml + '<script>bad()</script>' });
    const data = prismaMock.clubBroadcast.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ clubId: 'c1', sentByUserId: 'staff', recipientCount: 2,
      recipients: { create: [{ userId: 'u1' }, { userId: 'u2' }] } });
    expect(data.bodyHtml).toContain('<strong>{{nom}}</strong>');
    expect(data.bodyHtml).not.toContain('<script>');
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'u1', title: 'Bonjour Ines', body: 'Bienvenue Andre', data: { broadcastId: 'bc-1' },
    }));
    expect(result.delivery).toMatchObject({ state: 'COMPLETED', processed: 2, inAppCreated: 2, emailAttempted: 0 });
  });
  it('distingue succès, tentatives push, refus de canaux et échecs', async () => {
    prismaMock.clubMembership.findMany.mockResolvedValue([member('u1'), member('u2'), member('u3')] as never);
    dispatch.mockResolvedValueOnce({ ...created, push: 'ATTEMPTED' })
      .mockResolvedValueOnce({ inApp: 'SKIPPED', email: 'SKIPPED', push: 'SKIPPED' })
      .mockResolvedValueOnce({ inApp: 'FAILED', email: 'SKIPPED', push: 'SKIPPED' });
    const result = await service.send('c1', 'staff', { ...input, kind: 'COMMERCIAL' });
    expect(result.delivery).toMatchObject({ state: 'PARTIAL', processed: 3, inAppCreated: 1, pushAttempted: 1, failed: 1, skipped: 1 });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ category: 'CLUB_OFFERS' }));
    expect(prismaMock.clubBroadcastRecipient.update).toHaveBeenCalledTimes(3);
  });
  it('rend le résultat incomplet et son id si la persistance du suivi échoue après un envoi', async () => {
    prismaMock.clubBroadcastRecipient.update.mockRejectedValueOnce(new Error('database unavailable'));
    const result = await service.send('c1', 'staff', input);
    expect(result).toMatchObject({ broadcastId: 'bc-1', delivery: { state: 'INCOMPLETE', processed: 0 } });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
  it('historique limité au club, sans fabriquer un suivi pour les lignes anciennes', async () => {
    prismaMock.clubBroadcast.findMany.mockResolvedValue([{ id: 'old', delivery: null }] as never);
    expect(await service.history('c1')).toEqual([{ id: 'old', delivery: null }]);
    expect(prismaMock.clubBroadcast.findMany).toHaveBeenCalledWith({ where: { clubId: 'c1' }, orderBy: { createdAt: 'desc' }, take: 50 });
  });
  it('préserve le décompte et le suivi par membre', async () => {
    prismaMock.clubMembership.count.mockResolvedValue(7);
    expect(await service.countActiveMembers('c1')).toBe(7);
    prismaMock.clubBroadcastRecipient.findMany.mockResolvedValue([{ broadcast: { id: 'b1' } }] as never);
    expect(await service.receivedBy('c1', 'u1')).toEqual([{ id: 'b1' }]);
    expect(prismaMock.clubBroadcastRecipient.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'u1', broadcast: { clubId: 'c1' } }, take: 10,
    }));
  });
});

describe('audience', () => {
  it('compte uniquement les adresses utilisables ET le consentement de la catégorie choisie', async () => {
    prismaMock.clubMembership.findMany.mockResolvedValue([
      member('yes'), member('no'), member('missing', 'member@no-mail.palova.fr'), member('demo', 'x@demo.palova.fr'),
    ] as never);
    prismaMock.notificationPreference.findMany.mockResolvedValue([
      { userId: 'yes', category: 'CLUB_OFFERS', channel: 'EMAIL', enabled: true },
      { userId: 'missing', category: 'CLUB_OFFERS', channel: 'EMAIL', enabled: true },
      { userId: 'no', category: 'CLUB_OFFERS', channel: 'INAPP', enabled: false },
    ] as never);
    const result = await service.audience('c1', { kind: 'COMMERCIAL' });
    expect(result).toMatchObject({ total: 4, email: 1, emailConsentMissing: 1, emailUnavailable: 2, inApp: 3, excluded: 1 });
  });
  it('respecte les canaux choisis, les préférences et les appareils push', async () => {
    prismaMock.pushSubscription.findMany.mockResolvedValue([{ userId: 'u1' }] as never);
    expect(await service.audience('c1', {})).toMatchObject({ total: 2, email: 0, inApp: 2, push: 1, excluded: 0 });
    expect(await service.audience('c1', { channels: { inApp: false, push: true } }))
      .toMatchObject({ inApp: 0, push: 0, excluded: 2 });
  });
  it('renvoie une audience nulle sans requête de préférences si aucun membre ne correspond', async () => {
    prismaMock.clubMembership.findMany.mockResolvedValue([]);
    expect(await service.audience('c1', { recipientUserIds: [] })).toMatchObject({ total: 0, email: 0, inApp: 0, push: 0 });
    expect(prismaMock.notificationPreference.findMany).not.toHaveBeenCalled();
    expect(prismaMock.pushSubscription.findMany).not.toHaveBeenCalled();
  });
});

describe('aperçu sans livraison', () => {
  it('substitue les variables, assainit le HTML et affiche le pied réel sans jeton de désinscription', async () => {
    const result = await service.preview('c1', { ...input, bodyHtml: input.bodyHtml + '<script>x()</script>' });
    expect(result).toMatchObject({ subject: 'Bonjour Camille', sampleName: 'Camille Durand', sampleIsFictional: true });
    expect(result.html).toContain('Durand');
    expect(result.html).not.toContain('<script>');
    expect(result.html).toContain('12 rue du Padel, Paris');
    expect(result.html).toContain('mailto:contact@arena.fr');
    expect(result.html).toContain('de portabilité');
    expect(result.html).toContain('#apercu-desinscription');
    expect(result.html).not.toContain('token=');
    expect(prismaMock.clubBroadcast.create).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
  it('refuse de personnaliser avec un membre extérieur ou inactif', async () => {
    prismaMock.clubMembership.findFirst.mockResolvedValue(null);
    await expect(service.preview('c1', { ...input, sampleUserId: 'outside' })).rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.clubMembership.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { clubId: 'c1', status: 'ACTIVE', userId: { in: ['outside'] } },
    }));
  });
  it('échappe les données personnelles insérées dans le HTML', async () => {
    prismaMock.clubMembership.findFirst.mockResolvedValue({ user: { firstName: '<script>x</script>', lastName: 'A & B' } } as never);
    const result = await service.preview('c1', { ...input, sampleUserId: 'u1', bodyHtml: '<p>{{prenom}} {{nom}}</p>' });
    expect(result.sampleIsFictional).toBe(false);
    expect(result.html).not.toContain('<script>');
  });
});

describe('capacité email', () => {
  const daily = process.env.BROADCAST_EMAIL_DAILY_LIMIT;
  const monthly = process.env.BROADCAST_EMAIL_MONTHLY_LIMIT;
  afterEach(() => {
    if (daily === undefined) delete process.env.BROADCAST_EMAIL_DAILY_LIMIT; else process.env.BROADCAST_EMAIL_DAILY_LIMIT = daily;
    if (monthly === undefined) delete process.env.BROADCAST_EMAIL_MONTHLY_LIMIT; else process.env.BROADCAST_EMAIL_MONTHLY_LIMIT = monthly;
  });
  it('préparer des plafonds ne peut jamais activer les emails', () => {
    process.env.BROADCAST_EMAIL_DAILY_LIMIT = '50'; process.env.BROADCAST_EMAIL_MONTHLY_LIMIT = '1000';
    expect(broadcastEmailCapacity()).toEqual({ enabled: false, dailyLimit: 50, monthlyLimit: 1000, available: 0, providerRemaining: null });
  });
  it('ne présente jamais une valeur invalide comme un quota utilisable', () => {
    process.env.BROADCAST_EMAIL_DAILY_LIMIT = '-1'; process.env.BROADCAST_EMAIL_MONTHLY_LIMIT = 'NaN';
    expect(broadcastEmailCapacity()).toMatchObject({ dailyLimit: null, monthlyLimit: null, available: 0 });
  });
});
