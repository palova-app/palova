import { computeMatchBalance, balanceMainSentence, balanceSideMention, BALANCE_HIGHEST_MENTION, BalancePlayer } from '@/lib/match/matchBalance';

const CAPACITY = 4;

const p = (over: Partial<BalancePlayer>): BalancePlayer => ({ team: 1, slot: 0, level: 4, isProvisional: false, ...over });

describe('computeMatchBalance', () => {
  it('null si le niveau du lecteur est inconnu', () => {
    expect(computeMatchBalance([], CAPACITY, null, null)).toBeNull();
  });

  it('null si plus d’une place est libre (2 des 4 places occupées)', () => {
    const players = [p({ team: 1, slot: 0 }), p({ team: 2, slot: 0 })];
    expect(computeMatchBalance(players, CAPACITY, 4, null)).toBeNull();
  });

  it('null si 2 places libres sur la MÊME équipe', () => {
    const players = [p({ team: 2, slot: 0 }), p({ team: 2, slot: 1 })];
    expect(computeMatchBalance(players, CAPACITY, 4, null)).toBeNull();
  });

  it('null si toutes les places sont prises (rien à rejoindre)', () => {
    const players = [p({ team: 1, slot: 0 }), p({ team: 1, slot: 1 }), p({ team: 2, slot: 0 }), p({ team: 2, slot: 1 })];
    expect(computeMatchBalance(players, CAPACITY, 4, null)).toBeNull();
  });

  it('null si un joueur du terrain est encore provisoire', () => {
    const players = [p({ team: 1, slot: 1 }), p({ team: 2, slot: 0, isProvisional: true }), p({ team: 2, slot: 1 })];
    expect(computeMatchBalance(players, CAPACITY, 4, null)).toBeNull();
  });

  it('CLOSE : écart ≤ 0,4', () => {
    const players = [p({ team: 1, slot: 1, level: 4.2 }), p({ team: 2, slot: 0, level: 4.0 }), p({ team: 2, slot: 1, level: 4.0 })];
    const out = computeMatchBalance(players, CAPACITY, 4.0, null); // place libre : équipe 1, place 0
    expect(out?.verdict).toBe('CLOSE');
  });

  it('AHEAD : ma paire mène de plus de 0,4', () => {
    const players = [p({ team: 1, slot: 1, level: 6 }), p({ team: 2, slot: 0, level: 3 }), p({ team: 2, slot: 1, level: 3 })];
    const out = computeMatchBalance(players, CAPACITY, 6, null);
    expect(out?.verdict).toBe('AHEAD');
  });

  it('BEHIND : ma paire est en retard de plus de 0,4', () => {
    const players = [p({ team: 1, slot: 1, level: 3 }), p({ team: 2, slot: 0, level: 6 }), p({ team: 2, slot: 1, level: 6 })];
    const out = computeMatchBalance(players, CAPACITY, 3, null);
    expect(out?.verdict).toBe('BEHIND');
  });

  it('sideMatch : vrai si le côté déclaré correspond à la place libre visée', () => {
    // place libre = équipe 1, place 0 = gauche
    const players = [p({ team: 1, slot: 1, level: 4 }), p({ team: 2, slot: 0, level: 4 }), p({ team: 2, slot: 1, level: 4 })];
    expect(computeMatchBalance(players, CAPACITY, 4, 'LEFT')?.sideMatch).toBe(true);
    expect(computeMatchBalance(players, CAPACITY, 4, 'RIGHT')?.sideMatch).toBe(false);
    expect(computeMatchBalance(players, CAPACITY, 4, 'BOTH')?.sideMatch).toBe(false);
  });

  it('highestOnCourt : vrai seulement si le lecteur dépasse le 2e du terrain d’au moins 0,4', () => {
    const players = [p({ team: 1, slot: 1, level: 3 }), p({ team: 2, slot: 0, level: 3.5 }), p({ team: 2, slot: 1, level: 2 })];
    expect(computeMatchBalance(players, CAPACITY, 8, null)?.highestOnCourt).toBe(true);
    expect(computeMatchBalance(players, CAPACITY, 3.7, null)?.highestOnCourt).toBe(false); // écart < 0,4 avec 3.5
  });
});

describe('balanceMainSentence', () => {
  it.each([
    ['CLOSE', 'Avec toi, ça reste serré.'],
    ['AHEAD', 'Avec toi, ton équipe part devant.'],
    ['BEHIND', 'Avec toi, ça va piquer.'],
  ] as const)('%s → %s', (kind, expected) => {
    expect(balanceMainSentence(kind)).toBe(expected);
  });
});

describe('balanceSideMention', () => {
  it('place 0 = gauche', () => {
    expect(balanceSideMention(0)).toBe('…et la place libre est à gauche, ton côté.');
  });
  it('place 1 = droite', () => {
    expect(balanceSideMention(1)).toBe('…et la place libre est à droite, ton côté.');
  });
});

describe('BALANCE_HIGHEST_MENTION', () => {
  it('est le texte exact attendu', () => {
    expect(BALANCE_HIGHEST_MENTION).toBe('Tu seras le plus haut niveau du terrain.');
  });
});
