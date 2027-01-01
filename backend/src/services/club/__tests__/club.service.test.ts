import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { ClubService } from '../club.service';
import { isGuestEmail } from '../../../utils/guests';
import { LEGAL_SOCLE_FIELDS } from '../legalSocle';
import { CLUB_BACKGROUND_TINTS, CLUB_TITLE_FONTS, MEMBER_IMPORT_MAX_ROWS } from '../club.service';
import { NO_MAIL_DOMAIN } from '../../../email/noMail';

jest.mock('../../platform/geo.service', () => ({
  ...jest.requireActual('../../platform/geo.service'),
  geocodeAddress: jest.fn(),
}));
import { geocodeAddress } from '../../platform/geo.service';
const geocodeMock = geocodeAddress as jest.Mock;

jest.mock('../../platform/siret.service', () => ({
  siretIsValidFormat: jest.fn(),
  checkSiret: jest.fn(),
}));
import { siretIsValidFormat, checkSiret } from '../../platform/siret.service';
const siretValidMock = siretIsValidFormat as jest.Mock;
const checkSiretMock = checkSiret as jest.Mock;

jest.mock('../../../email/mailer', () => ({ sendMail: jest.fn() }));
import { sendMail } from '../../../email/mailer';
const sendMailMock = sendMail as jest.Mock;

// Défauts valides pour TOUTE la suite : les tests createClub pré-existants (hors bloc « garde
// SIRET ») n'ont pas à connaître le SIRET — on les fait passer la garde silencieusement.
beforeEach(() => {
  siretValidMock.mockReturnValue(true);
  checkSiretMock.mockResolvedValue({ exists: true, active: true, legalName: null, city: null });
  sendMailMock.mockResolvedValue(undefined);
});

describe('ClubService — recherche de membres', () => {
  let service: ClubService;
  beforeEach(() => {
    service = new ClubService();
    // Par défaut : aucun lien de suivi → iFollow/mutual = false sur tous les résultats
    prismaMock.follow.findMany.mockResolvedValue([] as any);
    // Par défaut : aucune amitié → friend = { status:'none', requestable:false } sur tous les résultats
    prismaMock.friendship.findMany.mockResolvedValue([] as any);
  });

  it('refuse un non-membre (MEMBERSHIP_REQUIRED)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    await expect(service.searchMembers('demo', 'caller', 'dup')).rejects.toThrow('MEMBERSHIP_REQUIRED');
  });

  it('renvoie la liste des membres (≤10, sans filtre nom) quand la requête est vide', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { user: { id: 'u1', firstName: 'Jean', lastName: 'Dupont' } },
    ] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.playerRating.findMany.mockResolvedValue([] as any);

    const result = await service.searchMembers('arena', 'caller', '');

    expect(result).toEqual([{ id: 'u1', firstName: 'Jean', lastName: 'Dupont', level: null, iFollow: false, mutual: false, friend: { status: 'none', requestable: false } }]);
    const arg = (prismaMock.clubMembership.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.where.user).toEqual({ isSuperAdmin: false }); // pas de filtre nom quand la requête est vide (super-admin toujours exclu)
    expect(arg.take).toBe(10); // MEMBER_SEARCH_LIMIT (d7453c0e : 20 → 10);
  });

  it.each(['', 'nom'])('démo ouverte à tous : jamais une vraie personne (recherche « %s »)', async (q) => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.playerRating.findMany.mockResolvedValue([] as any);

    await service.searchMembers('demo', 'caller', q);

    const arg = (prismaMock.clubMembership.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.where.user.email).toEqual({ endsWith: '@demo.palova.fr' });
  });

  it('renvoie les membres correspondants (id + nom uniquement, sans e-mail)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { user: { id: 'u1', firstName: 'Jean', lastName: 'Dupont' } },
      { user: { id: 'u2', firstName: 'Julie', lastName: 'Dupond' } },
    ] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.playerRating.findMany.mockResolvedValue([] as any);

    const result = await service.searchMembers('demo', 'caller', 'dup');

    expect(result).toEqual([
      { id: 'u1', firstName: 'Jean', lastName: 'Dupont', level: null, iFollow: false, mutual: false, friend: { status: 'none', requestable: false } },
      { id: 'u2', firstName: 'Julie', lastName: 'Dupond', level: null, iFollow: false, mutual: false, friend: { status: 'none', requestable: false } },
    ]);
    const arg = (prismaMock.clubMembership.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.where.userId).toEqual({ not: 'caller' });
    expect(arg.where.status).toBe('ACTIVE');
    expect(arg.where.user.OR).toBeDefined(); // filtre nom appliqué quand la requête est non vide
    expect(arg.where.user.isSuperAdmin).toBe(false); // le compte plateforme reste exclu même avec filtre nom
    expect(arg.take).toBe(10); // MEMBER_SEARCH_LIMIT (d7453c0e : 20 → 10);
  });
  it('enrichit chaque membre avec son niveau padel (level)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { user: { id: 'u1', firstName: 'Jean', lastName: 'Dupont' } },
    ] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.playerRating.findMany.mockResolvedValue([
      { userId: 'u1', displayLevel: 5, rd: 80, isProvisional: false },
    ] as any);

    const result = await service.searchMembers('demo', 'caller', '');

    expect(result).toEqual([
      { id: 'u1', firstName: 'Jean', lastName: 'Dupont', level: { level: 5, tier: 'Confirmé', isProvisional: false, reliability: 93 }, iFollow: false, mutual: false, friend: { status: 'none', requestable: false } },
    ]);
  });

  it('searchMembers utilise le sport préféré de l\'appelant', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-arena', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { user: { id: 'u2', firstName: 'Alice', lastName: 'Martin' } },
    ] as any);
    prismaMock.user.findUnique.mockResolvedValue({ preferredSport: { key: 'tennis' } } as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-tennis' } as any);
    prismaMock.playerRating.findMany.mockResolvedValue([] as any);

    await service.searchMembers('arena', 'caller-1', '');

    expect(prismaMock.sport.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { key: 'tennis' } }));
  });

  it('refuse un membre bloqué (MEMBERSHIP_REQUIRED)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'BLOCKED' } as any);
    await expect(service.searchMembers('demo', 'caller', 'dup')).rejects.toThrow('MEMBERSHIP_REQUIRED');
  });

  it('refuse un club suspendu / introuvable (CLUB_NOT_FOUND)', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    await expect(service.searchMembers('demo', 'caller', 'dup')).rejects.toThrow('CLUB_NOT_FOUND');
  });

  it('annote chaque résultat avec iFollow / mutual', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { user: { id: 'u2', firstName: 'Léa', lastName: 'M' } },
      { user: { id: 'u3', firstName: 'Tom', lastName: 'B' } },
    ] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.playerRating.findMany.mockResolvedValue([] as any);
    // u2 : je le suis et il me suit (mutual) ; u3 : aucun lien
    prismaMock.follow.findMany.mockResolvedValue([
      { followerId: 'caller', followingId: 'u2' },
      { followerId: 'u2', followingId: 'caller' },
    ] as any);

    const result = await service.searchMembers('demo', 'caller', '');

    expect(result).toEqual([
      { id: 'u2', firstName: 'Léa', lastName: 'M', level: null, iFollow: true,  mutual: true,  friend: { status: 'none', requestable: false } },
      { id: 'u3', firstName: 'Tom', lastName: 'B', level: null, iFollow: false, mutual: false, friend: { status: 'none', requestable: false } },
    ]);
  });
});

describe('ClubService.searchMembers — annotation friend', () => {
  let svc: ClubService;
  beforeEach(() => {
    svc = new ClubService();
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { user: { id: 'u2', firstName: 'Léa', lastName: 'M', acceptsFriendRequests: true } },
      { user: { id: 'u3', firstName: 'Tom', lastName: 'B', acceptsFriendRequests: false } },
    ] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.playerRating.findMany.mockResolvedValue([] as any);
    prismaMock.follow.findMany.mockResolvedValue([] as any);
  });

  it('renvoie friend={status,requestable} par membre (opt-in reflété)', async () => {
    prismaMock.friendship.findMany.mockResolvedValue([
      { userAId: 'u1', userBId: 'u2', status: 'PENDING', requestedById: 'u1' },
    ] as any);
    const res = await svc.searchMembers('demo', 'u1', '');
    const byId = Object.fromEntries(res.map((r: any) => [r.id, r.friend]));
    expect(byId['u2']).toEqual({ status: 'pending_out', requestable: false });
    expect(byId['u3']).toEqual({ status: 'none', requestable: false }); // u3 opt-in OFF
  });
});

describe('ClubService — mon adhésion (licence)', () => {
  let service: ClubService;
  beforeEach(() => { service = new ClubService(); });

  it('getMyMembership renvoie la licence et la date d’adhésion (since)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({
      membershipNo: 'LIC-9', status: 'ACTIVE', isSubscriber: false,
      createdAt: new Date('2024-03-01T10:00:00.000Z'),
    } as any);

    const m = await service.getMyMembership('demo', 'caller');

    expect(m).toEqual({
      membershipNo: 'LIC-9', status: 'ACTIVE', isSubscriber: false,
      since: '2024-03-01T10:00:00.000Z',
    });
    // `createdAt` brut ne fuite pas — le payload public expose `since`.
    expect(m).not.toHaveProperty('createdAt');
  });

  it('getMyMembership lève MEMBERSHIP_REQUIRED si pas membre', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    await expect(service.getMyMembership('demo', 'caller')).rejects.toThrow('MEMBERSHIP_REQUIRED');
  });

  it('setMyMembership écrit la licence (trim) sur sa propre adhésion', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'm1', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.update.mockResolvedValue({ membershipNo: 'LIC-9', status: 'ACTIVE', isSubscriber: false } as any);

    await service.setMyMembership('demo', 'caller', '  LIC-9  ');

    expect(prismaMock.clubMembership.update).toHaveBeenCalledWith({
      where: { id: 'm1' },
      data: { membershipNo: 'LIC-9' },
      select: { membershipNo: true, status: true, isSubscriber: true },
    });
  });

  it('setMyMembership refuse une licence vide (VALIDATION_ERROR)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'm1', status: 'ACTIVE' } as any);
    await expect(service.setMyMembership('demo', 'caller', '   ')).rejects.toThrow('VALIDATION_ERROR');
  });

  it('setMyMembership refuse un membre bloqué (MEMBERSHIP_BLOCKED)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'm1', status: 'BLOCKED' } as any);
    await expect(service.setMyMembership('demo', 'caller', 'LIC-9')).rejects.toThrow('MEMBERSHIP_BLOCKED');
  });
});

describe('ClubService — empreinte carte (getMyCardStatus)', () => {
  let service: ClubService;
  beforeEach(() => { service = new ClubService(); });

  it('renvoie hasCardOnFile=true quand une carte est enregistrée (defaultPaymentMethodId)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubStripeCustomer.findUnique.mockResolvedValue({ defaultPaymentMethodId: 'pm_saved' } as any);
    expect(await service.getMyCardStatus('demo', 'caller')).toEqual({ hasCardOnFile: true });
  });

  it('renvoie hasCardOnFile=false quand defaultPaymentMethodId est null', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubStripeCustomer.findUnique.mockResolvedValue({ defaultPaymentMethodId: null } as any);
    expect(await service.getMyCardStatus('demo', 'caller')).toEqual({ hasCardOnFile: false });
  });

  it('renvoie hasCardOnFile=false quand aucun client Stripe (absent)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubStripeCustomer.findUnique.mockResolvedValue(null as any);
    expect(await service.getMyCardStatus('demo', 'caller')).toEqual({ hasCardOnFile: false });
  });

  it('lève CLUB_NOT_FOUND pour un club inconnu / suspendu', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    await expect(service.getMyCardStatus('demo', 'caller')).rejects.toThrow('CLUB_NOT_FOUND');
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'SUSPENDED' } as any);
    await expect(service.getMyCardStatus('demo', 'caller')).rejects.toThrow('CLUB_NOT_FOUND');
  });
});

