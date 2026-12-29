import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant');
const token = () => jwt.sign({ id: 'u1', email: 'test@x.fr' }, process.env.JWT_SECRET!);

/** Mocks minimaux pour que clubLeaderboard aboutisse (0 entrées dans le classement). */
function mockLeaderboardSuccess(sportKey = 'padel') {
  prismaMock.club.findUnique.mockResolvedValue({
    id: 'club-1',
    status: 'ACTIVE',
    levelSystemEnabled: true,
  } as any);
  prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
  prismaMock.sport.findUnique.mockResolvedValue({ id: `sport-${sportKey}` } as any);
  prismaMock.clubMembership.findMany.mockResolvedValue([]);
  prismaMock.matchPlayer.findMany.mockResolvedValue([] as any);
  prismaMock.user.findUnique
    // 1er appel : authMiddleware (tokenVersion/deletedAt)
    .mockResolvedValueOnce({ deletedAt: null } as any)
    // 2e appel : meUser (showInLeaderboard + playerRatings)
    .mockResolvedValueOnce({ showInLeaderboard: false, playerRatings: [] } as any);
}

describe('GET /api/clubs/:slug/leaderboard — sport préféré', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Historique du club, lu pour le garde-fou de diversité d'adversaires. Vide ici : ces tests
    // vérifient quel SPORT est résolu, pas qui figure au classement.
    prismaMock.match.findMany.mockResolvedValue([] as never);
  });

  it('sans ?sport utilise le sport préféré de l\'appelant', async () => {
    // 1er appel à user.findUnique : authMiddleware ; 2e : résolution du sport préféré
    // (preferredSport.ts) ; 3e : meUser dans clubLeaderboard.
    prismaMock.user.findUnique
      .mockResolvedValueOnce({ deletedAt: null } as any)
      .mockResolvedValueOnce({ preferredSport: { key: 'tennis' } } as any)
      .mockResolvedValueOnce({ showInLeaderboard: false, playerRatings: [] } as any);

    prismaMock.club.findUnique.mockResolvedValue({
      id: 'club-1',
      status: 'ACTIVE',
      levelSystemEnabled: true,
    } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-tennis' } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([]);
    prismaMock.matchPlayer.findMany.mockResolvedValue([] as any);

    const res = await request(app)
      .get('/api/clubs/arena/leaderboard')
      .set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(200);
    // Le service a appelé sport.findUnique avec key:'tennis' (sport préféré)
    expect(prismaMock.sport.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { key: 'tennis' } }),
    );
    // user.findUnique doit avoir été appelé pour résoudre le sport préféré
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u1' }, select: expect.objectContaining({ preferredSport: expect.anything() }) }),
    );
    expect(res.body.sport).toBe('tennis');
  });

  it('sans préférence retombe sur padel', async () => {
    prismaMock.user.findUnique
      .mockResolvedValueOnce({ deletedAt: null } as any)
      .mockResolvedValueOnce({ preferredSport: null } as any)
      .mockResolvedValueOnce({ showInLeaderboard: false, playerRatings: [] } as any);

    prismaMock.club.findUnique.mockResolvedValue({
      id: 'club-1',
      status: 'ACTIVE',
      levelSystemEnabled: true,
    } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([]);
    prismaMock.matchPlayer.findMany.mockResolvedValue([] as any);

    const res = await request(app)
      .get('/api/clubs/arena/leaderboard')
      .set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(200);
    expect(prismaMock.sport.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { key: 'padel' } }),
    );
    expect(res.body.sport).toBe('padel');
  });

  it('?sport=padel explicite court-circuite la résolution des préférences', async () => {
    // 1er appel : authMiddleware. Seul le 2e (meUser) suit, PAS de résolution de sport préféré.
    prismaMock.user.findUnique
      .mockResolvedValueOnce({ deletedAt: null } as any)
      .mockResolvedValueOnce({ showInLeaderboard: false, playerRatings: [] } as any);

    prismaMock.club.findUnique.mockResolvedValue({
      id: 'club-1',
      status: 'ACTIVE',
      levelSystemEnabled: true,
    } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([]);
    prismaMock.matchPlayer.findMany.mockResolvedValue([] as any);

    const res = await request(app)
      .get('/api/clubs/arena/leaderboard?sport=padel')
      .set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(200);
    expect(prismaMock.sport.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { key: 'padel' } }),
    );
    // user.findUnique NE doit PAS avoir été appelé pour résoudre le sport préféré
    // (le seul appel attendu est meUser dans clubLeaderboard, qui ne sélectionne PAS preferredSport)
    const callsWithPreferredSport = prismaMock.user.findUnique.mock.calls.filter(
      (args: any[]) => args[0]?.select?.preferredSport !== undefined,
    );
    expect(callsWithPreferredSport).toHaveLength(0);
    expect(res.body.sport).toBe('padel');
  });

  it('sans token, retombe sur padel sans chercher de sport préféré', async () => {
    // Le 401 d'avant a disparu avec l'ouverture au public (2026-08-11) ; ce qui reste vrai,
    // c'est qu'on ne va PAS lire les préférences d'un visiteur qui n'a pas de compte.
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE', levelSystemEnabled: true } as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([]);
    prismaMock.matchPlayer.findMany.mockResolvedValue([] as any);

    const res = await request(app).get('/api/clubs/arena/leaderboard');

    expect(res.status).toBe(200);
    expect(res.body.sport).toBe('padel');
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });
});

