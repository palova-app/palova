jest.mock('../../../email/notifications', () => ({
  __esModule: true,
  notifyMatchPendingConfirmation: jest.fn(),
  notifyNewMatchComment: jest.fn(),
  notifyMatchReminder: jest.fn(),
  notifyMatchCorrected: jest.fn(),
  notifyLevelChanged: jest.fn(),
  notifyMatchNoAgreement: jest.fn(),
}));
jest.mock('../../infra/rateLimit', () => ({ assertRateLimit: jest.fn() }));

import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { Prisma } from '@prisma/client';
import { MatchService, CONFIRM_WINDOW_HOURS, UNFINISHED_REASON, NO_AGREEMENT_REASON } from '../match.service';
import { recomputeSportRatings } from '../../rating/recompute';
import { assertRateLimit } from '../../infra/rateLimit';
import { notifyMatchReminder, notifyLevelChanged, notifyMatchNoAgreement } from '../../../email/notifications';
const assertRateLimitMock = assertRateLimit as jest.Mock;
const notifyMatchReminderMock = notifyMatchReminder as jest.Mock;
const notifyLevelChangedMock = notifyLevelChanged as jest.Mock;
const notifyMatchNoAgreementMock = notifyMatchNoAgreement as jest.Mock;

const service = new MatchService();

const RES = {
  id: 'r1', type: 'COURT', status: 'CONFIRMED', startTime: new Date('2026-06-10T10:00:00Z'),
  resource: { clubId: 'c1', clubSport: { sportId: 'sport-padel', sport: { key: 'padel' } }, club: { levelSystemEnabled: true } },
  participants: [{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }, { userId: 'u4' }],
};
const NOW = new Date('2026-06-11T10:00:00Z');
const teams = { 1: ['u1', 'u2'], 2: ['u3', 'u4'] } as Record<1 | 2, string[]>;
const sets: [number, number][] = [[6, 4], [6, 3]];

beforeEach(() => {
  jest.clearAllMocks();
  // ⚠️ `clearAllMocks` efface les APPELS, pas les IMPLÉMENTATIONS : un test qui pose
  // `mockRejectedValue` sur le rate-limit le laisse en place pour tout le reste du fichier.
  // Le rétablissement appartient au cycle, pas au corps du test.
  assertRateLimitMock.mockResolvedValue(undefined);
  prismaMock.reservation.findUnique.mockResolvedValue(RES as any);
  prismaMock.match.findFirst.mockResolvedValue(null as any);
  prismaMock.match.create.mockImplementation((args: any) => Promise.resolve({ id: 'm1', ...args.data }) as any);
});

describe('createFromReservation', () => {
  it('crée un Match PENDING + 4 MatchPlayer, auteur confirmé', async () => {
    const m = await service.createFromReservation('r1', 'u1', { teams, sets, now: NOW });
    expect(m.id).toBe('m1');
    const arg = (prismaMock.match.create as jest.Mock).mock.calls[0][0];
    expect(arg.data.status).toBe('PENDING');
    expect(arg.data.clubId).toBe('c1');
    expect(arg.data.sportId).toBe('sport-padel');
    expect(arg.data.winningTeam).toBe(1);
    expect(arg.data.players.create).toHaveLength(4);
    expect(arg.data.players.create.find((p: any) => p.userId === 'u1').confirmation).toBe('CONFIRMED');
    expect(arg.data.players.create.find((p: any) => p.userId === 'u3').confirmation).toBe('PENDING');
  });

  it('refuse si l auteur n est pas participant', async () => {
    await expect(service.createFromReservation('r1', 'uX', { teams, sets, now: NOW }))
      .rejects.toThrow('NOT_A_PARTICIPANT');
  });

  it('refuse si la réservation n est pas dans le passé', async () => {
    await expect(service.createFromReservation('r1', 'u1', { teams, sets, now: new Date('2026-06-09T10:00:00Z') }))
      .rejects.toThrow('MATCH_NOT_PLAYED_YET');
  });

  it('refuse si un Match actif existe déjà', async () => {
    prismaMock.match.findFirst.mockResolvedValue({ id: 'existing' } as any);
    await expect(service.createFromReservation('r1', 'u1', { teams, sets, now: NOW }))
      .rejects.toThrow('MATCH_ALREADY_EXISTS');
  });

  it('refuse une composition d équipes invalide (pas 2+2)', async () => {
    const bad = { 1: ['u1', 'u2', 'u3'], 2: ['u4'] } as Record<1 | 2, string[]>;
    await expect(service.createFromReservation('r1', 'u1', { teams: bad, sets, now: NOW }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('refuse une saisie sans teams (VALIDATION_ERROR, pas un TypeError → 500)', async () => {
    // Le body HTTP peut arriver sans `teams` : la route relaie tel quel, le service doit répondre
    // par une erreur métier (→ 400), jamais par un crash sur teams[1].
    await expect(service.createFromReservation('r1', 'u1', { sets, now: NOW } as never))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('refuse la saisie si le système de niveau est désactivé pour le club', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      ...RES,
      resource: { clubId: 'c1', clubSport: { sportId: 'sport-padel', sport: { key: 'padel' } }, club: { levelSystemEnabled: false } },
    } as any);
    await expect(service.createFromReservation('r1', 'u1', { teams, sets, now: NOW }))
      .rejects.toThrow('LEVEL_SYSTEM_DISABLED');
  });

  it('refuse un score sur un sport sans niveau (simulateur de golf), même club à niveau activé', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      ...RES,
      resource: { clubId: 'c1', clubSport: { sportId: 'sport-golf', sport: { key: 'golf-sim' } }, club: { levelSystemEnabled: true } },
    } as any);
    await expect(service.createFromReservation('r1', 'u1', { teams, sets, now: NOW }))
      .rejects.toThrow('LEVEL_SYSTEM_DISABLED');
    expect(prismaMock.match.create).not.toHaveBeenCalled();
  });
});

// La grille de saisie borne déjà le score côté client ; une requête forgée, elle, arrive ici
// telle quelle. Sans ces refus, `[[6]]` traverse tout et pose un niveau NaN en base.
describe('createFromReservation — scores forgés', () => {
  const refuse = (label: string, bad: unknown) =>
    it(`refuse ${label}`, async () => {
      await expect(service.createFromReservation('r1', 'u1', { teams, sets: bad as never, now: NOW }))
        .rejects.toThrow('VALIDATION_ERROR');
      expect(prismaMock.match.create).not.toHaveBeenCalled();
    });

  refuse('un score non numérique', [['a', 'b']]);
  refuse('une manche à une seule valeur', [[6]]);
  refuse('un nombre de jeux hors grille', [[999, 0]]);
  refuse('un nombre de jeux négatif', [[-5, 3]]);
  refuse('une manche nulle', [[6, 6]]);
  refuse('plus de 3 manches', [[6, 0], [6, 0], [6, 0], [6, 0]]);

  // ⚠️ Portait un set unique jusqu'au 2026-08-12 ; ce n'est plus un match valide (2 manches
  // minimum). L'intention est inchangée : c'est le tableau VALIDÉ qui est écrit en base.
  it('enregistre les manches VALIDÉES, pas le tableau brut du client', async () => {
    await service.createFromReservation('r1', 'u1', { teams, sets: [[6, 4], [6, 3]] as never, now: NOW });
    const arg = (prismaMock.match.create as jest.Mock).mock.calls[0][0];
    expect(arg.data.sets).toEqual([[6, 4], [6, 3]]);
  });
});

