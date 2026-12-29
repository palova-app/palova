import { parseLockSlugs, lockApplies, openedBySlug, platformClosed } from '../../../lib/access/siteLock';

describe('parseLockSlugs', () => {
  it('accepte une liste séparée par des virgules, espaces et casse indifférents', () => {
    expect(parseLockSlugs(' Demo , rive-gauche-padel ')).toEqual(['demo', 'rive-gauche-padel']);
  });

  it('rend une liste vide pour une variable absente ou vide', () => {
    expect(parseLockSlugs(undefined)).toEqual([]);
    expect(parseLockSlugs('')).toEqual([]);
    expect(parseLockSlugs('  , ,')).toEqual([]);
  });
});

describe('lockApplies', () => {
  const demo = ['demo', 'confluence-padel'];

  it('verrouille TOUT le site quand la liste est vide (comportement historique)', () => {
    expect(lockApplies(null, [])).toBe(true);
    expect(lockApplies('club-pilote', [])).toBe(true);
  });

  it('ne verrouille que les clubs listés quand la liste est posée', () => {
    expect(lockApplies('demo', demo)).toBe(true);
    expect(lockApplies('confluence-padel', demo)).toBe(true);
    expect(lockApplies('club-pilote', demo)).toBe(false);
  });

  it("laisse l'hôte plateforme public dès que la liste est posée", () => {
    expect(lockApplies(null, demo)).toBe(false);
  });

  it('compare le slug sans tenir compte de la casse (sous-domaine en majuscules)', () => {
    expect(lockApplies('DEMO', demo)).toBe(true);
  });

  it('verrouille tous les slugs d’un préfixe quand l’entrée finit par *', () => {
    const avecPrefixe = ['demo', 'demo-*'];
    expect(lockApplies('demo-padel-du-lac', avecPrefixe)).toBe(true);
    expect(lockApplies('demo-abc', avecPrefixe)).toBe(true);
    expect(lockApplies('demo', avecPrefixe)).toBe(true);
  });

  it('ne verrouille pas un slug qui commence par le préfixe SANS le tiret', () => {
    // « democratie-padel » n'est pas une démo : le tiret fait partie du préfixe.
    expect(lockApplies('democratie-padel', ['demo-*'])).toBe(false);
  });

  it('exige au moins un caractère après le préfixe', () => {
    expect(lockApplies('demo-', ['demo-*'])).toBe(false);
  });

  it('compare le préfixe sans tenir compte de la casse', () => {
    expect(lockApplies('DEMO-Padel', ['demo-*'])).toBe(true);
  });
});

describe('openedBySlug', () => {
  it('ouvre le club listé, sans tenir compte de la casse', () => {
    expect(openedBySlug('demo', ['demo'], '/')).toBe(true);
    expect(openedBySlug('DEMO', ['demo'], '/')).toBe(true);
  });

  it('n’ouvre jamais la démo d’un club démarché, même avec un préfixe', () => {
    expect(openedBySlug('demo-padel-du-lac', ['demo'], '/')).toBe(false);
    expect(openedBySlug('demo-padel-du-lac', ['demo-*'], '/')).toBe(false);
  });

  it('n’ouvre ni la plateforme, ni rien quand la liste est vide', () => {
    expect(openedBySlug(null, ['demo'], '/')).toBe(false);
    expect(openedBySlug('demo', [], '/')).toBe(false);
  });

  it('garde fermées les CGU de Palova et l’inscription, même sur la démo ouverte', () => {
    for (const path of ['/cgu', '/cgu/', '/register']) expect(openedBySlug('demo', ['demo'], path)).toBe(false);
    expect(openedBySlug('demo', ['demo'], '/mentions-legales')).toBe(true);
  });
});

describe('platformClosed', () => {
  const ids = { SITE_USER: 'u', SITE_PASS: 'p' };
  it('fermée avec des identifiants et sans liste, ouverte sinon', () => {
    expect(platformClosed(ids)).toBe(true);
    expect(platformClosed({ ...ids, SITE_LOCK_SLUGS: 'demo-*' })).toBe(false);
    expect(platformClosed({})).toBe(false);
  });
});