describe('clubLeaderboard', () => {
  const service = new ClubService();
  const activeClub = { id: 'club-1', status: 'ACTIVE', levelSystemEnabled: true };

  /**
   * Historique donnant à chacun des `ids` quatre adversaires distincts — le minimum pour
   * figurer au classement depuis le garde-fou anti-matchs-fabriqués. Sans lui, TOUS les tests
   * de classement rendraient une liste vide, pour une raison sans rapport avec ce qu'ils
   * vérifient (tri, pseudo, rangs…).
   */
  const historiqueVarie = (ids: string[]) => ids.flatMap((id) => [
    { players: [{ userId: id, team: 1 }, { userId: `${id}-p`, team: 1 }, { userId: 'adv1', team: 2 }, { userId: 'adv2', team: 2 }] },
    { players: [{ userId: id, team: 1 }, { userId: `${id}-p`, team: 1 }, { userId: 'adv3', team: 2 }, { userId: 'adv4', team: 2 }] },
  ]);

  function mockBase(ids: string[] = ['u1', 'u2', 'u3']) {
    prismaMock.club.findUnique.mockResolvedValue(activeClub as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.matchPlayer.findMany.mockResolvedValue([] as any);
    prismaMock.match.findMany.mockResolvedValue(historiqueVarie(ids) as any);
  }

  /**
   * Garde-fou contre les matchs fabriqués. Mesuré sur le moteur le 2026-08-10 : quatre
   * complices dont le même camp gagne 6-0/6-0 portent leur joueur à 5,1/8 en CINQ matchs —
   * Glicko freine, mais bien trop tard. Or un quatuor fermé n'affronte JAMAIS plus de 3
   * personnes, même en faisant tourner les équipes : c'est ce qui le distingue d'un groupe qui
   * joue aussi avec le reste du club.
   * ⚠️ Ce filtre ne retire que la place au CLASSEMENT — le niveau continue d'exister et de
   * servir aux parties ouvertes.
   */
  describe('diversité des adversaires', () => {
    const joueur = (id: string, lvl: number) => ({
      user: { id, firstName: id, lastName: 'X', avatarUrl: null, playerRatings: [{ displayLevel: lvl, rating: 1500, matchesPlayed: 30 }] },
    });
    // a, b, c, d ne jouent qu'entre eux ; e a affronté 4 personnes différentes.
    const matchsDuClub = [
      { players: [{ userId: 'a', team: 1 }, { userId: 'b', team: 1 }, { userId: 'c', team: 2 }, { userId: 'd', team: 2 }] },
      { players: [{ userId: 'a', team: 1 }, { userId: 'c', team: 1 }, { userId: 'b', team: 2 }, { userId: 'd', team: 2 }] },
      { players: [{ userId: 'e', team: 1 }, { userId: 'a', team: 1 }, { userId: 'c', team: 2 }, { userId: 'd', team: 2 }] },
      { players: [{ userId: 'e', team: 1 }, { userId: 'z', team: 1 }, { userId: 'y', team: 2 }, { userId: 'x', team: 2 }] },
    ];

    it('écarte du classement un quatuor qui n a joué que contre lui-même', async () => {
      mockBase();
      prismaMock.match.findMany.mockResolvedValue(matchsDuClub as any);
      prismaMock.clubMembership.findMany.mockResolvedValue([joueur('a', 6.5), joueur('e', 4.0)] as any);
      prismaMock.user.findUnique.mockResolvedValue({ showInLeaderboard: true, playerRatings: [{ displayLevel: 4, matchesPlayed: 30 }] } as any);

      const res = await service.clubLeaderboard('padel-arena', 'e', 'padel');
      expect(res.entries.map((x) => x.userId)).toEqual(['e']); // 'a' plafonne à 3 adversaires
    });

    /**
     * Sans ce champ, l'écran dirait « il te manque 0 match » à un joueur qui a ses 30 matchs
     * mais toujours les 3 mêmes adversaires : un chiffre juste, une explication fausse, et
     * aucun moyen de comprendre quoi faire.
     */
    it('dit au joueur exclu qu il lui manque des ADVERSAIRES, pas des matchs', async () => {
      mockBase();
      prismaMock.match.findMany.mockResolvedValue(matchsDuClub as any);
      prismaMock.clubMembership.findMany.mockResolvedValue([joueur('a', 6.5)] as any);
      prismaMock.user.findUnique.mockResolvedValue({ showInLeaderboard: true, playerRatings: [{ displayLevel: 6.5, matchesPlayed: 30 }] } as any);

      const res = await service.clubLeaderboard('padel-arena', 'a', 'padel');
      expect(res.me!.ranked).toBe(false);
      expect(res.me!.matchesToGo).toBe(0);      // il en a assez : ce n'est PAS le problème
      expect(res.me!.opponentsToGo).toBe(1);    // 3 adversaires sur 4 requis
    });

    it('opponentsToGo tombe à 0 dès que le joueur est comparable', async () => {
      mockBase();
      prismaMock.match.findMany.mockResolvedValue(matchsDuClub as any);
      prismaMock.clubMembership.findMany.mockResolvedValue([joueur('e', 4.0)] as any);
      prismaMock.user.findUnique.mockResolvedValue({ showInLeaderboard: true, playerRatings: [{ displayLevel: 4, matchesPlayed: 30 }] } as any);

      const res = await service.clubLeaderboard('padel-arena', 'e', 'padel');
      expect(res.me!.opponentsToGo).toBe(0);
      expect(res.me!.ranked).toBe(true);
    });

    it('ne demande QUE les matchs de ce club (le classement est club-scopé)', async () => {
      mockBase();
      prismaMock.match.findMany.mockResolvedValue([] as any);
      prismaMock.clubMembership.findMany.mockResolvedValue([] as any);
      prismaMock.user.findUnique.mockResolvedValue({ showInLeaderboard: false, playerRatings: [] } as any);

      await service.clubLeaderboard('padel-arena', 'u1', 'padel');
      expect(prismaMock.match.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ clubId: 'club-1', status: 'CONFIRMED', competitive: true }),
      }));
    });
  });

  it('propage le pseudo des joueurs (classement)', async () => {
    mockBase();
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { user: { id: 'u1', firstName: 'Jean', lastName: 'Dupont', avatarUrl: null, pseudo: 'padlo', playerRatings: [{ displayLevel: 6.2, rating: 1820, matchesPlayed: 30 }] } },
    ] as any);
    prismaMock.user.findUnique.mockResolvedValue({ showInLeaderboard: true, playerRatings: [{ displayLevel: 6.2, matchesPlayed: 30 }] } as any);

    const res = await service.clubLeaderboard('padel-arena', 'u1', 'padel');
    expect(res.entries[0]).toMatchObject({ pseudo: 'padlo' });
  });

  it('classe les joueurs par niveau décroissant puis rating, avec rangs', async () => {
    mockBase();
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { user: { id: 'u2', firstName: 'Bea', lastName: 'B', avatarUrl: null, playerRatings: [{ displayLevel: 5.0, rating: 1700, matchesPlayed: 12 }] } },
      { user: { id: 'u1', firstName: 'Ana', lastName: 'A', avatarUrl: null, playerRatings: [{ displayLevel: 6.2, rating: 1820, matchesPlayed: 30 }] } },
      { user: { id: 'u3', firstName: 'Cy', lastName: 'C', avatarUrl: null, playerRatings: [{ displayLevel: 5.0, rating: 1750, matchesPlayed: 8 }] } },
    ] as any);
    prismaMock.user.findUnique.mockResolvedValue({ showInLeaderboard: true, playerRatings: [{ displayLevel: 6.2, matchesPlayed: 30 }] } as any);

    const res = await service.clubLeaderboard('padel-arena', 'u1', 'padel');
    expect(res.entries.map((e) => [e.rank, e.userId])).toEqual([[1, 'u1'], [2, 'u3'], [3, 'u2']]);
    expect(res.entries[0].tier).toBe('Avancé'); // namedTier(6.2)
    expect(res.me).toEqual({ optedIn: true, ranked: true, rank: 1, level: 6.2, matchesPlayed: 30, matchesToGo: 0, opponentsToGo: 0, wins: 0, losses: 0, streak: 0 });
    // le compte super-admin plateforme est exclu du classement
    const arg = (prismaMock.clubMembership.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.where.user.isSuperAdmin).toBe(false);
  });

  it('me non classé : opt-in mais pas assez de matchs → matchesToGo', async () => {
    mockBase();
    prismaMock.clubMembership.findMany.mockResolvedValue([] as any);
    prismaMock.user.findUnique.mockResolvedValue({ showInLeaderboard: true, playerRatings: [{ displayLevel: 3.4, matchesPlayed: 3 }] } as any);

    const res = await service.clubLeaderboard('padel-arena', 'u1', 'padel');
    expect(res.entries).toEqual([]);
    expect(res.me).toEqual({ optedIn: true, ranked: false, rank: null, level: 3.4, matchesPlayed: 3, matchesToGo: 2, opponentsToGo: 0, wins: 0, losses: 0, streak: 0 });
  });

  it('me non opté : optedIn false, ranked false', async () => {
    mockBase();
    prismaMock.clubMembership.findMany.mockResolvedValue([] as any);
    prismaMock.user.findUnique.mockResolvedValue({ showInLeaderboard: false, playerRatings: [] } as any);

    const res = await service.clubLeaderboard('padel-arena', 'u1', 'padel');
    expect(res.me).toEqual({ optedIn: false, ranked: false, rank: null, level: null, matchesPlayed: 0, matchesToGo: 5, opponentsToGo: 0, wins: 0, losses: 0, streak: 0 });
  });

  it('me : bilan V/D + série depuis les matchs du club', async () => {
    mockBase();
    prismaMock.clubMembership.findMany.mockResolvedValue([] as any);
    prismaMock.user.findUnique.mockResolvedValue({ showInLeaderboard: true, playerRatings: [{ displayLevel: 5.2, matchesPlayed: 25 }] } as any);
    // desc : 3 victoires récentes puis 1 défaite → wins 3, losses 1, streak 3
    prismaMock.matchPlayer.findMany.mockResolvedValue([
      { team: 1, match: { winningTeam: 1, playedAt: new Date('2026-06-05') } },
      { team: 1, match: { winningTeam: 1, playedAt: new Date('2026-06-04') } },
      { team: 1, match: { winningTeam: 1, playedAt: new Date('2026-06-03') } },
      { team: 1, match: { winningTeam: 2, playedAt: new Date('2026-06-02') } },
    ] as any);

    const res = await service.clubLeaderboard('padel-arena', 'u1', 'padel');
    expect(res.me).toEqual({ optedIn: true, ranked: false, rank: null, level: 5.2, matchesPlayed: 25, matchesToGo: 0, opponentsToGo: 0, wins: 3, losses: 1, streak: 3 });
    // Scoping : requête matchPlayer filtrée club + sport + confirmés
    expect(prismaMock.matchPlayer.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'u1', match: { clubId: 'club-1', status: 'CONFIRMED', sportId: 'sport-padel' } },
    }));
  });

  it('refuse un non-membre (MEMBERSHIP_REQUIRED)', async () => {
    prismaMock.club.findUnique.mockResolvedValue(activeClub as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    await expect(service.clubLeaderboard('padel-arena', 'uX', 'padel')).rejects.toThrow('MEMBERSHIP_REQUIRED');
  });

  it('sport inconnu → SPORT_NOT_FOUND', async () => {
    prismaMock.club.findUnique.mockResolvedValue(activeClub as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.sport.findUnique.mockResolvedValue(null as any);
    await expect(service.clubLeaderboard('padel-arena', 'u1', 'curling')).rejects.toThrow('SPORT_NOT_FOUND');
  });

  it('clubLeaderboard refuse si le club a désactivé le niveau', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'c1', status: 'ACTIVE', levelSystemEnabled: false } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    await expect(service.clubLeaderboard('demo', 'u1')).rejects.toThrow('LEVEL_SYSTEM_DISABLED');
  });
});

describe('myClubMatchStats', () => {
  const service = new ClubService();
  beforeEach(() => jest.clearAllMocks());

  it('renvoie le bilan V/D + série du club (scopé club+sport+CONFIRMED)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    // desc : W, W, L → wins 2, losses 1, streak 2
    prismaMock.matchPlayer.findMany.mockResolvedValue([
      { team: 1, match: { winningTeam: 1, playedAt: new Date('2026-06-05') } },
      { team: 1, match: { winningTeam: 1, playedAt: new Date('2026-06-04') } },
      { team: 1, match: { winningTeam: 2, playedAt: new Date('2026-06-03') } },
    ] as any);

    const res = await service.myClubMatchStats('arena', 'u1', 'padel');
    expect(res).toEqual({ wins: 2, losses: 1, streak: 2 });
    expect(prismaMock.matchPlayer.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'u1', match: { clubId: 'club-1', status: 'CONFIRMED', sportId: 'sport-padel' } },
    }));
  });

  it('non-membre → MEMBERSHIP_REQUIRED', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    await expect(service.myClubMatchStats('arena', 'uX', 'padel')).rejects.toThrow('MEMBERSHIP_REQUIRED');
  });

  it('club inconnu → CLUB_NOT_FOUND', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    await expect(service.myClubMatchStats('nope', 'u1', 'padel')).rejects.toThrow('CLUB_NOT_FOUND');
  });

  it('sport inconnu → SPORT_NOT_FOUND', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.sport.findUnique.mockResolvedValue(null as any);
    await expect(service.myClubMatchStats('arena', 'u1', 'curling')).rejects.toThrow('SPORT_NOT_FOUND');
  });
});

describe('ClubService.resolveSlug', () => {
  const service = new ClubService();

  it('slug actuel → moved:false', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ slug: 'arena', sitePublished: true } as any);
    await expect(service.resolveSlug('arena')).resolves.toMatchObject({ slug: 'arena', moved: false });
  });

  it('alias historique → slug actuel du club, moved:true', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    prismaMock.clubSlugAlias.findUnique.mockResolvedValue({ club: { slug: 'nouveau', sitePublished: true } } as any);
    await expect(service.resolveSlug('ancien')).resolves.toMatchObject({ slug: 'nouveau', moved: true });
  });

  it('inconnu → CLUB_NOT_FOUND', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    prismaMock.clubSlugAlias.findUnique.mockResolvedValue(null as any);
    await expect(service.resolveSlug('inconnu')).rejects.toThrow('CLUB_NOT_FOUND');
  });
});

describe('ClubService.resolveSlug — verrou de publication', () => {
  const service = new ClubService();
  const BRAND = {
    id: 'c1', slug: 'neuf', name: 'Padel Neuf', tagline: 'On ouvre bientôt',
    logoUrl: null, accentColor: '#d6ff3f', backgroundTint: 'sable', titleFont: 'sport',
  };

  it('club publié : pas de question d’appartenance posée', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ ...BRAND, sitePublished: true } as any);

    const r = await service.resolveSlug('neuf', 'u1');

    expect(r.published).toBe(true);
    expect(r.insider).toBe(false);
    // ⚠️ L'invariant de coût : sans lui, chaque page de chaque club paierait deux requêtes
    // d'appartenance à cause d'une minorité de clubs en préparation.
    expect(prismaMock.clubMember.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.clubMembership.findUnique).not.toHaveBeenCalled();
  });

  // ⚠️ Le gérant qui vient de créer son club a une ligne ClubMember (rôle OWNER) et PAS de
  // ClubMembership. Ne lire que la seconde l'enfermerait dehors de son propre site.
  it('non publié : le staff seul (ClubMember) est des nôtres', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ ...BRAND, sitePublished: false } as any);
    prismaMock.clubMember.findUnique.mockResolvedValue({ id: 'm1' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);

    const r = await service.resolveSlug('neuf', 'u1');

    expect(r.published).toBe(false);
    expect(r.insider).toBe(true);
    expect(r.brand).toEqual({
      name: 'Padel Neuf', tagline: 'On ouvre bientôt', logoUrl: null,
      accentColor: '#d6ff3f', backgroundTint: 'sable', titleFont: 'sport',
    });
  });

  // ⚠️ LA garde centrale du lot du 2026-08-23 : un club qui ferme son site pour travaux ferme
  // d'abord à ses ADHÉRENTS — ce sont précisément eux qui viendraient réserver. Si ce test
  // repasse au vert avec une lecture de `clubMembership`, la fermeture ne ferme plus rien.
  it('non publié : l’adhérent (ClubMembership ACTIVE) reste DEHORS', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ ...BRAND, sitePublished: false } as any);
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);

    const r = await service.resolveSlug('neuf', 'u1');

    expect(r.insider).toBe(false);
    // La table n'est plus lue du tout : c'est ce qui rend le test non-vacuous.
    expect(prismaMock.clubMembership.findUnique).not.toHaveBeenCalled();
  });

  it('non publié, visiteur anonyme : dehors, sans aucune requête d’appartenance', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ ...BRAND, sitePublished: false } as any);

    const r = await service.resolveSlug('neuf');

    expect(r.insider).toBe(false);
    expect(prismaMock.clubMember.findUnique).not.toHaveBeenCalled();
  });

  it('alias historique : moved reste vrai et le verrou suit le club de destination', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    prismaMock.clubSlugAlias.findUnique.mockResolvedValue({ club: { ...BRAND, sitePublished: false } } as any);

    const r = await service.resolveSlug('ancien');

    expect(r).toMatchObject({ slug: 'neuf', moved: true, published: false });
  });

  // Le bloc `brand` peint la page fermée côté serveur : il doit porter ce qu'elle annonce,
  // sinon il faudrait un second appel juste pour lire deux phrases.
  it('non publié : brand porte le motif et les deux textes du club', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      ...BRAND, sitePublished: false,
      closedReason: 'MAINTENANCE', closedBadge: 'Site en travaux', closedMessage: 'Réouverture le 3 septembre.',
    } as any);

    const r = await service.resolveSlug('neuf');

    expect(r.brand).toMatchObject({
      closedReason: 'MAINTENANCE', closedBadge: 'Site en travaux', closedMessage: 'Réouverture le 3 septembre.',
    });
  });
});

describe('ClubService.updateClub — page du site fermé', () => {
  const service = new ClubService();
  beforeEach(() => { prismaMock.club.update.mockResolvedValue({ id: 'c1' } as any); });

  const dataOf = () => prismaMock.club.update.mock.calls[0][0].data as Record<string, unknown>;

  it('écrit un motif du catalogue', async () => {
    await service.updateClub('c1', { closedReason: 'SEASONAL' });
    expect(dataOf().closedReason).toBe('SEASONAL');
  });

  // ⚠️ Même règle que backgroundTint/titleFont : le front ne sait rendre que ces motifs-là.
  it('ignore un motif hors catalogue, sans échouer', async () => {
    await service.updateClub('c1', { closedReason: 'ZZZ' });
    expect(dataOf()).not.toHaveProperty('closedReason');
  });

  // ⚠️ Le vide n'est pas une page muette : NULL veut dire « le texte du motif ».
  it('un texte vidé retombe à NULL, un texte trop long est borné', async () => {
    await service.updateClub('c1', { closedBadge: '   ', closedMessage: 'x'.repeat(500) });
    expect(dataOf().closedBadge).toBeNull();
    expect((dataOf().closedMessage as string).length).toBe(200);
  });
});

describe('ClubService.createClub — slugs réservés / alias', () => {
  const service = new ClubService();

  it('SLUG_RESERVED pour un libellé technique', async () => {
    await expect(service.createClub({ ownerId: 'u1', name: 'App' })).rejects.toThrow('SLUG_RESERVED');
  });

  it('SLUG_RESERVED pour les libellés techniques additionnels (admin, support…)', async () => {
    // Un sous-domaine sur ces mots collisionnerait avec une future page technique — et un TLS
    // on-demand est déjà autorisé pour tout *.palova.fr (audit superadmin §9).
    for (const name of ['Admin', 'Status', 'Mail', 'Support', 'Aide', 'Blog', 'Cdn', 'Docs']) {
      await expect(service.createClub({ ownerId: 'u1', name })).rejects.toThrow('SLUG_RESERVED');
    }
  });

  it('SLUG_TAKEN si le slug est un alias historique d un club', async () => {
    // La vérification d'alias se fait DANS la transaction (fix TOCTOU) — on injecte via tx.
    const tx = {
      clubSlugAlias: { findUnique: jest.fn().mockResolvedValue({ slug: 'ancien-club' }) },
      club: { create: jest.fn() },
      clubMember: { create: jest.fn() },
    };
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(tx));
    await expect(service.createClub({ ownerId: 'u1', name: 'Ancien Club', siret: '44306184100047', ownerPhone: '0600000000', acceptSaasTerms: true })).rejects.toThrow('SLUG_TAKEN');
    expect(tx.club.create).not.toHaveBeenCalled();
  });
});