describe('createFromReservation — snapshot competitive', () => {
  const createdData = () => (prismaMock.match.create as jest.Mock).mock.calls[0][0].data;

  it('résa PRIVÉE : honore input.competitive=false', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({ ...RES, visibility: 'PRIVATE', competitive: true } as any);
    await service.createFromReservation('r1', 'u1', { teams, sets, now: NOW, competitive: false });
    expect(createdData().competitive).toBe(false);
  });

  it('résa PRIVÉE sans input : défaut true', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({ ...RES, visibility: 'PRIVATE' } as any);
    await service.createFromReservation('r1', 'u1', { teams, sets, now: NOW });
    expect(createdData().competitive).toBe(true);
  });

  /**
   * Deux trous que seul l'ÉCRAN fermait — l'API, elle, acceptait. Un client forgé (ou un futur
   * écran) passait au travers des deux.
   */
  describe('gardes de saisie', () => {
    it('un résultat en cours interdit une 2e saisie sur la même réservation', async () => {
      await service.createFromReservation('r1', 'u1', { teams, sets, now: NOW });
      const where = (prismaMock.match.findFirst as jest.Mock).mock.calls.at(-1)![0].where;
      expect(where.reservationId).toBe('r1');
      expect(where.OR).toContainEqual({ status: { in: ['PENDING', 'CONFIRMED', 'DISPUTED'] } });
    });

    it('refuse une réservation ANNULÉE', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...RES, status: 'CANCELLED' } as any);
      await expect(service.createFromReservation('r1', 'u1', { teams, sets, now: NOW }))
        .rejects.toThrow('RESERVATION_NOT_CONFIRMED');
      expect(prismaMock.match.create).not.toHaveBeenCalled();
    });

    it('refuse une tenue de place jamais confirmée (créneau jamais vendu)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...RES, status: 'PENDING' } as any);
      await expect(service.createFromReservation('r1', 'u1', { teams, sets, now: NOW }))
        .rejects.toThrow('RESERVATION_NOT_CONFIRMED');
    });

    it('markUnfinished refuse aussi une réservation annulée', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue({ ...RES, status: 'CANCELLED' } as any);
      await expect(service.markUnfinished('r1', 'u1', { now: NOW }))
        .rejects.toThrow('RESERVATION_NOT_CONFIRMED');
    });
  });

  it('résa PUBLIC : hérite de la résa (input contraire IGNORÉ)', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({ ...RES, visibility: 'PUBLIC', competitive: false } as any);
    await service.createFromReservation('r1', 'u1', { teams, sets, now: NOW, competitive: true });
    expect(createdData().competitive).toBe(false);
  });
});

describe('finalize — amicale ne bouge pas le niveau', () => {
  function txMock(match: any) {
    return {
      match: { findUnique: jest.fn().mockResolvedValue(match), update: jest.fn().mockResolvedValue({}) },
      matchPlayer: { update: jest.fn().mockResolvedValue({}) },
      playerRating: { findUnique: jest.fn(), upsert: jest.fn() },
    };
  }

  it('amicale PENDING : passe CONFIRMED sans toucher playerRating ni ratingsAppliedAt', async () => {
    const tx: any = txMock({ id: 'm1', status: 'PENDING', competitive: false, ratingsAppliedAt: null, sportId: 's1', sets: [[6, 4]], players: [{ userId: 'u1', team: 1 }] });
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    await service.finalize('m1');
    expect(tx.playerRating.upsert).not.toHaveBeenCalled();
    expect(tx.matchPlayer.update).not.toHaveBeenCalled();
    expect(tx.match.update).toHaveBeenCalledWith({ where: { id: 'm1' }, data: { status: 'CONFIRMED' } });
  });

  it('amicale DÉJÀ CONFIRMED : idempotent (aucune écriture)', async () => {
    const tx: any = txMock({ id: 'm1', status: 'CONFIRMED', competitive: false, ratingsAppliedAt: null, sportId: 's1', sets: [[6, 4]], players: [{ userId: 'u1', team: 1 }] });
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    await service.finalize('m1');
    expect(tx.match.update).not.toHaveBeenCalled();
    expect(tx.playerRating.upsert).not.toHaveBeenCalled();
  });

  it('compétitive mais club au niveau DÉSACTIVÉ : confirme le résultat sans appliquer le Glicko', async () => {
    // Un club qui coupe le niveau après coup a encore des matchs PENDING : le cron les
    // finalise (le résultat reste), mais le classement ne doit plus bouger.
    const tx: any = txMock({
      id: 'm1', status: 'PENDING', competitive: true, ratingsAppliedAt: null, sportId: 's1',
      sets: [[6, 4]], players: [{ userId: 'u1', team: 1 }],
      club: { levelSystemEnabled: false },
    });
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    await service.finalize('m1');
    expect(tx.playerRating.upsert).not.toHaveBeenCalled();
    expect(tx.matchPlayer.update).not.toHaveBeenCalled();
    expect(tx.match.update).toHaveBeenCalledWith({ where: { id: 'm1' }, data: { status: 'CONFIRMED' } });
  });
});

describe('confirm / dispute', () => {
  const matchRow = (overrides = {}) => ({
    id: 'm1', status: 'PENDING',
    players: [
      { userId: 'u1', confirmation: 'CONFIRMED' },
      { userId: 'u2', confirmation: 'CONFIRMED' },
      { userId: 'u3', confirmation: 'CONFIRMED' },
      { userId: 'u4', confirmation: 'PENDING' },
    ],
    ...overrides,
  });

  it('confirmer le dernier joueur déclenche la finalisation', async () => {
    prismaMock.match.findUnique.mockResolvedValue(matchRow() as any);
    prismaMock.matchPlayer.update.mockResolvedValue({} as any);
    prismaMock.matchPlayer.count.mockResolvedValue(0 as never); // plus personne en attente APRÈS l'écriture
    const spy = jest.spyOn(service, 'finalize').mockResolvedValue(undefined as any);
    await service.confirm('m1', 'u4');
    expect(prismaMock.matchPlayer.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { confirmation: 'CONFIRMED' },
    }));
    expect(spy).toHaveBeenCalledWith('m1');
    spy.mockRestore();
  });

  it('confirmer un joueur non dernier ne finalise pas', async () => {
    prismaMock.match.findUnique.mockResolvedValue(matchRow({
      players: [
        { userId: 'u1', confirmation: 'CONFIRMED' }, { userId: 'u2', confirmation: 'PENDING' },
        { userId: 'u3', confirmation: 'PENDING' }, { userId: 'u4', confirmation: 'PENDING' },
      ],
    }) as any);
    prismaMock.matchPlayer.update.mockResolvedValue({} as any);
    const spy = jest.spyOn(service, 'finalize').mockResolvedValue(undefined as any);
    await service.confirm('m1', 'u2');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  /**
   * `confirm` décidait de finaliser à partir de l'état lu AVANT sa propre écriture. Quand les
   * deux derniers joueurs valident dans la même fenêtre, chacun voyait donc l'autre en attente
   * et PERSONNE ne finalisait : le match restait « en attente » aux yeux des 4, jusqu'à ce que
   * l'auto-validation le ramasse 72 h plus tard. On recompte en base, après avoir écrit.
   */
  it('finalise dès qu il ne reste plus AUCUNE confirmation en attente en base', async () => {
    prismaMock.match.findUnique.mockResolvedValue({
      id: 'm1', status: 'PENDING',
      // L'état LU dit que u2 n'a pas encore confirmé — c'est la vue périmée du 2e appel
      // concurrent, celle qui faisait renoncer les deux.
      players: [
        { userId: 'u1', confirmation: 'CONFIRMED' }, { userId: 'u2', confirmation: 'PENDING' },
        { userId: 'u3', confirmation: 'CONFIRMED' }, { userId: 'u4', confirmation: 'PENDING' },
      ],
    } as any);
    prismaMock.matchPlayer.count.mockResolvedValue(0 as never); // en base : plus personne en attente
    const spy = jest.spyOn(service, 'finalize').mockResolvedValue(undefined as any);

    await service.confirm('m1', 'u4');

    expect(spy).toHaveBeenCalledWith('m1');
    expect((prismaMock.matchPlayer.count as jest.Mock).mock.calls[0][0].where).toEqual({
      matchId: 'm1', confirmation: { not: 'CONFIRMED' },
    });
    spy.mockRestore();
  });

  it('ne finalise pas tant qu il reste quelqu un en attente en base', async () => {
    prismaMock.match.findUnique.mockResolvedValue({
      id: 'm1', status: 'PENDING',
      players: [
        { userId: 'u1', confirmation: 'CONFIRMED' }, { userId: 'u2', confirmation: 'CONFIRMED' },
        { userId: 'u3', confirmation: 'CONFIRMED' }, { userId: 'u4', confirmation: 'PENDING' },
      ],
    } as any);
    prismaMock.matchPlayer.count.mockResolvedValue(1 as never);
    const spy = jest.spyOn(service, 'finalize').mockResolvedValue(undefined as any);
    await service.confirm('m1', 'u4');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('refuse de confirmer un match déjà CONFIRMED', async () => {
    prismaMock.match.findUnique.mockResolvedValue(matchRow({ status: 'CONFIRMED' }) as any);
    await expect(service.confirm('m1', 'u4')).rejects.toThrow('MATCH_NOT_PENDING');
  });

  it('refuse un joueur étranger au match', async () => {
    prismaMock.match.findUnique.mockResolvedValue(matchRow() as any);
    await expect(service.confirm('m1', 'uX')).rejects.toThrow('NOT_A_MATCH_PLAYER');
  });
});

describe('autoValidateDue', () => {
  it('finalise chaque match PENDING périmé', async () => {
    prismaMock.match.findMany.mockResolvedValue([{ id: 'm1' }, { id: 'm2' }] as any);
    const spy = jest.spyOn(service, 'finalize').mockResolvedValue(undefined as any);
    const n = await service.autoValidateDue(new Date('2026-06-20T00:00:00Z'));
    expect(n).toBe(2);
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });

  it('un échec de finalisation n interrompt pas les autres', async () => {
    prismaMock.match.findMany.mockResolvedValue([{ id: 'm1' }, { id: 'm2' }] as any);
    const spy = jest.spyOn(service, 'finalize')
      .mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(undefined as any);
    const n = await service.autoValidateDue(new Date());
    expect(n).toBe(1);
    spy.mockRestore();
  });

  /**
   * Depuis que `finalize` remet l'historique dans l'ordre, appliquer un lot en désordre le
   * ferait rejouer une fois par match à contretemps. Les traiter du plus ancien au plus récent
   * rend ces rejeux inutiles À L'INTÉRIEUR du lot — c'est gratuit, et c'est le seul endroit où
   * l'ordre de traitement nous appartient.
   */
  it('finalise du plus ANCIEN au plus récent, pas dans l ordre d échéance', async () => {
    prismaMock.match.findMany.mockResolvedValue([{ id: 'm1' }, { id: 'm2' }] as any);
    const spy = jest.spyOn(service, 'finalize').mockResolvedValue(undefined as any);
    await service.autoValidateDue(new Date());
    expect(prismaMock.match.findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: { playedAt: 'asc' },
    }));
    spy.mockRestore();
  });
});

