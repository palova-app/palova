import {
  buildPlayerAggregate,
  buildPlayerAggregateFor,
  AggregateMatchRow,
  FORM_LENGTH,
  PEERS_KEPT,
  RIVALRY_MIN_MATCHES,
  PATTERN_MIN_MATCHES,
} from '../playerAggregate';

const SUBJECT = 'u-sujet';

/** Un match vu du sujet : `won` décide du vainqueur, `sets` par défaut 6-4 6-4 dans le bon sens.
 *  `hour` est une heure UTC — les tests d'habitudes passent un fuseau explicite. */
function match(opts: {
  day: number;
  won: boolean | null;
  sets?: [number, number][];
  partner?: string;
  opponents?: string[];
  hour?: number;
  timezone?: string;
}): AggregateMatchRow {
  const myTeam = 1;
  const sets = opts.sets ?? (opts.won ? [[6, 4], [6, 4]] as [number, number][] : [[4, 6], [4, 6]] as [number, number][]);
  const person = (userId: string, team: number) => ({ userId, team, firstName: userId, lastName: 'X', pseudo: null });
  return {
    myTeam,
    playedAt: new Date(Date.UTC(2026, 0, opts.day, opts.hour ?? 12)),
    sets,
    winningTeam: opts.won === null ? null : opts.won ? 1 : 2,
    timezone: opts.timezone ?? 'UTC',
    players: [
      person(SUBJECT, 1),
      ...(opts.partner ? [person(opts.partner, 1)] : []),
      ...(opts.opponents ?? []).map((o) => person(o, 2)),
    ],
  };
}

