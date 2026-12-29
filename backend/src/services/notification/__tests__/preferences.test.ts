import { channelEnabled, resolveChannels, PrefRow } from '../preferences';

describe('preferences', () => {
  it('défaut ON quand aucune ligne (opt-out) pour Cloche/Push, quelle que soit la catégorie', () => {
    expect(channelEnabled([], 'MY_GAMES', 'INAPP')).toBe(true);
    expect(channelEnabled([], 'MY_GAMES', 'PUSH')).toBe(true);
    expect(channelEnabled([], 'OPEN_MATCH_CHAT', 'INAPP')).toBe(true);
    expect(channelEnabled([], 'OPEN_MATCH_CHAT', 'PUSH')).toBe(true);
  });

  it('Email défaut ON seulement pour Mes parties / Mes inscriptions / Paiements', () => {
    expect(channelEnabled([], 'MY_GAMES', 'EMAIL')).toBe(true);
    expect(channelEnabled([], 'MY_REGISTRATIONS', 'EMAIL')).toBe(true);
    expect(channelEnabled([], 'PAYMENTS', 'EMAIL')).toBe(true);
  });

  it('Email défaut OFF pour toutes les autres catégories', () => {
    expect(channelEnabled([], 'OPEN_MATCH_CHAT', 'EMAIL')).toBe(false);
    expect(channelEnabled([], 'GROUP_CHAT', 'EMAIL')).toBe(false);
    expect(channelEnabled([], 'DIRECT_MESSAGES', 'EMAIL')).toBe(false);
    expect(channelEnabled([], 'MY_MATCHES', 'EMAIL')).toBe(false);
    expect(channelEnabled([], 'CLUB_MESSAGES', 'EMAIL')).toBe(false);
    expect(channelEnabled([], 'ORGANIZER', 'EMAIL')).toBe(false);
    expect(channelEnabled([], 'REMINDERS', 'EMAIL')).toBe(false);
    expect(channelEnabled([], 'SOCIAL', 'EMAIL')).toBe(false);
    expect(channelEnabled([], 'MODERATION', 'EMAIL')).toBe(false);
    expect(channelEnabled([], 'CLUB_OFFERS', 'EMAIL')).toBe(false);
  });

  it('une ligne enabled=true réactive l email pour une catégorie normalement OFF par défaut', () => {
    const prefs: PrefRow[] = [{ category: 'CLUB_OFFERS', channel: 'EMAIL', enabled: true }];
    expect(channelEnabled(prefs, 'CLUB_OFFERS', 'EMAIL')).toBe(true);
  });

  it('une ligne enabled=false désactive le canal', () => {
    const prefs: PrefRow[] = [{ category: 'MY_GAMES', channel: 'EMAIL', enabled: false }];
    expect(channelEnabled(prefs, 'MY_GAMES', 'EMAIL')).toBe(false);
    expect(channelEnabled(prefs, 'MY_GAMES', 'INAPP')).toBe(true);
  });

  it('CLUB_MESSAGES + INAPP est toujours ON, même si une ligne dit false', () => {
    const prefs: PrefRow[] = [{ category: 'CLUB_MESSAGES', channel: 'INAPP', enabled: false }];
    expect(channelEnabled(prefs, 'CLUB_MESSAGES', 'INAPP')).toBe(true);
  });

  it('resolveChannels : email défaut ON (Mes parties) et OFF (Messages de partie)', () => {
    expect(resolveChannels([], 'MY_GAMES', false)).toEqual({ inapp: true, email: true, push: false });
    expect(resolveChannels([], 'MY_GAMES', true)).toEqual({ inapp: true, email: true, push: true });
    expect(resolveChannels([], 'OPEN_MATCH_CHAT', true)).toEqual({ inapp: true, email: false, push: true });
  });
});
