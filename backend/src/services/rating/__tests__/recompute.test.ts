import {
  replayRatings, ratingsToWrite, snapshotsToWrite, chunk,
  ReplayBaseline, ReplayMatchInput, ReplayPlayerState,
} from '../recompute';
import { levelToRating, SKIP_DEFAULT_LEVEL } from '../level';

const d = (s: string) => new Date(s);

const m1: ReplayMatchInput = {
  matchId: 'm1', playedAt: d('2026-06-10T10:00:00Z'), sets: [[6, 2], [6, 2]],
  players: [
    { userId: 'u1', team: 1 }, { userId: 'u2', team: 1 },
    { userId: 'u3', team: 2 }, { userId: 'u4', team: 2 },
  ],
};
const m2: ReplayMatchInput = {
  matchId: 'm2', playedAt: d('2026-06-12T10:00:00Z'), sets: [[6, 3], [6, 4]],
  players: [
    { userId: 'u1', team: 1 }, { userId: 'u3', team: 1 },
    { userId: 'u2', team: 2 }, { userId: 'u4', team: 2 },
  ],
};
const baselines: ReplayBaseline[] = ['u1', 'u2', 'u3', 'u4'].map((userId) => ({ userId, initialSelfLevel: null }));

/**
 * Une correction manuelle du niveau par un admin est un FAIT DATÉ, au même titre qu'un match :
 * le rejeu doit la traverser, pas l'ignorer. Sans ça il repart de l'auto-évaluation et EFFACE la
 * correction — ce qui restait discret tant que le rejeu ne tournait qu'à l'annulation d'un match,
 * et ne l'est plus depuis qu'il tourne à 16 % des confirmations (correctif d'ordre du 2026-08-10).
 */
describe('replayRatings — corrections manuelles du niveau', () => {
  const apres = (m: ReplayMatchInput) => new Date(m.playedAt.getTime() + 3600_000);

  it('applique la correction et la garde quand plus aucun match ne suit', () => {
    const out = replayRatings(baselines, [m1], [{ userId: 'u1', at: apres(m1), newLevel: 6.5 }]);
    const u1 = out.players.find((p) => p.userId === 'u1')!;
    expect(u1.displayLevel).toBe(6.5);
    expect(u1.isProvisional).toBe(false); // une note posée par un humain est fiable
  });

  it('ne touche QUE le joueur corrigé', () => {
    const out = replayRatings(baselines, [m1], [{ userId: 'u1', at: apres(m1), newLevel: 6.5 }]);
    const sans = replayRatings(baselines, [m1], []);
    const lvl = (o: typeof out, id: string) => o.players.find((p) => p.userId === id)!.displayLevel;
    expect(lvl(out, 'u3')).toBe(lvl(sans, 'u3'));
  });

  it('un match POSTÉRIEUR repart de la note corrigée, pas de la calibration', () => {
    const corrige = replayRatings(baselines, [m1, m2], [{ userId: 'u1', at: apres(m1), newLevel: 6.5 }]);
    const sans = replayRatings(baselines, [m1, m2], []);
    const before = (o: typeof corrige) =>
      o.matchPlayers.find((mp) => mp.matchId === 'm2' && mp.userId === 'u1')!.before;
    expect(before(corrige)).toBe(6.5);
    expect(before(corrige)).not.toEqual(before(sans));
  });

  it('une correction ANTÉRIEURE à un match sert de point de départ, pas de point d arrivée', () => {
    const avant = new Date(m1.playedAt.getTime() - 3600_000);
    const out = replayRatings(baselines, [m1], [{ userId: 'u1', at: avant, newLevel: 6.5 }]);
    const u1 = out.players.find((p) => p.userId === 'u1')!;
    // Le match a eu lieu APRÈS : on PART de 6,5 et la note continue de vivre.
    expect(out.matchPlayers.find((mp) => mp.userId === 'u1')!.before).toBe(6.5);
    expect(u1.rating).not.toBe(levelToRating(6.5));
    // ⚠️ Deux pièges évités ici, tous deux rencontrés en écrivant ce test :
    // 1. ne PAS comparer `displayLevel` — à ce niveau de fiabilité le mouvement d'un match passe
    //    sous l'arrondi au dixième, et l'assertion échouerait pour une raison sans rapport ;
    // 2. ne PAS supposer que gagner fait monter — le score est pondéré par la MARGE : un joueur
    //    porté à 6,5 qui ne gagne que 6-2/6-2 contre du niveau 3 a sous-performé, sa note baisse.
    expect(u1.rating).toBeLessThan(levelToRating(6.5));
  });

  it('applique plusieurs corrections dans l ordre : la dernière gagne', () => {
    const out = replayRatings(baselines, [m1], [
      { userId: 'u1', at: apres(m1), newLevel: 6.5 },
      { userId: 'u1', at: new Date(apres(m1).getTime() + 1000), newLevel: 2.0 },
    ]);
    expect(out.players.find((p) => p.userId === 'u1')!.displayLevel).toBe(2);
  });

  it('ignore une correction visant un joueur hors du rejeu (sans planter)', () => {
    expect(() => replayRatings(baselines, [m1], [{ userId: 'inconnu', at: apres(m1), newLevel: 5 }]))
      .not.toThrow();
  });

  it('sans correction, le résultat est exactement celui d avant', () => {
    expect(replayRatings(baselines, [m1, m2], [])).toEqual(replayRatings(baselines, [m1, m2]));
  });

  /**
   * DEUX HORLOGES, et il faut choisir (décision d'Emil du 2026-08-16) : **un match confirmé
   * après une correction l'emporte sur elle**.
   *
   * Un match se confirme jusqu'à 24 h après avoir été joué, une correction se pose n'importe
   * quand : un match JOUÉ avant une correction peut être APPLIQUÉ après elle. Le chemin vivant
   * (`finalize`) l'empile alors sur la note corrigée ; le rejeu, qui rangeait les matchs par
   * `playedAt` et les corrections par `createdAt`, laissait au contraire le dernier mot à la
   * correction — 5,9 d'un côté, 6,0 de l'autre, sur les mêmes données.
   * La correction est donc traversée à sa place dans l'ordre d'APPLICATION du match, pas dans
   * l'ordre du jeu. Entre eux, les matchs restent rangés par `playedAt` (invariant du 10/08).
   */
  describe('un match confirmé APRÈS une correction (deux horloges)', () => {
    const correction = { userId: 'u1', at: d('2026-06-11T10:00:00Z'), newLevel: 6.5 };
    // Joué le 10, confirmé le 12 : la correction du 11 tombe entre les deux.
    const tardif: ReplayMatchInput = { ...m1, appliedAt: d('2026-06-12T10:00:00Z') };

    it('repart de la note corrigée', () => {
      const out = replayRatings(baselines, [tardif], [correction]);
      expect(out.matchPlayers.find((mp) => mp.userId === 'u1')!.before).toBe(6.5);
    });

    it('a le dernier mot sur la correction', () => {
      const out = replayRatings(baselines, [tardif], [correction]);
      const u1 = out.players.find((p) => p.userId === 'u1')!;
      expect(u1.rating).not.toEqual(levelToRating(6.5));
    });

    it('mais un match confirmé AVANT reste effacé par la correction', () => {
      const tot: ReplayMatchInput = { ...m1, appliedAt: d('2026-06-10T11:00:00Z') };
      const out = replayRatings(baselines, [tot], [correction]);
      expect(out.players.find((p) => p.userId === 'u1')!.displayLevel).toBe(6.5);
    });

    it('sans date d application, on retombe sur la date de jeu', () => {
      expect(replayRatings(baselines, [m1], [correction]))
        .toEqual(replayRatings(baselines, [{ ...m1, appliedAt: null }], [correction]));
    });
  });
});

