import { updateRating, RatingState } from '../glicko2';

const fresh: RatingState = { rating: 1500, rd: 200, volatility: 0.06 };

describe('updateRating (Glicko-2)', () => {
  it('gagner contre un égal fait monter la note', () => {
    const r = updateRating(fresh, [{ rating: 1500, rd: 200, score: 1 }]);
    expect(r.rating).toBeGreaterThan(1500);
  });

  it('perdre contre un égal fait baisser la note', () => {
    const r = updateRating(fresh, [{ rating: 1500, rd: 200, score: 0 }]);
    expect(r.rating).toBeLessThan(1500);
  });

  it('un match réduit l incertitude (RD)', () => {
    const r = updateRating(fresh, [{ rating: 1500, rd: 200, score: 1 }]);
    expect(r.rd).toBeLessThan(fresh.rd);
  });

  it('battre plus fort rapporte plus que battre plus faible', () => {
    const vsStrong = updateRating(fresh, [{ rating: 1800, rd: 200, score: 1 }]);
    const vsWeak = updateRating(fresh, [{ rating: 1200, rd: 200, score: 1 }]);
    expect(vsStrong.rating - 1500).toBeGreaterThan(vsWeak.rating - 1500);
  });

  it('aucun match : la note ne bouge pas mais le RD remonte (décote d inactivité)', () => {
    const r = updateRating({ rating: 1500, rd: 80, volatility: 0.06 }, []);
    expect(r.rating).toBe(1500);
    expect(r.rd).toBeGreaterThan(80);
  });

  it('le RD reste plafonné à 350', () => {
    const r = updateRating({ rating: 1500, rd: 349, volatility: 0.2 }, []);
    expect(r.rd).toBeLessThanOrEqual(350);
  });
});

/**
 * Dernier rempart derrière `validateMatchSets` : une note non finie est INVISIBLE une fois en
 * base (Postgres accepte NaN sur un `double precision`, le classe au-dessus de tout, et
 * `teamAggregate` la propage aux adversaires du match suivant). Mieux vaut une finalisation
 * qui échoue bruyamment qu'un niveau silencieusement cassé.
 */
describe('updateRating — refus d une note non finie', () => {
  it('refuse un score d issue NaN plutôt que de rendre une note NaN', () => {
    expect(() => updateRating(fresh, [{ rating: 1500, rd: 200, score: NaN }]))
      .toThrow('RATING_NOT_FINITE');
  });

  it('refuse de propager un joueur DÉJÀ cassé en base', () => {
    expect(() => updateRating({ rating: NaN, rd: 200, volatility: 0.06 }, [{ rating: 1500, rd: 200, score: 1 }]))
      .toThrow('RATING_NOT_FINITE');
  });

  it('refuse un adversaire cassé (l agrégat d équipe suffit à contaminer)', () => {
    expect(() => updateRating(fresh, [{ rating: NaN, rd: 200, score: 1 }]))
      .toThrow('RATING_NOT_FINITE');
  });

  it('refuse une décote d inactivité sur une note déjà cassée', () => {
    expect(() => updateRating({ rating: NaN, rd: 80, volatility: 0.06 }, []))
      .toThrow('RATING_NOT_FINITE');
  });

  it('laisse passer un calcul normal (la garde ne se déclenche pas à tort)', () => {
    expect(() => updateRating(fresh, [{ rating: 1500, rd: 200, score: 1 }])).not.toThrow();
  });
});
