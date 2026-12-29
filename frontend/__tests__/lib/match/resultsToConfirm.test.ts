import { teamRows, teamLabel, teamNameParts, scoreSummary } from '@/lib/match/resultsToConfirm';
import type { MatchToConfirmPlayer } from '@/lib/api';

const p = (userId: string, firstName: string, lastName: string, team: 1 | 2, pseudo?: string | null): MatchToConfirmPlayer =>
  ({ userId, firstName, lastName, avatarUrl: null, team, pseudo });

const roster: MatchToConfirmPlayer[] = [
  p('u1', 'Lucas', 'Moreau', 1),
  p('u2', 'Jean', 'Dupont', 1),
  p('u3', 'Celine', 'Barbier', 2),
  p('u4', 'Melanie', 'Bernard', 2),
];

describe('teamRows', () => {
  it('sépare les deux équipes, ordre de tableau préservé', () => {
    const [t1, t2] = teamRows(roster);
    expect(t1.map((x) => x.userId)).toEqual(['u1', 'u2']);
    expect(t2.map((x) => x.userId)).toEqual(['u3', 'u4']);
  });

  it('verse un team inattendu dans la rangée la moins remplie', () => {
    const odd = [p('a', 'A', 'A', 3 as 1), p('b', 'B', 'B', 3 as 1)];
    const [t1, t2] = teamRows(odd);
    expect(t1).toHaveLength(1);
    expect(t2).toHaveLength(1);
  });
});

describe('teamLabel', () => {
  it('joint les prénoms d\'une équipe', () => {
    const [t1] = teamRows(roster);
    expect(teamLabel(t1, roster)).toBe('Lucas & Jean');
  });

  it('désambiguïse par l\'initiale du nom en cas de prénom en double', () => {
    const dup = [
      p('u1', 'Jean', 'Dupont', 1), p('u2', 'Marie', 'Leroy', 1),
      p('u3', 'Jean', 'Martin', 2), p('u4', 'Paul', 'Roux', 2),
    ];
    const [t1, t2] = teamRows(dup);
    expect(teamLabel(t1, dup)).toBe('Jean D. & Marie');
    expect(teamLabel(t2, dup)).toBe('Jean M. & Paul');
  });

  it('ignore le pseudo et affiche toujours le prénom', () => {
    const withPseudo = [p('u1', 'Jean', 'Dupont', 1, 'padlo'), p('u2', 'Marie', 'Leroy', 1)];
    expect(teamLabel(withPseudo, withPseudo)).toBe('Jean & Marie');
  });

  it('un joueur avec pseudo compte dans la collision des prénoms', () => {
    // Cf. resultsToRecord : les deux « Jean » s'affichent sous leur prénom, donc les
    // deux doivent être désambiguïsés — le pseudo ne les soustrait plus au comptage.
    const mixed = [p('u1', 'Jean', 'Dupont', 1, 'padlo'), p('u2', 'Jean', 'Martin', 2)];
    expect(teamLabel([mixed[0]], mixed)).toBe('Jean D.');
    expect(teamLabel([mixed[1]], mixed)).toBe('Jean M.');
  });
});

describe('teamNameParts', () => {
  it('renvoie un fragment {userId, label} par joueur, dans le même ordre que teamLabel', () => {
    const [t1] = teamRows(roster);
    expect(teamNameParts(t1, roster)).toEqual([
      { userId: 'u1', label: 'Lucas' },
      { userId: 'u2', label: 'Jean' },
    ]);
  });

  it('applique la même désambiguïsation par initiale que teamLabel', () => {
    const dup = [
      p('u1', 'Jean', 'Dupont', 1), p('u2', 'Marie', 'Leroy', 1),
      p('u3', 'Jean', 'Martin', 2), p('u4', 'Paul', 'Roux', 2),
    ];
    const [t1] = teamRows(dup);
    expect(teamNameParts(t1, dup)).toEqual([
      { userId: 'u1', label: 'Jean D.' },
      { userId: 'u2', label: 'Marie' },
    ]);
  });
});

describe('scoreSummary', () => {
  it('formate les sets en "a-b, a-b"', () => {
    expect(scoreSummary([[6, 4], [6, 2]])).toBe('6-4, 6-2');
  });

  it('gère un set unique', () => {
    expect(scoreSummary([[6, 4]])).toBe('6-4');
  });
});