describe('createClub — garde SIRET', () => {
  let service: ClubService;
  const base = { ownerId: 'u1', name: 'Padel Arena', siret: '44306184100047', ownerPhone: '0600000000', acceptSaasTerms: true };

  beforeEach(() => {
    service = new ClubService();
    geocodeMock.mockResolvedValue(null);
    prismaMock.clubSlugAlias.findUnique.mockResolvedValue(null as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.club.create.mockResolvedValue({ id: 'c1', slug: 'padel-arena', name: 'Padel Arena', city: null } as any);
    prismaMock.clubMember.create.mockResolvedValue({} as any);
    prismaMock.user.update.mockResolvedValue({} as any);
    prismaMock.user.findUnique.mockResolvedValue({ firstName: 'Jean', lastName: 'Dupont', email: 'jean@test.fr' } as any);
    prismaMock.user.findMany.mockResolvedValue([{ email: 'admin@palova.fr' }] as any);
  });

  it('refuse un SIRET au format invalide (SIRET_INVALID)', async () => {
    siretValidMock.mockReturnValue(false);
    await expect(service.createClub(base)).rejects.toThrow('SIRET_INVALID');
  });

  it('refuse un téléphone gérant vide (VALIDATION_ERROR)', async () => {
    await expect(service.createClub({ ...base, ownerPhone: '' })).rejects.toThrow('VALIDATION_ERROR');
  });

  it('refuse un SIRET introuvable (SIRET_NOT_FOUND)', async () => {
    checkSiretMock.mockResolvedValue({ exists: false, active: false, legalName: null, city: null });
    await expect(service.createClub(base)).rejects.toThrow('SIRET_NOT_FOUND');
  });

  it('refuse un établissement fermé (SIRET_INACTIVE)', async () => {
    checkSiretMock.mockResolvedValue({ exists: true, active: false, legalName: 'ARENA SARL', city: 'Paris' });
    await expect(service.createClub(base)).rejects.toThrow('SIRET_INACTIVE');
  });

  it('l\'API SIRET en panne (checkSiret → null) n\'empêche pas la création (club non vérifié)', async () => {
    checkSiretMock.mockResolvedValue(null);
    const result = await service.createClub(base);
    expect(result).toBeDefined();
    const data = (prismaMock.club.create as jest.Mock).mock.calls[0][0].data;
    expect(data.siret).toBe('44306184100047');
    expect(data.siretVerifiedAt).toBeUndefined();
  });

  it('résout même si l\'envoi email au superadmin échoue (best-effort)', async () => {
    sendMailMock.mockRejectedValue(new Error('SMTP down'));
    const result = await service.createClub(base);
    expect(result).toBeDefined();
  });

  it('refuse la création sans acceptation des CGV SaaS', async () => {
    await expect(service.createClub({
      ownerId: 'u1', name: 'Club Test', siret: '44306184100047', ownerPhone: '0600000000',
    })).rejects.toThrow('CGV_NOT_ACCEPTED');
  });

  it('trace l\'acceptation CGV_SAAS dans la transaction de création', async () => {
    await service.createClub({
      ownerId: 'u1', name: 'Club Test', siret: '44306184100047', ownerPhone: '0600000000', acceptSaasTerms: true,
    });
    expect(prismaMock.legalAcceptance.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'u1', clubId: expect.any(String), document: 'CGV_SAAS', context: 'club_create' }),
    });
  });

  // ⚠️ Le défaut de COLONNE est `true` (sinon la migration éteindrait tous les clubs
  // existants) : c'est donc la création qui doit poser `false` EXPLICITEMENT. Sans ce test,
  // un club neuf naîtrait publié et l'interrupteur n'aurait plus d'objet.
  it('un club neuf naît NON publié', async () => {
    await service.createClub(base);
    expect(prismaMock.club.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ sitePublished: false }) }),
    );
  });
});

describe('levelSystemEnabled exposition', () => {
  let svc: ClubService;
  beforeEach(() => { svc = new ClubService(); });

  it('getClubBySlug renvoie levelSystemEnabled', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', slug: 'demo', name: 'Demo', status: 'ACTIVE', levelSystemEnabled: false, clubSports: [],
    } as any);
    const res = await svc.getClubBySlug('demo');
    expect(res.levelSystemEnabled).toBe(false);
    const arg = (prismaMock.club.findUnique as jest.Mock).mock.calls[0][0];
    expect(arg.select.levelSystemEnabled).toBe(true);
  });

  it('getClubBySlug expose la politique d\'annulation (cutoff + remboursement)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', slug: 'demo', name: 'Demo', status: 'ACTIVE',
      cancellationCutoffHours: 24, refundOnCancelWithinCutoff: true, clubSports: [],
    } as any);
    const res = await svc.getClubBySlug('demo');
    expect(res.cancellationCutoffHours).toBe(24);
    expect(res.refundOnCancelWithinCutoff).toBe(true);
    const arg = (prismaMock.club.findUnique as jest.Mock).mock.calls[0][0];
    expect(arg.select.cancellationCutoffHours).toBe(true);
    expect(arg.select.refundOnCancelWithinCutoff).toBe(true);
  });

  it('getClubBySlug expose stripeAccountStatus (mais pas stripeAccountId) dans le payload public', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', slug: 'demo', name: 'Demo', status: 'ACTIVE',
      stripeAccountStatus: 'ACTIVE', clubSports: [],
    } as any);
    const res = await svc.getClubBySlug('demo');
    expect((res as any).stripeAccountStatus).toBe('ACTIVE');
    const arg = (prismaMock.club.findUnique as jest.Mock).mock.calls[0][0];
    expect(arg.select.stripeAccountStatus).toBe(true);
    expect(arg.select.stripeAccountId).toBeUndefined();
  });

  it('getClubForAdmin sélectionne levelSystemEnabled', async () => {
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({} as any);
    await svc.getClubForAdmin('club-1');
    const arg = (prismaMock.club.findUniqueOrThrow as jest.Mock).mock.calls[0][0];
    expect(arg.select.levelSystemEnabled).toBe(true);
  });

  it('getClubForAdmin sélectionne les logotypes', async () => {
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({ id: 'c', logoWideUrl: '/w.png', logoWideDarkUrl: null } as any);
    await svc.getClubForAdmin('c');
    const arg = (prismaMock.club.findUniqueOrThrow as jest.Mock).mock.calls[0][0];
    expect(arg.select.logoWideUrl).toBe(true);
    expect(arg.select.logoWideDarkUrl).toBe(true);
  });

  it('updateClub accepte levelSystemEnabled', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('c1', { levelSystemEnabled: false } as any);
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.levelSystemEnabled).toBe(false);
  });

  it('updateClub ignore levelSystemEnabled absent', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('c1', { name: 'X' });
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.levelSystemEnabled).toBeUndefined();
  });
});

describe('matchLeaveRefund exposition (remboursement au départ d\'une partie payée)', () => {
  let svc: ClubService;
  beforeEach(() => { svc = new ClubService(); });

  it('getClubBySlug expose la politique de remboursement au départ', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', slug: 'demo', name: 'Demo', status: 'ACTIVE', matchLeaveRefund: 'WITHIN_CUTOFF', clubSports: [],
    } as any);
    const res = await svc.getClubBySlug('demo');
    expect((res as any).matchLeaveRefund).toBe('WITHIN_CUTOFF');
    const arg = (prismaMock.club.findUnique as jest.Mock).mock.calls[0][0];
    expect(arg.select.matchLeaveRefund).toBe(true);
  });

  it('getClubForAdmin sélectionne matchLeaveRefund', async () => {
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({} as any);
    await svc.getClubForAdmin('club-1');
    const arg = (prismaMock.club.findUniqueOrThrow as jest.Mock).mock.calls[0][0];
    expect(arg.select.matchLeaveRefund).toBe(true);
  });

  it('enregistre la politique de remboursement au départ', async () => {
    prismaMock.club.update.mockResolvedValue({ id: 'club-1' } as any);
    await svc.updateClub('club-1', { matchLeaveRefund: 'WITHIN_CUTOFF' } as any);

    expect(prismaMock.club.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ matchLeaveRefund: 'WITHIN_CUTOFF' }) }),
    );
  });

  it('updateClub ignore matchLeaveRefund absent', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { name: 'X' });
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.matchLeaveRefund).toBeUndefined();
  });
});

describe('getClubBySlug — legalReady / onlinePaymentEnabled', () => {
  let svc: ClubService;
  beforeEach(() => { svc = new ClubService(); });

  it('legalReady=true et onlinePaymentEnabled=true quand Stripe ACTIVE + socle complet', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', slug: 'demo', name: 'Demo', status: 'ACTIVE', clubSports: [],
      stripeAccountStatus: 'ACTIVE',
      legalEntityName: 'Arena SAS', legalForm: 'SAS', siret: '123', legalRepresentative: 'Cam',
      legalEmail: 'c@a.fr', legalPhone: '01', mediatorName: 'CM2C',
    } as any);
    const res = await svc.getClubBySlug('demo');
    expect((res as any).legalReady).toBe(true);
    expect((res as any).onlinePaymentEnabled).toBe(true);
  });

  it('onlinePaymentEnabled=false si le socle légal est incomplet, même Stripe ACTIVE', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', slug: 'demo', name: 'Demo', status: 'ACTIVE', clubSports: [],
      stripeAccountStatus: 'ACTIVE',
      legalEntityName: null, legalForm: null, siret: null, legalRepresentative: null,
      legalEmail: null, legalPhone: null, mediatorName: null,
    } as any);
    const res = await svc.getClubBySlug('demo');
    expect((res as any).legalReady).toBe(false);
    expect((res as any).onlinePaymentEnabled).toBe(false);
  });

  it('ne fuite jamais les champs légaux bruts dans le payload public', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', slug: 'demo', name: 'Demo', status: 'ACTIVE', clubSports: [],
      legalEntityName: 'Arena SAS', legalForm: 'SAS', siret: '123', legalRepresentative: 'Cam',
      legalEmail: 'c@a.fr', legalPhone: '01', mediatorName: 'CM2C',
    } as any);
    const res = await svc.getClubBySlug('demo');
    for (const f of LEGAL_SOCLE_FIELDS) expect(res).not.toHaveProperty(f);
  });
});

// Les feuilles d'alerte (créneau ET partie) proposaient une grille de repères figée 8h–23h :
// un club ouvert à 7h ne pouvait viser aucun de ses créneaux de 7h, l'alerte se créait et
// restait muette. Les bornes viennent donc du serveur, seul à connaître la semaine EFFECTIVE
// de chaque terrain (override de terrain, puis repli sur les heures entières historiques).
describe('getClubBySlug — bornes de la grille d’alerte (alertHours)', () => {
  let svc: ClubService;
  beforeEach(() => { svc = new ClubService(); });

  const resource = (over: Record<string, unknown>) => ({
    id: 'r', name: 'T1', attributes: null, price: 25, openHour: 8, closeHour: 22, weeklyHours: null, ...over,
  });

  it('demande les horaires du club ET ceux de chaque terrain', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'c1', slug: 'demo', name: 'D', status: 'ACTIVE', clubSports: [] } as any);
    await svc.getClubBySlug('demo');
    const arg = (prismaMock.club.findUnique as jest.Mock).mock.calls[0][0];
    expect(arg.select.weeklyHours).toBe(true);
    expect(arg.select.clubSports.select.resources.select.weeklyHours).toBe(true);
  });

  // ⚠️ Union, jamais intersection : un terrain détaché plus largement ouvert doit élargir la
  // grille, sinon ses créneaux redeviennent inatteignables.
  it('un terrain détaché plus matinal élargit la grille', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', slug: 'demo', name: 'D', status: 'ACTIVE',
      weeklyHours: { 1: { open: '09:00', close: '22:00' } },
      clubSports: [{ resources: [
        resource({ id: 'r1' }),
        resource({ id: 'r2', weeklyHours: { 1: { open: '07:00', close: '24:00' } } }),
      ] }],
    } as any);
    expect((await svc.getClubBySlug('demo') as any).alertHours).toEqual({ open: 7, close: 23 });
  });

  // ⚠️ C'est l'état de toute base migrée mais pas encore remplie par
  // `scripts/backfillWeeklyHours.ts` : sans ce repli, le correctif serait inerte là où il
  // compte le plus (la production d'aujourd'hui).
  it('semaine vide : repli sur les heures entières historiques du terrain', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', slug: 'demo', name: 'D', status: 'ACTIVE', weeklyHours: null,
      clubSports: [{ resources: [resource({ openHour: 7, closeHour: 23 })] }],
    } as any);
    expect((await svc.getClubBySlug('demo') as any).alertHours).toEqual({ open: 7, close: 23 });
  });

  it('club sans aucun terrain actif : repli sur la grille historique', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', slug: 'demo', name: 'D', status: 'ACTIVE', weeklyHours: null, clubSports: [],
    } as any);
    expect((await svc.getClubBySlug('demo') as any).alertHours).toEqual({ open: 8, close: 23 });
  });
});

describe('slugify', () => {
  it('pas de tiret final quand la coupe à 60 tombe sur un tiret', () => {
    const { slugify } = require('../club.service');
    const out = slugify('a'.repeat(59) + ' b');
    expect(out).toBe('a'.repeat(59));
    expect(out.endsWith('-')).toBe(false);
  });
});

describe('ClubService — updateClub délais', () => {
  let svc: ClubService;
  beforeEach(() => { svc = new ClubService(); });

  it('clampe les délais entre 0 et 365', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { playerChangeCutoffHours: 999, cancellationCutoffHours: -5 });
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.playerChangeCutoffHours).toBe(365);
    expect(arg.data.cancellationCutoffHours).toBe(0);
  });

  it('ignore les délais absents', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { name: 'X' });
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.playerChangeCutoffHours).toBeUndefined();
    expect(arg.data.cancellationCutoffHours).toBeUndefined();
  });
});

describe('ClubService.addClubSport — gate published', () => {
  let svc: ClubService;
  beforeEach(() => { svc = new ClubService(); });

  it('refuse d\'activer un sport non publié (SPORT_NOT_FOUND) et n\'appelle pas upsert', async () => {
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-1', published: false } as any);
    await expect(svc.addClubSport('club-1', 'sport-1')).rejects.toThrow('SPORT_NOT_FOUND');
    expect(prismaMock.clubSport.upsert).not.toHaveBeenCalled();
  });

  it('active un sport publié (published: true) et appelle upsert', async () => {
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-1', published: true } as any);
    prismaMock.clubSport.upsert.mockResolvedValue({ id: 'cs-1', clubId: 'club-1', sportId: 'sport-1' } as any);
    const result = await svc.addClubSport('club-1', 'sport-1');
    expect(result).toMatchObject({ id: 'cs-1' });
    expect(prismaMock.clubSport.upsert).toHaveBeenCalledTimes(1);
  });
});

