import { isDemoSlug, DEMO_SLUG_PREFIX } from '../markers';

describe('isDemoSlug', () => {
  it('reconnaît le club vitrine', () => {
    expect(isDemoSlug('demo')).toBe(true);
  });

  it('reconnaît une démonstration de prospect', () => {
    expect(isDemoSlug('demo-padel-du-lac')).toBe(true);
  });

  it('refuse un club ordinaire', () => {
    expect(isDemoSlug('padel-arena-paris')).toBe(false);
  });

  it('refuse un club dont le nom COMMENCE par « demo » sans être une démonstration', () => {
    // ⚠️ « demolition-padel » n'est pas une démonstration : sans le tiret, on afficherait un
    // bandeau de démonstration et un mot de passe public sur le site d'un vrai club.
    expect(isDemoSlug('demolition-padel')).toBe(false);
  });

  it('refuse une valeur vide', () => {
    expect(isDemoSlug('')).toBe(false);
  });

  it('reste aligné sur le préfixe utilisé par le verrou par hôte', () => {
    expect(isDemoSlug(`${DEMO_SLUG_PREFIX}x`)).toBe(true);
  });
});
