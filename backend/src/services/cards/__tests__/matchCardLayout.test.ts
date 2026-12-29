import { buildCardLayout, CardPlayer } from '../matchCardLayout';

const p = (over: Partial<CardPlayer> = {}): CardPlayer => ({
  userId: 'u', firstName: 'Adam', lastName: 'Bernard', avatarUrl: null, level: null, team: 1, slot: 0,
  ...over,
});

describe('buildCardLayout', () => {
  it('double complet (4 joueurs, half=2, showGD=true)', () => {
    const layout = buildCardLayout(4, [
      p({ userId: 'a', firstName: 'Adam', lastName: 'Bernard', team: 1, slot: 0 }),
      p({ userId: 'b', firstName: 'Ines', lastName: 'Caron', team: 1, slot: 1 }),
      p({ userId: 'c', firstName: 'Marc', lastName: 'Dupuis', team: 2, slot: 0 }),
      p({ userId: 'd', firstName: 'Lea', lastName: 'Faure', team: 2, slot: 1 }),
    ]);
    expect(layout.half).toBe(2);
    expect(layout.showGD).toBe(true);
    expect(layout.slots).toHaveLength(4);
    expect(layout.slots.map((s) => [s.team, s.slot, s.badgeLabel, s.shortName]))
      .toEqual([
        [1, 0, 'G', 'Adam B.'],
        [1, 1, 'D', 'Ines C.'],
        [2, 0, 'G', 'Marc D.'],
        [2, 1, 'D', 'Lea F.'],
      ]);
  });

  it("rangée dessinée : l'équipe 2 est inversée (diagonale), le badge G/D ne bouge pas", () => {
    const layout = buildCardLayout(4, []);
    expect(layout.slots.map((s) => [s.team, s.slot, s.badgeLabel, s.row]))
      .toEqual([
        [1, 0, 'G', 0],
        [1, 1, 'D', 1],
        [2, 0, 'G', 1],
        [2, 1, 'D', 0],
      ]);
  });

  it('place vide : player/shortName/initials null, badge quand même présent', () => {
    const layout = buildCardLayout(4, [
      p({ userId: 'a', firstName: 'Adam', lastName: 'Bernard', team: 1, slot: 0 }),
    ]);
    const empty = layout.slots.find((s) => s.team === 1 && s.slot === 1)!;
    expect(empty.player).toBeNull();
    expect(empty.shortName).toBeNull();
    expect(empty.initials).toBeNull();
    expect(empty.badgeLabel).toBe('D');
  });

  it('simple (maxPlayers=2, half=1) : pas de badge G/D', () => {
    const layout = buildCardLayout(2, [
      p({ userId: 'a', firstName: 'Adam', lastName: 'Bernard', team: 1, slot: 0 }),
      p({ userId: 'c', firstName: 'Marc', lastName: 'Dupuis', team: 2, slot: 0 }),
    ]);
    expect(layout.half).toBe(1);
    expect(layout.showGD).toBe(false);
    expect(layout.slots).toHaveLength(2);
    expect(layout.slots.every((s) => s.badgeLabel === null)).toBe(true);
  });

  it('collision de prénoms → initiales allongées', () => {
    const layout = buildCardLayout(4, [
      p({ userId: 'a', firstName: 'Marie', lastName: 'Delacroix', team: 1, slot: 0 }),
      p({ userId: 'b', firstName: 'Marie', lastName: 'Dubois', team: 1, slot: 1 }),
    ]);
    expect(layout.slots[0].shortName).toBe('Marie De.');
    expect(layout.slots[1].shortName).toBe('Marie Du.');
  });

  it('initiales composées à partir du prénom/nom', () => {
    const layout = buildCardLayout(4, [
      p({ userId: 'a', firstName: 'Émil', lastName: 'Norvilede', team: 1, slot: 0 }),
    ]);
    expect(layout.slots[0].initials).toBe('ÉN');
  });
});