describe('buildPlayerAggregate', () => {
  it('compte victoires, défaites et pourcentage sur les matchs décidés', () => {
    const agg = buildPlayerAggregate([
      match({ day: 1, won: true }),
      match({ day: 2, won: true }),
      match({ day: 3, won: false }),
      match({ day: 4, won: true }),
    ]);
    expect(agg.played).toBe(4);
    expect(agg.wins).toBe(3);
    expect(agg.losses).toBe(1);
    expect(agg.winRate).toBe(75);
  });

  it('rend un bilan vide plutôt que null quand il n’y a aucun match', () => {
    const agg = buildPlayerAggregate([]);
    expect(agg.played).toBe(0);
    expect(agg.winRate).toBeNull();
    expect(agg.form).toEqual([]);
    expect(agg.partners).toEqual([]);
  });

  it('compte les sets et les jeux du point de vue du sujet, quelle que soit son équipe', () => {
    const agg = buildPlayerAggregate([
      { ...match({ day: 1, won: true, sets: [[6, 4], [3, 6], [7, 5]] }) },
      // Même score, mais le sujet est en équipe 2 : tout doit s'inverser.
      { ...match({ day: 2, won: false, sets: [[6, 4], [3, 6], [7, 5]] }), myTeam: 2, winningTeam: 1 },
    ]);
    // Match 1 (équipe 1) : 2 sets gagnés / 1 perdu, 16 jeux pour / 15 contre.
    // Match 2 (équipe 2) : 1 set gagné / 2 perdus, 15 jeux pour / 16 contre.
    expect(agg.setsWon).toBe(3);
    expect(agg.setsLost).toBe(3);
    expect(agg.gamesWon).toBe(31);
    expect(agg.gamesLost).toBe(31);
  });

  it('n’attribue un set à personne quand il est nul, mais en compte les jeux', () => {
    const agg = buildPlayerAggregate([match({ day: 1, won: true, sets: [[6, 6], [6, 4]] })]);
    expect(agg.setsWon).toBe(1);
    expect(agg.setsLost).toBe(0);
    expect(agg.gamesWon).toBe(12);
    expect(agg.gamesLost).toBe(10);
  });

  it('exclut un match nul du ratio et de la forme, sans rompre la série', () => {
    const agg = buildPlayerAggregate([
      match({ day: 1, won: true }),
      match({ day: 2, won: null }),
      match({ day: 3, won: true }),
    ]);
    expect(agg.played).toBe(2);
    expect(agg.form).toEqual(['W', 'W']);
    expect(agg.currentStreak).toBe(2);
  });

  it('signe la série en cours et retient le record de victoires', () => {
    const agg = buildPlayerAggregate([
      match({ day: 1, won: true }),
      match({ day: 2, won: true }),
      match({ day: 3, won: true }),
      match({ day: 4, won: false }),
      match({ day: 5, won: false }),
    ]);
    expect(agg.currentStreak).toBe(-2);
    expect(agg.bestWinStreak).toBe(3);
  });

  it('re-trie les lignes : l’ordre d’arrivée ne doit pas décider de la série', () => {
    const rows = [
      match({ day: 3, won: false }),
      match({ day: 1, won: true }),
      match({ day: 2, won: true }),
    ];
    expect(buildPlayerAggregate(rows).currentStreak).toBe(-1);
    expect(buildPlayerAggregate(rows.slice().reverse()).currentStreak).toBe(-1);
  });

  it('borne la forme aux derniers résultats, le plus récent en dernier', () => {
    const rows = Array.from({ length: FORM_LENGTH + 4 }, (_, i) => match({ day: i + 1, won: i % 2 === 0 }));
    const agg = buildPlayerAggregate(rows);
    expect(agg.form).toHaveLength(FORM_LENGTH);
    // Le dernier match de la liste (day = FORM_LENGTH + 4, index pair ou impair selon la parité)
    const lastWon = (FORM_LENGTH + 3) % 2 === 0;
    expect(agg.form[agg.form.length - 1]).toBe(lastWon ? 'W' : 'L');
  });

  it('classe partenaires et adversaires par fréquence, avec le bilan du sujet', () => {
    const agg = buildPlayerAggregateFor(SUBJECT, [
      match({ day: 1, won: true, partner: 'ami', opponents: ['adv-a', 'adv-b'] }),
      match({ day: 2, won: true, partner: 'ami', opponents: ['adv-a', 'adv-c'] }),
      match({ day: 3, won: false, partner: 'autre', opponents: ['adv-a', 'adv-b'] }),
    ]);
    expect(agg.partners.map((p) => [p.userId, p.played, p.wins])).toEqual([
      ['ami', 2, 2],
      ['autre', 1, 0],
    ]);
    expect(agg.opponents[0].userId).toBe('adv-a');
    expect(agg.opponents[0].played).toBe(3);
    // `wins` côté adversaire = victoires DU SUJET contre lui.
    expect(agg.opponents[0].wins).toBe(2);
  });

  it('ne compte jamais le sujet parmi ses propres partenaires', () => {
    const agg = buildPlayerAggregateFor(SUBJECT, [match({ day: 1, won: true, partner: 'ami', opponents: ['adv'] })]);
    expect(agg.partners.map((p) => p.userId)).not.toContain(SUBJECT);
    expect(agg.opponents.map((p) => p.userId)).not.toContain(SUBJECT);
  });

  it('borne le nombre de partenaires retenus', () => {
    const rows = Array.from({ length: PEERS_KEPT + 3 }, (_, i) =>
      match({ day: i + 1, won: true, partner: `ami-${i}`, opponents: ['adv'] }));
    expect(buildPlayerAggregateFor(SUBJECT, rows).partners).toHaveLength(PEERS_KEPT);
  });
});

describe('bête noire et client', () => {
  /** `n` matchs contre `who`, dont `won` gagnés par le sujet. */
  const duel = (who: string, n: number, won: number, dayOffset = 0) =>
    Array.from({ length: n }, (_, i) => match({ day: dayOffset + i + 1, won: i < won, opponents: [who] }));

  it('désigne l’adversaire contre qui le sujet perd le plus', () => {
    const agg = buildPlayerAggregateFor(SUBJECT, [
      ...duel('brute', 4, 1),        // 25 % de victoires
      ...duel('egal', 4, 2, 10),     // 50 %
    ]);
    expect(agg.nemesis?.userId).toBe('brute');
    expect(agg.nemesis?.played).toBe(4);
    expect(agg.nemesis?.wins).toBe(1);
  });

  it('désigne celui contre qui il gagne le plus', () => {
    const agg = buildPlayerAggregateFor(SUBJECT, [
      ...duel('client', 4, 4),
      ...duel('egal', 4, 2, 10),
    ]);
    expect(agg.favouriteOpponent?.userId).toBe('client');
  });

  // ⚠️ Le seuil existe pour ça : sur deux rencontres, un résultat de plus renverse le verdict.
  it('ne désigne personne sous le minimum de rencontres', () => {
    const agg = buildPlayerAggregateFor(SUBJECT, duel('croise-une-fois', RIVALRY_MIN_MATCHES - 1, 0));
    expect(agg.nemesis).toBeNull();
    expect(agg.favouriteOpponent).toBeNull();
  });

  it('ne désigne rien sur un bilan à égalité — ce n’est ni une bête noire ni un client', () => {
    const agg = buildPlayerAggregateFor(SUBJECT, duel('egal', 4, 2));
    expect(agg.nemesis).toBeNull();
    expect(agg.favouriteOpponent).toBeNull();
  });

  // ⚠️ Le régresseur à empêcher : chercher les rivalités dans les 4 adversaires les plus
  // fréquents ferait disparaître celui qu'on n'a jamais battu s'il est le 5ᵉ en fréquence.
  it('cherche la bête noire hors du top des adversaires fréquents', () => {
    const frequent = Array.from({ length: PEERS_KEPT }, (_, i) => duel(`courant-${i}`, 8, 4, i * 20)).flat();
    const agg = buildPlayerAggregateFor(SUBJECT, [...frequent, ...duel('rare-mais-imbattable', 3, 0, 500)]);
    expect(agg.opponents.map((o) => o.userId)).not.toContain('rare-mais-imbattable');
    expect(agg.nemesis?.userId).toBe('rare-mais-imbattable');
  });
});