describe('ClubService.applySportsBatch', () => {
  let svc: ClubService;
  beforeEach(() => {
    svc = new ClubService();
    prismaMock.$transaction.mockImplementation(((cb: any) => cb(prismaMock)) as any);
  });

  it('crée un nouveau sport et met à jour un sport déjà activé dans le même lot', async () => {
    prismaMock.clubSport.findMany
      .mockResolvedValueOnce([{ sportId: 'padel' }] as any) // sports déjà activés
      .mockResolvedValueOnce([{ id: 'cs-padel', sport: { id: 'padel' } }] as any); // liste finale renvoyée
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'tennis', published: true } as any);
    prismaMock.clubSport.create.mockResolvedValue({} as any);
    prismaMock.clubSport.update.mockResolvedValue({} as any);

    await svc.applySportsBatch('club-1', [
      { sportId: 'tennis', durationsMin: [] },
      { sportId: 'padel', durationsMin: [60, 90] },
    ]);

    expect(prismaMock.clubSport.create).toHaveBeenCalledWith({ data: { clubId: 'club-1', sportId: 'tennis' } });
    expect(prismaMock.clubSport.update).toHaveBeenCalledWith({
      where: { clubId_sportId: { clubId: 'club-1', sportId: 'padel' } },
      data: { durationsMin: [60, 90] },
    });
  });

  it('refuse un sport non publié (SPORT_NOT_FOUND) sans rien appliquer', async () => {
    prismaMock.clubSport.findMany.mockResolvedValueOnce([] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'tennis', published: false } as any);

    await expect(svc.applySportsBatch('club-1', [{ sportId: 'tennis', durationsMin: [] }]))
      .rejects.toThrow('SPORT_NOT_FOUND');
    expect(prismaMock.clubSport.create).not.toHaveBeenCalled();
  });

  it('refuse des durées invalides (VALIDATION_ERROR) sans rien appliquer', async () => {
    prismaMock.clubSport.findMany.mockResolvedValueOnce([{ sportId: 'padel' }] as any);

    await expect(svc.applySportsBatch('club-1', [{ sportId: 'padel', durationsMin: [10] }]))
      .rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.clubSport.update).not.toHaveBeenCalled();
  });

  it('refuse de vider les durées d\'un sport déjà activé (VALIDATION_ERROR)', async () => {
    prismaMock.clubSport.findMany.mockResolvedValueOnce([{ sportId: 'padel' }] as any);

    await expect(svc.applySportsBatch('club-1', [{ sportId: 'padel', durationsMin: [] }]))
      .rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.clubSport.update).not.toHaveBeenCalled();
  });

  it('annule tout le lot si le DEUXIÈME item est invalide (rien appliqué, même pas le premier)', async () => {
    prismaMock.clubSport.findMany.mockResolvedValueOnce([{ sportId: 'padel' }] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'tennis', published: true } as any);

    await expect(svc.applySportsBatch('club-1', [
      { sportId: 'tennis', durationsMin: [] },
      { sportId: 'padel', durationsMin: [10] }, // invalide
    ])).rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.clubSport.create).not.toHaveBeenCalled();
    expect(prismaMock.clubSport.update).not.toHaveBeenCalled();
  });

  it('refuse un sportId dupliqué dans le lot (VALIDATION_ERROR) sans rien appliquer', async () => {
    prismaMock.clubSport.findMany.mockResolvedValueOnce([] as any);

    await expect(svc.applySportsBatch('club-1', [
      { sportId: 'tennis', durationsMin: [] },
      { sportId: 'tennis', durationsMin: [60] },
    ])).rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.clubSport.create).not.toHaveBeenCalled();
    expect(prismaMock.clubSport.update).not.toHaveBeenCalled();
  });
});

describe('ClubService.listClubSports — ce qui retient un sport', () => {
  let svc: ClubService;
  beforeEach(() => {
    svc = new ClubService();
    (prismaMock.clubEventSeries.groupBy as jest.Mock).mockResolvedValue([]);
  });

  it('marque removable un sport sans aucun dépendant', async () => {
    prismaMock.clubSport.findMany.mockResolvedValue([
      { id: 'cs-badminton', sport: { id: 'badminton' }, _count: { resources: 0, tournaments: 0, clubEvents: 0 } },
    ] as any);

    const [cs] = await svc.listClubSports('club-1');

    expect(cs.removable).toBe(true);
    expect(cs.blockers).toEqual({ resources: 0, tournaments: 0, events: 0, series: 0 });
  });

  it('nomme ce qui retient un sport (terrains, tournois, events)', async () => {
    prismaMock.clubSport.findMany.mockResolvedValue([
      { id: 'cs-padel', sport: { id: 'padel' }, _count: { resources: 3, tournaments: 1, clubEvents: 0 } },
    ] as any);

    const [cs] = await svc.listClubSports('club-1');

    expect(cs.removable).toBe(false);
    expect(cs.blockers).toEqual({ resources: 3, tournaments: 1, events: 0, series: 0 });
  });

  it('compte les séries d\'animations, que le _count ne peut PAS donner (aucune relation Prisma)', async () => {
    prismaMock.clubSport.findMany.mockResolvedValue([
      { id: 'cs-padel', sport: { id: 'padel' }, _count: { resources: 0, tournaments: 0, clubEvents: 0 } },
    ] as any);
    (prismaMock.clubEventSeries.groupBy as jest.Mock).mockResolvedValue([
      { clubSportId: 'cs-padel', _count: { _all: 2 } },
    ]);

    const [cs] = await svc.listClubSports('club-1');

    expect(cs.blockers.series).toBe(2);
    expect(cs.removable).toBe(false);
    // Une seule requête pour TOUT le club, jamais une par sport.
    expect(prismaMock.clubEventSeries.groupBy).toHaveBeenCalledTimes(1);
  });
});

// Retrait d'un sport activé par erreur. Un `delete` nu est impossible : Resource.clubSport est
// en Cascade (il emporterait les terrains) pendant que Reservation.resource est en Restrict
// (erreur FK brute dès la première réservation). D'où « retirer seulement si le sport est vide ».
describe('ClubService.applySportsBatch — retrait d\'un sport', () => {
  let svc: ClubService;
  /** Aucun dépendant : le sport est vide, le retrait est permis. */
  const aucunDependant = () => {
    (prismaMock.resource.count as jest.Mock).mockResolvedValue(0);
    (prismaMock.tournament.count as jest.Mock).mockResolvedValue(0);
    (prismaMock.clubEvent.count as jest.Mock).mockResolvedValue(0);
    (prismaMock.clubEventSeries.count as jest.Mock).mockResolvedValue(0);
  };

  beforeEach(() => {
    svc = new ClubService();
    prismaMock.$transaction.mockImplementation(((cb: any) => cb(prismaMock)) as any);
    aucunDependant();
  });

  it('retire un sport vide', async () => {
    prismaMock.clubSport.findMany
      .mockResolvedValueOnce([{ id: 'cs-squash', sportId: 'squash' }] as any)
      .mockResolvedValueOnce([] as any);
    prismaMock.clubSport.delete.mockResolvedValue({} as any);

    await svc.applySportsBatch('club-1', [], ['squash']);

    expect(prismaMock.clubSport.delete).toHaveBeenCalledWith({
      where: { clubId_sportId: { clubId: 'club-1', sportId: 'squash' } },
    });
  });

  it('refuse le retrait d\'un sport portant un terrain DÉSACTIVÉ (SPORT_IN_USE)', async () => {
    // Le cas que la cascade détruirait en silence : le terrain n'est plus actif, il existe encore.
    prismaMock.clubSport.findMany.mockResolvedValueOnce([{ id: 'cs-squash', sportId: 'squash' }] as any);
    (prismaMock.resource.count as jest.Mock).mockResolvedValue(1);

    await expect(svc.applySportsBatch('club-1', [], ['squash'])).rejects.toThrow('SPORT_IN_USE');
    expect(prismaMock.clubSport.delete).not.toHaveBeenCalled();
    // Le compte de terrains ne filtre PAS sur isActive.
    const where = (prismaMock.resource.count as jest.Mock).mock.calls[0][0].where;
    expect(where).toEqual({ clubSportId: 'cs-squash' });
  });

  it('refuse le retrait d\'un sport portant un tournoi (SPORT_IN_USE)', async () => {
    prismaMock.clubSport.findMany.mockResolvedValueOnce([{ id: 'cs-squash', sportId: 'squash' }] as any);
    (prismaMock.tournament.count as jest.Mock).mockResolvedValue(1);

    await expect(svc.applySportsBatch('club-1', [], ['squash'])).rejects.toThrow('SPORT_IN_USE');
    expect(prismaMock.clubSport.delete).not.toHaveBeenCalled();
  });

  it('refuse le retrait d\'un sport portant une SÉRIE d\'animations (SPORT_IN_USE)', async () => {
    // ClubEventSeries.clubSportId n'a AUCUNE relation Prisma, donc aucune FK : sans ce compte,
    // la série survivrait en pointant dans le vide, sans la moindre erreur.
    prismaMock.clubSport.findMany.mockResolvedValueOnce([{ id: 'cs-squash', sportId: 'squash' }] as any);
    (prismaMock.clubEventSeries.count as jest.Mock).mockResolvedValue(1);

    await expect(svc.applySportsBatch('club-1', [], ['squash'])).rejects.toThrow('SPORT_IN_USE');
    expect(prismaMock.clubSport.delete).not.toHaveBeenCalled();
  });

  it('un retrait refusé annule aussi les durées du MÊME lot', async () => {
    prismaMock.clubSport.findMany.mockResolvedValueOnce([
      { id: 'cs-padel', sportId: 'padel' }, { id: 'cs-squash', sportId: 'squash' },
    ] as any);
    (prismaMock.clubEvent.count as jest.Mock).mockResolvedValue(1);

    await expect(svc.applySportsBatch('club-1', [{ sportId: 'padel', durationsMin: [60] }], ['squash']))
      .rejects.toThrow('SPORT_IN_USE');
    expect(prismaMock.clubSport.update).not.toHaveBeenCalled();
    expect(prismaMock.clubSport.delete).not.toHaveBeenCalled();
  });

  it('refuse un sport à la fois modifié et retiré dans le même lot (VALIDATION_ERROR)', async () => {
    prismaMock.clubSport.findMany.mockResolvedValueOnce([{ id: 'cs-padel', sportId: 'padel' }] as any);

    await expect(svc.applySportsBatch('club-1', [{ sportId: 'padel', durationsMin: [60] }], ['padel']))
      .rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.clubSport.update).not.toHaveBeenCalled();
    expect(prismaMock.clubSport.delete).not.toHaveBeenCalled();
  });

  it('ignore un sport qui n\'est pas activé (rien à retirer, pas d\'erreur)', async () => {
    prismaMock.clubSport.findMany
      .mockResolvedValueOnce([{ id: 'cs-padel', sportId: 'padel' }] as any)
      .mockResolvedValueOnce([] as any);

    await svc.applySportsBatch('club-1', [], ['badminton']);

    expect(prismaMock.clubSport.delete).not.toHaveBeenCalled();
  });
});

describe('ClubService — updateClub heures d\'ouverture', () => {
  let svc: ClubService;
  beforeEach(() => { svc = new ClubService(); });

  it('clampe les heures de release (0-23) et accepte un mode valide', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { bookingReleaseMode: 'WINDOW_SHIFT', publicReleaseHour: 30, memberReleaseHour: -2 });
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.bookingReleaseMode).toBe('WINDOW_SHIFT');
    expect(arg.data.publicReleaseHour).toBe(23);
    expect(arg.data.memberReleaseHour).toBe(0);
  });

  it('ignore un mode invalide', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { bookingReleaseMode: 'NOPE' as any });
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.bookingReleaseMode).toBeUndefined();
  });

  it('ignore les heures absentes', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { name: 'X' });
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.publicReleaseHour).toBeUndefined();
    expect(arg.data.memberReleaseHour).toBeUndefined();
  });
});

describe('ClubService — updateClub publication du site', () => {
  const service = new ClubService();

  it('écrit sitePublished quand il est fourni, et l’ignore sinon', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);

    await service.updateClub('c1', { sitePublished: false });
    expect(prismaMock.club.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ sitePublished: false }) }),
    );

    (prismaMock.club.update as jest.Mock).mockClear();
    await service.updateClub('c1', { name: 'X' });
    expect((prismaMock.club.update as jest.Mock).mock.calls[0][0].data).not.toHaveProperty('sitePublished');
  });
});

describe('ClubService — updateClub identité légale', () => {
  let svc: ClubService;
  beforeEach(() => { svc = new ClubService(); });

  it('écrit les champs d\'identité légale (trim) et ignore les absents', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', {
      legalEntityName: '  Padel Arena SAS  ',
      siret: ' 12345678900012 ',
      legalEmail: '  contact@arena.fr ',
    });
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.legalEntityName).toBe('Padel Arena SAS');
    expect(arg.data.siret).toBe('12345678900012');
    expect(arg.data.legalEmail).toBe('contact@arena.fr');
    expect(arg.data.legalForm).toBeUndefined();
    expect(arg.data.vatNumber).toBeUndefined();
    expect(arg.data.legalRepresentative).toBeUndefined();
    expect(arg.data.legalPhone).toBeUndefined();
    expect(arg.data.mediatorName).toBeUndefined();
    expect(arg.data.mediatorUrl).toBeUndefined();
  });

  it('vide un champ d\'identité légale passé en chaîne vide (→ null)', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { legalPhone: '   ' });
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.legalPhone).toBeNull();
  });

  it('écrit le médiateur de la consommation (trim) et l\'efface en chaîne vide', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { mediatorName: '  CM2C  ', mediatorUrl: ' https://cm2c.net ' });
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.mediatorName).toBe('CM2C');
    expect(arg.data.mediatorUrl).toBe('https://cm2c.net');

    prismaMock.club.update.mockClear();
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { mediatorName: '   ' });
    const arg2 = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg2.data.mediatorName).toBeNull();
    expect(arg2.data.mediatorUrl).toBeUndefined();
  });

  it('getClubForAdmin sélectionne les champs d\'identité légale', async () => {
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({} as any);
    await svc.getClubForAdmin('club-1');
    const arg = (prismaMock.club.findUniqueOrThrow as jest.Mock).mock.calls[0][0];
    expect(arg.select.legalEntityName).toBe(true);
    expect(arg.select.legalForm).toBe(true);
    expect(arg.select.siret).toBe(true);
    // Raison sociale renvoyée par l'API d'État à la création : c'est elle qui pré-remplit
    // `legalEntityName` dans l'étape légale du wizard. Sans elle au select, l'étape redemanderait
    // une information que Palova possède déjà.
    expect(arg.select.siretLegalName).toBe(true);
    expect(arg.select.vatNumber).toBe(true);
    expect(arg.select.legalRepresentative).toBe(true);
    expect(arg.select.legalEmail).toBe(true);
    expect(arg.select.legalPhone).toBe(true);
    expect(arg.select.mediatorName).toBe(true);
    expect(arg.select.mediatorUrl).toBe(true);
  });
});

describe('ClubService — annuaire (listClubs)', () => {
  let svc: ClubService;
  beforeEach(() => { svc = new ClubService(); });

  it('demande et expose coverImageUrl pour chaque club', async () => {
    prismaMock.club.findMany.mockResolvedValue([
      {
        id: 'c1', slug: 'demo', name: 'Padel Arena', city: 'Paris', description: null,
        accentColor: '#d6ff3f', logoUrl: null, coverImageUrl: '/uploads/covers/c1-1.jpg',
        clubSports: [{ sport: { key: 'padel', name: 'Padel', icon: '🎾' } }],
        _count: { resources: 3 },
      },
    ] as any);

    const [club] = await svc.listClubs({});
    expect(club.coverImageUrl).toBe('/uploads/covers/c1-1.jpg');
    const arg = (prismaMock.club.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.select.coverImageUrl).toBe(true);
  });

  it('compte les terrains actifs seulement (meme definition que la vitrine getClubBySlug)', async () => {
    prismaMock.club.findMany.mockResolvedValue([] as any);
    await svc.listClubs({});
    const arg = (prismaMock.club.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.select._count.select.resources).toEqual({ where: { isActive: true } });
  });

  // Un club en préparation n'est pas dans l'annuaire, même socle légal complet et case
  // « annuaire » cochée : c'est la publication du site qui commande.
  it('exclut un club non publié', async () => {
    prismaMock.club.findMany.mockResolvedValue([] as any);
    await svc.listClubs({});
    const arg = (prismaMock.club.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.where).toEqual(expect.objectContaining({ sitePublished: true }));
  });

  it('n\'affiche que les clubs au socle légal complet', async () => {
    prismaMock.club.findMany.mockResolvedValue([] as any);
    await svc.listClubs({});
    const arg = (prismaMock.club.findMany as jest.Mock).mock.calls[0][0];
    const { LEGAL_SOCLE_WHERE } = require('../legalSocle');
    expect(arg.where).toEqual(expect.objectContaining({ status: 'ACTIVE', listedInDirectory: true, ...LEGAL_SOCLE_WHERE }));
  });
});

describe('normalizeQuickPaymentMethods', () => {
  const { normalizeQuickPaymentMethods } = require('../club.service');

  it('garde les moyens autorisés, dans l\'ordre fourni', () => {
    expect(normalizeQuickPaymentMethods(['CASH', 'CARD', 'VOUCHER', 'TRANSFER', 'MEMBER']))
      .toEqual(['CASH', 'CARD', 'VOUCHER', 'TRANSFER', 'MEMBER']);
  });

  it('filtre les valeurs inconnues et dédoublonne en gardant la 1re occurrence', () => {
    expect(normalizeQuickPaymentMethods(['CARD', 'BITCOIN', 'CASH', 'CARD', 'PACK_CREDIT', 'WALLET', 'ONLINE', 'OTHER']))
      .toEqual(['CARD', 'CASH']);
  });

  it('entrée vide ou non-tableau → tableau vide', () => {
    expect(normalizeQuickPaymentMethods([])).toEqual([]);
    expect(normalizeQuickPaymentMethods('CARD' as any)).toEqual([]);
    expect(normalizeQuickPaymentMethods(null as any)).toEqual([]);
  });
});