describe('finalize', () => {
  const playedAt = new Date('2026-06-10T10:00:00Z');

  function txMock() {
    const ratings: Record<string, any> = {};
    return {
      match: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'm1', status: 'PENDING', sportId: 'sport-padel', playedAt, ratingsAppliedAt: null, competitive: true,
          players: [
            { userId: 'u1', team: 1 }, { userId: 'u2', team: 1 },
            { userId: 'u3', team: 2 }, { userId: 'u4', team: 2 },
          ],
          sets: [[6, 2], [6, 2]],
        }),
        // Aucun match plus récent déjà appliqué : le cas courant, pas de rejeu déclenché
        // (couvert à part par le describe « un match applique en retard… »).
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({}),
      },
      playerRating: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockImplementation((a: any) => { ratings[a.create.userId] = a.create; return Promise.resolve(a.create); }),
      },
      matchPlayer: { update: jest.fn().mockResolvedValue({}) },
      _ratings: ratings,
    };
  }

  it('applique les niveaux des 4 joueurs et passe le match CONFIRMED', async () => {
    const tx = txMock();
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    await service.finalize('m1');
    expect(tx.match.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'CONFIRMED' }),
    }));
    expect(tx.playerRating.upsert).toHaveBeenCalledTimes(4);
    expect(tx.matchPlayer.update).toHaveBeenCalledTimes(4);
  });

  it('idempotent : si ratingsAppliedAt déjà set, ne réapplique pas', async () => {
    const tx = txMock();
    tx.match.findUnique.mockResolvedValue({ id: 'm1', status: 'CONFIRMED', ratingsAppliedAt: new Date(), players: [], sets: [] } as any);
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    await service.finalize('m1');
    expect(tx.playerRating.upsert).not.toHaveBeenCalled();
  });

  /**
   * Le niveau bougeait en SILENCE : le joueur confirmait un score, sa note se déplaçait, et rien
   * ne le lui disait — c'est pourtant la seule chose que le système de niveau produit.
   * ⚠️ APRÈS le commit, comme toutes les notifications : le rejeu de remise en ordre peut encore
   * réécrire les niveaux dans la transaction, et une notification n'annule jamais un match.
   */
  it('prévient les joueurs que leur niveau a bougé, une fois le match appliqué', async () => {
    const tx = txMock();
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    await service.finalize('m1');
    expect(notifyLevelChangedMock).toHaveBeenCalledWith('m1');
  });

  it('ne prévient personne quand aucun niveau n a bougé (amicale)', async () => {
    const tx = txMock();
    tx.match.findUnique.mockResolvedValue({
      id: 'm1', status: 'PENDING', competitive: false, ratingsAppliedAt: null, sportId: 'sport-padel',
      sets: [[6, 2], [6, 2]], players: [{ userId: 'u1', team: 1 }],
    } as any);
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    await service.finalize('m1');
    expect(notifyLevelChangedMock).not.toHaveBeenCalled();
  });
});

/**
 * Un match se confirme jusqu'à 72 h après avoir été joué : il arrive donc COURAMMENT qu'on
 * applique un match plus ancien qu'un autre déjà appliqué. Glicko dépend de l'ordre — appliquer
 * dans l'ordre de CONFIRMATION fait dépendre le niveau de qui a validé quand, ce qui est
 * arbitraire, et brouille la courbe de progression (rangée, elle, par date de jeu).
 *
 * Diagnostic du 2026-08-10 : rejouer la base dev dans l'ordre de confirmation reproduisait
 * 356/356 des valeurs stockées, contre 276/356 dans l'ordre de jeu — `finalize` et
 * `replayRatings` ne calculaient donc PAS la même chose. Sur ces données, 11 joueurs sur 37
 * auraient vu leur niveau bouger (0,1 en médiane) au premier match annulé, sans avoir joué.
 */
describe('finalize — un match applique en retard remet l historique dans l ordre', () => {
  const playedAt = new Date('2026-06-10T10:00:00Z');

  function txMock(posterieurDejaApplique: boolean) {
    return {
      match: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'm1', status: 'PENDING', sportId: 'sport-padel', playedAt, ratingsAppliedAt: null, competitive: true,
          players: [
            { userId: 'u1', team: 1 }, { userId: 'u2', team: 1 },
            { userId: 'u3', team: 2 }, { userId: 'u4', team: 2 },
          ],
          sets: [[6, 2], [6, 2]],
        }),
        findFirst: jest.fn().mockResolvedValue(posterieurDejaApplique ? { id: 'm2' } : null),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn().mockResolvedValue({}),
      },
      playerRating: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockImplementation((a: any) => Promise.resolve(a.create)),
      },
      playerRatingAdjustment: { findMany: jest.fn().mockResolvedValue([]) },
      matchPlayer: { update: jest.fn().mockResolvedValue({}) },
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
  }

  it('rejoue tout quand un match PLUS RÉCENT a déjà été appliqué', async () => {
    const tx = txMock(true);
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    await service.finalize('m1');
    // Le rejeu relit l'historique complet du sport : c'est sa signature.
    expect(tx.match.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ sportId: 'sport-padel', status: 'CONFIRMED', competitive: true }),
    }));
  });

  it('ne rejoue RIEN quand le match est le plus récent (cas courant)', async () => {
    const tx = txMock(false);
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    await service.finalize('m1');
    expect(tx.match.findMany).not.toHaveBeenCalled();
    expect(tx.playerRating.upsert).toHaveBeenCalledTimes(4); // le calcul direct a bien eu lieu
  });

  it('ne cherche même pas un match postérieur pour une amicale (le niveau ne bouge pas)', async () => {
    const tx = txMock(true);
    tx.match.findUnique.mockResolvedValue({
      id: 'm1', status: 'PENDING', sportId: 'sport-padel', playedAt, ratingsAppliedAt: null,
      competitive: false, players: [], sets: [],
    } as any);
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    await service.finalize('m1');
    expect(tx.match.findFirst).not.toHaveBeenCalled();
    expect(tx.match.findMany).not.toHaveBeenCalled();
  });
});

/**
 * Ce qui est calculé (quelles lignes, quelles valeurs) est couvert en PUR par
 * `rating/__tests__/recompute.test.ts` — `replayRatings`, `ratingsToWrite`, `snapshotsToWrite`.
 * Ici on ne garde que ce qui relève de l'orchestration : le PÉRIMÈTRE lu, et le fait que
 * l'écriture soit groupée. Ce second point est un invariant de tenue en charge, pas un détail :
 * un aller-retour par ligne fait expirer la transaction (5 s) sur un historique un peu fourni,
 * et le rejeu est le SEUL chemin de réparation d'un niveau abîmé.
 */