describe('replayRatings', () => {
  it('un seul match : le gagnant monte au-dessus du perdant, matchesPlayed=1', () => {
    const out = replayRatings(baselines, [m1]);
    const byId = Object.fromEntries(out.players.map((p) => [p.userId, p]));
    expect(byId.u1.displayLevel).toBeGreaterThan(byId.u3.displayLevel);
    expect(byId.u1.matchesPlayed).toBe(1);
    expect(byId.u1.lastMatchAt).toEqual(m1.playedAt);
    expect(out.matchPlayers.filter((mp) => mp.matchId === 'm1')).toHaveLength(4);
  });

  it('est déterministe et indépendant de l ordre du tableau (tri par playedAt)', () => {
    const a = replayRatings(baselines, [m1, m2]);
    const b = replayRatings(baselines, [m2, m1]);
    expect(b.players).toEqual(a.players);
  });

  it('retirer un match = « comme s il n avait pas eu lieu »', () => {
    const withBoth = replayRatings(baselines, [m1, m2]);
    const withoutM2 = replayRatings(baselines, [m1]);
    const a = Object.fromEntries(withBoth.players.map((p) => [p.userId, p.displayLevel]));
    const b = Object.fromEntries(withoutM2.players.map((p) => [p.userId, p.displayLevel]));
    expect(b.u1).not.toEqual(a.u1);
  });

  it('joueur sans match restant : retombe sur sa calibration', () => {
    const withCal: ReplayBaseline[] = [{ userId: 'solo', initialSelfLevel: 5 }];
    const out = replayRatings(withCal, []);
    expect(out.players).toHaveLength(1);
    expect(out.players[0].rating).toBeCloseTo(levelToRating(5), 6);
    expect(out.players[0].matchesPlayed).toBe(0);
    expect(out.players[0].lastMatchAt).toBeNull();
    expect(out.players[0].isProvisional).toBe(true);
  });

  it('initialSelfLevel null => départ neutre (SKIP_DEFAULT_LEVEL)', () => {
    const out = replayRatings([{ userId: 'x', initialSelfLevel: null }], []);
    expect(out.players[0].rating).toBeCloseTo(levelToRating(SKIP_DEFAULT_LEVEL), 6);
  });

  it('lève si un match référence un joueur absent des baselines', () => {
    const orphan: ReplayMatchInput = {
      matchId: 'mX', playedAt: d('2026-06-10T10:00:00Z'), sets: [[6, 0]],
      players: [
        { userId: 'a', team: 1 }, { userId: 'b', team: 1 },
        { userId: 'c', team: 2 }, { userId: 'd', team: 2 },
      ],
    };
    expect(() => replayRatings([{ userId: 'a', initialSelfLevel: null }], [orphan]))
      .toThrow(/REPLAY_MISSING_BASELINE/);
  });
});

