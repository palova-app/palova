import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { ImpersonationService } from '../impersonation.service';

describe('ImpersonationService.searchTargets', () => {
  const service = new ImpersonationService();

  it('fusionne staff (ClubMember) et joueurs (ClubMembership), rôle STAFF prioritaire', async () => {
    prismaMock.clubMember.findMany.mockResolvedValue([
      { userId: 'u-staff', role: 'STAFF', user: { firstName: 'Léa', lastName: 'Roux', email: 'lea@x.fr', isSuperAdmin: false } },
    ] as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { userId: 'u-player', user: { firstName: 'Marc', lastName: 'Petit', email: 'marc@x.fr', isSuperAdmin: false } },
      // Ce joueur est AUSSI staff : ne doit apparaître qu'une fois, avec son rôle STAFF.
      { userId: 'u-staff', user: { firstName: 'Léa', lastName: 'Roux', email: 'lea@x.fr', isSuperAdmin: false } },
    ] as any);

    const out = await service.searchTargets('club-1', '');
    expect(out).toEqual(expect.arrayContaining([
      { userId: 'u-staff', name: 'Léa Roux', email: 'lea@x.fr', role: 'STAFF' },
      { userId: 'u-player', name: 'Marc Petit', email: 'marc@x.fr', role: 'PLAYER' },
    ]));
    expect(out).toHaveLength(2);
  });

  it('exclut les comptes super-admin', async () => {
    prismaMock.clubMember.findMany.mockResolvedValue([
      { userId: 'u-super', role: 'OWNER', user: { firstName: 'Emil', lastName: 'N', email: 'e@x.fr', isSuperAdmin: true } },
    ] as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([] as any);
    const out = await service.searchTargets('club-1', '');
    expect(out).toEqual([]);
  });

  it('filtre par nom ou email (insensible à la casse)', async () => {
    prismaMock.clubMember.findMany.mockResolvedValue([
      { userId: 'u1', role: 'STAFF', user: { firstName: 'Léa', lastName: 'Roux', email: 'lea@x.fr', isSuperAdmin: false } },
    ] as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { userId: 'u2', user: { firstName: 'Marc', lastName: 'Petit', email: 'marc@x.fr', isSuperAdmin: false } },
    ] as any);
    expect(await service.searchTargets('club-1', 'roux')).toEqual([
      { userId: 'u1', name: 'Léa Roux', email: 'lea@x.fr', role: 'STAFF' },
    ]);
    expect(await service.searchTargets('club-1', 'MARC@X.FR')).toEqual([
      { userId: 'u2', name: 'Marc Petit', email: 'marc@x.fr', role: 'PLAYER' },
    ]);
  });

  it('exclut les comptes supprimés (RGPD) via le where Prisma, pas un filtre JS après coup', async () => {
    prismaMock.clubMember.findMany.mockResolvedValue([] as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([] as any);

    await service.searchTargets('club-1', '');

    const orderBy = [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }];
    expect(prismaMock.clubMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { clubId: 'club-1', user: { deletedAt: null } }, orderBy }),
    );
    expect(prismaMock.clubMembership.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { clubId: 'club-1', user: { deletedAt: null } }, orderBy }),
    );
  });
});

jest.mock('../../../utils/token', () => ({ signImpersonationToken: jest.fn(() => 'signed.jwt.token') }));
import { signImpersonationToken } from '../../../utils/token';