describe('recomputeSportRatings', () => {
  function txMock(confirmed: any[], ratingRows: any[]) {
    return {
      match: { findMany: jest.fn().mockResolvedValue(confirmed) },
      playerRating: { findMany: jest.fn().mockResolvedValue(ratingRows) },
      playerRatingAdjustment: { findMany: jest.fn().mockResolvedValue([]) },
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
  }
  /** Valeurs à plat passées à la n-ième requête groupée (le `Prisma.join` porte `.values`). */
  const valuesOf = (tx: any, call: number): unknown[] =>
    (tx.$executeRaw.mock.calls[call] as unknown[])
      .slice(1)
      .flatMap((v: any) => (v && typeof v === 'object' && 'values' in v ? v.values : [v]));

  const matchAt = (id: string, iso: string, sets: unknown) => ({
    id, playedAt: new Date(iso), sets,
    players: [
      { userId: 'u1', team: 1, ratingBefore: null, ratingAfter: null },
      { userId: 'u2', team: 1, ratingBefore: null, ratingAfter: null },
      { userId: 'u3', team: 2, ratingBefore: null, ratingAfter: null },
      { userId: 'u4', team: 2, ratingBefore: null, ratingAfter: null },
    ],
  });
  const ratingRows = ['u1', 'u2', 'u3', 'u4'].map((userId) => ({
    userId, initialSelfLevel: null, rating: 1500, rd: 350, volatility: 0.06,
    displayLevel: 3, isProvisional: true, matchesPlayed: 0, lastMatchAt: null,
  }));

  it('ne demande à la base QUE les matchs compétitifs (une amicale ne compte jamais)', async () => {
    const tx = txMock([], []);
    await recomputeSportRatings(tx as any, 'sport-padel', []);
    expect(tx.match.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: 'CONFIRMED', competitive: true }),
    }));
  });

  /**
   * MÊME périmètre que `finalize`, second volet : un match confirmé alors que le club avait
   * COUPÉ le système de niveau reste `CONFIRMED` + `competitive`, mais n'a jamais touché un
   * niveau — `finalize` le laisse sans `ratingsAppliedAt`. Sans ce filtre, le premier rejeu le
   * fait compter rétroactivement, et des joueurs voient leur niveau bouger sans avoir joué.
   */
  it('ne rejoue QUE les matchs dont le niveau a réellement été appliqué', async () => {
    const tx = txMock([], []);
    await recomputeSportRatings(tx as any, 'sport-padel', []);
    expect(tx.match.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ ratingsAppliedAt: { not: null } }),
    }));
  });

  /**
   * Sans ça, le rejeu repart de l'auto-évaluation et EFFACE toute correction manuelle du club —
   * discret tant qu'il ne tournait qu'à l'annulation d'un match, beaucoup moins depuis qu'il
   * tourne à 16 % des confirmations.
   */
  it('charge les corrections manuelles du sport et les passe au rejeu', async () => {
    const tx = txMock([], []);
    await recomputeSportRatings(tx as any, 'sport-padel', []);
    expect(tx.playerRatingAdjustment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { sportId: 'sport-padel' },
    }));
  });

  /**
   * Le raccord des DEUX HORLOGES (décision d'Emil du 2026-08-16) : la date d'application doit
   * descendre jusqu'au rejeu, sinon la règle « un match confirmé après une correction l'emporte »
   * est écrite dans le module pur et n'atteint jamais la base.
   */
  it('un match confirmé APRÈS une correction repart de la note corrigée, pas l inverse', async () => {
    const m = matchAt('m1', '2026-06-10T10:00:00Z', [[6, 2], [6, 2]]);
    const tx = txMock([{ ...m, ratingsAppliedAt: new Date('2026-06-12T10:00:00Z') }], ratingRows);
    tx.playerRatingAdjustment.findMany.mockResolvedValue([
      { userId: 'u1', createdAt: new Date('2026-06-11T10:00:00Z'), newLevel: 7.1 },
    ]);
    await recomputeSportRatings(tx as any, 'sport-padel', []);
    // La note d'ENTRÉE du match est celle du club : le match part de la correction, il ne la
    // subit pas. ⚠️ Ne pas assertionner sur le niveau de SORTIE — à ce niveau de fiabilité, le
    // mouvement d'un match passe sous l'arrondi au dixième et l'assertion échouerait pour une
    // raison sans rapport (même piège que `recompute.test.ts`).
    // 4 colonnes par snapshot : (match_id, user_id, rating_before, rating_after).
    const snaps = valuesOf(tx, 1);
    expect(snaps[snaps.indexOf('u1') + 1]).toBe(7.1);
  });

  it('une correction postérieure au dernier match survit au rejeu', async () => {
    const tx = txMock([matchAt('m1', '2026-06-10T10:00:00Z', [[6, 2], [6, 2]])], ratingRows);
    tx.playerRatingAdjustment.findMany.mockResolvedValue([
      { userId: 'u1', createdAt: new Date('2026-06-11T10:00:00Z'), newLevel: 7.1 },
    ]);
    await recomputeSportRatings(tx as any, 'sport-padel', []);
    // 8 colonnes par ligne dans le VALUES, `display_level` en 5e position.
    const poses = valuesOf(tx, 0);
    const i = poses.indexOf('u1');
    expect(poses[i + 4]).toBe(7.1);
  });

  it('écrit en DEUX requêtes groupées (niveaux + snapshots), pas une par ligne', async () => {
    const tx = txMock([matchAt('m1', '2026-06-10T10:00:00Z', [[6, 2], [6, 2]])], ratingRows);
    await recomputeSportRatings(tx as any, 'sport-padel', []);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2); // 4 joueurs + 4 snapshots
    expect(valuesOf(tx, 0)).toEqual(expect.arrayContaining(['u1', 'u2', 'u3', 'u4']));
    expect(valuesOf(tx, 1)).toEqual(expect.arrayContaining(['m1']));
  });

  it('reste à DEUX requêtes quand le nombre de matchs grandit', async () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      matchAt(`m${i}`, `2026-06-${String(10 + (i % 20)).padStart(2, '0')}T10:00:00Z`, [[6, 2], [6, 2]]));
    const tx = txMock(many, ratingRows);
    await recomputeSportRatings(tx as any, 'sport-padel', []);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2); // et non 4 + 160
  });

  it('n écrit RIEN quand aucune valeur ne change', async () => {
    // 1er passage : on récupère ce que le rejeu calcule, on le rejoue comme état « déjà en base ».
    const first = txMock([matchAt('m1', '2026-06-10T10:00:00Z', [[6, 2], [6, 2]])], ratingRows);
    await recomputeSportRatings(first as any, 'sport-padel', []);
    const posesNiveaux = valuesOf(first, 0);
    const posesSnaps = valuesOf(first, 1);

    const dejaLa = ['u1', 'u2', 'u3', 'u4'].map((userId, i) => {
      const o = i * 8; // 8 colonnes par ligne, dans l'ordre du VALUES
      return {
        userId, initialSelfLevel: null,
        rating: posesNiveaux[o + 1], rd: posesNiveaux[o + 2], volatility: posesNiveaux[o + 3],
        displayLevel: posesNiveaux[o + 4], isProvisional: posesNiveaux[o + 5],
        matchesPlayed: posesNiveaux[o + 6], lastMatchAt: posesNiveaux[o + 7],
      };
    });
    const match = matchAt('m1', '2026-06-10T10:00:00Z', [[6, 2], [6, 2]]);
    match.players.forEach((p, i) => {
      const o = i * 4;
      Object.assign(p, { ratingBefore: posesSnaps[o + 2], ratingAfter: posesSnaps[o + 3] });
    });

    const second = txMock([match], dejaLa);
    await recomputeSportRatings(second as any, 'sport-padel', []);
    expect(second.$executeRaw).not.toHaveBeenCalled();
  });

  it('ignore un match au score mal formé au lieu de faire échouer tout le rejeu', async () => {
    // Constaté en base dev le 2026-08-10 : 8 matchs CONFIRMED portent `[{a,b}]` au lieu de
    // `[[a,b]]` (données du 2026-07-05). Aucun n'a `ratingsAppliedAt` — ils n'ont jamais compté ;
    // les ignorer restaure l'état réel, alors que les rejouer plante sur « not iterable » et
    // annule TOUTE la transaction, donc l'annulation du match elle-même.
    const tx = txMock([
      matchAt('mBad', '2026-06-09T10:00:00Z', [{ a: 6, b: 3 }]),
      matchAt('mOk', '2026-06-10T10:00:00Z', [[6, 2], [6, 2]]),
    ], ratingRows);

    await expect(recomputeSportRatings(tx as any, 'sport-padel', [])).resolves.toBeUndefined();
    const snaps = valuesOf(tx, 1);
    expect(snaps).toEqual(expect.arrayContaining(['mOk']));
    expect(snaps).not.toEqual(expect.arrayContaining(['mBad']));
  });
});