describe('normalizeCustomPaymentMethods', () => {
  const { normalizeCustomPaymentMethods } = require('../club.service');

  it('trim, écrase les espaces multiples, jette les vides', () => {
    expect(normalizeCustomPaymentMethods(['  Chèque vacances ', '', '   ', 'Carte   cadeau']))
      .toEqual(['Chèque vacances', 'Carte cadeau']);
  });

  it('dédoublonne sans tenir compte de la casse ni des accents (2 boutons identiques au comptoir seraient indépartageables)', () => {
    expect(normalizeCustomPaymentMethods(['Carte cadeau', 'CARTE CADEAU', 'Chèque vacances', 'Cheque Vacances']))
      .toEqual(['Carte cadeau', 'Chèque vacances']);
  });

  it('tronque à 24 caractères et plafonne à 6 moyens', () => {
    expect(normalizeCustomPaymentMethods(['A'.repeat(40)])).toEqual(['A'.repeat(24)]);
    expect(normalizeCustomPaymentMethods(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toHaveLength(6);
  });

  it('entrée vide ou non-tableau → tableau vide', () => {
    expect(normalizeCustomPaymentMethods([])).toEqual([]);
    expect(normalizeCustomPaymentMethods('Lydia' as any)).toEqual([]);
    expect(normalizeCustomPaymentMethods(null as any)).toEqual([]);
  });
});

describe('ClubService — moyens d\'encaissement', () => {
  let svc2: ClubService;
  beforeEach(() => { svc2 = new ClubService(); });

  it('updateClub écrit les moyens nommés normalisés', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc2.updateClub('club-1', { customPaymentMethods: [' Carte cadeau ', 'CARTE CADEAU', 'Lydia'] } as any);
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.customPaymentMethods).toEqual(['Carte cadeau', 'Lydia']);
  });

  it('updateClub sans le champ ne touche PAS aux moyens nommés (sinon un PATCH partiel les effacerait)', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc2.updateClub('club-1', { name: 'X' } as any);
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data).not.toHaveProperty('customPaymentMethods');
  });
});

describe('ClubService — moyens d\'encaissement rapides', () => {
  let svc: ClubService;
  beforeEach(() => { svc = new ClubService(); });

  it('updateClub écrit les moyens normalisés', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { quickPaymentMethods: ['CARD', 'NOPE', 'CASH', 'CARD'] } as any);
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.quickPaymentMethods).toEqual(['CARD', 'CASH']);
  });

  it('updateClub ignore quickPaymentMethods absent (ou non-tableau)', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { name: 'X' });
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.quickPaymentMethods).toBeUndefined();
  });

  it('getClubForAdmin sélectionne quickPaymentMethods', async () => {
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({} as any);
    await svc.getClubForAdmin('club-1');
    const arg = (prismaMock.club.findUniqueOrThrow as jest.Mock).mock.calls[0][0];
    expect(arg.select.quickPaymentMethods).toBe(true);
  });

  it('updateClub écrit payAtClubOnly (booléen) et l\'ignore si absent', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { payAtClubOnly: true });
    expect((prismaMock.club.update as jest.Mock).mock.calls[0][0].data.payAtClubOnly).toBe(true);
    (prismaMock.club.update as jest.Mock).mockClear();
    await svc.updateClub('club-1', { name: 'X' });
    expect((prismaMock.club.update as jest.Mock).mock.calls[0][0].data.payAtClubOnly).toBeUndefined();
  });

  it('getClubForAdmin sélectionne payAtClubOnly', async () => {
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({} as any);
    await svc.getClubForAdmin('club-1');
    expect((prismaMock.club.findUniqueOrThrow as jest.Mock).mock.calls[0][0].select.payAtClubOnly).toBe(true);
  });

  it('updateClub écrit listOpenMatchesNationally (booléen) et l\'ignore si absent', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { listOpenMatchesNationally: true });
    expect((prismaMock.club.update as jest.Mock).mock.calls[0][0].data.listOpenMatchesNationally).toBe(true);
    (prismaMock.club.update as jest.Mock).mockClear();
    await svc.updateClub('club-1', { name: 'X' });
    expect((prismaMock.club.update as jest.Mock).mock.calls[0][0].data.listOpenMatchesNationally).toBeUndefined();
  });

  it('getClubForAdmin sélectionne listOpenMatchesNationally', async () => {
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({} as any);
    await svc.getClubForAdmin('club-1');
    expect((prismaMock.club.findUniqueOrThrow as jest.Mock).mock.calls[0][0].select.listOpenMatchesNationally).toBe(true);
  });
});

describe('club.service — persistance du département', () => {
  beforeEach(() => jest.clearAllMocks());

  it('createClub persiste department/departmentCode quand le géocodage réussit', async () => {
    geocodeMock.mockResolvedValue({
      latitude: 48.85, longitude: 2.35, region: 'Île-de-France', department: 'Paris', departmentCode: '75', postalCode: '75011', city: 'Paris',
    });
    prismaMock.clubSlugAlias.findUnique.mockResolvedValue(null as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.club.create.mockResolvedValue({ id: 'c1' } as any);
    prismaMock.clubMember.create.mockResolvedValue({} as any);

    const service = new ClubService();
    await service.createClub({ name: 'Test', address: '1 rue', city: 'Paris', ownerId: 'u1', siret: '44306184100047', ownerPhone: '0600000000', acceptSaasTerms: true } as any);

    const data = prismaMock.club.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ department: 'Paris', departmentCode: '75' });
  });
});

describe('ClubService — listClubs (géo)', () => {
  const service = new ClubService();
  const row = (over: Record<string, unknown>) => ({
    id: 'c', slug: 's', name: 'N', city: 'V', region: 'R', latitude: null, longitude: null,
    description: null, accentColor: '#000', logoUrl: null, coverImageUrl: null,
    clubSports: [], _count: { resources: 0 }, ...over,
  });

  it('filtre « city » matche ville OU région (contains, insensitive)', async () => {
    prismaMock.club.findMany.mockResolvedValue([] as any);
    await service.listClubs({ city: 'occ' });
    const arg = (prismaMock.club.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.where.OR).toEqual([
      { city:       { contains: 'occ', mode: 'insensitive' } },
      { region:     { contains: 'occ', mode: 'insensitive' } },
      { department: { contains: 'occ', mode: 'insensitive' } },
    ]);
  });

  it('listClubs filtre par codes departement (dept)', async () => {
    prismaMock.club.findMany.mockResolvedValue([] as any);
    await service.listClubs({ dept: ['2A', '2B'] });
    const arg = (prismaMock.club.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.where.departmentCode).toEqual({ in: ['2A', '2B'] });
  });

  it('listClubs : le filtre city matche aussi le nom de departement', async () => {
    prismaMock.club.findMany.mockResolvedValue([] as any);
    await service.listClubs({ city: 'gironde' });
    const arg = (prismaMock.club.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.where.OR).toEqual(expect.arrayContaining([
      { city: { contains: 'gironde', mode: 'insensitive' } },
      { region: { contains: 'gironde', mode: 'insensitive' } },
      { department: { contains: 'gironde', mode: 'insensitive' } },
    ]));
  });

  it('trie par distance croissante quand lat/lng fournis ; clubs sans coords en dernier', async () => {
    prismaMock.club.findMany.mockResolvedValue([
      row({ id: 'lyon',  latitude: 45.764, longitude: 4.8357 }),
      row({ id: 'paris', latitude: 48.8566, longitude: 2.3522 }),
      row({ id: 'nocoord', latitude: null, longitude: null }),
    ] as any);
    const res = await service.listClubs({ lat: 48.86, lng: 2.35 }); // proche de Paris
    expect(res.map((c) => c.id)).toEqual(['paris', 'lyon', 'nocoord']);
  });

  it('expose latitude/longitude/region dans la projection', async () => {
    prismaMock.club.findMany.mockResolvedValue([row({ latitude: 1, longitude: 2 })] as any);
    const res = await service.listClubs({});
    expect(res[0]).toMatchObject({ latitude: 1, longitude: 2, region: 'R' });
  });
});

describe('ClubService — géocodage create/update', () => {
  const service = new ClubService();
  beforeEach(() => {
    geocodeMock.mockReset();
    // $transaction(cb) exécute le callback avec prismaMock comme tx.
    (prismaMock.$transaction as jest.Mock).mockImplementation(async (cb: any) => cb(prismaMock));
  });

  it('createClub géocode l\'adresse et persiste lat/long/region/postalCode', async () => {
    geocodeMock.mockResolvedValue({ latitude: 48.8, longitude: 2.3, region: 'Île-de-France', postalCode: '75011', city: 'Paris' });
    prismaMock.clubSlugAlias.findUnique.mockResolvedValue(null as any);
    prismaMock.club.create.mockResolvedValue({ id: 'c1' } as any);
    prismaMock.clubMember.create.mockResolvedValue({} as any);

    await service.createClub({ ownerId: 'o1', name: 'Le Padel', address: '12 rue X', city: 'Paris', siret: '44306184100047', ownerPhone: '0600000000', acceptSaasTerms: true });

    expect(geocodeMock).toHaveBeenCalledWith({ address: '12 rue X', city: 'Paris' });
    const data = (prismaMock.club.create as jest.Mock).mock.calls[0][0].data;
    expect(data).toMatchObject({ latitude: 48.8, longitude: 2.3, region: 'Île-de-France', postalCode: '75011' });
  });

  it('createClub : géocodage en échec → club créé sans coordonnées', async () => {
    geocodeMock.mockResolvedValue(null);
    prismaMock.clubSlugAlias.findUnique.mockResolvedValue(null as any);
    prismaMock.club.create.mockResolvedValue({ id: 'c1' } as any);
    prismaMock.clubMember.create.mockResolvedValue({} as any);

    await service.createClub({ ownerId: 'o1', name: 'Le Padel', address: '12 rue X', city: 'Paris', siret: '44306184100047', ownerPhone: '0600000000', acceptSaasTerms: true });

    const data = (prismaMock.club.create as jest.Mock).mock.calls[0][0].data;
    expect(data.latitude).toBeUndefined();
  });

  it('updateClub re-géocode quand l\'adresse change', async () => {
    geocodeMock.mockResolvedValue({ latitude: 1, longitude: 2, region: 'R', postalCode: '12345', city: 'V' });
    prismaMock.club.findUnique.mockResolvedValue({ address: 'ancienne', city: 'V' } as any);
    prismaMock.club.update.mockResolvedValue({} as any);

    await service.updateClub('c1', { address: 'nouvelle' });

    expect(geocodeMock).toHaveBeenCalled();
    const data = (prismaMock.club.update as jest.Mock).mock.calls[0][0].data;
    expect(data).toMatchObject({ latitude: 1, longitude: 2, region: 'R', postalCode: '12345' });
  });

  it('updateClub ne géocode pas si l\'adresse est inchangée', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ address: 'pareille', city: 'V' } as any);
    prismaMock.club.update.mockResolvedValue({} as any);

    await service.updateClub('c1', { address: 'pareille', city: 'V' });

    expect(geocodeMock).not.toHaveBeenCalled();
  });
});

describe('normalizeClubHouseSections', () => {
  const { normalizeClubHouseSections } = require('../club.service');
  const { Prisma } = require('@prisma/client');

  it('garde l\'ordre fourni, complète les clés manquantes en fin ; kiosk absent → ajouté EN TÊTE', () => {
    expect(normalizeClubHouseSections([
      { key: 'ranking', visible: false },
      { key: 'matches', visible: true },
    ])).toEqual([
      { key: 'kiosk', visible: true },
      { key: 'ranking', visible: false },
      { key: 'matches', visible: true },
      { key: 'events', visible: true },
      { key: 'reservations', visible: true },
      { key: 'offers', visible: true },
      { key: 'clubCard', visible: true },
      { key: 'sponsors', visible: true },
    ]);
  });

  // Le podium « Top du mois » a été retiré du site le 2026-08-11 : sa clé rejoint les clés
  // inconnues. Une config déjà stockée la porte encore — elle doit être ignorée en silence,
  // pas faire tomber toute la config en DbNull (ce qui remettrait l'ordre par défaut).
  it('« top » (podium retiré) est traité comme une clé inconnue, sans perdre le reste', () => {
    const out = normalizeClubHouseSections([
      { key: 'top', visible: true },
      { key: 'matches', visible: false },
    ]) as { key: string; visible: boolean }[];
    expect(out.some((e) => e.key === 'top')).toBe(false);
    expect(out.find((e) => e.key === 'matches')).toEqual({ key: 'matches', visible: false });
    expect(out).toHaveLength(8);
  });

  it('kiosk fourni explicitement : pas dupliqué, garde sa position et sa visibilité', () => {
    const out = normalizeClubHouseSections([
      { key: 'matches', visible: true },
      { key: 'kiosk', visible: false },
    ]) as { key: string; visible: boolean }[];
    expect(out.filter((e) => e.key === 'kiosk')).toHaveLength(1);
    expect(out[0]).toEqual({ key: 'matches', visible: true });
    expect(out[1]).toEqual({ key: 'kiosk', visible: false });
    expect(out).toHaveLength(8);
  });

  it('rejette les clés inconnues (dont anciennes posters/announcements) et dédoublonne (première occurrence gagne)', () => {
    const out = normalizeClubHouseSections([
      { key: 'posters', visible: false },
      { key: 'matches', visible: false },
      { key: 'matches', visible: true },
      'nimporte',
    ]) as { key: string; visible: boolean }[];
    expect(out.find((e) => e.key === 'matches')).toEqual({ key: 'matches', visible: false });
    expect(out.some((e) => e.key === 'posters')).toBe(false);
    expect(out).toHaveLength(8);
  });

  it('visible absent ou non-false → true', () => {
    const out = normalizeClubHouseSections([{ key: 'reservations' }]) as { key: string; visible: boolean }[];
    expect(out.find((e) => e.key === 'reservations')).toEqual({ key: 'reservations', visible: true });
  });

  it('offers : visible toujours forcé à true (le contrôle réel vit dans Club.showOffersPublicly)', () => {
    const out = normalizeClubHouseSections([
      { key: 'offers', visible: false },
      { key: 'matches', visible: true },
    ]) as { key: string; visible: boolean }[];
    expect(out.find((e) => e.key === 'offers')).toEqual({ key: 'offers', visible: true });
  });

  it('non-tableau ou rien de valide → DbNull (reset)', () => {
    expect(normalizeClubHouseSections(null)).toBe(Prisma.DbNull);
    expect(normalizeClubHouseSections('x')).toBe(Prisma.DbNull);
    expect(normalizeClubHouseSections([])).toBe(Prisma.DbNull);
    expect(normalizeClubHouseSections([{ key: 'inconnu', visible: true }])).toBe(Prisma.DbNull);
  });

  it('alias legacy "agenda" (clé unique avant sa scission du 2026-07-28) se déplie EN PLACE en events+reservations, hérite position et visibilité', () => {
    const out = normalizeClubHouseSections([
      { key: 'matches', visible: true },
      { key: 'agenda', visible: false },
      { key: 'ranking', visible: true },
    ]) as { key: string; visible: boolean }[];
    expect(out).toEqual([
      { key: 'kiosk', visible: true },
      { key: 'matches', visible: true },
      { key: 'events', visible: false },
      { key: 'reservations', visible: false },
      { key: 'ranking', visible: true },
      { key: 'offers', visible: true },
      { key: 'clubCard', visible: true },
      { key: 'sponsors', visible: true },
    ]);
  });

  it('alias "agenda" n\'écrase pas une clé events/reservations déjà présente explicitement (1re occurrence gagne)', () => {
    const out = normalizeClubHouseSections([
      { key: 'events', visible: false },
      { key: 'agenda', visible: true },
    ]) as { key: string; visible: boolean }[];
    expect(out.filter((e) => e.key === 'events')).toHaveLength(1);
    expect(out.find((e) => e.key === 'events')).toEqual({ key: 'events', visible: false });
    expect(out.find((e) => e.key === 'reservations')).toEqual({ key: 'reservations', visible: true });
  });
});

