import { canViewStats } from '../statsVisibility';

const base = {
  viewerId: 'u1', targetId: 'u2',
  visibility: 'NOBODY' as const,
  blockedEitherWay: false, areConfirmedFriends: false, sharesActiveClub: false,
};

describe('canViewStats', () => {
  it('un joueur voit toujours ses propres stats, quel que soit le cran', () => {
    expect(canViewStats({ ...base, viewerId: 'u1', targetId: 'u1', visibility: 'NOBODY' })).toBe(true);
  });

  it('le blocage prime sur tout, y compris PALOVA', () => {
    expect(canViewStats({ ...base, visibility: 'PALOVA', blockedEitherWay: true })).toBe(false);
  });

  it('NOBODY refuse tout le monde sauf soi-même', () => {
    expect(canViewStats({ ...base, visibility: 'NOBODY' })).toBe(false);
  });

  it('FRIENDS exige une amitié ACCEPTED, pas juste PENDING', () => {
    expect(canViewStats({ ...base, visibility: 'FRIENDS', areConfirmedFriends: false })).toBe(false);
    expect(canViewStats({ ...base, visibility: 'FRIENDS', areConfirmedFriends: true })).toBe(true);
  });

  it('CLUB_MEMBERS exige un club ACTIF en commun', () => {
    expect(canViewStats({ ...base, visibility: 'CLUB_MEMBERS', sharesActiveClub: false })).toBe(false);
    expect(canViewStats({ ...base, visibility: 'CLUB_MEMBERS', sharesActiveClub: true })).toBe(true);
  });

  it('PALOVA autorise tout visiteur non bloqué (le viewer est toujours authentifié en amont)', () => {
    expect(canViewStats({ ...base, visibility: 'PALOVA' })).toBe(true);
  });
});
