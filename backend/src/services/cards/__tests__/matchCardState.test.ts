import { matchCardStateHash, MatchCardState } from '../matchCardState';

const base = (): MatchCardState => ({
  players: [
    { userId: 'u1', team: 1, slot: 0, level: { level: 6.1 } },
    { userId: 'u2', team: 2, slot: 0, level: null },
  ],
  spotsLeft: 2,
  targetLevelMin: 6,
  targetLevelMax: 7,
  startTime: '2026-07-04T16:00:00.000Z',
  endTime: '2026-07-04T17:30:00.000Z',
  resourceName: 'Court 2',
  pricePerPlayer: '6.25',
  accentColor: '#0f6bff',
  logoUrl: null,
  competitive: true,
  gender: null,
  levelSystemEnabled: true,
});

describe('matchCardStateHash', () => {
  it('est stable : même état → même hash, forme 12 hex', () => {
    expect(matchCardStateHash(base())).toBe(matchCardStateHash(base()));
    expect(matchCardStateHash(base())).toMatch(/^[0-9a-f]{12}$/);
  });

  it('change quand un joueur rejoint', () => {
    const joined = base();
    joined.players.push({ userId: 'u3', team: 1, slot: 1, level: null });
    joined.spotsLeft = 1;
    expect(matchCardStateHash(joined)).not.toBe(matchCardStateHash(base()));
  });

  it("change quand un joueur change d'équipe ou de place", () => {
    const moved = base();
    moved.players[0] = { ...moved.players[0], team: 2, slot: 1 };
    expect(matchCardStateHash(moved)).not.toBe(matchCardStateHash(base()));
  });

  // La pastille de prix est apparue sur la carte le 2026-08-18 : sans le prix dans le hash, une
  // promo laisserait l'affiche annoncer l'ancien tarif jusqu'à ce qu'autre chose bouge.
  it('change quand le prix par joueur change', () => {
    expect(matchCardStateHash({ ...base(), pricePerPlayer: '7.50' })).not.toBe(matchCardStateHash(base()));
    expect(matchCardStateHash({ ...base(), pricePerPlayer: null })).not.toBe(matchCardStateHash(base()));
  });

  it('change quand la fourchette de niveau change', () => {
    expect(matchCardStateHash({ ...base(), targetLevelMin: null, targetLevelMax: null }))
      .not.toBe(matchCardStateHash(base()));
  });

  it('change avec la couleur ou le logo du club (re-branding)', () => {
    expect(matchCardStateHash({ ...base(), accentColor: '#ff7a4d' })).not.toBe(matchCardStateHash(base()));
    expect(matchCardStateHash({ ...base(), logoUrl: '/uploads/logos/x.png' })).not.toBe(matchCardStateHash(base()));
  });

  it('change quand le type (Classée/Amicale) ou le genre change', () => {
    expect(matchCardStateHash({ ...base(), competitive: false })).not.toBe(matchCardStateHash(base()));
    expect(matchCardStateHash({ ...base(), gender: 'WOMEN' })).not.toBe(matchCardStateHash(base()));
  });

  // La carte est un PNG servi SANS auth : aucun gate client ne peut la corriger. Couper le
  // système de niveau change donc son rendu (plus de chip niveau ni Classée/Amicale), et le
  // hash doit bouger — sinon le cache disque ET l'aperçu WhatsApp servent l'ancienne image.
  // C'est le seul champ qui garantit l'invalidation d'une partie SANS fourchette ni niveaux
  // de joueurs : là, aucune autre entrée du hash ne change.
  it('change quand le club coupe le système de niveau', () => {
    expect(matchCardStateHash({ ...base(), levelSystemEnabled: false }))
      .not.toBe(matchCardStateHash(base()));
  });

  it('change aussi sur une partie sans fourchette ni niveau de joueur', () => {
    const nu: MatchCardState = {
      ...base(), targetLevelMin: null, targetLevelMax: null,
      players: [{ userId: 'u1', team: 1, slot: 0, level: null }],
    };
    expect(matchCardStateHash({ ...nu, levelSystemEnabled: false })).not.toBe(matchCardStateHash(nu));
  });

  it('ne dépend PLUS de la photo de profil : deux états ne différant que par avatarUrl ont le même hash', () => {
    // La carte n'affiche plus de photo (elle doit être publiable sur un canal public).
    // L'y laisser ferait re-crawler WhatsApp à chaque changement d'avatar, pour une image
    // strictement identique. Le champ a donc quitté MatchCardState — d'où le cast.
    const withAvatar = {
      ...base(),
      players: [{ ...base().players[0], avatarUrl: '/uploads/avatars/u1.jpg' }],
    } as unknown as MatchCardState;
    const without: MatchCardState = { ...base(), players: [{ ...base().players[0] }] };
    expect(matchCardStateHash(withAvatar)).toBe(matchCardStateHash(without));
  });
});
