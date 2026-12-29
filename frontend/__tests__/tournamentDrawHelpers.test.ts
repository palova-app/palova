import { isLive, liveMinutes, formatElapsed, matchesPerPair, matchesPerPairLabel, previewBracket } from '@/lib/tournament/tournamentDraw';

describe('isLive', () => {
  it('vrai si lancé et pas encore de vainqueur', () => {
    expect(isLive({ startedAt: '2026-07-29T10:00:00.000Z', winner: null })).toBe(true);
  });

  it('faux si pas encore lancé (même sans vainqueur)', () => {
    expect(isLive({ startedAt: null, winner: null })).toBe(false);
  });

  it('faux si lancé mais déjà un vainqueur (match terminé)', () => {
    expect(isLive({ startedAt: '2026-07-29T10:00:00.000Z', winner: 1 })).toBe(false);
    expect(isLive({ startedAt: '2026-07-29T10:00:00.000Z', winner: 2 })).toBe(false);
  });
});

describe('liveMinutes', () => {
  it('calcule les minutes écoulées depuis un `now` fixé', () => {
    const startedAt = '2026-07-29T10:00:00.000Z';
    const now = new Date('2026-07-29T10:23:00.000Z');
    expect(liveMinutes(startedAt, now)).toBe(23);
  });

  it('renvoie 0 si startedAt est null', () => {
    expect(liveMinutes(null, new Date('2026-07-29T10:23:00.000Z'))).toBe(0);
  });

  it('ne descend jamais sous 0 (horloge client en avance sur startedAt)', () => {
    const startedAt = '2026-07-29T10:23:00.000Z';
    const now = new Date('2026-07-29T10:00:00.000Z');
    expect(liveMinutes(startedAt, now)).toBe(0);
  });

  it('tronque les secondes incomplètes (pas d\'arrondi)', () => {
    const startedAt = '2026-07-29T10:00:00.000Z';
    const now = new Date('2026-07-29T10:00:59.000Z');
    expect(liveMinutes(startedAt, now)).toBe(0);
  });
});

describe('formatElapsed', () => {
  it('sous 60 minutes → « N min »', () => {
    expect(formatElapsed(0)).toBe('0 min');
    expect(formatElapsed(23)).toBe('23 min');
    expect(formatElapsed(59)).toBe('59 min');
  });

  it('à 60 minutes pile → « 1 h 00 »', () => {
    expect(formatElapsed(60)).toBe('1 h 00');
  });

  it('au-dessus de 60 minutes → « H h MM » avec zéro-padding', () => {
    expect(formatElapsed(65)).toBe('1 h 05');
    expect(formatElapsed(125)).toBe('2 h 05');
  });

  it('minutes à deux chiffres au-dessus de 60 → pas de padding superflu', () => {
    expect(formatElapsed(150)).toBe('2 h 30');
  });
});

describe('matchesPerPair', () => {
  // Les chiffres viennent de tournois joués jusqu'au bout avec le vrai moteur (4, 7, 8 et 12
  // paires) : c'est ce que les binômes ont réellement disputé, pas une déduction sur le papier.
  it.each([
    [4, 2, 2],
    [8, 3, 3],
    [16, 4, 4],
    [32, 5, 5],
  ])('tableau complet de %i : tout le monde joue %i matchs', (size, min, max) => {
    expect(matchesPerPair(size, 0)).toEqual({ min, max });
  });

  it('une paire exemptée du premier tour en joue un de moins', () => {
    expect(matchesPerPair(8, 1)).toEqual({ min: 2, max: 3 });
    expect(matchesPerPair(16, 4)).toEqual({ min: 3, max: 4 });
  });

  it('dit la fourchette, ou le nombre exact quand personne n’est exempté', () => {
    expect(matchesPerPairLabel(16, 0)).toBe('4 matchs');
    expect(matchesPerPairLabel(16, 4)).toBe('3 à 4 matchs');
  });

  it('s’accorde avec l’aperçu du tableau pour tout effectif jouable', () => {
    // ⚠️ Le Monrad routé n'élimine personne : quel que soit l'effectif, personne ne peut
    // repartir avec moins de « tous les tours moins un », et jamais moins de 2 matchs.
    for (let n = 4; n <= 50; n += 1) {
      const b = previewBracket(n)!;
      const { min, max } = matchesPerPair(b.size, b.byes);
      expect(max).toBe(Math.round(Math.log2(b.size)));
      expect(min).toBeGreaterThanOrEqual(max - 1);
      expect(min).toBeGreaterThanOrEqual(2);
    }
  });
});
