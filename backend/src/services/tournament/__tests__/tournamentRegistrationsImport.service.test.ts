import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';

/**
 * ⚠️ **Suite à part, et pas une section de `tournament.service.test.ts`** : l'import est le seul
 * chemin du service qui passe par `ClubService.createMember`, et le mocker au niveau du fichier
 * couperait les 2 900 lignes de tests voisines de leur vraie implémentation.
 *
 * La fabrique est déclarée AVANT l'import du service et récupérée par `jest.requireMock` :
 * `jest.mock` est hissé au-dessus des `import`, donc une variable du corps du fichier serait
 * encore en zone morte au moment où la fabrique s'exécute.
 */
jest.mock('../../club/club.service', () => {
  const createMember = jest.fn();
  return { ClubService: class { createMember = createMember; }, __createMember: createMember };
});
jest.mock('../../../email/notifications');
jest.mock('../../chat/groupChat.service', () => ({
  groupChatService: {
    syncPromotion: jest.fn().mockResolvedValue(undefined),
    syncRemoval: jest.fn().mockResolvedValue(undefined),
    syncCancellation: jest.fn().mockResolvedValue(undefined),
    syncHost: jest.fn().mockResolvedValue(undefined),
  },
}));

import { groupChatService } from '../../chat/groupChat.service';

import { TournamentService, REGISTRATION_IMPORT_MAX_ROWS } from '../tournament.service';
import { MAX_RANK_POINTS } from '../../tournamentDraw/pairWeight';
import * as notify from '../../../email/notifications';

const { __createMember: createMember } =
  jest.requireMock('../../club/club.service') as { __createMember: jest.Mock };

const service = new TournamentService();

const tournament = (over: Record<string, unknown> = {}) => ({
  id: 't1', clubId: 'club-demo', gender: 'MEN', openToWomen: true,
  maxTeams: 8, drawStatus: 'NONE', status: 'PUBLISHED', ...over,
});

/** Un binôme du fichier, tel que le parseur client le produit. */
const pair = (over: Record<string, unknown> = {}) => ({
  captain: { firstName: 'Ada', lastName: 'Bernard', email: null, rankPoints: 300 },
  partner: { firstName: 'Ines', lastName: 'Colin', email: null, rankPoints: 200 },
  ...over,
});

/** Sexe rendu par `user.findUnique` pour chaque joueur créé, par identifiant. */
let sexes: Record<string, 'MALE' | 'FEMALE' | null> = {};

beforeEach(() => {
  jest.clearAllMocks();
  sexes = {};
  prismaMock.tournament.findFirst.mockResolvedValue(tournament() as never);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  prismaMock.tournamentRegistration.findFirst.mockResolvedValue(null as never);
  prismaMock.tournamentRegistration.count.mockResolvedValue(0 as never);
  prismaMock.tournamentRegistration.create.mockResolvedValue({ id: 'reg-1' } as never);
  prismaMock.user.findUnique.mockImplementation(((args: { where: { id: string } }) =>
    Promise.resolve({ id: args.where.id, sex: sexes[args.where.id] ?? null })) as never);
  // Une adresse distincte par prénom : deux joueurs différents, deux comptes différents.
  createMember.mockImplementation((_clubId: string, p: { firstName: string }) =>
    Promise.resolve({ userId: `u-${p.firstName.toLowerCase()}`, existed: false, tempPassword: null }));
});

/** Les données de la Nᵉ inscription écrite. */
const written = (n = 0) =>
  (prismaMock.tournamentRegistration.create.mock.calls[n][0] as { data: Record<string, unknown> }).data;