describe('ClubService — sections du Club-house', () => {
  let svc: ClubService;
  beforeEach(() => { svc = new ClubService(); });

  it('updateClub écrit la config normalisée (complète, clés inconnues rejetées)', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { clubHouseSections: [{ key: 'ranking', visible: false }, { key: 'nope', visible: true }] } as any);
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.clubHouseSections[0]).toEqual({ key: 'kiosk', visible: true }); // kiosque préfixé
    expect(arg.data.clubHouseSections[1]).toEqual({ key: 'ranking', visible: false });
    expect(arg.data.clubHouseSections).toHaveLength(8);
    expect((arg.data.clubHouseSections as any[]).some((e) => e.key === 'nope')).toBe(false);
  });

  it('updateClub null → DbNull (retour à l\'ordre adaptatif)', async () => {
    const { Prisma } = require('@prisma/client');
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { clubHouseSections: null } as any);
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.clubHouseSections).toBe(Prisma.DbNull);
  });

  it('getClubBySlug expose clubHouseSections', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ status: 'ACTIVE', clubSports: [] } as any);
    await svc.getClubBySlug('demo');
    const arg = (prismaMock.club.findUnique as jest.Mock).mock.calls[0][0];
    expect(arg.select.clubHouseSections).toBe(true);
  });

  it('getClubForAdmin expose clubHouseSections', async () => {
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({} as any);
    await svc.getClubForAdmin('club-1');
    const arg = (prismaMock.club.findUniqueOrThrow as jest.Mock).mock.calls[0][0];
    expect(arg.select.clubHouseSections).toBe(true);
  });

  it('updateClub écrit clubHouseKioskSeconds normalisé (borné) ; 0 = manuel', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    await svc.updateClub('club-1', { clubHouseKioskSeconds: 99 } as any);
    expect((prismaMock.club.update as jest.Mock).mock.calls[0][0].data.clubHouseKioskSeconds).toBe(20);
    await svc.updateClub('club-1', { clubHouseKioskSeconds: 0 } as any);
    expect((prismaMock.club.update as jest.Mock).mock.calls[1][0].data.clubHouseKioskSeconds).toBe(0);
  });

  it('getClubBySlug/getClubForAdmin exposent clubHouseKioskSeconds', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ status: 'ACTIVE', clubSports: [] } as any);
    await svc.getClubBySlug('demo');
    expect((prismaMock.club.findUnique as jest.Mock).mock.calls[0][0].select.clubHouseKioskSeconds).toBe(true);
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({} as any);
    await svc.getClubForAdmin('club-1');
    expect((prismaMock.club.findUniqueOrThrow as jest.Mock).mock.calls[0][0].select.clubHouseKioskSeconds).toBe(true);
  });
});

describe('normalizeKioskSeconds', () => {
  const { normalizeKioskSeconds } = require('../club.service');
  it('0, négatif ou NaN → 0 (manuel)', () => {
    expect(normalizeKioskSeconds(0)).toBe(0);
    expect(normalizeKioskSeconds(-5)).toBe(0);
    expect(normalizeKioskSeconds(NaN)).toBe(0);
  });
  it('borne à 3..20 et arrondit', () => {
    expect(normalizeKioskSeconds(1)).toBe(3);
    expect(normalizeKioskSeconds(6)).toBe(6);
    expect(normalizeKioskSeconds(6.6)).toBe(7);
    expect(normalizeKioskSeconds(50)).toBe(20);
  });
});

describe('ClubService — listMembers (enrichi)', () => {
  let service: ClubService;
  beforeEach(() => {
    service = new ClubService();
    // Deux membres par défaut ; chaque requête d'enrichissement renvoie vide (surchargée au cas par cas).
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { id: 'm1', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, isReferee: true, createdAt: new Date('2026-01-01'),
        user: { id: 'u1', firstName: 'Olivia', lastName: 'Gerante', email: 'o@x.fr', phone: null, avatarUrl: '/uploads/avatars/u1.jpg' } },
      { id: 'm2', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, isReferee: false, createdAt: new Date('2026-01-02'),
        user: { id: 'u2', firstName: 'Paul', lastName: 'Martin', email: 'p@x.fr', phone: null, avatarUrl: null } },
    ] as any);
    prismaMock.clubMember.findMany.mockResolvedValue([{ userId: 'u1', role: 'OWNER' }] as any);
    prismaMock.subscription.findMany.mockResolvedValue([] as any);
    prismaMock.memberPackage.findMany.mockResolvedValue([] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any); // getLevelsForUsers → sportId('padel')
    prismaMock.playerRating.findMany.mockResolvedValue([] as any);
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.coach.findMany.mockResolvedValue([] as any);
  });

  it('expose staffRole depuis club_members (null pour un membre simple), en 1 requête', async () => {
    const rows = await service.listMembers('club-demo');

    expect(rows[0].staffRole).toBe('OWNER');
    expect(rows[1].staffRole).toBeNull();
    // une seule requête staff pour tout le club (pas de N+1)
    expect(prismaMock.clubMember.findMany).toHaveBeenCalledWith({ where: { clubId: 'club-demo' }, select: { userId: true, role: true } });
  });

  it('expose isCoach (actif et lié au user seulement), en 1 requête groupée', async () => {
    prismaMock.coach.findMany.mockResolvedValue([{ userId: 'u1' }] as any);
    const rows = await service.listMembers('club-demo');
    expect(rows[0].isCoach).toBe(true);
    expect(rows[1].isCoach).toBe(false);
    expect(prismaMock.coach.findMany).toHaveBeenCalledWith({
      where: { clubId: 'club-demo', isActive: true, userId: { in: ['u1', 'u2'] } },
      select: { userId: true },
    });
  });

  it('expose isReferee (facette portée par la ligne d\'adhésion, pas de requête en plus)', async () => {
    const rows = await service.listMembers('club-demo');
    expect(rows[0].isReferee).toBe(true);
    expect(rows[1].isReferee).toBe(false);
    const arg = (prismaMock.clubMembership.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.select.isReferee).toBe(true);
  });

  it('exclut les comptes supprimés (deletedAt) et le super-admin plateforme, et expose avatarUrl', async () => {
    const rows = await service.listMembers('club-demo');
    const arg = (prismaMock.clubMembership.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.where).toEqual({ clubId: 'club-demo', user: { deletedAt: null, isSuperAdmin: false } });
    expect(arg.select.user.select.avatarUrl).toBe(true);
    expect(rows[0].avatarUrl).toBe('/uploads/avatars/u1.jpg');
    expect(rows[1].avatarUrl).toBeNull();
  });

  it('mappe l\'abonnement club actif (+ objet subscription pour le cycle de vie sur la ligne)', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([{
      id: 'sub-1', userId: 'u1', planId: 'plan-1', expiresAt: new Date('2099-01-01T00:00:00Z'),
      periodPriceSnapshot: '39.00', sportKeys: ['padel'], plan: { name: 'Premium' },
      periodMonths: 1, status: 'ACTIVE',
    }] as any);
    const rows = await service.listMembers('club-demo');
    expect(rows[0].hasActiveSubscription).toBe(true);
    expect(rows[0].subscriptionPlan).toBe('Premium');
    expect(rows[0].subscription).toEqual({
      id: 'sub-1', planId: 'plan-1', planName: 'Premium',
      expiresAt: '2099-01-01T00:00:00.000Z', periodPriceSnapshot: '39.00', sportKeys: ['padel'],
      periodMonths: 1, monthlyRevenueCents: 3900,
    });
    expect(rows[1].hasActiveSubscription).toBe(false);
    expect(rows[1].subscriptionPlan).toBeNull();
    expect(rows[1].subscription).toBeNull();
    // prédicat : statut COUVRANT (PAST_DUE inclus) + non expiré ; select élargi pour la ligne
    const arg = (prismaMock.subscription.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.where.clubId).toBe('club-demo');
    expect(arg.where.status).toEqual({ in: ['ACTIVE', 'PAST_DUE'] });
    expect(arg.where.expiresAt.gt).toBeInstanceOf(Date);
    expect(arg.select.periodPriceSnapshot).toBe(true);
    expect(arg.select.sportKeys).toBe(true);
  });

  it('additionne les équivalents mensuels du membre et exclut les impayés', async () => {
    const sub = { userId: 'u1', planId: 'p1', expiresAt: new Date(Date.now() + 86_400_000), sportKeys: ['padel'], plan: { name: 'Saison' }, status: 'ACTIVE' };
    prismaMock.subscription.findMany.mockResolvedValue([
      { ...sub, id: 'season', periodMonths: 10, periodPriceSnapshot: '300.00' },
      { ...sub, id: 'annual', periodMonths: 12, periodPriceSnapshot: '120.00' },
      { ...sub, id: 'late', periodMonths: 1, periodPriceSnapshot: '50.00', status: 'PAST_DUE' },
    ] as any);
    const rows = await service.listMembers('club-demo');
    expect(rows[0].subscription).toMatchObject({ periodMonths: 10, monthlyRevenueCents: 4000 });
  });

  it('mappe hasActivePackage via isUsable (valide / expiré / vide)', async () => {
    const future = new Date(Date.now() + 86_400_000);
    const past = new Date(Date.now() - 86_400_000);
    prismaMock.memberPackage.findMany.mockResolvedValue([
      { userId: 'u1', creditsRemaining: 3, amountRemaining: null, expiresAt: future }, // utilisable
      { userId: 'u2', creditsRemaining: 0, amountRemaining: '0', expiresAt: null },     // vide → non
      { userId: 'u2', creditsRemaining: 5, amountRemaining: null, expiresAt: past },    // expiré → non
    ] as any);
    const rows = await service.listMembers('club-demo');
    expect(rows[0].hasActivePackage).toBe(true);
    expect(rows[1].hasActivePackage).toBe(false);
  });

  it('expose le niveau via getLevelsForUsers avec la clé padel fixe', async () => {
    prismaMock.playerRating.findMany.mockResolvedValue([
      { userId: 'u1', displayLevel: 4.2, rd: 80, isProvisional: false },
    ] as any);
    const rows = await service.listMembers('club-demo');
    expect(rows[0].level?.level).toBe(4.2);
    expect(rows[1].level).toBeNull();
    expect(prismaMock.sport.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { key: 'padel' } }));
  });

  it('ne throw pas si le sport padel est absent (niveaux tous null)', async () => {
    prismaMock.sport.findUnique.mockResolvedValue(null as any); // → SPORT_NOT_FOUND, avalé
    const rows = await service.listMembers('club-demo');
    expect(rows[0].level).toBeNull();
    expect(rows[1].level).toBeNull();
  });

  it('expose lastSeenAt (ISO) depuis le $queryRaw, null si absent', async () => {
    prismaMock.$queryRaw.mockResolvedValue([{ userId: 'u1', lastSeenAt: new Date('2026-07-01T10:00:00Z') }] as any);
    const rows = await service.listMembers('club-demo');
    expect(rows[0].lastSeenAt).toBe('2026-07-01T10:00:00.000Z');
    expect(rows[1].lastSeenAt).toBeNull();
  });

  it('ne fait aucune requête par membre (batch à plat)', async () => {
    await service.listMembers('club-demo');
    expect(prismaMock.subscription.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.memberPackage.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.playerRating.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
  });
});

describe('ClubService — le super-admin plateforme est invisible côté club', () => {
  let service: ClubService;
  beforeEach(() => { service = new ClubService(); });

  it('addMemberByEmail refuse le compte super-admin (USER_NOT_FOUND, comme un compte inconnu)', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u-super', isSuperAdmin: true } as any);
    await expect(service.addMemberByEmail('club-demo', 'super@palova.fr')).rejects.toThrow('USER_NOT_FOUND');
    expect(prismaMock.clubMembership.upsert).not.toHaveBeenCalled();
  });

  it('createMember refuse un email existant appartenant au super-admin (USER_NOT_FOUND)', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u-super', isSuperAdmin: true } as any);
    await expect(
      service.createMember('club-demo', { firstName: 'Super', lastName: 'Admin', email: 'super@palova.fr' }),
    ).rejects.toThrow('USER_NOT_FOUND');
    expect(prismaMock.clubMembership.upsert).not.toHaveBeenCalled();
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });
});

describe('ClubService — createMember renvoie directement la ligne membre (évite un adminGetMembers)', () => {
  let service: ClubService;
  beforeEach(() => { service = new ClubService(); });

  it('nouveau compte : member reflète le user + la membership fraîchement créés', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    prismaMock.user.create.mockResolvedValue({ id: 'u-new', firstName: 'Jo', lastName: 'Doe', email: 'jo@x.fr', phone: null, avatarUrl: null } as any);
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    prismaMock.clubMembership.create.mockResolvedValue({ id: 'mb-new', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, createdAt } as any);

    const r = await service.createMember('club-demo', { firstName: 'Jo', lastName: 'Doe', email: 'jo@x.fr' });

    expect(r.existed).toBe(false);
    expect(r.userId).toBe('u-new');
    expect(r.member).toEqual({
      id: 'mb-new', userId: 'u-new', firstName: 'Jo', lastName: 'Doe', email: 'jo@x.fr', phone: null, avatarUrl: null,
      isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, since: createdAt,
      staffRole: null, level: null, hasActiveSubscription: false, subscriptionPlan: null, subscription: null, hasActivePackage: false, lastSeenAt: null, isCoach: false,
    });
  });

  it('compte existant (autre club) : member reflète la nouvelle adhésion, pas de nouveau user créé', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u-ex', firstName: 'Léa', lastName: 'Roy', email: 'l@x.fr', phone: '0600000000', avatarUrl: 'a.png', isSuperAdmin: false } as any);
    const createdAt = new Date('2026-02-01T00:00:00.000Z');
    prismaMock.clubMembership.upsert.mockResolvedValue({ id: 'mb-ex', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, createdAt } as any);

    const r = await service.createMember('club-demo', { firstName: 'Léa', lastName: 'Roy', email: 'l@x.fr' });

    expect(r.existed).toBe(true);
    expect(r.userId).toBe('u-ex');
    expect(r.member).toMatchObject({ id: 'mb-ex', userId: 'u-ex', firstName: 'Léa', lastName: 'Roy', email: 'l@x.fr' });
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  // ⚠️ LE cas qui rend l'import du fichier adhérents possible : `User.email` est `@unique` NOT
  // NULL, et un fichier ADOC est plein de licenciés sans adresse (les enfants de l'école). On
  // pose une adresse sur `no-mail.palova.fr`, domaine bloqué EN DUR au transport.
  it('membre SANS email : adresse de remplacement sur le domaine bloqué', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    prismaMock.user.create.mockResolvedValue({ id: 'u-k', firstName: 'Tom', lastName: 'Petit', email: 'x', phone: null, avatarUrl: null } as any);
    prismaMock.clubMembership.create.mockResolvedValue({ id: 'mb-k', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, createdAt: new Date() } as any);

    // `allowNoContact` : ce test décrit le chemin de l'IMPORT, seul appelant à accepter un
    // membre sans email ni téléphone. Au comptoir, ce même appel est refusé.
    await service.createMember('club-demo', { firstName: 'Tom', lastName: 'Petit', allowNoContact: true });

    const email = (prismaMock.user.create as jest.Mock).mock.calls[0][0].data.email as string;
    expect(email).toMatch(/^membre-[0-9a-f-]{36}@no-mail\.palova\.fr$/);
    expect(email.endsWith(`@${NO_MAIL_DOMAIN}`)).toBe(true);
  });

  it('deux membres sans email reçoivent DEUX adresses distinctes', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    prismaMock.user.create.mockResolvedValue({ id: 'u', firstName: 'A', lastName: 'B', email: 'x', phone: null, avatarUrl: null } as any);
    prismaMock.clubMembership.create.mockResolvedValue({ id: 'mb', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, createdAt: new Date() } as any);

    await service.createMember('club-demo', { firstName: 'A', lastName: 'B', allowNoContact: true });
    await service.createMember('club-demo', { firstName: 'C', lastName: 'D', allowNoContact: true });

    const calls = (prismaMock.user.create as jest.Mock).mock.calls;
    expect(calls[0][0].data.email).not.toBe(calls[1][0].data.email);
  });

  it('date de naissance écrite à la création', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    prismaMock.user.create.mockResolvedValue({ id: 'u-b', firstName: 'A', lastName: 'B', email: 'a@b.fr', phone: null, avatarUrl: null } as any);
    prismaMock.clubMembership.create.mockResolvedValue({ id: 'mb-b', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, createdAt: new Date() } as any);

    await service.createMember('club-demo', { firstName: 'A', lastName: 'B', email: 'a@b.fr', birthDate: '1985-03-14' });

    expect((prismaMock.user.create as jest.Mock).mock.calls[0][0].data.birthDate)
      .toEqual(new Date('1985-03-14T00:00:00.000Z'));
  });

  // ⚠️ On COMBLE un trou, on n'écrase jamais : importer son fichier ne doit pas réécrire
  // l'identité que le joueur a saisie lui-même (même règle que `owner.attachExisting`).
  it('compte existant : la date de naissance déjà renseignée n’est PAS écrasée', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u-ex', firstName: 'L', lastName: 'R', email: 'l@x.fr', phone: null, avatarUrl: null, isSuperAdmin: false, birthDate: new Date('1990-01-01T00:00:00.000Z') } as any);
    prismaMock.clubMembership.upsert.mockResolvedValue({ id: 'mb', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, createdAt: new Date() } as any);

    await service.createMember('club-demo', { firstName: 'L', lastName: 'R', email: 'l@x.fr', birthDate: '1985-03-14' });

    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('compte existant SANS date de naissance : le trou est comblé', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u-ex', firstName: 'L', lastName: 'R', email: 'l@x.fr', phone: null, avatarUrl: null, isSuperAdmin: false, birthDate: null } as any);
    prismaMock.clubMembership.upsert.mockResolvedValue({ id: 'mb', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, createdAt: new Date() } as any);
    prismaMock.user.update.mockResolvedValue({} as any);

    await service.createMember('club-demo', { firstName: 'L', lastName: 'R', email: 'l@x.fr', birthDate: '1985-03-14' });

    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'u-ex' }, data: { birthDate: new Date('1985-03-14T00:00:00.000Z') },
    }));
  });

  // ⚠️ Sans sexe, un joueur créé au comptoir naît `sex: null` et se voit refuser l'entrée d'une
  // partie Féminine ou Mixte (`SEX_REQUIRED`) — refus que le caissier ne peut pas expliquer.
  it('le sexe est écrit à la création', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    prismaMock.user.create.mockResolvedValue({ id: 'u-s', firstName: 'A', lastName: 'B', email: 'a@b.fr', phone: null, avatarUrl: null } as any);
    prismaMock.clubMembership.create.mockResolvedValue({ id: 'mb-s', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, createdAt: new Date() } as any);

    await service.createMember('club-demo', { firstName: 'A', lastName: 'B', email: 'a@b.fr', sex: 'FEMALE' });

    expect((prismaMock.user.create as jest.Mock).mock.calls[0][0].data.sex).toBe('FEMALE');
  });

  it('sexe non renseigné : la colonne reste nulle (jamais une valeur devinée)', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    prismaMock.user.create.mockResolvedValue({ id: 'u-s2', firstName: 'A', lastName: 'B', email: 'a@b.fr', phone: null, avatarUrl: null } as any);
    prismaMock.clubMembership.create.mockResolvedValue({ id: 'mb-s2', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, createdAt: new Date() } as any);

    await service.createMember('club-demo', { firstName: 'A', lastName: 'B', email: 'a@b.fr' });

    expect((prismaMock.user.create as jest.Mock).mock.calls[0][0].data.sex).toBeNull();
  });

  it('valeur de sexe inconnue : VALIDATION_ERROR (même garde que updateMembership)', async () => {
    await expect(
      service.createMember('club-demo', { firstName: 'A', lastName: 'B', email: 'a@b.fr', sex: 'AUTRE' as never }),
    ).rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it('compte existant SANS sexe : le trou est comblé', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u-ex', firstName: 'L', lastName: 'R', email: 'l@x.fr', phone: null, avatarUrl: null, isSuperAdmin: false, birthDate: null, sex: null } as any);
    prismaMock.clubMembership.upsert.mockResolvedValue({ id: 'mb', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, createdAt: new Date() } as any);
    prismaMock.user.update.mockResolvedValue({} as any);

    await service.createMember('club-demo', { firstName: 'L', lastName: 'R', email: 'l@x.fr', sex: 'MALE' });

    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'u-ex' }, data: { sex: 'MALE' },
    }));
  });

  // ⚠️ Même règle que la date de naissance : on COMBLE, on n'écrase jamais ce que le joueur a
  // saisi lui-même — rattacher un compte au club ne réécrit pas son identité.
  it('compte existant : un sexe déjà renseigné n’est PAS écrasé', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u-ex', firstName: 'L', lastName: 'R', email: 'l@x.fr', phone: null, avatarUrl: null, isSuperAdmin: false, birthDate: null, sex: 'FEMALE' } as any);
    prismaMock.clubMembership.upsert.mockResolvedValue({ id: 'mb', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, createdAt: new Date() } as any);

    await service.createMember('club-demo', { firstName: 'L', lastName: 'R', email: 'l@x.fr', sex: 'MALE' });

    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });
});

