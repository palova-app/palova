import { clubHasPadel, clubHasOpenMatchSport, clubOpenMatchSports, PADEL_KEY } from '../../../lib/booking/sport';

describe('clubHasPadel', () => {
  it('vrai si un sport du club a la clé padel', () => {
    expect(clubHasPadel({ clubSports: [{ sport: { key: 'padel' } }] })).toBe(true);
  });

  it('vrai sur un club multi-sport contenant le padel', () => {
    expect(clubHasPadel({ clubSports: [{ sport: { key: 'tennis' } }, { sport: { key: 'padel' } }] })).toBe(true);
  });

  it('faux si aucun sport padel', () => {
    expect(clubHasPadel({ clubSports: [{ sport: { key: 'tennis' } }, { sport: { key: 'squash' } }] })).toBe(false);
  });

  it('faux si clubSports absent ou vide', () => {
    expect(clubHasPadel({})).toBe(false);
    expect(clubHasPadel({ clubSports: [] })).toBe(false);
  });

  it('expose la constante PADEL_KEY', () => {
    expect(PADEL_KEY).toBe('padel');
  });
});

describe('clubOpenMatchSports / clubHasOpenMatchSport', () => {
  const padel = { sport: { key: 'padel', name: 'Padel' } };
  const tennis = { sport: { key: 'tennis', name: 'Tennis' } };
  const squash = { sport: { key: 'squash', name: 'Squash' } };

  it('padel seul → 1 sport à parties ouvertes', () => {
    expect(clubOpenMatchSports({ clubSports: [padel] })).toEqual([{ key: 'padel', name: 'Padel' }]);
    expect(clubHasOpenMatchSport({ clubSports: [padel] })).toBe(true);
  });

  it('tennis seul → vrai, alors que clubHasPadel est faux', () => {
    expect(clubHasOpenMatchSport({ clubSports: [tennis] })).toBe(true);
    expect(clubHasPadel({ clubSports: [tennis] })).toBe(false);
  });

  it('padel + tennis → les deux, dans l\'ordre du club', () => {
    expect(clubOpenMatchSports({ clubSports: [tennis, padel] }))
      .toEqual([{ key: 'tennis', name: 'Tennis' }, { key: 'padel', name: 'Padel' }]);
  });

  // ⚠️ Le cas qui distingue ce helper de `clubIsMultiSport` : 2 sports au club, UN SEUL à
  // parties ouvertes → ni facette Sport, ni pastille sport sur les cartes.
  it('padel + squash → un seul sport à parties ouvertes', () => {
    expect(clubOpenMatchSports({ clubSports: [padel, squash] })).toHaveLength(1);
    expect(clubHasOpenMatchSport({ clubSports: [padel, squash] })).toBe(true);
  });

  it('squash seul → aucun', () => {
    expect(clubOpenMatchSports({ clubSports: [squash] })).toEqual([]);
    expect(clubHasOpenMatchSport({ clubSports: [squash] })).toBe(false);
  });

  it('clubSports absent, vide, club null → aucun, sans exception', () => {
    expect(clubHasOpenMatchSport({})).toBe(false);
    expect(clubHasOpenMatchSport({ clubSports: [] })).toBe(false);
    expect(clubHasOpenMatchSport(null)).toBe(false);
    expect(clubOpenMatchSports(undefined)).toEqual([]);
  });
});