describe('ImpersonationService.start', () => {
  const service = new ImpersonationService();
  const NOW = new Date('2026-07-30T12:00:00Z');

  beforeEach(() => jest.clearAllMocks());

  it('TARGET_NOT_MEMBER si la cible n\'existe pas (ou est supprimée — deletedAt exclut la ligne)', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null as any);
    await expect(service.start('super-1', 'club-1', 'u1', undefined, NOW)).rejects.toThrow('TARGET_NOT_MEMBER');
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'u1', deletedAt: null },
      select: { id: true, email: true, firstName: true, lastName: true, isSuperAdmin: true, tokenVersion: true },
    });
    expect(prismaMock.impersonationSession.create).not.toHaveBeenCalled();
  });

  it('CANNOT_IMPERSONATE_SUPERADMIN si la cible est elle-même super-admin', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', isSuperAdmin: true, tokenVersion: 0 } as any);
    await expect(service.start('super-1', 'club-1', 'u1', undefined, NOW)).rejects.toThrow('CANNOT_IMPERSONATE_SUPERADMIN');
    expect(prismaMock.clubMember.findUnique).not.toHaveBeenCalled();
  });

  it('TARGET_NOT_MEMBER si la cible n\'a ni ClubMember ni ClubMembership sur ce club', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', isSuperAdmin: false, tokenVersion: 0 } as any);
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    await expect(service.start('super-1', 'club-1', 'u1', undefined, NOW)).rejects.toThrow('TARGET_NOT_MEMBER');
    expect(prismaMock.impersonationSession.create).not.toHaveBeenCalled();
  });

  it('crée la session (expiresAt = +30 min) et émet le jeton d\'emprunt', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'u1', email: 'lea@x.fr', firstName: 'Léa', lastName: 'Roux', isSuperAdmin: false, tokenVersion: 3,
    } as any);
    prismaMock.clubMember.findUnique.mockResolvedValue({ id: 'cm1', userId: 'u1', clubId: 'club-1', role: 'STAFF' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', slug: 'arena' } as any);
    prismaMock.impersonationSession.create.mockResolvedValue({
      id: 'sess-1', superAdminId: 'super-1', targetUserId: 'u1', clubId: 'club-1',
      reason: 'bug résa', startedAt: NOW, expiresAt: new Date('2026-07-30T12:30:00Z'), endedAt: null,
    } as any);

    const out = await service.start('super-1', 'club-1', 'u1', 'bug résa', NOW);

    expect(prismaMock.impersonationSession.create).toHaveBeenCalledWith({
      data: { superAdminId: 'super-1', targetUserId: 'u1', clubId: 'club-1', reason: 'bug résa', expiresAt: new Date('2026-07-30T12:30:00Z') },
    });
    expect(signImpersonationToken).toHaveBeenCalledWith(
      { id: 'u1', email: 'lea@x.fr', tokenVersion: 3 },
      { id: 'sess-1', targetName: 'Léa Roux', clubSlug: 'arena' },
    );
    expect(out).toEqual({
      token: 'signed.jwt.token',
      session: { id: 'sess-1', expiresAt: new Date('2026-07-30T12:30:00Z'), targetName: 'Léa Roux', clubSlug: 'arena' },
    });
  });

  it('accepte une cible qui n\'a qu\'un ClubMembership (simple joueur, pas de rôle staff)', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'u2', email: 'marc@x.fr', firstName: 'Marc', lastName: 'Petit', isSuperAdmin: false, tokenVersion: 0,
    } as any);
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'ms1', userId: 'u2', clubId: 'club-1' } as any);
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', slug: 'arena' } as any);
    prismaMock.impersonationSession.create.mockResolvedValue({
      id: 'sess-2', superAdminId: 'super-1', targetUserId: 'u2', clubId: 'club-1',
      reason: null, startedAt: NOW, expiresAt: new Date('2026-07-30T12:30:00Z'), endedAt: null,
    } as any);
    const out = await service.start('super-1', 'club-1', 'u2', undefined, NOW);
    expect(out.session.targetName).toBe('Marc Petit');
  });
});

describe('ImpersonationService.isActive', () => {
  const service = new ImpersonationService();
  const NOW = new Date('2026-07-30T12:15:00Z');

  it('null si la session n\'existe pas', async () => {
    prismaMock.impersonationSession.findUnique.mockResolvedValue(null as any);
    expect(await service.isActive('absent', NOW)).toBeNull();
  });

  it('null si endedAt est posé (terminée manuellement)', async () => {
    prismaMock.impersonationSession.findUnique.mockResolvedValue({
      id: 's1', expiresAt: new Date('2026-07-30T12:30:00Z'), endedAt: new Date('2026-07-30T12:10:00Z'),
    } as any);
    expect(await service.isActive('s1', NOW)).toBeNull();
  });

  it('null si expiresAt est dépassée', async () => {
    prismaMock.impersonationSession.findUnique.mockResolvedValue({
      id: 's1', expiresAt: new Date('2026-07-30T12:00:00Z'), endedAt: null,
    } as any);
    expect(await service.isActive('s1', NOW)).toBeNull();
  });

  it('renvoie la session si active', async () => {
    const row = { id: 's1', expiresAt: new Date('2026-07-30T12:30:00Z'), endedAt: null };
    prismaMock.impersonationSession.findUnique.mockResolvedValue(row as any);
    expect(await service.isActive('s1', NOW)).toEqual(row);
  });
});

describe('ImpersonationService.getSession / end', () => {
  const service = new ImpersonationService();

  it('getSession renvoie id + superAdminId', async () => {
    prismaMock.impersonationSession.findUnique.mockResolvedValue({ id: 's1', superAdminId: 'super-1' } as any);
    expect(await service.getSession('s1')).toEqual({ id: 's1', superAdminId: 'super-1' });
  });

  it('end pose endedAt seulement si pas déjà terminée (idempotent)', async () => {
    prismaMock.impersonationSession.updateMany.mockResolvedValue({ count: 1 } as any);
    await service.end('s1');
    expect(prismaMock.impersonationSession.updateMany).toHaveBeenCalledWith({
      where: { id: 's1', endedAt: null },
      data: { endedAt: expect.any(Date) },
    });
  });
});

describe('ImpersonationService.logAction', () => {
  const service = new ImpersonationService();

  it('insère une ligne, retire password/token/secret du corps', async () => {
    prismaMock.impersonationAction.create.mockResolvedValue({} as any);
    await service.logAction('s1', {
      method: 'POST', path: '/api/clubs/x/admin/settings', statusCode: 200,
      body: { name: 'Arena', password: 'secret123', apiToken: 'abc' },
    });
    expect(prismaMock.impersonationAction.create).toHaveBeenCalledWith({
      data: {
        sessionId: 's1', method: 'POST', path: '/api/clubs/x/admin/settings', statusCode: 200,
        bodySummary: { name: 'Arena', password: '[retiré]', apiToken: '[retiré]' },
      },
    });
  });

  it('tolère un corps absent', async () => {
    prismaMock.impersonationAction.create.mockResolvedValue({} as any);
    await service.logAction('s1', { method: 'GET', path: '/api/me', statusCode: 200 });
    expect(prismaMock.impersonationAction.create).toHaveBeenCalledWith({
      data: { sessionId: 's1', method: 'GET', path: '/api/me', statusCode: 200, bodySummary: undefined },
    });
  });
});