describe('ClubService — importMembers (fichier adhérents)', () => {
  let service: ClubService;
  beforeEach(() => {
    service = new ClubService();
    prismaMock.clubMembership.findMany.mockResolvedValue([]);
    prismaMock.clubMembership.create.mockResolvedValue({ id: 'mb', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, createdAt: new Date() } as any);
    prismaMock.clubMembership.upsert.mockResolvedValue({ id: 'mb', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, watch: false, createdAt: new Date() } as any);
    prismaMock.user.create.mockResolvedValue({ id: 'u', firstName: 'A', lastName: 'B', email: 'a@b.fr', phone: null, avatarUrl: null } as any);
  });

  it('compte les créations et les rattachements', async () => {
    prismaMock.user.findFirst
      .mockResolvedValueOnce(null as any)                                                              // 1 : création
      .mockResolvedValueOnce({ id: 'u-ex', firstName: 'C', lastName: 'D', email: 'c@d.fr', phone: null, avatarUrl: null, isSuperAdmin: false, birthDate: null } as any); // 2 : rattachement

    const out = await service.importMembers('club-demo', [
      { firstName: 'A', lastName: 'B', email: 'a@b.fr' },
      { firstName: 'C', lastName: 'D', email: 'c@d.fr' },
    ]);

    expect(out).toMatchObject({ created: 1, attached: 1, total: 2, rejected: [] });
  });

  // ⚠️ Jamais transactionnel : sur 400 lignes, tout annuler pour une ligne fautive obligerait
  // le club à corriger à l'aveugle. On écrit ce qui passe et on restitue les motifs.
  it('une ligne fautive n’annule pas les autres, et son motif porte le n° du tableur', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);

    const out = await service.importMembers('club-demo', [
      { firstName: 'A', lastName: 'B', email: 'a@b.fr' },
      { firstName: '', lastName: 'Sansprenom' },
      { firstName: 'C', lastName: 'D' },
    ]);

    expect(out.created).toBe(2);
    // en-tête = ligne 1, donc la 2ᵉ ligne de données est la ligne 3 du tableur.
    expect(out.rejected).toEqual([{ line: 3, name: 'Sansprenom', reason: 'Prénom ou nom manquant' }]);
  });

  it('réimporter un licencié sans adresse ne le crée pas une seconde fois', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { membershipNo: null, user: { firstName: 'Lina', lastName: 'Roux', phone: null, birthDate: new Date('2015-04-02') } },
    ] as any);

    const out = await service.importMembers('club-demo', [
      { firstName: 'lina', lastName: 'ROUX', birthDate: '2015-04-02' }, // déjà au club
      { firstName: 'Lina', lastName: 'Roux', birthDate: '2015-04-02' }, // homonyme du même fichier
      { firstName: 'Tom', lastName: 'Roux' },
    ]);

    expect(out).toMatchObject({ created: 2, attached: 1, rejected: [] });
  });

  it('même nom mais autre date de naissance : ce sont deux personnes', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { membershipNo: null, user: { firstName: 'Lina', lastName: 'Roux', phone: null, birthDate: new Date('2015-04-02') } },
    ] as any);
    const out = await service.importMembers('club-demo', [{ firstName: 'Lina', lastName: 'Roux', birthDate: '2010-01-01' }]);
    expect(out).toMatchObject({ created: 1, attached: 0 });
  });

  it('refuse un fichier au-delà du plafond (IMPORT_TOO_LARGE)', async () => {
    const rows = Array.from({ length: MEMBER_IMPORT_MAX_ROWS + 1 }, (_, i) => ({ firstName: 'A', lastName: `B${i}` }));
    await expect(service.importMembers('club-demo', rows)).rejects.toThrow('IMPORT_TOO_LARGE');
  });

  it('refuse un tableau vide', async () => {
    await expect(service.importMembers('club-demo', [])).rejects.toThrow('VALIDATION_ERROR');
  });

  // ⚠️ La tolérance sur « 14/03/1985 » appartient au parseur client : deux grammaires de date à
  // garder d'accord seraient une divergence de plus.
  it('n’accepte que l’ISO strict pour la date de naissance', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    await service.importMembers('club-demo', [{ firstName: 'A', lastName: 'B', email: 'a@b.fr', birthDate: '14/03/1985' }]);
    expect((prismaMock.user.create as jest.Mock).mock.calls[0][0].data.birthDate).toBeNull();
  });

  it('ignore les champs qui ne sont pas des chaînes (payload forgé)', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    const out = await service.importMembers('club-demo', [
      { firstName: { $ne: null }, lastName: 'B' } as any,
      { firstName: 'A', lastName: 'B', phone: 42 as any, membershipNo: [] as any },
    ]);
    expect(out.created).toBe(1);
    expect(out.rejected).toHaveLength(1);
    expect((prismaMock.user.create as jest.Mock).mock.calls[0][0].data.phone).toBeNull();
  });
});

describe('ClubService — createMember : l\'invité (réservation par téléphone)', () => {
  let service: ClubService;
  beforeEach(() => { service = new ClubService(); });

  it('sans email : compte invité (adresse de synthèse) qui porte le téléphone', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    (prismaMock.user.create as any).mockImplementation(async (a: any) => ({
      id: 'u-guest', firstName: 'Camille', lastName: 'Roux', email: a.data.email,
      phone: a.data.phone, avatarUrl: null,
    }));
    prismaMock.clubMembership.create.mockResolvedValue({
      id: 'mb-g', isSubscriber: false, membershipNo: null, status: 'ACTIVE',
      note: null, watch: false, createdAt: new Date('2026-08-22T00:00:00.000Z'),
    } as any);

    const r = await service.createMember('club-demo', {
      firstName: 'Camille', lastName: 'Roux', phone: '0612345678',
    });

    expect(isGuestEmail(r.member.email)).toBe(true);
    expect(prismaMock.user.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ phone: '0612345678' }),
    }));
  });

  it('deux invités ne se marchent pas dessus (adresses distinctes)', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    const seen: string[] = [];
    (prismaMock.user.create as any).mockImplementation(async (a: any) => {
      seen.push(a.data.email);
      return { id: 'u' + seen.length, firstName: 'A', lastName: 'B', email: a.data.email, phone: null, avatarUrl: null };
    });
    prismaMock.clubMembership.create.mockResolvedValue({
      id: 'mb', isSubscriber: false, membershipNo: null, status: 'ACTIVE',
      note: null, watch: false, createdAt: new Date(),
    } as any);

    await service.createMember('club-demo', { firstName: 'A', lastName: 'B', phone: '0611111111' });
    await service.createMember('club-demo', { firstName: 'C', lastName: 'D', phone: '0622222222' });

    expect(seen[0]).not.toBe(seen[1]);
  });

  it('sans email NI téléphone, on refuse encore (VALIDATION_ERROR)', async () => {
    await expect(service.createMember('club-demo', { firstName: 'Camille', lastName: 'Roux' }))
      .rejects.toThrow('VALIDATION_ERROR');
  });
});

describe('ClubService — setMemberStaffRole', () => {
  let service: ClubService;
  beforeEach(() => {
    service = new ClubService();
    // Par défaut : la cible est dans le fichier-membres, sans rôle staff actuel.
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb1' } as any);
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    prismaMock.clubMember.upsert.mockResolvedValue({} as any);
    prismaMock.clubMember.deleteMany.mockResolvedValue({ count: 1 } as any);
  });

  it('promeut un membre en STAFF (upsert)', async () => {
    const r = await service.setMemberStaffRole('club-demo', 'actor', 'u9', 'STAFF');
    expect(r).toEqual({ userId: 'u9', staffRole: 'STAFF' });
    expect(prismaMock.clubMember.upsert).toHaveBeenCalledWith({
      where: { userId_clubId: { userId: 'u9', clubId: 'club-demo' } },
      update: { role: 'STAFF' },
      create: { userId: 'u9', clubId: 'club-demo', role: 'STAFF' },
    });
  });

  it('promeut un membre en ADMIN (upsert, y compris depuis STAFF)', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue({ role: 'STAFF' } as any);
    const r = await service.setMemberStaffRole('club-demo', 'actor', 'u9', 'ADMIN');
    expect(r).toEqual({ userId: 'u9', staffRole: 'ADMIN' });
    expect(prismaMock.clubMember.upsert).toHaveBeenCalledWith({
      where: { userId_clubId: { userId: 'u9', clubId: 'club-demo' } },
      update: { role: 'ADMIN' },
      create: { userId: 'u9', clubId: 'club-demo', role: 'ADMIN' },
    });
  });

  it('révoque (role null) via deleteMany non-OWNER — idempotent (0 ligne = OK)', async () => {
    prismaMock.clubMember.deleteMany.mockResolvedValue({ count: 0 } as any);
    const r = await service.setMemberStaffRole('club-demo', 'actor', 'u9', null);
    expect(r).toEqual({ userId: 'u9', staffRole: null });
    expect(prismaMock.clubMember.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u9', clubId: 'club-demo', role: { not: 'OWNER' } },
    });
    expect(prismaMock.clubMember.upsert).not.toHaveBeenCalled();
  });

  it('refuse un rôle invalide (VALIDATION_ERROR), y compris OWNER et undefined', async () => {
    await expect(service.setMemberStaffRole('club-demo', 'actor', 'u9', 'SUPER' as any)).rejects.toThrow('VALIDATION_ERROR');
    await expect(service.setMemberStaffRole('club-demo', 'actor', 'u9', 'OWNER' as any)).rejects.toThrow('VALIDATION_ERROR');
    await expect(service.setMemberStaffRole('club-demo', 'actor', 'u9', undefined as any)).rejects.toThrow('VALIDATION_ERROR');
  });

  it('refuse de modifier son propre rôle (CANNOT_CHANGE_SELF)', async () => {
    await expect(service.setMemberStaffRole('club-demo', 'u9', 'u9', 'ADMIN')).rejects.toThrow('CANNOT_CHANGE_SELF');
    expect(prismaMock.clubMember.upsert).not.toHaveBeenCalled();
  });

  it('refuse une cible hors fichier-membres (MEMBER_NOT_FOUND)', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    await expect(service.setMemberStaffRole('club-demo', 'actor', 'u9', 'STAFF')).rejects.toThrow('MEMBER_NOT_FOUND');
  });

  it('refuse de toucher un OWNER (CANNOT_CHANGE_OWNER)', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue({ role: 'OWNER' } as any);
    await expect(service.setMemberStaffRole('club-demo', 'actor', 'u9', 'STAFF')).rejects.toThrow('CANNOT_CHANGE_OWNER');
    expect(prismaMock.clubMember.upsert).not.toHaveBeenCalled();
    expect(prismaMock.clubMember.deleteMany).not.toHaveBeenCalled();
  });
});

describe('ClubService — removeMember (membre détenant un rôle staff)', () => {
  beforeEach(() => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ clubId: 'club-demo', userId: 'u9' } as any);
    // $transaction interactif : exécute le callback avec le mock comme tx
    prismaMock.$transaction.mockImplementation(((cb: any) => cb(prismaMock)) as any);
  });

  it('refuse de retirer un membre qui détient un rôle staff (MEMBER_IS_STAFF)', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue({ role: 'ADMIN' } as any);
    await expect(new ClubService().removeMember('club-demo', 'mb1')).rejects.toThrow('MEMBER_IS_STAFF');
    expect(prismaMock.clubMembership.delete).not.toHaveBeenCalled();
  });

  it('retire un membre simple (aucune ligne ClubMember)', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    prismaMock.clubMembership.delete.mockResolvedValue({} as any);
    await new ClubService().removeMember('club-demo', 'mb1');
    expect(prismaMock.clubMember.findUnique).toHaveBeenCalledWith({
      where: { userId_clubId: { userId: 'u9', clubId: 'club-demo' } }, select: { role: true },
    });
    expect(prismaMock.clubMembership.delete).toHaveBeenCalledWith({ where: { id: 'mb1' } });
  });
});

