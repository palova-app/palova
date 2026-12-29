import { groupByTier, isActive, lastPlayedLabel, matchesQuery, sortEntries, sortNotice } from '@/lib/level/leaderboard';
import type { LeaderboardEntry } from '@/lib/api';

const NOW = Date.parse('2026-08-11T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW - n * 86400e3).toISOString();

const e = (over: Partial<LeaderboardEntry> & { rank: number }): LeaderboardEntry => ({
  userId: `u${over.rank}`, firstName: 'P', lastName: String(over.rank), pseudo: null, avatarUrl: null,
  level: 5, tier: 'Avancé', matchesPlayed: 10, ...over,
});

describe('sortEntries', () => {
  // ⚠️ Le rang est celui du NIVEAU, calculé par le serveur. Trier autrement ne renumérote pas :
  // sinon le même joueur se lirait 1ᵉʳ ici et 7ᵉ là, pour la même semaine.
  it('les tris réordonnent sans jamais toucher au rang', () => {
    const list = [e({ rank: 1, delta30d: 0.1 }), e({ rank: 2, delta30d: 0.9 })];
    const out = sortEntries(list, 'progress');
    expect(out.map((x) => x.rank)).toEqual([2, 1]);
    expect(out[0].rank).toBe(2); // toujours 2ᵉ au niveau, même en tête de « qui monte »
  });

  // ⚠️ `null` (n'a pas joué du mois) n'est pas 0 (a joué, n'a pas bougé) : le premier n'a rien
  // à faire au milieu du classement des progressions.
  it('qui monte : sans match dans la fenêtre → relégué en fin, jamais confondu avec 0', () => {
    const out = sortEntries([
      e({ rank: 1, delta30d: null }), e({ rank: 2, delta30d: 0 }), e({ rank: 3, delta30d: 0.4 }),
    ], 'progress');
    expect(out.map((x) => x.rank)).toEqual([3, 2, 1]);
  });

  it('les plus actifs : du plus récent au plus ancien, les muets en fin', () => {
    const out = sortEntries([
      e({ rank: 1, lastPlayedAt: daysAgo(40) }),
      e({ rank: 2, lastPlayedAt: null }),
      e({ rank: 3, lastPlayedAt: daysAgo(2) }),
    ], 'activity');
    expect(out.map((x) => x.rank)).toEqual([3, 1, 2]);
  });

  // Sans départage, deux ex æquo permutent d'un rendu à l'autre et la liste paraît bouger
  // alors que rien n'a changé.
  it('ex æquo départagés par le rang (tri total, donc stable)', () => {
    const out = sortEntries([e({ rank: 3, delta30d: 0.2 }), e({ rank: 1, delta30d: 0.2 })], 'progress');
    expect(out.map((x) => x.rank)).toEqual([1, 3]);
  });

  it('ne mute pas la liste reçue', () => {
    const list = [e({ rank: 2 }), e({ rank: 1 })];
    sortEntries(list, 'level');
    expect(list.map((x) => x.rank)).toEqual([2, 1]);
  });
});

describe('sortNotice', () => {
  // ⚠️ Sans données à trier, `sortEntries` retombe sur le rang : « Qui monte » sert alors mot pour
  // mot la liste « Niveau », et le lecteur croit que le 1ᵉʳ du club est celui qui progresse le
  // plus. C'est le cas d'un club à son premier mois — et c'était celui de la démonstration.
  it('dit que personne n’a bougé quand AUCUN delta n’est connu', () => {
    const list = [e({ rank: 1, delta30d: null }), e({ rank: 2 })];
    expect(sortNotice(list, 'progress')).toBe('Personne n’a changé de niveau ce mois-ci.');
  });

  it('dit que personne n’a joué quand AUCUNE date n’est connue', () => {
    const list = [e({ rank: 1, lastPlayedAt: null }), e({ rank: 2 })];
    expect(sortNotice(list, 'activity')).toBe('Aucun match joué ces trois derniers mois.');
  });

  // ⚠️ UN SEUL joueur qui a bougé suffit à rendre l'onglet honnête : le bandeau doit disparaître
  // dès qu'il y a quelque chose à lire, sinon il devient le bruit qu'on apprend à ignorer.
  it('se tait dès qu’une seule valeur est connue', () => {
    expect(sortNotice([e({ rank: 1, delta30d: null }), e({ rank: 2, delta30d: 0 })], 'progress')).toBeNull();
    expect(sortNotice([e({ rank: 1, lastPlayedAt: daysAgo(2) })], 'activity')).toBeNull();
  });

  // Le tri par niveau lit une colonne toujours pleine : il n'a jamais rien à annoncer.
  it('n’annonce jamais rien sur le tri par niveau, ni sur une liste vide', () => {
    expect(sortNotice([e({ rank: 1, delta30d: null })], 'level')).toBeNull();
    expect(sortNotice([], 'progress')).toBeNull();
  });
});

describe('groupByTier', () => {
  it('regroupe les paliers consécutifs, sans en-tête vide', () => {
    const g = groupByTier([
      e({ rank: 1, tier: 'Avancé' }), e({ rank: 2, tier: 'Avancé' }), e({ rank: 3, tier: 'Intermédiaire' }),
    ]);
    expect(g.map((x) => [x.tier, x.entries.length])).toEqual([['Avancé', 2], ['Intermédiaire', 1]]);
  });
});

describe('lastPlayedLabel', () => {
  it('dit les jours récents en clair', () => {
    expect(lastPlayedLabel(daysAgo(0), NOW)).toBe('joué aujourd’hui');
    expect(lastPlayedLabel(daysAgo(1), NOW)).toBe('joué hier');
    expect(lastPlayedLabel(daysAgo(3), NOW)).toBe('il y a 3 jours');
    expect(lastPlayedLabel(daysAgo(21), NOW)).toBe('il y a 3 semaines');
    expect(lastPlayedLabel(daysAgo(60), NOW)).toBe('il y a 2 mois');
  });

  // ⚠️ `null` EST une information (le serveur ne remonte que 90 jours) — c'est même la plus
  // utile : savoir qu'on s'adresse à quelqu'un qui a décroché.
  it('null → le dit, undefined → se tait', () => {
    expect(lastPlayedLabel(null, NOW)).toBe('pas joué depuis 3 mois');
    expect(lastPlayedLabel(undefined, NOW)).toBe('');
  });
});

describe('isActive', () => {
  it('actif = a joué dans les 30 jours', () => {
    expect(isActive(daysAgo(29), NOW)).toBe(true);
    expect(isActive(daysAgo(31), NOW)).toBe(false);
    expect(isActive(null, NOW)).toBe(false);
    expect(isActive(undefined, NOW)).toBe(false);
  });
});

describe('matchesQuery', () => {
  const who = (firstName: string, lastName: string): LeaderboardEntry =>
    e({ rank: 1, firstName, lastName });

  // ⚠️ Une recherche vide laisse TOUT LE MONDE passer : c'est l'appelant qui décide de ne pas
  // filtrer du tout. Rendre `false` ici viderait la page au montage.
  it('une recherche vide ne filtre rien', () => {
    expect(matchesQuery(who('Ana', 'Aubert'), '')).toBe(true);
    expect(matchesQuery(who('Ana', 'Aubert'), '   ')).toBe(true);
  });

  it('ignore la casse', () => {
    expect(matchesQuery(who('Ana', 'Aubert'), 'ANA')).toBe(true);
  });

  // ⚠️ Dans les DEUX sens : le joueur accentué cherché sans accent (le cas courant — on ne met
  // pas d'accent en tapant vite) ET l'inverse.
  it('ignore les accents dans les deux sens', () => {
    expect(matchesQuery(who('Théo', 'Lechampion'), 'theo')).toBe(true);
    expect(matchesQuery(who('Theo', 'Lechampion'), 'théo')).toBe(true);
  });

  it('matche le nom seul', () => {
    expect(matchesQuery(who('Ana', 'Aubert'), 'aub')).toBe(true);
  });

  it('matche « prénom nom »', () => {
    expect(matchesQuery(who('Ana', 'Aubert'), 'ana au')).toBe(true);
  });

  it('ne matche pas ce qui n’est pas là', () => {
    expect(matchesQuery(who('Ana', 'Aubert'), 'zoe')).toBe(false);
  });
});
