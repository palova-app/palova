import { buildPortrait, type PortraitInput } from '@/lib/level/leaderboardPortrait';

const NOW = Date.parse('2026-09-02T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW - d * 86400e3).toISOString();

const base: PortraitInput = {
  rank: 4, total: 18,
  delta30d: 0, lastPlayedAt: daysAgo(3),
  favouritePartner: null, playPattern: null, totalPlayed: 29,
};
const build = (over: Partial<PortraitInput> = {}) => buildPortrait({ ...base, ...over }, NOW);

describe('trajectoire', () => {
  it('en hausse', () => {
    expect(build({ delta30d: 0.4 })!.lead).toBe('En progression : +0,4 de niveau ce mois-ci.');
  });

  it('en baisse', () => {
    expect(build({ delta30d: -0.3 })!.lead).toBe('En repli : −0,3 de niveau ce mois-ci.');
  });

  it('a joué sans bouger', () => {
    expect(build({ delta30d: 0 })!.lead).toBe('Niveau stable ce mois-ci.');
  });

  // ⚠️ Trois états, pas deux — même piège que `DeltaChip`. `null` = n'a pas joué du mois,
  // `undefined` = la source ne le dit pas. Dire « stable » dans ces deux cas serait faux :
  // ça ferait passer un absent pour un joueur qui n'a pas bougé.
  it('n’a pas joué du mois : aucune phrase de trajectoire', () => {
    expect(build({ delta30d: null })!.lead).toBeNull();
  });

  it('la source ne l’envoie pas : aucune phrase de trajectoire', () => {
    expect(build({ delta30d: undefined })!.lead).toBeNull();
  });
});

// ⚠️ **Le portrait ne produit AUCUN chiffre de jeu.** Il a rendu quatre phrases de plus
// (pourcentage de victoires, série, habitudes, partenaire, dernier match) jusqu'au
// 2026-09-02 : sur son unique écran, chacune répétait une carte située quelques centimètres
// plus bas. Ce test garde le resserrage — le remettre exige de dire quelle carte on retire.
it('ne rend qu’une trajectoire et des traits, jamais de statistique', () => {
  const r = build({
    delta30d: 0.4,
    favouritePartner: { firstName: 'Arnaud', lastName: 'Enguilabert', played: 12 },
    totalPlayed: 20,
    playPattern: { weekday: 4, weekdayShare: 0.5, slot: 'EVENING', slotShare: 0.6 },
  })!;
  expect(Object.keys(r).sort()).toEqual(['lead', 'tags']);
  const everything = [r.lead ?? '', ...r.tags].join(' ');
  expect(everything).not.toMatch(/%|\d+ V|victoires au club|Dernier match|jouez surtout/);
});

describe('fidélité au partenaire', () => {
  const p = (played: number) => ({ firstName: 'Arnaud', lastName: 'Enguilabert', played });

  // ⚠️ Deux conditions, et LE SEUIL COMPTE : « fidèle » après 2 matchs sur 40 serait un
  // verdict sans fondement.
  it('4 matchs ensemble : pas assez', () => {
    expect(build({ favouritePartner: p(4), totalPlayed: 8 })!.tags)
      .not.toContain('Fidèle à son partenaire');
  });

  it('5 matchs mais 12 % du total : pas fidèle', () => {
    expect(build({ favouritePartner: p(5), totalPlayed: 40 })!.tags)
      .not.toContain('Fidèle à son partenaire');
  });

  it('5 matchs et 50 % du total : fidèle', () => {
    expect(build({ favouritePartner: p(5), totalPlayed: 10 })!.tags)
      .toContain('Fidèle à son partenaire');
  });

  it('sans partenaire connu, jamais le trait', () => {
    expect(build({ favouritePartner: null })!.tags).not.toContain('Fidèle à son partenaire');
  });
});

describe('traits', () => {
  it('le premier du club', () => {
    expect(build({ rank: 1 })!.tags[0]).toBe('En tête du club');
  });

  it('le podium', () => {
    expect(build({ rank: 3 })!.tags[0]).toBe('Sur le podium');
  });

  it('le quart supérieur', () => {
    expect(build({ rank: 5, total: 20 })!.tags[0]).toBe('Haut de tableau');
  });

  it('hors du quart supérieur : aucun trait de rang', () => {
    expect(build({ rank: 12, total: 20 })!.tags.join(' '))
      .not.toMatch(/tête du club|podium|Haut de tableau/);
  });

  // ⚠️ « Mon profil › Niveau » n'a pas le rang sous la main : il est club-scopé, et la carte
  // « Ma place » en bas de cette page le porte déjà. Le portrait doit y vivre SANS, et surtout
  // ne pas inventer un rang de repli.
  it('sans rang, aucun trait de rang mais le reste tient', () => {
    const r = buildPortrait({ delta30d: 0.4, lastPlayedAt: daysAgo(2) }, NOW)!;
    expect(r.lead).toBe('En progression : +0,4 de niveau ce mois-ci.');
    expect(r.tags).toEqual(['En progression', 'Très actif']);
  });

  // ⚠️ Trois au maximum : au-delà, la rangée se replie sur mobile et la hiérarchie disparaît.
  it('trois traits au maximum, dans l’ordre de priorité', () => {
    const r = build({
      rank: 1, delta30d: 0.5,
      favouritePartner: { firstName: 'Arnaud', lastName: 'Enguilabert', played: 8 },
      totalPlayed: 10,
      lastPlayedAt: daysAgo(2),
      playPattern: { weekday: 4, weekdayShare: 0.5, slot: 'EVENING', slotShare: 0.6 },
    })!;
    expect(r.tags).toEqual(['En tête du club', 'En progression', 'Fidèle à son partenaire']);
  });

  it('récemment actif', () => {
    expect(build({ rank: 12, total: 20, delta30d: null, lastPlayedAt: daysAgo(5) })!.tags)
      .toContain('Très actif');
  });

  it('endormi', () => {
    expect(build({ rank: 12, total: 20, delta30d: null, lastPlayedAt: daysAgo(80) })!.tags)
      .toContain('Peu actif en ce moment');
  });

  it('rien depuis trois mois compte comme endormi', () => {
    expect(build({ rank: 12, total: 20, delta30d: null, lastPlayedAt: null })!.tags)
      .toContain('Peu actif en ce moment');
  });

  it('date de dernier match absente : aucun trait d’activité', () => {
    expect(build({ rank: 12, total: 20, delta30d: 0.4, lastPlayedAt: undefined })!.tags.join(' '))
      .not.toMatch(/actif/);
  });

  it('joueur du soir', () => {
    const r = build({
      rank: 12, total: 20, delta30d: null, lastPlayedAt: undefined,
      playPattern: { weekday: null, weekdayShare: 0, slot: 'EVENING', slotShare: 0.7 },
    })!;
    expect(r.tags).toContain('Joueur du soir');
  });
});

// ⚠️ Le bloc ne doit pas exister quand il n'a rien à dire : un titre « Votre portrait »
// au-dessus du vide est pire que pas de bloc du tout. Un seul trait ne fait pas un portrait.
it('rend null quand il n’y a rien à raconter', () => {
  expect(buildPortrait({ delta30d: undefined, lastPlayedAt: undefined }, NOW)).toBeNull();
});
