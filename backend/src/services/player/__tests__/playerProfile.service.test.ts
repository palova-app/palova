import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';

const mockNotify = jest.fn();
jest.mock('../../../email/notifications', () => ({ notifyStatsAccessRequested: (...a: unknown[]) => mockNotify(...a) }));
jest.mock('../../rating/rating.service', () => ({
  RatingService: jest.fn().mockImplementation(() => ({
    getForDisplay: jest.fn().mockResolvedValue({ calibrated: true, level: 3.5, tier: 'Confirmé', isProvisional: false, reliability: 80, matchesPlayed: 12 }),
  })),
}));

const mockBadgeFor = jest.fn();
jest.mock('../../fftRanking/fftRanking.service', () => ({
  FftRankingService: jest.fn().mockImplementation(() => ({ badgeFor: (...a: unknown[]) => mockBadgeFor(...a) })),
}));

import { PlayerProfileService } from '../playerProfile.service';

const TARGET = { id: 'u2', firstName: 'Karim', lastName: 'Bennali', pseudo: null, avatarUrl: null, statsVisibility: 'NOBODY', deletedAt: null, playingSide: null, dominantHand: null };

describe('PlayerProfileService — getProfile', () => {
  let service: PlayerProfileService;
  beforeEach(() => {
    service = new PlayerProfileService();
    prismaMock.user.findUnique.mockResolvedValue(TARGET as any);
    prismaMock.userBlock.findFirst.mockResolvedValue(null);
    prismaMock.clubMembership.findMany.mockResolvedValue([]);
    prismaMock.clubMember.findMany.mockResolvedValue([]);
    prismaMock.club.findMany.mockResolvedValue([]);
    prismaMock.friendship.findUnique.mockResolvedValue(null);
    prismaMock.matchPlayer.findMany.mockResolvedValue([]);
    prismaMock.matchPlayer.count.mockResolvedValue(0);
    prismaMock.matchPlayer.findFirst.mockResolvedValue(null);
  });

  it('lève PLAYER_NOT_FOUND si la cible n’existe pas ou est supprimée', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    await expect(service.getProfile('u1', 'ghost')).rejects.toThrow('PLAYER_NOT_FOUND');

    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, deletedAt: new Date() } as any);
    await expect(service.getProfile('u1', 'u2')).rejects.toThrow('PLAYER_NOT_FOUND');
  });

  it('un profil NOBODY renvoie canViewStats=false, matches vide, mais l’entête reste servie', async () => {
    const out = await service.getProfile('u1', 'u2');
    expect(out.canViewStats).toBe(false);
    expect(out.matches).toEqual([]);
    expect(out.header).toMatchObject({ userId: 'u2', firstName: 'Karim', lastName: 'Bennali' });
    expect(out.header.level).toMatchObject({ level: 3.5 });
  });

  it('classement FFT : jamais servi quand les stats sont fermées', async () => {
    mockBadgeFor.mockResolvedValue({ rank: 42 });
    const out = await service.getProfile('u1', 'u2'); // TARGET est NOBODY
    expect(out.canViewStats).toBe(false);
    expect(out.fftRanking).toBeNull();
    expect(mockBadgeFor).not.toHaveBeenCalled();
  });

  it('classement FFT : servi quand les stats sont visibles', async () => {
    mockBadgeFor.mockResolvedValue({ rank: 42 });
    const out = await service.getProfile('u2', 'u2'); // soi-même : toujours visible
    expect(out.canViewStats).toBe(true);
    expect(out.fftRanking).toEqual({ rank: 42 });
    expect(mockBadgeFor).toHaveBeenCalledWith('u2');
  });

  it('canRequestStats=false si viewer et target sont la même personne', async () => {
    const out = await service.getProfile('u2', 'u2');
    expect(out.canViewStats).toBe(true);
    expect(out.canRequestStats).toBe(false);
  });

  it('canRequestStats=false si bloqué (même si techniquement pas visible pour un autre motif)', async () => {
    prismaMock.userBlock.findFirst.mockResolvedValue({ id: 'b1' } as any);
    const out = await service.getProfile('u1', 'u2');
    expect(out.canRequestStats).toBe(false);
    expect(out.canViewStats).toBe(false);
  });

  it('CLUB_MEMBERS + club ACTIF en commun → matches renvoyés, header.sharedClubs peuplé', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, statsVisibility: 'CLUB_MEMBERS' } as any);
    prismaMock.clubMembership.findMany
      .mockResolvedValueOnce([{ clubId: 'club-demo' }] as any)  // clubs du viewer
      .mockResolvedValueOnce([{ clubId: 'club-demo' }] as any); // clubs de la cible
    prismaMock.club.findMany.mockResolvedValue([{ id: 'club-demo', name: 'Padel Arena Paris', slug: 'padel-arena-paris' }] as any);
    prismaMock.matchPlayer.findMany.mockResolvedValue([
      {
        team: 1,
        match: {
          id: 'm1', sets: [[6, 3], [6, 4]], playedAt: new Date('2026-07-12'), winningTeam: 1,
          club: { timezone: 'Europe/Paris' },
          players: [
            { userId: 'u2', team: 1, user: { firstName: 'Karim', lastName: 'Bennali', pseudo: null } },
            { userId: 'u3', team: 2, user: { firstName: 'Léa', lastName: 'Girard', pseudo: null } },
          ],
        },
      },
    ] as any);
    const out = await service.getProfile('u1', 'u2');
    expect(out.canViewStats).toBe(true);
    expect(out.header.sharedClubs).toEqual([{ id: 'club-demo', name: 'Padel Arena Paris', slug: 'padel-arena-paris' }]);
    expect(out.matches).toHaveLength(1);
    expect(out.matches[0]).toMatchObject({ matchId: 'm1', myTeam: 1, winningTeam: 1, status: 'CONFIRMED' });
  });

  // ⚠️ L'arrondi est fait à l'ÉMISSION : 3.26 − 3.2 rend 0.06000000000000005 en flottant, et
  // un client qui comparerait la valeur brute ne retomberait jamais sur ses pieds.
  it('levelDelta arrondi à 2 décimales, null si le match n’était pas classé', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, statsVisibility: 'PALOVA' } as any);
    const base = { id: 'm', sets: [[6, 0]], playedAt: new Date('2026-07-12'), winningTeam: 1, club: { timezone: 'Europe/Paris' }, players: [] };
    prismaMock.matchPlayer.findMany.mockImplementation(((args: any) => {
      if (args?.where?.ratingAfter || args?.where?.match?.players) return Promise.resolve([]);
      return Promise.resolve([
        { team: 1, ratingBefore: 3.2, ratingAfter: 3.26, match: { ...base, id: 'classe' } },
        { team: 1, ratingBefore: null, ratingAfter: null, match: { ...base, id: 'amical' } },
      ]);
    }) as any);
    const out = await service.getProfile('u1', 'u2');
    expect(out.matches[0].levelDelta).toBe(0.06);
    expect(out.matches[1].levelDelta).toBeNull();
  });

  it('hasMoreMatches=true si plus de lignes que la limite demandée', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, statsVisibility: 'PALOVA' } as any);
    const row = {
      team: 1, match: { id: 'm', sets: [[6, 0]], playedAt: new Date(), winningTeam: 1, club: { timezone: 'Europe/Paris' }, players: [] },
    };
    prismaMock.matchPlayer.findMany.mockResolvedValue(Array.from({ length: 3 }, () => row) as any);
    const out = await service.getProfile('u1', 'u2', 2);
    expect(out.matches).toHaveLength(2);
    expect(out.hasMoreMatches).toBe(true);
  });

  it('header porte le côté et la main déclarés (toujours visibles, même stats fermées)', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, playingSide: 'LEFT', dominantHand: 'RIGHT' } as any);
    const out = await service.getProfile('u1', 'u2');
    expect(out.header.playingSide).toBe('LEFT');
    expect(out.header.dominantHand).toBe('RIGHT');
  });

  it('header porte le socle (depuis quand, combien de matchs) — toujours visible, même stats fermées', async () => {
    prismaMock.matchPlayer.count.mockResolvedValue(42);
    prismaMock.matchPlayer.findFirst.mockResolvedValue({ match: { playedAt: new Date('2026-05-01T10:00:00Z') } } as any);
    const out = await service.getProfile('u1', 'u2'); // TARGET par défaut est NOBODY
    expect(out.canViewStats).toBe(false);
    expect(out.header.totalMatches).toBe(42);
    expect(out.header.playingSince).toBe(new Date('2026-05-01T10:00:00Z').toISOString());
  });

  it('header : socle à zéro si la cible n’a encore aucun match confirmé', async () => {
    const out = await service.getProfile('u1', 'u2');
    expect(out.header.totalMatches).toBe(0);
    expect(out.header.playingSince).toBeNull();
  });

  // ── Le staff d'un club EST un co-membre ────────────────────────────────────
  // Le gérant et l'accueil ne sont pas adhérents de leur propre club : en ne lisant que
  // `ClubMembership`, ils ne partageaient de club avec personne et ne voyaient les stats
  // d'AUCUN de leurs membres — l'écran accusant alors le joueur de n'avoir rien ouvert.
  it('CLUB_MEMBERS : un gérant (staff, non adhérent) voit les stats de son adhérent', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, statsVisibility: 'CLUB_MEMBERS' } as any);
    prismaMock.clubMembership.findMany
      .mockResolvedValueOnce([] as any)                        // le gérant n'adhère à rien
      .mockResolvedValueOnce([{ clubId: 'club-demo' }] as any); // la cible est adhérente
    prismaMock.clubMember.findMany
      .mockResolvedValueOnce([{ clubId: 'club-demo' }] as any) // …mais il est staff du club
      .mockResolvedValueOnce([] as any);
    prismaMock.club.findMany.mockResolvedValue([{ id: 'club-demo', name: 'Padel Arena Paris', slug: 'padel-arena-paris' }] as any);
    const out = await service.getProfile('gerant', 'u2');
    expect(out.canViewStats).toBe(true);
    expect(out.statsClosedReason).toBeNull();
    expect(out.header.sharedClubs).toEqual([{ id: 'club-demo', name: 'Padel Arena Paris', slug: 'padel-arena-paris' }]);
  });

  it('un club INACTIF ne fait pas un club commun, même staff des deux côtés', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, statsVisibility: 'CLUB_MEMBERS' } as any);
    prismaMock.clubMember.findMany.mockResolvedValue([{ clubId: 'club-mort' }] as any);
    prismaMock.club.findMany.mockResolvedValue([] as any); // le `where: status ACTIVE` ne rend rien
    const out = await service.getProfile('u1', 'u2');
    expect(out.canViewStats).toBe(false);
    expect(out.header.sharedClubs).toEqual([]);
  });

  // ── Le motif du refus, pour ne pas accuser la cible ─────────────────────────
  it('statsClosedReason distingue les trois réglages fermés', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, statsVisibility: 'NOBODY' } as any);
    expect((await service.getProfile('u1', 'u2')).statsClosedReason).toBe('NOBODY');

    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, statsVisibility: 'FRIENDS' } as any);
    expect((await service.getProfile('u1', 'u2')).statsClosedReason).toBe('FRIENDS_ONLY');

    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, statsVisibility: 'CLUB_MEMBERS' } as any);
    expect((await service.getProfile('u1', 'u2')).statsClosedReason).toBe('CLUB_MEMBERS_ONLY');
  });

  it('statsClosedReason=BLOCKED prime sur le réglage (ne rien révéler du réglage d’un bloqué)', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, statsVisibility: 'PALOVA' } as any);
    prismaMock.userBlock.findFirst.mockResolvedValue({ id: 'b1' } as any);
    const out = await service.getProfile('u1', 'u2');
    expect(out.statsClosedReason).toBe('BLOCKED');
  });

  it('statsClosedReason est null dès que les stats sont visibles', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, statsVisibility: 'PALOVA' } as any);
    const out = await service.getProfile('u1', 'u2');
    expect(out.canViewStats).toBe(true);
    expect(out.statsClosedReason).toBeNull();
  });

  it('together : null si aucun match commun', async () => {
    const out = await service.getProfile('u1', 'u2');
    expect(out.together).toBeNull();
  });

  it('together : null en se consultant soi-même', async () => {
    const out = await service.getProfile('u2', 'u2');
    expect(out.together).toBeNull();
  });

  it('together : compte ensemble/contre, toujours calculé même si les stats de la cible sont fermées', async () => {
    // TARGET par défaut est NOBODY : canViewStats sera faux, together doit rester peuplé.
    prismaMock.matchPlayer.findMany.mockImplementation((args: any) => {
      if (args.where.userId === 'u1') {
        return Promise.resolve([
          { team: 1, match: { playedAt: new Date('2026-07-28T10:00:00Z'), sets: [[6, 4], [6, 2]], winningTeam: 1, players: [{ userId: 'u1', team: 1 }, { userId: 'u2', team: 1 }] } },
          { team: 1, match: { playedAt: new Date('2026-07-15T10:00:00Z'), sets: [[3, 6], [4, 6]], winningTeam: 2, players: [{ userId: 'u1', team: 1 }, { userId: 'u2', team: 2 }] } },
        ]) as any;
      }
      return Promise.resolve([]) as any;
    });
    const out = await service.getProfile('u1', 'u2');
    expect(out.canViewStats).toBe(false);
    expect(out.together).toEqual({
      togetherPlayed: 1, togetherWins: 1,
      againstPlayed: 1, viewerWinsAgainst: 0, targetWinsAgainst: 1,
      lastTogetherMatch: { playedAt: new Date('2026-07-28T10:00:00Z').toISOString(), sets: [[6, 4], [6, 2]], viewerTeam: 1 },
    });
  });

  it('together : null si l’un des deux a bloqué l’autre, même avec des matchs communs', async () => {
    prismaMock.userBlock.findFirst.mockResolvedValue({ id: 'b1' } as any);
    prismaMock.matchPlayer.findMany.mockImplementation((args: any) => {
      if (args.where.userId === 'u1') {
        return Promise.resolve([{ team: 1, match: { playedAt: new Date(), sets: [[6, 4]], winningTeam: 1, players: [{ userId: 'u1', team: 1 }, { userId: 'u2', team: 1 }] } }]) as any;
      }
      return Promise.resolve([]) as any;
    });
    const out = await service.getProfile('u1', 'u2');
    expect(out.together).toBeNull();
  });

  it('levelPoints : vide si canViewStats est faux', async () => {
    const out = await service.getProfile('u1', 'u2');
    expect(out.levelPoints).toEqual([]);
  });

  it('levelPoints : peuplé si les stats sont ouvertes', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, statsVisibility: 'PALOVA' } as any);
    prismaMock.matchPlayer.findMany.mockImplementation((args: any) => {
      if (args.where.ratingAfter) {
        return Promise.resolve([
          { ratingAfter: 3.2, match: { playedAt: new Date('2026-06-01T10:00:00Z') } },
          { ratingAfter: 3.6, match: { playedAt: new Date('2026-07-01T10:00:00Z') } },
        ]) as any;
      }
      return Promise.resolve([]) as any;
    });
    const out = await service.getProfile('u1', 'u2');
    expect(out.levelPoints).toEqual([
      { playedAt: new Date('2026-06-01T10:00:00Z').toISOString(), level: 3.2 },
      { playedAt: new Date('2026-07-01T10:00:00Z').toISOString(), level: 3.6 },
    ]);
  });
});

describe('PlayerProfileService — requestStats', () => {
  let service: PlayerProfileService;
  beforeEach(() => {
    service = new PlayerProfileService();
    mockNotify.mockReset().mockResolvedValue(undefined);
    prismaMock.userBlock.findFirst.mockResolvedValue(null);
  });

  it('notifie la cible dans le cas normal', async () => {
    await service.requestStats('u1', 'u2');
    expect(mockNotify).toHaveBeenCalledWith('u1', 'u2');
  });

  it('no-op silencieux sur soi-même (jamais d’erreur, jamais de notif)', async () => {
    await expect(service.requestStats('u1', 'u1')).resolves.toBeUndefined();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it('no-op silencieux si bloqué dans un sens ou l’autre', async () => {
    prismaMock.userBlock.findFirst.mockResolvedValue({ id: 'b1' } as any);
    await expect(service.requestStats('u1', 'u2')).resolves.toBeUndefined();
    expect(mockNotify).not.toHaveBeenCalled();
  });
});