describe('voidMatch', () => {
  function txMock(match: any) {
    return {
      match: { findUnique: jest.fn().mockResolvedValue(match), update: jest.fn().mockResolvedValue({}), findMany: jest.fn().mockResolvedValue([]) },
      matchPlayer: { updateMany: jest.fn().mockResolvedValue({}) },
      playerRating: { findMany: jest.fn().mockResolvedValue([]), update: jest.fn().mockResolvedValue({}) },
      playerRatingAdjustment: { findMany: jest.fn().mockResolvedValue([]) },
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
  }

  it('refuse un motif vide (400)', async () => {
    await expect(service.voidMatch('m1', 'c1', 'staff1', '   ')).rejects.toThrow('VALIDATION_ERROR');
  });

  it('refuse un motif trop long (>200)', async () => {
    await expect(service.voidMatch('m1', 'c1', 'staff1', 'x'.repeat(201))).rejects.toThrow('VALIDATION_ERROR');
  });

  it('404 si le match est d un autre club', async () => {
    const tx = txMock({ clubId: 'AUTRE', sportId: 's', status: 'CONFIRMED', ratingsAppliedAt: new Date(), players: [] });
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    await expect(service.voidMatch('m1', 'c1', 'staff1', 'erreur de saisie')).rejects.toThrow('MATCH_NOT_FOUND');
  });

  it('409 si déjà annulé', async () => {
    const tx = txMock({ clubId: 'c1', sportId: 's', status: 'CANCELLED', ratingsAppliedAt: null, players: [] });
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    await expect(service.voidMatch('m1', 'c1', 'staff1', 'erreur de saisie')).rejects.toThrow('ALREADY_CANCELLED');
  });

  it('PENDING : annule, pose l audit, NE recalcule PAS', async () => {
    const tx: any = txMock({ clubId: 'c1', sportId: 's', status: 'PENDING', ratingsAppliedAt: null, players: [{ userId: 'u1' }] });
    tx.match.findMany = jest.fn().mockResolvedValue([]);
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    await service.voidMatch('m1', 'c1', 'staff1', 'doublon');
    expect(tx.match.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'CANCELLED', cancelledByUserId: 'staff1', cancelledReason: 'doublon' }),
    }));
    expect(tx.match.findMany).not.toHaveBeenCalled();
    expect(tx.matchPlayer.updateMany).toHaveBeenCalledWith({ where: { matchId: 'm1' }, data: { ratingBefore: null, ratingAfter: null } });
  });

  it('CONFIRMED : annule ET recalcule (lit l historique confirmé)', async () => {
    const tx: any = txMock({ clubId: 'c1', sportId: 's', status: 'CONFIRMED', ratingsAppliedAt: new Date(), players: [{ userId: 'u1' }] });
    tx.match.findMany = jest.fn().mockResolvedValue([]);
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    await service.voidMatch('m1', 'c1', 'staff1', 'score truqué');
    expect(tx.match.findMany).toHaveBeenCalled();
  });
});

describe('commentaires de litige', () => {
  const disputedMatch = {
    id: 'm1', clubId: 'c1', status: 'DISPUTED', disputedAt: new Date('2026-08-11T10:00:00Z'),
    players: [{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }, { userId: 'u4' }],
  };

  it('listComments : propage le pseudo de l auteur', async () => {
    prismaMock.match.findUnique.mockResolvedValue(disputedMatch as any);
    prismaMock.matchComment.findMany.mockResolvedValue([
      { id: 'k1', userId: 'u1', body: 'Salut', createdAt: new Date('2026-06-11T10:00:00Z'),
        user: { firstName: 'Jean', lastName: 'Dupont', avatarUrl: null, pseudo: 'padlo' } },
    ] as any);
    prismaMock.clubMember.findMany.mockResolvedValue([] as any);
    const res = await service.listComments('m1', 'u1');
    expect((res.comments[0].author as any).pseudo).toBe('padlo');
  });

  it('listComments : joueur autorisé, messages triés + isStaff par auteur', async () => {
    prismaMock.match.findUnique.mockResolvedValue(disputedMatch as any);
    prismaMock.matchComment.findMany.mockResolvedValue([
      { id: 'k1', userId: 'u1', body: 'Le score est faux', createdAt: new Date('2026-06-11T10:00:00Z'),
        user: { firstName: 'Manon', lastName: 'Membre', avatarUrl: null } },
      { id: 'k2', userId: 's1', body: 'On regarde', createdAt: new Date('2026-06-11T11:00:00Z'),
        user: { firstName: 'Sam', lastName: 'Staff', avatarUrl: null } },
    ] as any);
    prismaMock.clubMember.findMany.mockResolvedValue([{ userId: 's1' }] as any);
    const res = await service.listComments('m1', 'u1');
    expect(res.status).toBe('DISPUTED');
    expect(res.comments).toHaveLength(2);
    expect(res.comments[0].isStaff).toBe(false);
    expect(res.comments[1].isStaff).toBe(true);
    expect(res.comments[1].author.firstName).toBe('Sam');
  });

  it('assertMatchAccess : staff (non-joueur) autorisé', async () => {
    prismaMock.match.findUnique.mockResolvedValue(disputedMatch as any);
    prismaMock.clubMember.findUnique.mockResolvedValue({ role: 'ADMIN' } as any);
    prismaMock.matchComment.findMany.mockResolvedValue([] as any);
    prismaMock.clubMember.findMany.mockResolvedValue([{ userId: 's1' }] as any);
    await expect(service.listComments('m1', 's1')).resolves.toBeDefined();
  });

  it('assertMatchAccess : tiers (ni joueur ni staff) → FORBIDDEN', async () => {
    prismaMock.match.findUnique.mockResolvedValue(disputedMatch as any);
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    await expect(service.listComments('m1', 'uX')).rejects.toThrow('FORBIDDEN');
  });

  it('listComments : match inexistant → MATCH_NOT_FOUND', async () => {
    prismaMock.match.findUnique.mockResolvedValue(null as any);
    await expect(service.listComments('mZ', 'u1')).rejects.toThrow('MATCH_NOT_FOUND');
  });

  it('addComment : joueur écrit sur un match DISPUTED', async () => {
    prismaMock.match.findUnique.mockResolvedValue(disputedMatch as any);
    prismaMock.matchComment.create.mockResolvedValue({ id: 'k9' } as any);
    await service.addComment('m1', 'u2', '  Je conteste aussi  ');
    expect(prismaMock.matchComment.create).toHaveBeenCalledWith({
      data: { matchId: 'm1', userId: 'u2', body: 'Je conteste aussi' },
    });
  });

  it('addComment : refusé une fois le match tranché (lecture seule)', async () => {
    prismaMock.match.findUnique.mockResolvedValue({ ...disputedMatch, status: 'CONFIRMED' } as any);
    await expect(service.addComment('m1', 'u2', 'trop tard')).rejects.toThrow('MATCH_NOT_PENDING');
  });

  it('addComment : refuse un corps vide', async () => {
    await expect(service.addComment('m1', 'u2', '   ')).rejects.toThrow('VALIDATION_ERROR');
  });

  it('addComment : refuse un corps > 1000 caractères', async () => {
    await expect(service.addComment('m1', 'u2', 'x'.repeat(1001))).rejects.toThrow('VALIDATION_ERROR');
  });
});