describe('habitudes de jeu', () => {
  // 1er janvier 2026 = jeudi (weekday Luxon 4).
  const THURSDAY = 1;

  it('dégage le jour et la tranche dominants', () => {
    // 6 matchs, tous un jeudi (1, 8, 15, 22, 29 janvier + 5 février… on reste sur janvier),
    // à 20 h UTC = soirée.
    const rows = [0, 7, 14, 21, 28].map((d) => match({ day: THURSDAY + d, won: true, hour: 20 }));
    const agg = buildPlayerAggregateFor(SUBJECT, rows);
    expect(agg.playPattern?.weekday).toBe(4);      // jeudi
    expect(agg.playPattern?.weekdayShare).toBe(100);
    expect(agg.playPattern?.slot).toBe('EVENING');
  });

  // ⚠️ Le fuseau n'est pas cosmétique : un match de 20 h à Paris est stocké à 18 h UTC en été,
  // 19 h en hiver. Lu en UTC, « soirée » deviendrait « après-midi ».
  it('lit l’heure dans le fuseau du club, pas en UTC', () => {
    const rows = [0, 7, 14, 21, 28].map((d) =>
      match({ day: THURSDAY + d, won: true, hour: 17, timezone: 'Europe/Paris' }));  // 18 h locales
    expect(buildPlayerAggregateFor(SUBJECT, rows).playPattern?.slot).toBe('EVENING');
    const utc = [0, 7, 14, 21, 28].map((d) => match({ day: THURSDAY + d, won: true, hour: 17, timezone: 'UTC' }));
    expect(buildPlayerAggregateFor(SUBJECT, utc).playPattern?.slot).toBe('AFTERNOON');
  });

  it('se tait sous le minimum de matchs', () => {
    const rows = Array.from({ length: PATTERN_MIN_MATCHES - 1 }, (_, i) =>
      match({ day: THURSDAY + i * 7, won: true, hour: 20 }));
    expect(buildPlayerAggregateFor(SUBJECT, rows).playPattern).toBeNull();
  });

  // ⚠️ « Joue un peu de tout » n'aide personne : quand rien ne domine, le bloc disparaît.
  it('se tait quand rien ne domine', () => {
    // 7 matchs, un par jour de la semaine, à des heures étalées sur les 4 tranches.
    const hours = [9, 10, 13, 15, 16, 20, 21];
    const rows = hours.map((h, i) => match({ day: 1 + i, won: true, hour: h }));
    expect(buildPlayerAggregateFor(SUBJECT, rows).playPattern).toBeNull();
  });

  it('peut ne retenir que la tranche quand le jour n’est pas net', () => {
    // 7 matchs à 20 h, un par jour : la soirée domine (100 %), aucun jour n'atteint 30 %.
    const rows = Array.from({ length: 7 }, (_, i) => match({ day: 1 + i, won: true, hour: 20 }));
    const pattern = buildPlayerAggregateFor(SUBJECT, rows).playPattern;
    expect(pattern?.slot).toBe('EVENING');
    expect(pattern?.weekday).toBeNull();
  });
});