describe('ClubService — leaveClub (auto-service joueur)', () => {
  beforeEach(() => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb1', status: 'ACTIVE' } as any);
    // $transaction interactif : exécute le callback avec le mock comme tx
    prismaMock.$transaction.mockImplementation(((cb: any) => cb(prismaMock)) as any);
  });

  it('refuse si le joueur détient un rôle staff dans ce club (MEMBER_IS_STAFF)', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue({ role: 'ADMIN' } as any);
    await expect(new ClubService().leaveClub('club-demo', 'u9')).rejects.toThrow('MEMBER_IS_STAFF');
    expect(prismaMock.clubMembership.delete).not.toHaveBeenCalled();
  });

  it('supprime l’adhésion (aucun rôle staff)', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    prismaMock.clubMembership.delete.mockResolvedValue({} as any);
    await new ClubService().leaveClub('club-demo', 'u9');
    expect(prismaMock.clubMembership.findUnique).toHaveBeenCalledWith({
      where: { userId_clubId: { userId: 'u9', clubId: 'club-demo' } }, select: { id: true, status: true },
    });
    expect(prismaMock.clubMember.findUnique).toHaveBeenCalledWith({
      where: { userId_clubId: { userId: 'u9', clubId: 'club-demo' } }, select: { role: true },
    });
    expect(prismaMock.clubMembership.delete).toHaveBeenCalledWith({ where: { id: 'mb1' } });
  });

  it('refuse si le joueur n’est pas membre de ce club (MEMBERSHIP_NOT_FOUND)', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    await expect(new ClubService().leaveClub('club-demo', 'u9')).rejects.toThrow('MEMBERSHIP_NOT_FOUND');
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  // Sans cette garde, quitter puis réserver efface son propre blocage : la ligne absente,
  // assertMembershipAndWindow en recrée une ACTIVE.
  it('refuse une adhésion BLOCKED (MEMBERSHIP_BLOCKED) et la laisse en place', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb1', status: 'BLOCKED' } as any);
    await expect(new ClubService().leaveClub('club-demo', 'u9')).rejects.toThrow('MEMBERSHIP_BLOCKED');
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(prismaMock.clubMembership.delete).not.toHaveBeenCalled();
  });
});

describe('ClubService — setMemberBlocked (garde staff)', () => {
  beforeEach(() => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ clubId: 'club-demo', userId: 'u9' } as any);
    prismaMock.clubMembership.update.mockResolvedValue({} as any);
  });

  it('refuse de bloquer un membre qui détient un rôle staff (MEMBER_IS_STAFF)', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue({ role: 'OWNER' } as any);
    await expect(new ClubService().setMemberBlocked('club-demo', 'mb1', true)).rejects.toThrow('MEMBER_IS_STAFF');
    expect(prismaMock.clubMembership.update).not.toHaveBeenCalled();
  });

  it('bloque un membre simple (aucune ligne ClubMember)', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    await new ClubService().setMemberBlocked('club-demo', 'mb1', true);
    expect(prismaMock.clubMember.findUnique).toHaveBeenCalledWith({
      where: { userId_clubId: { userId: 'u9', clubId: 'club-demo' } }, select: { role: true },
    });
    expect(prismaMock.clubMembership.update).toHaveBeenCalledWith({ where: { id: 'mb1' }, data: { status: 'BLOCKED' } });
  });

  it('débloquer reste toujours permis (même un membre staff, sans lookup de rôle)', async () => {
    await new ClubService().setMemberBlocked('club-demo', 'mb1', false);
    expect(prismaMock.clubMember.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.clubMembership.update).toHaveBeenCalledWith({ where: { id: 'mb1' }, data: { status: 'ACTIVE' } });
  });
});

describe('ClubService — updateMembership (garde staff sur status BLOCKED)', () => {
  beforeEach(() => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ clubId: 'club-demo', userId: 'u9' } as any);
    prismaMock.clubMembership.update.mockResolvedValue({} as any);
  });

  it('refuse status BLOCKED sur un membre qui détient un rôle staff (MEMBER_IS_STAFF)', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue({ role: 'STAFF' } as any);
    await expect(new ClubService().updateMembership('club-demo', 'mb1', { status: 'BLOCKED' })).rejects.toThrow('MEMBER_IS_STAFF');
    expect(prismaMock.clubMembership.update).not.toHaveBeenCalled();
  });

  it('status ACTIVE et champs simples passent sans lookup de rôle', async () => {
    await new ClubService().updateMembership('club-demo', 'mb1', { status: 'ACTIVE', note: 'ok' });
    expect(prismaMock.clubMember.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.clubMembership.update).toHaveBeenCalledWith({
      where: { id: 'mb1' }, data: { status: 'ACTIVE', note: 'ok' },
    });
  });
});

describe('ClubService — updateMembership (profil élargi)', () => {
  beforeEach(() => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ clubId: 'club-demo', userId: 'u1' } as any);
    prismaMock.clubMembership.update.mockResolvedValue({ id: 'mb1' } as any);
    prismaMock.user.update.mockResolvedValue({ id: 'u1' } as any);
    prismaMock.memberNote.create.mockResolvedValue({ id: 'n1' } as any);
  });

  it('écrit prénom/nom/naissance/sexe/adresse/CP/ville sur le User', async () => {
    await new ClubService().updateMembership('club-demo', 'mb1', {
      firstName: ' Ines ', lastName: 'Andre', birthDate: '1992-09-04', sex: 'FEMALE',
      address: '12 rue des Sports', postalCode: '31000', city: 'Toulouse',
    } as any);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'u1' },
      data: expect.objectContaining({
        firstName: 'Ines', lastName: 'Andre', sex: 'FEMALE',
        address: '12 rue des Sports', postalCode: '31000', city: 'Toulouse',
        birthDate: new Date('1992-09-04'),
      }),
    }));
  });

  it('refuse un prénom vide et une date invalide', async () => {
    const svc = new ClubService();
    await expect(svc.updateMembership('club-demo', 'mb1', { firstName: '  ' } as any)).rejects.toThrow('VALIDATION_ERROR');
    await expect(svc.updateMembership('club-demo', 'mb1', { birthDate: '31/12/1990' } as any)).rejects.toThrow('VALIDATION_ERROR');
    await expect(svc.updateMembership('club-demo', 'mb1', { sex: 'X' as never } as any)).rejects.toThrow('VALIDATION_ERROR');
  });

  it('un firstName explicitement null lève VALIDATION_ERROR (pas un TypeError brut)', async () => {
    const svc = new ClubService();
    await expect(svc.updateMembership('club-demo', 'mb1', { firstName: null } as any)).rejects.toThrow('VALIDATION_ERROR');
    await expect(svc.updateMembership('club-demo', 'mb1', { lastName: null } as any)).rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('sex:null et birthDate:null effacent le champ (chemin déjà couvert par le code, verrouillé ici)', async () => {
    await new ClubService().updateMembership('club-demo', 'mb1', { sex: null, birthDate: null } as any);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ sex: null, birthDate: null }),
    }));
  });

  it('refuse la modification si la membership n\'appartient pas au club (MEMBER_NOT_FOUND)', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ clubId: 'autre-club', userId: 'u1' } as any);
    await expect(new ClubService().updateMembership('club-demo', 'mb1', { firstName: 'Jean' } as any)).rejects.toThrow('MEMBER_NOT_FOUND');
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('chaîne vide → null (adresse effacée), et ne touche pas le User sans champ User', async () => {
    await new ClubService().updateMembership('club-demo', 'mb1', { address: '  ', note: 'x' } as any);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ address: null }),
    }));
    (prismaMock.user.update as jest.Mock).mockClear();
    await new ClubService().updateMembership('club-demo', 'mb1', { note: 'y' });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('trace la modification par une note automatique portée par le staff appelant', async () => {
    await new ClubService().updateMembership('club-demo', 'mb1', { phone: '0639980003', city: 'Toulouse' } as any, 'staff-1');
    expect(prismaMock.memberNote.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        clubId: 'club-demo', userId: 'u1', authorId: 'staff-1',
        body: expect.stringContaining('✎ Profil modifié'),
      }),
    });
  });

  it("un échec de la note automatique n'annule pas la mise à jour", async () => {
    prismaMock.memberNote.create.mockRejectedValue(new Error('db down'));
    await expect(new ClubService().updateMembership('club-demo', 'mb1', { phone: '06' }, 'staff-1')).resolves.toBeDefined();
  });

  // Retrait du pseudo (2026-07-29) : le staff ne peut plus en attribuer un depuis la fiche
  // membre. Le champ est ignoré, pas rejeté — un ancien client qui l'enverrait encore ne
  // doit pas voir sa mise à jour (nom, téléphone…) échouer pour autant.
  it('ignore un pseudo envoyé sans faire échouer le reste de la mise à jour', async () => {
    await new ClubService().updateMembership('club-demo', 'mb1', { pseudo: 'SmashMaster', phone: '06' } as any, 'staff-1');
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled(); // aucun contrôle d'unicité
    const data = (prismaMock.user.update as jest.Mock).mock.calls[0][0].data;
    expect(data).not.toHaveProperty('pseudo');
    expect(data.phone).toBe('06');
  });
});

describe('ClubService — facette juge-arbitre', () => {
  let service: ClubService;
  beforeEach(() => { service = new ClubService(); });

  it('setMemberReferee : MEMBER_NOT_FOUND si la cible n\'est pas membre du club', async () => {
    prismaMock.clubMembership.updateMany.mockResolvedValue({ count: 0 } as any);
    await expect(service.setMemberReferee('club-1', 'u9', true)).rejects.toThrow('MEMBER_NOT_FOUND');
  });

  it('setMemberReferee : coche la facette (clé userId+clubId)', async () => {
    prismaMock.clubMembership.updateMany.mockResolvedValue({ count: 1 } as any);
    await expect(service.setMemberReferee('club-1', 'u9', true)).resolves.toEqual({ userId: 'u9', isReferee: true });
    expect(prismaMock.clubMembership.updateMany).toHaveBeenCalledWith({
      where: { clubId: 'club-1', userId: 'u9' }, data: { isReferee: true },
    });
  });

  it('setMemberReferee : décoche la facette (pas de garde self/owner — aucun privilège club)', async () => {
    prismaMock.clubMembership.updateMany.mockResolvedValue({ count: 1 } as any);
    await expect(service.setMemberReferee('club-1', 'u9', false)).resolves.toEqual({ userId: 'u9', isReferee: false });
    expect(prismaMock.clubMembership.updateMany).toHaveBeenCalledWith({
      where: { clubId: 'club-1', userId: 'u9' }, data: { isReferee: false },
    });
  });

  it('listReferees : vivier = membres ACTIVE portant la facette (comptes supprimés/super-admin exclus)', async () => {
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { user: { id: 'u1', firstName: 'Olivia', lastName: 'Gerante', avatarUrl: '/uploads/avatars/u1.jpg' } },
      { user: { id: 'u2', firstName: 'Paul', lastName: 'Martin', avatarUrl: null } },
    ] as any);

    const rows = await service.listReferees('club-1');

    expect(rows).toEqual([
      { userId: 'u1', firstName: 'Olivia', lastName: 'Gerante', avatarUrl: '/uploads/avatars/u1.jpg', defaults: { scoreFormat: null, groupChat: null } },
      { userId: 'u2', firstName: 'Paul', lastName: 'Martin', avatarUrl: null, defaults: { scoreFormat: null, groupChat: null } },
    ]);
    const arg = (prismaMock.clubMembership.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.where).toEqual({
      clubId: 'club-1', isReferee: true, status: 'ACTIVE', user: { deletedAt: null, isSuperAdmin: false },
    });
  });
});

describe('ClubService — personnalisation visuelle du club', () => {
  let svc: ClubService;
  beforeEach(() => {
    svc = new ClubService();
    prismaMock.club.update.mockResolvedValue({} as any);
  });

  it('les catalogues sont fermés et contiennent les valeurs par défaut', () => {
    expect(CLUB_BACKGROUND_TINTS).toEqual(['brume', 'sable', 'neige', 'sauge', 'lavande', 'terre', 'ardoise']);
    expect(CLUB_TITLE_FONTS).toEqual(['sport', 'classique', 'neon', 'ronde']);
  });

  it('accepte une ambiance et une police du catalogue', async () => {
    await svc.updateClub('c1', { backgroundTint: 'neige', titleFont: 'classique' });
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.backgroundTint).toBe('neige');
    expect(arg.data.titleFont).toBe('classique');
  });

  it('ignore une valeur hors catalogue plutôt que de l’écrire', async () => {
    await svc.updateClub('c1', { backgroundTint: 'fuchsia', titleFont: 'comic' } as never);
    const arg = (prismaMock.club.update as jest.Mock).mock.calls[0][0];
    expect(arg.data.backgroundTint).toBeUndefined();
    expect(arg.data.titleFont).toBeUndefined();
  });

  it('tronque la baseline à 60 caractères et vide -> null', async () => {
    await svc.updateClub('c1', { tagline: 'x'.repeat(80) });
    expect((prismaMock.club.update as jest.Mock).mock.calls[0][0].data.tagline).toHaveLength(60);

    (prismaMock.club.update as jest.Mock).mockClear();
    await svc.updateClub('c1', { tagline: '   ' });
    expect((prismaMock.club.update as jest.Mock).mock.calls[0][0].data.tagline).toBeNull();
  });
});

// LE RACCORD : sans ces champs dans les `select:`, la valeur s'enregistre et ne revient jamais.
describe('ClubService — lecture des champs de personnalisation', () => {
  let svc: ClubService;
  beforeEach(() => { svc = new ClubService(); });

  it('getClubBySlug les expose (sinon ClubProvider ne les verra jamais)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'c', status: 'ACTIVE', clubSports: [], clubPages: [] } as any);
    await svc.getClubBySlug('padel-arena-paris');
    const arg = (prismaMock.club.findUnique as jest.Mock).mock.calls[0][0];
    expect(arg.select.backgroundTint).toBe(true);
    expect(arg.select.titleFont).toBe(true);
    expect(arg.select.tagline).toBe(true);
  });

  it('getClubForAdmin les expose (sinon les réglages ne préremplissent pas)', async () => {
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({ id: 'c' } as any);
    await svc.getClubForAdmin('c');
    const arg = (prismaMock.club.findUniqueOrThrow as jest.Mock).mock.calls[0][0];
    expect(arg.select.backgroundTint).toBe(true);
    expect(arg.select.titleFont).toBe(true);
    expect(arg.select.tagline).toBe(true);
  });

  // Vérifier le `select` NE SUFFIT PAS : listClubs recompose son DTO champ par champ, donc
  // un champ selectionné peut être silencieusement jeté à la sortie. C'est arrivé ici.
  it('listClubs sélectionne ET restitue la baseline (carte d’annuaire)', async () => {
    prismaMock.club.findMany.mockResolvedValue([
      { id: 'c1', slug: 'demo', name: 'Démo', city: null, region: null, latitude: null, longitude: null,
        description: null, tagline: 'Le padel autrement', accentColor: '#096aca', logoUrl: null,
        coverImageUrl: null, clubSports: [], _count: { resources: 0 } },
    ] as any);
    const out = await svc.listClubs({} as any);
    const arg = (prismaMock.club.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.select.tagline).toBe(true);
    expect(out[0].tagline).toBe('Le padel autrement');
  });
});

describe('ClubService.setMemberOrganizer', () => {
  it('bascule la facette et renvoie l’état', async () => {
    prismaMock.clubMembership.updateMany.mockResolvedValue({ count: 1 } as any);
    const service = new ClubService();
    await expect(service.setMemberOrganizer('club-demo', 'u1', true)).resolves.toEqual({ userId: 'u1', isOrganizer: true });
  });

  it('lève MEMBER_NOT_FOUND si la cible n’est pas membre', async () => {
    prismaMock.clubMembership.updateMany.mockResolvedValue({ count: 0 } as any);
    const service = new ClubService();
    await expect(service.setMemberOrganizer('club-demo', 'inconnu', true)).rejects.toThrow('MEMBER_NOT_FOUND');
  });
});

describe('ClubService.listOrganizers', () => {
  it('ne renvoie que les membres ACTIVE portant la facette', async () => {
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { user: { id: 'u1', firstName: 'Léa', lastName: 'Girard', avatarUrl: null } },
    ] as any);
    const service = new ClubService();
    await expect(service.listOrganizers('club-demo')).resolves.toEqual([
      { userId: 'u1', firstName: 'Léa', lastName: 'Girard', avatarUrl: null },
    ]);
    expect(prismaMock.clubMembership.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ isOrganizer: true, status: 'ACTIVE' }) }),
    );
  });
});
