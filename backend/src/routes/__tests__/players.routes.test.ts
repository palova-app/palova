import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant dans l environnement de test (.env)');
const token = (id = 'u1') => jwt.sign({ id, email: 'test@x.fr' }, process.env.JWT_SECRET!);

const TARGET = { id: 'u2', firstName: 'Karim', lastName: 'Bennali', pseudo: null, avatarUrl: null, statsVisibility: 'NOBODY', deletedAt: null };

beforeEach(() => {
  prismaMock.userBlock.findFirst.mockResolvedValue(null);
  prismaMock.clubMembership.findMany.mockResolvedValue([]);
  prismaMock.clubMember.findMany.mockResolvedValue([]);
  prismaMock.club.findMany.mockResolvedValue([]);
  prismaMock.friendship.findUnique.mockResolvedValue(null);
  prismaMock.matchPlayer.findMany.mockResolvedValue([]);
  prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
  prismaMock.playerRating.findUnique.mockResolvedValue(null);
});

describe('GET /api/players/:userId', () => {
  it('refuse sans token (401)', async () => {
    const res = await request(app).get('/api/players/u2');
    expect(res.status).toBe(401);
  });

  it('404 si le joueur n’existe pas', async () => {
    // authMiddleware revérifie l'identité du TOKEN via le même prisma.user.findUnique
    // (cf. authCache.ts) : on ne peut pas juste mocker null pour tout le monde, sinon
    // l'appelant lui-même se ferait rejeter en 401 avant d'atteindre la route.
    prismaMock.user.findUnique.mockImplementation(((args: { where: { id: string } }) =>
      args.where.id === 'ghost' ? Promise.resolve(null) : Promise.resolve({ deletedAt: null, tokenVersion: 0 })) as any);
    const res = await request(app).get('/api/players/ghost').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'PLAYER_NOT_FOUND' });
  });

  it('profil fermé (NOBODY) : 200, canViewStats=false, matches vide', async () => {
    prismaMock.user.findUnique.mockResolvedValue(TARGET as any);
    const res = await request(app).get('/api/players/u2').set('Authorization', `Bearer ${token('u1')}`);
    expect(res.status).toBe(200);
    expect(res.body.canViewStats).toBe(false);
    expect(res.body.matches).toEqual([]);
    expect(res.body.header.userId).toBe('u2');
  });

  it('un joueur bloqué obtient canRequestStats=false (pas de bouton)', async () => {
    prismaMock.user.findUnique.mockResolvedValue(TARGET as any);
    prismaMock.userBlock.findFirst.mockResolvedValue({ id: 'b1' } as any);
    const res = await request(app).get('/api/players/u2').set('Authorization', `Bearer ${token('u1')}`);
    expect(res.body.canRequestStats).toBe(false);
  });

  it('matchesLimit invalide ou absent retombe sur 10, et le bilan porte sur TOUT l’historique', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, statsVisibility: 'PALOVA' } as any);
    // getProfile() fait 3 appels matchPlayer.findMany (togetherRows, levelPoints, historique).
    // ⚠️ Un mock unique renvoie la même valeur quel que soit l'argument : il faut distinguer
    // les trois appels par la forme de leur `where`, sinon les lignes d'historique arrivent
    // aussi dans la courbe de niveau et le bloc « Vous deux ».
    prismaMock.matchPlayer.findMany.mockImplementation(((args: any) => {
      if (args?.where?.ratingAfter || args?.where?.match?.players) return Promise.resolve([]);
      return Promise.resolve(historyRows(12));
    }) as any);

    const res = await request(app).get('/api/players/u2?matchesLimit=abc').set('Authorization', `Bearer ${token('u1')}`);

    expect(res.body.matches).toHaveLength(10);      // la PAGE est bornée au défaut
    expect(res.body.hasMoreMatches).toBe(true);
    expect(res.body.stats.played).toBe(12);         // le BILAN, lui, voit les 12
    // La requête d'historique ne porte plus de `take` : la pagination est faite en mémoire,
    // précisément pour que le bilan ci-dessus ne soit pas amputé de la page.
    expect(prismaMock.matchPlayer.findMany.mock.calls.some((c) => (c[0] as any)?.take)).toBe(false);
  });

  // ⚠️ Le raccord qui compte : `q` filtre la LISTE, jamais le BILAN. Chercher un nom dans
  // l'historique de quelqu'un ne doit pas changer ses statistiques sous ses yeux.
  it('la recherche filtre les matchs sans toucher au bilan', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, statsVisibility: 'PALOVA' } as any);
    prismaMock.matchPlayer.findMany.mockImplementation(((args: any) => {
      if (args?.where?.ratingAfter || args?.where?.match?.players) return Promise.resolve([]);
      return Promise.resolve(historyRows(12));
    }) as any);

    const res = await request(app).get('/api/players/u2?q=lea').set('Authorization', `Bearer ${token('u1')}`);

    expect(res.body.matches).toHaveLength(4);       // seuls les matchs avec Léa Girard
    expect(res.body.hasMoreMatches).toBe(false);
    expect(res.body.stats.played).toBe(12);         // le bilan ne bouge pas
  });

  // Le sujet lui-même n'est pas un résultat de recherche : sinon taper son nom rend tout.
  it('chercher le nom du sujet ne renvoie aucun match', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TARGET, statsVisibility: 'PALOVA' } as any);
    prismaMock.matchPlayer.findMany.mockImplementation(((args: any) => {
      if (args?.where?.ratingAfter || args?.where?.match?.players) return Promise.resolve([]);
      return Promise.resolve(historyRows(12));
    }) as any);

    const res = await request(app).get('/api/players/u2?q=bennali').set('Authorization', `Bearer ${token('u1')}`);
    expect(res.body.matches).toHaveLength(0);
    expect(res.body.stats.played).toBe(12);
  });
});