describe('GET /api/clubs/:slug/leaderboard — pastille de vie', () => {
  beforeEach(() => jest.clearAllMocks());

  /** Un classé, quatre adversaires distincts, un match joué hier — mais AUCUN rating appliqué
   *  sur la ligne de match (c'est le cas de tout match dont le niveau n'a pas encore été posé,
   *  et de tout le décor de démonstration). */
  function mockUnRankedPlayerWithRecentMatch(playedAt: Date) {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE', levelSystemEnabled: true } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { user: { id: 'u1', firstName: 'Lucas', lastName: 'Martin', avatarUrl: null, pseudo: null,
        playerRatings: [{ displayLevel: 5, rating: 1500, matchesPlayed: 12 }] } },
    ] as any);
    // Quatre adversaires distincts, sinon le garde-fou de diversité écarte le joueur.
    prismaMock.match.findMany.mockResolvedValue([
      { players: [{ userId: 'u1', team: 1 }, { userId: 'a', team: 2 }, { userId: 'b', team: 2 }] },
      { players: [{ userId: 'u1', team: 1 }, { userId: 'c', team: 2 }, { userId: 'd', team: 2 }] },
    ] as never);
    // ⚠️ UN seul mock pour DEUX appels (`leaderboardMotion` puis `computeClubMatchStats`) : la
    // ligne doit porter les champs des deux `select`, sinon le bilan V/D lève sur `winningTeam`.
    prismaMock.matchPlayer.findMany.mockResolvedValue([
      { userId: 'u1', ratingBefore: null, ratingAfter: null, team: 1, match: { playedAt, winningTeam: 1 } },
    ] as any);
    // 1er appel : authMiddleware · 2e : résolution du sport préféré · 3e : meUser.
    prismaMock.user.findUnique
      .mockResolvedValueOnce({ deletedAt: null } as any)
      .mockResolvedValueOnce({ preferredSport: null } as any)
      .mockResolvedValueOnce({ showInLeaderboard: true, playerRatings: [{ displayLevel: 5, matchesPlayed: 12 }] } as any);
  }

  it('ne demande PAS un niveau appliqué pour dater le dernier match', async () => {
    // ⚠️ « Quand a-t-il joué pour la dernière fois » ne doit RIEN devoir au rating : tant que la
    // requête exigeait `ratingAfter: { not: null }`, un joueur sortant du terrain était annoncé
    // « pas joué depuis 3 mois ». C'était vrai des 30 lignes du classement d'une démonstration
    // (le décor pose `ratingsAppliedAt` sans rejouer Glicko, donc sans ratings par ligne) et de
    // tout match confirmé dont le niveau n'a pas encore été posé.
    // ⚠️ L'assertion porte sur le WHERE, pas sur la réponse : le mock Prisma ne filtre rien, un
    // test qui lirait `entries[0].lastPlayedAt` passerait avec ou sans le défaut.
    const hier = new Date(Date.now() - 86400e3);
    mockUnRankedPlayerWithRecentMatch(hier);

    const res = await request(app)
      .get('/api/clubs/arena/leaderboard')
      .set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(200);
    const motionCall = prismaMock.matchPlayer.findMany.mock.calls
      .find((args: any[]) => args[0]?.where?.match?.playedAt !== undefined);
    expect(motionCall).toBeDefined();
    expect((motionCall as any[])[0].where.ratingAfter).toBeUndefined();
  });

  it('n’annonce AUCUN delta quand le niveau n’a pas été appliqué', async () => {
    // ⚠️ `null` (le backend ne sait pas) ≠ `0` (il a joué sans bouger). Sans niveau posé sur la
    // ligne de match, `ratingAfter - ratingBefore` vaut 0 en JavaScript : le classement ferait
    // alors passer 30 joueurs pour « stables » là où il n'a rien à dire.
    mockUnRankedPlayerWithRecentMatch(new Date(Date.now() - 86400e3));

    const res = await request(app)
      .get('/api/clubs/arena/leaderboard')
      .set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(200);
    expect(res.body.entries[0].delta30d).toBeNull();
  });
});