describe('listToRecord', () => {
  const NOW2 = new Date('2026-06-11T10:00:00Z');
  const baseReservation = () => ({
    id: 'r1',
    startTime: new Date('2026-06-10T18:00:00Z'),
    endTime: new Date('2026-06-10T19:30:00Z'),
    resource: {
      name: 'Court 1',
      attributes: { format: 'DOUBLE' },
      clubSport: { sport: { key: 'padel', name: 'Padel' } },
      club: { slug: 'arena', name: 'Padel Arena', timezone: 'Europe/Paris' },
    },
    participants: [
      { userId: 'u1', isOrganizer: true, team: 1, slot: 0, user: { firstName: 'A', lastName: 'A', avatarUrl: null } },
      { userId: 'u2', isOrganizer: false, team: 1, slot: 1, user: { firstName: 'B', lastName: 'B', avatarUrl: null } },
      { userId: 'u3', isOrganizer: false, team: 2, slot: 0, user: { firstName: 'C', lastName: 'C', avatarUrl: null } },
      { userId: 'u4', isOrganizer: false, team: 2, slot: 1, user: { firstName: 'D', lastName: 'D', avatarUrl: null } },
    ],
    matches: [],
  });

  it('propage le pseudo des joueurs', async () => {
    const r = baseReservation();
    (r.participants[0].user as any).pseudo = 'padlo';
    prismaMock.reservation.findMany.mockResolvedValue([r] as any);
    const rows = await service.listToRecord('u3', NOW2);
    const u1 = rows[0].players.find((p) => p.userId === 'u1')!;
    expect((u1 as any).pseudo).toBe('padlo');
  });

  it('renvoie une entrée avec équipes concrètes pour un participant non-organisateur', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([baseReservation()] as any);
    const rows = await service.listToRecord('u3', NOW2);
    expect(rows).toHaveLength(1);
    expect(rows[0].reservationId).toBe('r1');
    expect(rows[0].club.slug).toBe('arena');
    expect(rows[0].resourceName).toBe('Court 1');
    expect(rows[0].sport.key).toBe('padel');
    expect(rows[0].players).toHaveLength(4);
    const u1 = rows[0].players.find((p) => p.userId === 'u1')!;
    expect(u1.team).toBe(1);
    expect(u1.slot).toBe(0);
  });

  it('exclut les réservations avec un Match non annulé', async () => {
    const r = baseReservation();
    r.matches = [{ status: 'PENDING' }] as any;
    prismaMock.reservation.findMany.mockResolvedValue([r] as any);
    const rows = await service.listToRecord('u1', NOW2);
    expect(rows).toHaveLength(0);
  });

  it('ré-inclut une réservation dont le seul Match est CANCELLED', async () => {
    const r = baseReservation();
    r.matches = [{ status: 'CANCELLED' }] as any;
    prismaMock.reservation.findMany.mockResolvedValue([r] as any);
    const rows = await service.listToRecord('u1', NOW2);
    expect(rows).toHaveLength(1);
  });

  it('exclut les réservations à moins de 4 participants', async () => {
    const r = baseReservation();
    r.participants = r.participants.slice(0, 3);
    prismaMock.reservation.findMany.mockResolvedValue([r] as any);
    const rows = await service.listToRecord('u1', NOW2);
    expect(rows).toHaveLength(0);
  });

  it('interroge la fenêtre 7 jours, le club à niveau activé et exclut les amicales', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([] as any);
    await service.listToRecord('u1', NOW2);
    const arg = (prismaMock.reservation.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.where.type).toBe('COURT');
    expect(arg.where.status).toBe('CONFIRMED');
    expect(arg.where.competitive).toBe(true);
    expect(arg.where.endTime.lte).toEqual(NOW2);
    expect(arg.where.endTime.gte).toEqual(new Date(NOW2.getTime() - 7 * 24 * 3600 * 1000));
    expect(arg.where.participants.some.userId).toBe('u1');
    expect(arg.where.resource.club.levelSystemEnabled).toBe(true);
    expect(arg.where.resource.clubSport.sport.key).toBe('padel');
  });
});

describe('remind', () => {
  const pendingMatch = {
    status: 'PENDING',
    players: [
      { userId: 'u1', confirmation: 'CONFIRMED' }, // auteur
      { userId: 'u2', confirmation: 'PENDING' },
      { userId: 'u3', confirmation: 'CONFIRMED' },
      { userId: 'u4', confirmation: 'PENDING' },
    ],
  };

  beforeEach(() => {
    assertRateLimitMock.mockReset().mockResolvedValue(undefined);
    notifyMatchReminderMock.mockReset();
  });

  it('cible uniquement les PENDING hors l émetteur', async () => {
    prismaMock.match.findUnique.mockResolvedValue(pendingMatch as any);
    const out = await service.remind('m1', 'u1');
    expect(out).toEqual({ reminded: 2 });
    expect(assertRateLimitMock).toHaveBeenCalledWith('match:remind', 'm1', 1, 12 * 3600);
    expect(notifyMatchReminderMock).toHaveBeenCalledWith('m1', ['u2', 'u4']);
  });

  it('403 si l émetteur n est pas joueur du match', async () => {
    prismaMock.match.findUnique.mockResolvedValue(pendingMatch as any);
    await expect(service.remind('m1', 'intrus')).rejects.toThrow('NOT_A_MATCH_PLAYER');
  });

  it('409 si le match n est pas PENDING', async () => {
    prismaMock.match.findUnique.mockResolvedValue({ ...pendingMatch, status: 'CONFIRMED' } as any);
    await expect(service.remind('m1', 'u1')).rejects.toThrow('MATCH_NOT_PENDING');
  });

  it('reminded:0 sans consommer le quota si personne d autre n est en attente', async () => {
    prismaMock.match.findUnique.mockResolvedValue({
      status: 'PENDING',
      players: [
        { userId: 'u1', confirmation: 'PENDING' }, // le viewer
        { userId: 'u2', confirmation: 'CONFIRMED' },
        { userId: 'u3', confirmation: 'CONFIRMED' },
        { userId: 'u4', confirmation: 'CONFIRMED' },
      ],
    } as any);
    const out = await service.remind('m1', 'u1');
    expect(out).toEqual({ reminded: 0 });
    expect(assertRateLimitMock).not.toHaveBeenCalled();
    expect(notifyMatchReminderMock).not.toHaveBeenCalled();
  });

  it('propage RATE_LIMITED', async () => {
    prismaMock.match.findUnique.mockResolvedValue(pendingMatch as any);
    assertRateLimitMock.mockRejectedValue(new Error('RATE_LIMITED'));
    await expect(service.remind('m1', 'u1')).rejects.toThrow('RATE_LIMITED');
  });
});

describe('listToConfirm', () => {
  const matchRow = (overrides: Partial<Record<string, unknown>> = {}) => ({
    match: {
      id: 'm1', playedAt: new Date('2026-07-20T18:00:00Z'), sets: [[6, 4], [6, 2]],
      competitive: true, confirmDeadline: new Date('2026-07-23T18:00:00Z'),
      club: { slug: 'arena', name: 'Padel Arena', timezone: 'Europe/Paris' },
      reservation: { resource: { name: 'Court 1' } },
      players: [
        { userId: 'u1', team: 1, user: { firstName: 'Lucas', lastName: 'Moreau', avatarUrl: null } },
        { userId: 'u2', team: 1, user: { firstName: 'Jean', lastName: 'Dupont', avatarUrl: null } },
        { userId: 'u3', team: 2, user: { firstName: 'Celine', lastName: 'Barbier', avatarUrl: null } },
        { userId: 'u4', team: 2, user: { firstName: 'Melanie', lastName: 'Bernard', avatarUrl: null } },
      ],
      ...overrides,
    },
  });

  it('propage le pseudo des joueurs', async () => {
    const row = matchRow();
    (row.match.players[0].user as any).pseudo = 'padlo';
    prismaMock.matchPlayer.findMany.mockResolvedValue([row] as any);
    const rows = await service.listToConfirm('u1');
    expect((rows[0].players[0] as any).pseudo).toBe('padlo');
  });

  it('renvoie un match en attente de ma confirmation avec club/terrain/joueurs', async () => {
    prismaMock.matchPlayer.findMany.mockResolvedValue([matchRow()] as any);
    const rows = await service.listToConfirm('u4');
    expect(rows).toHaveLength(1);
    expect(rows[0].matchId).toBe('m1');
    expect(rows[0].club.slug).toBe('arena');
    expect(rows[0].resourceName).toBe('Court 1');
    expect(rows[0].competitive).toBe(true);
    expect(rows[0].players).toHaveLength(4);
    expect(rows[0].players.find((p) => p.userId === 'u3')!.team).toBe(2);
  });

  it('resourceName null si la réservation source a été supprimée', async () => {
    prismaMock.matchPlayer.findMany.mockResolvedValue([matchRow({ reservation: null })] as any);
    const rows = await service.listToConfirm('u4');
    expect(rows[0].resourceName).toBeNull();
  });

  it('filtre sur ma confirmation PENDING, le match PENDING et le niveau ACTIVÉ du club, trié par échéance croissante', async () => {
    // Un club qui a coupé le niveau ne doit plus solliciter « Confirme le résultat »
    // (même règle que listToRecord) — la confirmation ne sert qu'au classement.
    prismaMock.matchPlayer.findMany.mockResolvedValue([] as any);
    await service.listToConfirm('u4');
    const arg = (prismaMock.matchPlayer.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.where).toEqual({
      userId: 'u4', confirmation: 'PENDING',
      match: { status: 'PENDING', club: { levelSystemEnabled: true } },
    });
    expect(arg.orderBy).toEqual({ match: { confirmDeadline: 'asc' } });
  });
});

