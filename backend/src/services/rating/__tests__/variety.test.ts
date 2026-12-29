import { distinctOpponents, MIN_DISTINCT_OPPONENTS } from '../variety';

const match = (t1: [string, string], t2: [string, string]) => ({
  players: [
    { userId: t1[0], team: 1 }, { userId: t1[1], team: 1 },
    { userId: t2[0], team: 2 }, { userId: t2[1], team: 2 },
  ],
});

describe('distinctOpponents', () => {
  it('compte les adversaires, pas les partenaires', () => {
    const m = distinctOpponents([match(['a', 'b'], ['c', 'd'])]);
    expect(m.get('a')).toBe(2); // c et d — jamais b
  });

  it('cumule sur plusieurs matchs sans compter deux fois le même', () => {
    const m = distinctOpponents([
      match(['a', 'b'], ['c', 'd']),
      match(['a', 'b'], ['c', 'e']),
    ]);
    expect(m.get('a')).toBe(3); // c, d, e
  });

  /**
   * LE cas qui motive tout ce module. 4 complices qui rejouent entre eux, même en faisant
   * tourner les équipes, ne peuvent affronter que les 3 autres — jamais 4. C'est ce qui sépare
   * une collusion d'un groupe d'amis qui joue AUSSI avec le reste du club.
   */
  it('un quatuor fermé plafonne à 3, quelles que soient les rotations', () => {
    const m = distinctOpponents([
      match(['a', 'b'], ['c', 'd']),
      match(['a', 'c'], ['b', 'd']),
      match(['a', 'd'], ['b', 'c']),
      match(['a', 'b'], ['c', 'd']),
    ]);
    expect(m.get('a')).toBe(3);
    expect(MIN_DISTINCT_OPPONENTS).toBeGreaterThan(3); // le seuil doit trancher ce cas
  });

  it('un joueur qui sort de son groupe franchit le seuil', () => {
    const m = distinctOpponents([
      match(['a', 'b'], ['c', 'd']),
      match(['a', 'x'], ['y', 'z']),
    ]);
    expect(m.get('a')).toBe(4); // c, d, y, z
    expect(m.get('a')!).toBeGreaterThanOrEqual(MIN_DISTINCT_OPPONENTS);
  });

  it('ignore une équipe incomplète sans planter', () => {
    expect(() => distinctOpponents([{ players: [{ userId: 'a', team: 1 }] }])).not.toThrow();
    expect(distinctOpponents([{ players: [{ userId: 'a', team: 1 }] }]).get('a') ?? 0).toBe(0);
  });

  it('rend une map vide pour aucun match', () => {
    expect(distinctOpponents([]).size).toBe(0);
  });
});