describe('importRegistrations — le compte rendu', () => {
  it('écrit le binôme et rend ce qu’il a fait', async () => {
    sexes = { 'u-ada': 'MALE', 'u-ines': 'MALE' };
    const out = await service.importRegistrations('club-demo', 't1', [pair()]);
    expect(out).toEqual({ created: 1, total: 1, unverified: [], rejected: [] });
    expect(written()).toMatchObject({
      tournamentId: 't1', captainUserId: 'u-ada', partnerUserId: 'u-ines', status: 'CONFIRMED',
      captainRankPoints: 300, partnerRankPoints: 200,
    });
  });

  it('le poids de la paire passe par `pairWeight`, jamais par une addition écrite ici', async () => {
    sexes = { 'u-ada': 'MALE', 'u-ines': 'MALE' };
    await service.importRegistrations('club-demo', 't1', [pair()]);
    expect(written().seedWeight).toBe(500);
  });

  it('numérote les lignes comme le TABLEUR — en-tête compris', async () => {
    // La 1ʳᵉ ligne de données est en ligne 2 : c'est celle que le club ira corriger.
    const out = await service.importRegistrations('club-demo', 't1', [
      { captain: { firstName: 'Ada' }, partner: {} },
    ]);
    expect(out.rejected).toEqual([
      { line: 2, pair: 'Ada', reason: 'Il manque un des deux joueurs.' },
    ]);
  });

  it('écrit ce qui passe et ne s’arrête pas à la première ligne fautive', async () => {
    // ⚠️ Jamais transactionnel : tout annuler pour une ligne ferait corriger à l'aveugle.
    sexes = { 'u-ada': 'MALE', 'u-ines': 'MALE', 'u-zoe': 'MALE', 'u-luc': 'MALE' };
    const out = await service.importRegistrations('club-demo', 't1', [
      pair(),
      { captain: { firstName: '' }, partner: { firstName: 'Bob' } },
      pair({
        captain: { firstName: 'Zoe', lastName: 'Marin', email: null, rankPoints: null },
        partner: { firstName: 'Luc', lastName: 'Rey', email: null, rankPoints: null },
      }),
    ]);
    expect(out.created).toBe(2);
    expect(out.total).toBe(3);
    expect(out.rejected.map((r) => r.line)).toEqual([3]);
  });

  it('refuse le même joueur des deux côtés du binôme', async () => {
    createMember.mockResolvedValue({ userId: 'u-meme', existed: true, tempPassword: null });
    const out = await service.importRegistrations('club-demo', 't1', [pair()]);
    expect(out.created).toBe(0);
    expect(out.rejected[0].reason).toBe('Le même joueur est inscrit deux fois dans le binôme.');
    expect(prismaMock.tournamentRegistration.create).not.toHaveBeenCalled();
  });

  it('nomme le binôme déjà inscrit plutôt que de rendre un code technique', async () => {
    sexes = { 'u-ada': 'MALE', 'u-ines': 'MALE' };
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'reg-x' } as never);
    const out = await service.importRegistrations('club-demo', 't1', [pair()]);
    expect(out.rejected).toEqual([
      { line: 2, pair: 'Ada Bernard / Ines Colin', reason: 'Un de ces joueurs est déjà inscrit à ce tournoi.' },
    ]);
  });

  it('met en liste d’attente une fois le tableau plein', async () => {
    sexes = { 'u-ada': 'MALE', 'u-ines': 'MALE' };
    prismaMock.tournament.findFirst.mockResolvedValue(tournament({ maxTeams: 4 }) as never);
    prismaMock.tournamentRegistration.count.mockResolvedValue(4 as never);
    await service.importRegistrations('club-demo', 't1', [pair()]);
    expect(written().status).toBe('WAITLISTED');
  });
});

describe('importRegistrations — le genre, contrôlé seulement quand il est CONNU', () => {
  it('écrit ET signale la paire dont le sexe manque, au lieu de la refuser', async () => {
    // ⚠️ Refuser rejetterait la quasi-totalité d'un fichier réel ; se taire mettrait des
    // messieurs dans un tableau Dames.
    const out = await service.importRegistrations('club-demo', 't1', [pair()]);
    expect(out.created).toBe(1);
    expect(out.rejected).toEqual([]);
    expect(out.unverified).toEqual([{ line: 2, pair: 'Ada Bernard / Ines Colin' }]);
  });

  it('refuse la paire dont le sexe connu contredit le tableau', async () => {
    sexes = { 'u-ada': 'FEMALE', 'u-ines': 'FEMALE' };
    prismaMock.tournament.findFirst.mockResolvedValue(
      tournament({ gender: 'WOMEN', openToWomen: true }) as never,
    );
    const outOk = await service.importRegistrations('club-demo', 't1', [pair()]);
    expect(outOk.created).toBe(1);

    jest.clearAllMocks();
    prismaMock.tournament.findFirst.mockResolvedValue(
      tournament({ gender: 'WOMEN', openToWomen: true }) as never,
    );
    sexes = { 'u-ada': 'MALE', 'u-ines': 'MALE' };
    const out = await service.importRegistrations('club-demo', 't1', [pair()]);
    expect(out.created).toBe(0);
    expect(out.rejected[0].reason).toBe('Ce binôme ne correspond pas au genre du tableau.');
  });
});