// ⚠️ Règle du 2026-08-12. La constante DOIT rester exportée : `populate.ts`
// portait un `72 * 3600 * 1000` codé en dur, et deux valeurs jumelles qui dérivent sont le
// défaut récurrent de ce projet — ici le symptôme serait muet (la carte « Résultats à
// confirmer » du décor de démonstration s'éteindrait toute seule au premier tick du cron).
describe('fenêtre de confirmation', () => {
  it('vaut 24 h et est exportée', () => {
    expect(CONFIRM_WINDOW_HOURS).toBe(24);
  });

  it('createFromReservation pose l échéance à 24 h de la saisie', async () => {
    await service.createFromReservation('r1', 'u1', { teams, sets, now: NOW });
    const data = (prismaMock.match.create as jest.Mock).mock.calls.at(-1)![0].data;
    expect(data.confirmDeadline.getTime() - NOW.getTime()).toBe(CONFIRM_WINDOW_HOURS * 3600 * 1000);
  });
});

// ⚠️ Depuis le 2026-09-22 : le club n'arbitre plus. À l'échéance, un score sans
// désaccord est validé ; un désaccord (les deux équipes ont proposé) annule le match.
describe('autoValidateDue — le désaccord annule, le silence valide', () => {
  it('annule un match où les deux équipes ont proposé un score, sans le finaliser', async () => {
    prismaMock.match.findMany.mockResolvedValue([{ id: 'm1', disputedAt: new Date() }] as any);
    prismaMock.match.updateMany.mockResolvedValue({ count: 1 } as any);
    const spy = jest.spyOn(service, 'finalize').mockResolvedValue(undefined as any);
    const now = new Date('2026-06-20T00:00:00Z');
    const n = await service.autoValidateDue(now);
    expect(n).toBe(1);
    expect(spy).not.toHaveBeenCalled();
    expect(prismaMock.match.updateMany).toHaveBeenCalledWith({
      where: { id: 'm1', status: 'PENDING' },
      data: { status: 'CANCELLED', cancelledAt: now, cancelledReason: NO_AGREEMENT_REASON },
    });
    expect(notifyMatchNoAgreementMock).toHaveBeenCalledWith('m1');
    spy.mockRestore();
  });

  it('ne prévient personne si une confirmation est arrivée juste avant', async () => {
    prismaMock.match.findMany.mockResolvedValue([{ id: 'm1', disputedAt: new Date() }] as any);
    prismaMock.match.updateMany.mockResolvedValue({ count: 0 } as any);
    await service.autoValidateDue(new Date());
    expect(notifyMatchNoAgreementMock).not.toHaveBeenCalled();
  });

  it('valide un match sans désaccord', async () => {
    prismaMock.match.findMany.mockResolvedValue([{ id: 'm1', disputedAt: null }] as any);
    const spy = jest.spyOn(service, 'finalize').mockResolvedValue(undefined as any);
    await service.autoValidateDue(new Date());
    expect(spy).toHaveBeenCalledWith('m1');
    expect(prismaMock.match.updateMany).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('ne laisse plus aucun match PENDING sans échéance opérante', async () => {
    prismaMock.match.findMany.mockResolvedValue([] as any);
    await service.autoValidateDue(new Date());
    const where = (prismaMock.match.findMany as jest.Mock).mock.calls[0][0].where;
    expect(where).not.toHaveProperty('disputedAt');
  });
});

// Le fil sert à s'expliquer avant de proposer un autre score : ouvert tant que rien n'est tranché.
describe('le fil de discussion d un match', () => {
  const row = (status: string) => ({ id: 'm1', clubId: 'c1', status, disputedAt: null, players: [{ userId: 'u1' }] });

  it('est ouvert sur un match en attente, même sans désaccord', async () => {
    prismaMock.match.findUnique.mockResolvedValue(row('PENDING') as any);
    prismaMock.matchComment.create.mockResolvedValue({} as any);
    await expect(service.addComment('m1', 'u1', 'c était 7-5')).resolves.toBeUndefined();
  });

  it.each(['CONFIRMED', 'CANCELLED'])('se referme sur un match %s', async (status) => {
    prismaMock.match.findUnique.mockResolvedValue(row(status) as any);
    await expect(service.addComment('m1', 'u1', 'et pourtant')).rejects.toThrow('MATCH_NOT_PENDING');
  });
});

describe('un match annulé faute d accord ne se ressaisit pas', () => {
  it('createFromReservation le compte comme un match existant', async () => {
    await service.createFromReservation('r1', 'u1', { teams, sets, now: NOW });
    const where = (prismaMock.match.findFirst as jest.Mock).mock.calls.at(-1)![0].where;
    expect(where.OR).toContainEqual({ status: 'CANCELLED', cancelledReason: NO_AGREEMENT_REASON });
  });
});

// ⚠️ Une voix ADVERSE tranche tout de suite, au lieu d'attendre les 4.
describe('confirm — une voix adverse suffit', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: 'm1', status: 'PENDING', createdByUserId: 'u1',
    players: [
      { userId: 'u1', team: 1, confirmation: 'CONFIRMED' },
      { userId: 'u2', team: 1, confirmation: 'PENDING' },
      { userId: 'u3', team: 2, confirmation: 'PENDING' },
      { userId: 'u4', team: 2, confirmation: 'PENDING' },
    ],
    ...over,
  });

  it('finalise dès qu un joueur de l équipe ADVERSE confirme', async () => {
    prismaMock.match.findUnique.mockResolvedValue(row() as any);
    prismaMock.matchPlayer.update.mockResolvedValue({} as any);
    const spy = jest.spyOn(service, 'finalize').mockResolvedValue(undefined as any);
    await service.confirm('m1', 'u3');
    expect(spy).toHaveBeenCalledWith('m1');
    spy.mockRestore();
  });

  it('ne finalise PAS quand le partenaire de l auteur confirme', async () => {
    prismaMock.match.findUnique.mockResolvedValue(row() as any);
    prismaMock.matchPlayer.update.mockResolvedValue({} as any);
    prismaMock.matchPlayer.count.mockResolvedValue(2 as any);
    const spy = jest.spyOn(service, 'finalize').mockResolvedValue(undefined as any);
    await service.confirm('m1', 'u2');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  // ⚠️ La règle s'AJOUTE au recomptage, elle ne le remplace pas : le partenaire de l'auteur
  // peut être le dernier à confirmer, et le match doit se finaliser aussi dans ce cas.
  it('finalise quand même si le partenaire de l auteur est le DERNIER à confirmer', async () => {
    prismaMock.match.findUnique.mockResolvedValue(row() as any);
    prismaMock.matchPlayer.update.mockResolvedValue({} as any);
    prismaMock.matchPlayer.count.mockResolvedValue(0 as any);
    const spy = jest.spyOn(service, 'finalize').mockResolvedValue(undefined as any);
    await service.confirm('m1', 'u2');
    expect(spy).toHaveBeenCalledWith('m1');
    spy.mockRestore();
  });
});

// Proposer un autre score : la SEULE réponse à un désaccord, le club n'arbitre plus.
describe('correctScore', () => {
  const base = {
    id: 'm1', clubId: 'c1', status: 'PENDING', disputedAt: null, createdByUserId: 'u1',
    createdAt: new Date('2026-08-12T08:00:00Z'),
    confirmDeadline: new Date('2026-08-13T08:00:00Z'),
    players: [
      { userId: 'u1', team: 1 }, { userId: 'u2', team: 1 },
      { userId: 'u3', team: 2 }, { userId: 'u4', team: 2 },
    ],
  };
  const tx = () => ({
    match: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}) },
    matchPlayer: { updateMany: jest.fn().mockResolvedValue({}), update: jest.fn().mockResolvedValue({}) },
  });

  const monte = (row: Record<string, unknown>) => {
    const t = tx();
    t.match.findUnique.mockResolvedValue(row as never);
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(t));
    return t;
  };

  it('remplace les manches, repasse en PENDING et recalcule le vainqueur', async () => {
    const t = monte({ ...base, status: 'DISPUTED', disputedAt: new Date('2026-08-12T10:00:00Z') });
    await service.correctScore('m1', 'u3', [[4, 6], [3, 6]]);
    expect(t.match.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'm1' },
      data: expect.objectContaining({ status: 'PENDING', sets: [[4, 6], [3, 6]], winningTeam: 2 }),
    }));
  });

  it('remet les AUTRES en attente et confirme celui qui corrige', async () => {
    const t = monte(base);
    await service.correctScore('m1', 'u3', [[6, 4], [6, 3]]);
    expect(t.matchPlayer.updateMany).toHaveBeenCalledWith({
      where: { matchId: 'm1', userId: { not: 'u3' } }, data: { confirmation: 'PENDING' },
    });
    expect(t.matchPlayer.update).toHaveBeenCalledWith({
      where: { matchId_userId: { matchId: 'm1', userId: 'u3' } }, data: { confirmation: 'CONFIRMED' },
    });
  });

  // ⚠️ L'échéance reste celle du MATCH : plancher 12 h, borne 48 h après la 1re saisie.
  it('recalcule l échéance, même après un désaccord (plus de match sans échéance)', async () => {
    const t = monte({ ...base, disputedAt: new Date('2026-08-12T10:00:00Z') });
    const now = new Date('2026-08-13T07:00:00Z');
    jest.useFakeTimers({ now });
    try {
      await service.correctScore('m1', 'u1', [[6, 4], [6, 3]]);
    } finally { jest.useRealTimers(); }
    const due = t.match.update.mock.calls[0][0].data.confirmDeadline as Date;
    expect(due.getTime()).toBe(now.getTime() + 12 * 3600 * 1000);
  });

  it('celui qui propose devient l auteur du score', async () => {
    const t = monte(base);
    await service.correctScore('m1', 'u3', [[4, 6], [3, 6]]);
    expect(t.match.update.mock.calls[0][0].data.createdByUserId).toBe('u3');
  });

  // Le cœur de la règle : une proposition de l'équipe ADVERSE est un désaccord.
  it('une contre-proposition de l équipe adverse pose disputedAt', async () => {
    const t = monte(base);
    await service.correctScore('m1', 'u3', [[4, 6], [3, 6]]);
    expect(t.match.update.mock.calls[0][0].data.disputedAt).toEqual(expect.any(Date));
  });

  it('corriger sa propre faute de frappe (même équipe) n est pas un désaccord', async () => {
    const t = monte(base);
    await service.correctScore('m1', 'u2', [[6, 4], [6, 2]]);
    expect(t.match.update.mock.calls[0][0].data.disputedAt).toBeNull();
  });

  it('garde la date du premier désaccord', async () => {
    const first = new Date('2026-08-12T10:00:00Z');
    const t = monte({ ...base, disputedAt: first });
    await service.correctScore('m1', 'u1', [[6, 4], [6, 3]]);
    expect(t.match.update.mock.calls[0][0].data.disputedAt).toEqual(first);
  });

  it('refuse un score invalide, sans rien écrire', async () => {
    const t = monte(base);
    await expect(service.correctScore('m1', 'u3', [[6, 4]])).rejects.toThrow('VALIDATION_ERROR');
    expect(t.match.update).not.toHaveBeenCalled();
  });

  it('refuse sur un match déjà tranché', async () => {
    monte({ ...base, status: 'CONFIRMED' });
    await expect(service.correctScore('m1', 'u3', [[6, 4], [6, 3]])).rejects.toThrow('MATCH_ALREADY_SETTLED');
  });

  it('refuse à quelqu un qui n est pas un des 4 joueurs', async () => {
    monte(base);
    await expect(service.correctScore('m1', 'zz', [[6, 4], [6, 3]])).rejects.toThrow('NOT_A_MATCH_PLAYER');
  });

  it('applique un anti-salve : 3 personnes notifiées à chaque correction', async () => {
    monte(base);
    await service.correctScore('m1', 'u3', [[6, 4], [6, 3]]);
    expect(assertRateLimitMock).toHaveBeenCalledWith('match:correct', 'm1', expect.any(Number), expect.any(Number));
  });
});