describe('GET /api/clubs/:slug/leaderboard — visiteur sans compte', () => {
  beforeEach(() => jest.clearAllMocks());

  /** Un club avec un classé, vu par quelqu'un qui n'a pas de session. */
  function mockAnonymous() {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE', levelSystemEnabled: true } as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { user: { id: 'u9', firstName: 'Lucas', lastName: 'Martin', avatarUrl: null, pseudo: null,
        playerRatings: [{ displayLevel: 5, rating: 1500, matchesPlayed: 12 }] } },
    ] as any);
    prismaMock.match.findMany.mockResolvedValue([
      { players: [{ userId: 'u9', team: 1 }, { userId: 'a', team: 2 }, { userId: 'b', team: 2 }] },
      { players: [{ userId: 'u9', team: 1 }, { userId: 'c', team: 2 }, { userId: 'd', team: 2 }] },
    ] as never);
    prismaMock.matchPlayer.findMany.mockResolvedValue([] as any);
  }

  it('sert le classement SANS token', async () => {
    // ⚠️ Même trou que /reserver, comble le 2026-08-10 : la demonstration envoyee aux clubs
    // promet « rien a creer », et le classement est l'une de ses plus belles pages. Le verrou
    // reel reste l'opt-in `showInLeaderboard` de chaque joueur, plus l'absence d'indexation.
    mockAnonymous();
    const res = await request(app).get('/api/clubs/arena/leaderboard');
    expect(res.status).toBe(200);
    expect(res.body.entries).toHaveLength(1);
    expect(res.body.entries[0].firstName).toBe('Lucas');
  });

  it('ne prétend RIEN sur la place du visiteur', async () => {
    // ⚠️ `me` doit être null, jamais un objet a zero : « il te manque 5 matchs » adresse a
    // quelqu'un qui n'a pas de compte serait un non-sens, et `optedIn: false` le pousserait
    // vers un reglage qu'il ne peut pas atteindre.
    mockAnonymous();
    const res = await request(app).get('/api/clubs/arena/leaderboard');
    expect(res.body.me).toBeNull();
  });

  it('n’interroge PAS l’adhésion quand il n’y a personne à interroger', async () => {
    mockAnonymous();
    await request(app).get('/api/clubs/arena/leaderboard');
    expect(prismaMock.clubMembership.findUnique).not.toHaveBeenCalled();
  });
});