describe('importRegistrations — les gardes', () => {
  it('refuse une liste vide, et une liste plus longue que le plafond', async () => {
    await expect(service.importRegistrations('club-demo', 't1', [])).rejects.toThrow('VALIDATION_ERROR');
    await expect(service.importRegistrations('club-demo', 't1', 'nope')).rejects.toThrow('VALIDATION_ERROR');
    const tooMany = Array.from({ length: REGISTRATION_IMPORT_MAX_ROWS + 1 }, () => pair());
    await expect(service.importRegistrations('club-demo', 't1', tooMany)).rejects.toThrow('IMPORT_TOO_LARGE');
  });

  it('refuse sur un tournoi d’un autre club', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(null as never);
    await expect(service.importRegistrations('club-demo', 't1', [pair()])).rejects.toThrow('TOURNAMENT_NOT_FOUND');
  });

  it('refuse un tournoi ANNULÉ, et accepte un BROUILLON', async () => {
    // ⚠️ Annulé : on inscrirait quarante binômes à une épreuve qui n'aura pas lieu, en créant
    // leurs comptes au passage. Brouillon : préparer sa liste avant de publier est l'ordre
    // dans lequel un club travaille — l'import est administratif, pas la porte du joueur.
    prismaMock.tournament.findFirst.mockResolvedValue(tournament({ status: 'CANCELLED' }) as never);
    await expect(service.importRegistrations('club-demo', 't1', [pair()])).rejects.toThrow('TOURNAMENT_CANCELLED');

    prismaMock.tournament.findFirst.mockResolvedValue(tournament({ status: 'DRAFT' }) as never);
    const out = await service.importRegistrations('club-demo', 't1', [pair()]);
    expect(out.created).toBe(1);
  });

  it('refuse une fois le tableau lancé — il n’y a plus de place où entrer', async () => {
    for (const drawStatus of ['RUNNING', 'COMPLETED']) {
      prismaMock.tournament.findFirst.mockResolvedValue(tournament({ drawStatus }) as never);
      await expect(service.importRegistrations('club-demo', 't1', [pair()])).rejects.toThrow('DRAW_RUNNING');
    }
  });

  it('un classement hors bornes est une ABSENCE, il ne coûte pas son binôme au club', async () => {
    // ⚠️ Même borne que la saisie à la main (`updateDrawWeights`) : sans elle, une paire
    // restait tête de série n°1 sur un nombre que personne n'aurait pu taper.
    sexes = { 'u-ada': 'MALE', 'u-ines': 'MALE' };
    await service.importRegistrations('club-demo', 't1', [pair({
      captain: { firstName: 'Ada', lastName: 'Bernard', email: null, rankPoints: MAX_RANK_POINTS + 1 },
      partner: { firstName: 'Ines', lastName: 'Colin', email: null, rankPoints: 200 },
    })]);
    expect(written()).toMatchObject({ captainRankPoints: null, seedWeight: null });
  });

  it('crée les comptes sans exiger de coordonnées — une liste papier n’en porte pas', async () => {
    await service.importRegistrations('club-demo', 't1', [pair()]);
    expect(createMember).toHaveBeenCalledWith('club-demo', expect.objectContaining({ allowNoContact: true }));
  });

  it('ne prévient PERSONNE — quarante binômes, c’est quatre-vingts emails', async () => {
    sexes = { 'u-ada': 'MALE', 'u-ines': 'MALE' };
    await service.importRegistrations('club-demo', 't1', [pair()]);
    expect(notify.notifyTournamentRegistration).not.toHaveBeenCalled();
  });

  it('fait entrer les ADMIS dans le groupe de discussion, en un seul appel', async () => {
    /**
     * ⚠️ L'import arrive le plus souvent APRÈS la clôture, donc le groupe est déjà ouvert :
     * sans cette synchro, le J/A annonçait « terrain changé » à la poignée de gens inscrits en
     * ligne en croyant avoir prévenu tout le monde. Les huit autres chemins d'admission
     * appellent `syncPromotion` — celui-ci ne le faisait pas.
     */
    sexes = { 'u-ada': 'MALE', 'u-ines': 'MALE', 'u-zoe': 'MALE', 'u-luc': 'MALE' };
    await service.importRegistrations('club-demo', 't1', [
      pair(),
      pair({
        captain: { firstName: 'Zoe', lastName: 'Marin', email: null, rankPoints: null },
        partner: { firstName: 'Luc', lastName: 'Rey', email: null, rankPoints: null },
      }),
    ]);
    // Un seul appel, variadique : quarante appels feraient quarante lectures du même groupe.
    expect(groupChatService.syncPromotion).toHaveBeenCalledTimes(1);
    expect(groupChatService.syncPromotion).toHaveBeenCalledWith(
      'tournament', 't1', 'u-ada', 'u-ines', 'u-zoe', 'u-luc',
    );
  });

  it('n’y fait PAS entrer la liste d’attente', async () => {
    // Le groupe est celui des confirmés : un binôme en attente n'y a pas sa place tant qu'il
    // n'est pas promu — et `syncPromotion` est justement ce que la promotion appellera.
    sexes = { 'u-ada': 'MALE', 'u-ines': 'MALE' };
    prismaMock.tournament.findFirst.mockResolvedValue(tournament({ maxTeams: 4 }) as never);
    prismaMock.tournamentRegistration.count.mockResolvedValue(4 as never);
    await service.importRegistrations('club-demo', 't1', [pair()]);
    expect(groupChatService.syncPromotion).not.toHaveBeenCalled();
  });
});