// ⚠️ Un match INTERROMPU n'a pas de score : `validateMatchSets` exige 2 ou 3 manches avec un
// vainqueur strict. Le résultat est annulé.
describe('markUnfinished', () => {
  it('clôt le match sans vainqueur, sans toucher aux niveaux', async () => {
    await service.markUnfinished('r1', 'u1', { now: NOW });
    const data = (prismaMock.match.create as jest.Mock).mock.calls.at(-1)![0].data;
    expect(data.status).toBe('CANCELLED');
    expect(data.winningTeam).toBeNull();
    expect(data.ratingsAppliedAt).toBeNull();
    expect(data.sets).toEqual([]);
  });

  // ⚠️ Le point trouvé à l'écriture des tests : `listToRecord` retient les réservations dont
  // TOUS les matchs sont CANCELLED — c'est exprès, pour qu'on puisse ressaisir après une
  // annulation par le club. Sans marqueur, « match non terminé » laisserait donc la carte
  // « Résultat à saisir » allumée, soit exactement le contraire du but.
  it('pose le marqueur qui éteint la carte « Résultat à saisir »', async () => {
    await service.markUnfinished('r1', 'u1', { now: NOW });
    const data = (prismaMock.match.create as jest.Mock).mock.calls.at(-1)![0].data;
    expect(data.cancelledReason).toBe(UNFINISHED_REASON);
    expect(data.cancelledByUserId).toBe('u1');
  });

  it('refuse à quelqu un qui n était pas dans la partie', async () => {
    await expect(service.markUnfinished('r1', 'zz', { now: NOW })).rejects.toThrow('NOT_A_PARTICIPANT');
  });

  it('refuse si un match actif existe déjà', async () => {
    prismaMock.match.findFirst.mockResolvedValue({ id: 'existing' } as any);
    await expect(service.markUnfinished('r1', 'u1', { now: NOW })).rejects.toThrow('MATCH_ALREADY_EXISTS');
  });

  it('refuse avant que la partie soit jouée', async () => {
    await expect(service.markUnfinished('r1', 'u1', { now: new Date('2026-06-09T10:00:00Z') }))
      .rejects.toThrow('MATCH_NOT_PLAYED_YET');
  });
});

describe('listToRecord — un match non terminé éteint la carte', () => {
  const resa = (matches: unknown[]) => ({
    id: 'r1', startTime: new Date('2026-06-10T10:00:00Z'), endTime: new Date('2026-06-10T11:30:00Z'),
    competitive: true, visibility: 'PUBLIC',
    resource: {
      name: 'Court 1', attributes: null,
      clubSport: { sport: { key: 'padel', name: 'Padel' } },
      club: { slug: 'demo', name: 'Demo', timezone: 'Europe/Paris' },
    },
    participants: [
      { userId: 'u1', isOrganizer: true, team: 1, slot: 1, user: { firstName: 'A', lastName: 'A', avatarUrl: null, pseudo: null } },
      { userId: 'u2', isOrganizer: false, team: 1, slot: 2, user: { firstName: 'B', lastName: 'B', avatarUrl: null, pseudo: null } },
      { userId: 'u3', isOrganizer: false, team: 2, slot: 1, user: { firstName: 'C', lastName: 'C', avatarUrl: null, pseudo: null } },
      { userId: 'u4', isOrganizer: false, team: 2, slot: 2, user: { firstName: 'D', lastName: 'D', avatarUrl: null, pseudo: null } },
    ],
    matches,
  });

  it('une annulation par le CLUB laisse la carte : on doit pouvoir ressaisir', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([resa([{ status: 'CANCELLED', cancelledReason: 'score faux' }])] as any);
    expect(await service.listToRecord('u1', new Date('2026-06-11T10:00:00Z'))).toHaveLength(1);
  });

  it('un match NON TERMINÉ éteint la carte : il n y a rien à ressaisir', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([resa([{ status: 'CANCELLED', cancelledReason: UNFINISHED_REASON }])] as any);
    expect(await service.listToRecord('u1', new Date('2026-06-11T10:00:00Z'))).toHaveLength(0);
  });
});
