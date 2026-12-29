import { buildRobots } from '../../../lib/seo/robotsRules';

function rule(r: ReturnType<typeof buildRobots>) {
  return Array.isArray(r.rules) ? r.rules[0] : r.rules;
}

describe('buildRobots — hôte club', () => {
  const r = () => rule(buildRobots('mon-club', 'demo.localhost:3000'));

  it('autorise la vitrine publique', () => {
    expect(r().allow).toEqual(expect.arrayContaining(['/', '/club', '/events', '/events/*', '/tournois/*', '/parties']));
  });

  it('bloque les pages privées', () => {
    expect(r().disallow).toEqual(expect.arrayContaining(['/reserver', '/cours', '/me', '/admin', '/superadmin', '/login', '/forgot-password', '/session-bridge', '/clubs']));
  });

  it('bloque les pages à gabarit de repli dupliqué entre clubs (CGU/CGV/mentions/confidentialité/offres/aide/FAQ)', () => {
    expect(r().disallow).toEqual(expect.arrayContaining(['/cgu', '/cgv', '/mentions-legales', '/confidentialite', '/offres', '/aide', '/faq']));
  });

  it('bloque /pour-les-clubs sur un hôte club (landing générique, copie plateforme canonique)', () => {
    expect(r().disallow).toContain('/pour-les-clubs');
  });

  it("ne bloque pas /parties/:id (unfurling social) ni /tournois (redirection interne, ignorée)", () => {
    expect(r().disallow).not.toContain('/parties');
    expect(r().disallow).not.toContain('/tournois');
  });

  it('bloque /joueurs (profils privés, jamais indexés)', () => {
    expect(r().disallow).toContain('/joueurs');
  });
});

describe('buildRobots — hôte plateforme', () => {
  const r = () => rule(buildRobots(null, 'palova.fr'));

  it('autorise les pages légales (copie canonique unique) et le FAQ', () => {
    expect(r().allow).toEqual(expect.arrayContaining(['/', '/tarifs', '/offres', '/faq', '/cgu', '/cgv', '/mentions-legales', '/confidentialite']));
    expect(r().disallow).not.toContain('/faq');
  });

  it('autorise /pour-les-clubs (landing B2B, indexable sur la plateforme)', () => {
    expect(r().allow).toContain('/pour-les-clubs');
    expect(r().disallow).not.toContain('/pour-les-clubs');
  });

  it('bloque /aide (pure redirection vers /faq ici) et les pages privées', () => {
    expect(r().disallow).toEqual(expect.arrayContaining(['/aide', '/login', '/forgot-password', '/clubs', '/me', '/admin', '/superadmin', '/session-bridge']));
  });

  it('bloque /decouvrir (fusionnée dans l’accueil) et /archive (copies figées) — jamais de doublon indexé', () => {
    expect(r().allow).not.toContain('/decouvrir');
    expect(r().disallow).toEqual(expect.arrayContaining(['/decouvrir', '/archive']));
  });

  it('bloque /joueurs côté plateforme aussi', () => {
    expect(rule(buildRobots(null, 'palova.fr')).disallow).toContain('/joueurs');
  });
});

describe('buildRobots — sitemap', () => {
  it('pointe toujours vers le sitemap du même hôte', () => {
    expect(buildRobots('mon-club', 'mon-club.palova.fr').sitemap).toBe('https://mon-club.palova.fr/sitemap.xml');
    expect(buildRobots(null, 'palova.fr').sitemap).toBe('https://palova.fr/sitemap.xml');
  });
});

describe('buildRobots — socle légal incomplet (club)', () => {
  it('désindexe intégralement un club dont le socle légal est incomplet', () => {
    const r = rule(buildRobots('mon-club', 'demo.localhost:3000', false));
    expect(r.disallow).toEqual(['/']);
    expect(r.allow).toBeUndefined();
  });

  it('legalReady=true (ou omis) → comportement club normal, inchangé', () => {
    expect(rule(buildRobots('mon-club', 'demo.localhost:3000', true))).toEqual(rule(buildRobots('mon-club', 'demo.localhost:3000')));
  });

  it('legalReady ignoré côté plateforme (slug null)', () => {
    expect(buildRobots(null, 'palova.fr', false)).toEqual(buildRobots(null, 'palova.fr', true));
  });
});

describe('buildRobots — site non publié (club)', () => {
  it('désindexe intégralement un club non publié, socle légal complet ou non', () => {
    const r = rule(buildRobots('mon-club', 'demo.localhost:3000', true, false));
    expect(r.disallow).toEqual(['/']);
    expect(r.allow).toBeUndefined();
  });

  it('published=true (ou omis) → comportement club normal, inchangé', () => {
    expect(rule(buildRobots('mon-club', 'demo.localhost:3000', true, true)))
      .toEqual(rule(buildRobots('mon-club', 'demo.localhost:3000')));
  });

  it('published ignoré côté plateforme (slug null)', () => {
    expect(buildRobots(null, 'palova.fr', true, false)).toEqual(buildRobots(null, 'palova.fr', true, true));
  });
});

describe('buildRobots — démonstration', () => {
  it.each(['demo', 'demo-padel-du-lac'])('%s n’est jamais indexé, même publié et en règle', (slug) => {
    const rules = buildRobots(slug, `${slug}.palova.fr`, true, true).rules;
    expect(rules).toEqual([{ userAgent: '*', disallow: ['/'] }]);
  });
});