/**
 * « Quoi écrire » est la seule décision métier de la persistance du rejeu — le reste n'est
 * qu'une requête. On la tient ici, en pur, plutôt que dans des assertions sur des mocks.
 */
const player = (userId: string, over: Partial<ReplayPlayerState> = {}): ReplayPlayerState => ({
  userId, rating: 1500, rd: 200, volatility: 0.06, displayLevel: 3.6,
  isProvisional: true, matchesPlayed: 2, lastMatchAt: d('2026-06-12T10:00:00Z'), ...over,
});

describe('ratingsToWrite', () => {
  it('écarte un joueur sans ligne PlayerRating (aucune ligne créée par le rejeu)', () => {
    // u1 a bougé — sans ça il serait écarté par le filtre « rien n'a changé », et le test
    // passerait pour la mauvaise raison.
    const out = ratingsToWrite(
      [player('u1', { displayLevel: 4.2 }), player('ghost', { displayLevel: 4.2 })],
      new Map([['u1', player('u1')]]),
    );
    expect(out.map((p) => p.userId)).toEqual(['u1']);
  });

  it('écarte un joueur dont RIEN n a changé', () => {
    const same = player('u1');
    expect(ratingsToWrite([same], new Map([['u1', { ...same }]]))).toEqual([]);
  });

  it('retient un joueur dès qu un seul champ bouge', () => {
    const before = player('u1');
    expect(ratingsToWrite([player('u1', { displayLevel: 4.1 })], new Map([['u1', before]]))).toHaveLength(1);
    expect(ratingsToWrite([player('u1', { matchesPlayed: 3 })], new Map([['u1', before]]))).toHaveLength(1);
    expect(ratingsToWrite([player('u1', { isProvisional: false })], new Map([['u1', before]]))).toHaveLength(1);
  });

  it('retient un joueur dont la DATE du dernier match change (même niveau)', () => {
    const before = player('u1');
    const out = ratingsToWrite([player('u1', { lastMatchAt: d('2026-07-01T10:00:00Z') })], new Map([['u1', before]]));
    expect(out).toHaveLength(1);
  });

  it('retient un joueur qui retombe à « aucun match » (date remise à null)', () => {
    const before = player('u1');
    expect(ratingsToWrite([player('u1', { lastMatchAt: null })], new Map([['u1', before]]))).toHaveLength(1);
  });
});

describe('snapshotsToWrite', () => {
  const snap = { matchId: 'm1', userId: 'u1', before: 3.0, after: 3.4 };

  it('écarte un snapshot déjà à la bonne valeur', () => {
    expect(snapshotsToWrite([snap], new Map([['m1:u1', { before: 3.0, after: 3.4 }]]))).toEqual([]);
  });

  it('retient un snapshot dont une seule borne bouge', () => {
    expect(snapshotsToWrite([snap], new Map([['m1:u1', { before: 3.0, after: 3.9 }]]))).toHaveLength(1);
  });

  it('retient un snapshot encore vide en base (premier calcul)', () => {
    expect(snapshotsToWrite([snap], new Map([['m1:u1', { before: null, after: null }]]))).toHaveLength(1);
  });

  it('retient un snapshot absent de la base', () => {
    expect(snapshotsToWrite([snap], new Map())).toHaveLength(1);
  });
});

/**
 * Postgres plafonne à 65535 paramètres par requête : une écriture groupée doit se découper,
 * sinon elle marche en dev et casse le jour où l'historique est vraiment gros — exactement le
 * moment où l'on a besoin d'elle.
 */
describe('chunk', () => {
  it('découpe en lots de la taille demandée, dernier lot partiel', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
  it('rend un seul lot quand tout tient', () => {
    expect(chunk([1, 2], 10)).toEqual([[1, 2]]);
  });
  it('rend une liste vide pour une entrée vide (aucune requête à lancer)', () => {
    expect(chunk([], 10)).toEqual([]);
  });
});
