import { siteGateApplies } from '@/lib/access/siteGate';

describe('siteGateApplies', () => {
  it.each([
    '/', '/club', '/events', '/events/e1', '/tournois', '/tournois/t1',
    '/terrains', '/terrains/c1', '/parties', '/offres', '/faq', '/pour-les-clubs',
  ])('ferme la vitrine %s', (p) => expect(siteGateApplies(p)).toBe(true));

  // Les PORTES : sans elles, personne ne peut devenir « des nôtres », le gérant compris —
  // il se retrouverait enfermé dehors de son propre site.
  it.each(['/login', '/register', '/forgot-password', '/session-bridge'])(
    'laisse passer la porte %s', (p) => expect(siteGateApplies(p)).toBe(false));

  // ⚠️ Le pied de TOUS les emails du club renvoie vers /confidentialite (obligation posée le
  // 2026-08-04, renderLayout). Fermer ces pages casserait une conformité qu'on vient
  // d'établir, et elles ne divulguent rien du club.
  it.each(['/mentions-legales', '/confidentialite', '/cgu', '/cgv'])(
    'laisse passer la page légale %s', (p) => expect(siteGateApplies(p)).toBe(false));

  it('laisse passer les chemins privés, déjà gardés par la connexion', () => {
    expect(siteGateApplies('/admin')).toBe(false);
    expect(siteGateApplies('/admin/settings')).toBe(false);
    expect(siteGateApplies('/me/profile')).toBe(false);
  });

  // ⚠️ `/reserver` est devenu PUBLIC le 2026-08-10 (la grille est la vitrine du club) : il doit
  // donc basculer du côté fermé du verrou. Sans ce basculement, ouvrir la grille aux visiteurs
  // aurait exposé les terrains, les prix et les créneaux d'un club « en préparation » à tout
  // internet — l'inverse de ce que promet le mode non publié.
  it('ferme /reserver : devenue publique, la grille tombe sous le verrou de publication', () => {
    expect(siteGateApplies('/reserver')).toBe(true);
  });

  // Un préfixe ne doit pas ouvrir plus large que son chemin : `/loginx` n'est pas `/login`.
  it('ne confond pas un préfixe avec un segment', () => {
    expect(siteGateApplies('/loginx')).toBe(false); // privé → hors du verrou, mais pas « porte »
    expect(siteGateApplies('/cgu-du-club')).toBe(false);
  });
});