/** `n` matchs confirmés gagnés par u2, du plus récent au plus ancien (ordre de la requête).
 *  Les 4 premiers ont Léa Girard pour partenaire, les suivants Marc Petit — de quoi vérifier
 *  qu'une recherche filtre bien. */
function historyRows(n: number) {
  return Array.from({ length: n }, (_, i) => {
    const partner = i < 4
      ? { userId: 'p-lea', firstName: 'Léa', lastName: 'Girard' }
      : { userId: 'p-marc', firstName: 'Marc', lastName: 'Petit' };
    return {
      team: 1,
      match: {
        id: `m${i}`,
        sets: [[6, 4], [6, 4]],
        playedAt: new Date(Date.UTC(2026, 0, n - i)),
        winningTeam: 1,
        club: { timezone: 'Europe/Paris' },
        players: [
          { userId: 'u2', team: 1, ratingBefore: 4.2, user: { firstName: 'Karim', lastName: 'Bennali', pseudo: null } },
          { userId: partner.userId, team: 1, ratingBefore: 4.0, user: { firstName: partner.firstName, lastName: partner.lastName, pseudo: null } },
          { userId: 'p2', team: 2, ratingBefore: null, user: { firstName: 'Adv', lastName: 'Y', pseudo: null } },
        ],
      },
    };
  });
}

describe('POST /api/players/:userId/stats-request', () => {
  it('refuse sans token (401)', async () => {
    const res = await request(app).post('/api/players/u2/stats-request');
    expect(res.status).toBe(401);
  });

  it('renvoie toujours { ok: true }, même bloqué (succès muet)', async () => {
    prismaMock.userBlock.findFirst.mockResolvedValue({ id: 'b1' } as any);
    const res = await request(app).post('/api/players/u2/stats-request').set('Authorization', `Bearer ${token('u1')}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('429 si le débit global (rate limit) est dépassé', async () => {
    jest.spyOn(require('../../services/infra/rateLimit'), 'assertRateLimit').mockRejectedValueOnce(new Error('RATE_LIMITED'));
    const res = await request(app).post('/api/players/u2/stats-request').set('Authorization', `Bearer ${token('u1')}`);
    expect(res.status).toBe(429);
  });
});
