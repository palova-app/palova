import { PLATFORM_MENTIONS, PLATFORM_CGU, PLATFORM_CGV, PLATFORM_CONFIDENTIALITE } from '../../../lib/platform/platformContent';

describe('documents légaux plateforme', () => {
  it('sont édités par Exemple Studio et datés', () => {
    for (const doc of [PLATFORM_MENTIONS, PLATFORM_CGU, PLATFORM_CGV, PLATFORM_CONFIDENTIALITE]) {
      // Daté (peu importe la date exacte — CGV & Confidentialité bumpées au go-live GlitchTip).
      expect(doc).toMatch(/Version du .+ 2026/);
    }
    expect(PLATFORM_MENTIONS).toContain('Exemple Studio');
    expect(PLATFORM_MENTIONS).toContain('123456789');
  });

  it('CGU : âge minimum et modération présents', () => {
    expect(PLATFORM_CGU).toContain('15 ans');
    expect(PLATFORM_CGU).toContain('Signal');
  });

  // L111-7 du Code de la consommation : opérateur de plateforme en ligne = mise en relation.
  // L'annuaire, le calendrier national des tournois et les parties ouvertes en relèvent, ce qui
  // impose d'énoncer les critères de classement et l'absence de contrepartie rémunérée.
  it('CGU : critères de classement et de référencement énoncés (L111-7)', () => {
    expect(PLATFORM_CGU).toContain('L111-7');
    expect(PLATFORM_CGU).toContain('classement');
    expect(PLATFORM_CGU).toContain('distance');
    expect(PLATFORM_CGU).toContain('alphabétique');
    // Le point qui compte : aucune position n'est achetable.
    expect(PLATFORM_CGU).toMatch(/aucun club ne peut acheter/i);
  });

  it('CGV SaaS : annexe de sous-traitance (DPA) présente', () => {
    expect(PLATFORM_CGV).toContain('Annexe');
    expect(PLATFORM_CGV).toContain('sous-traitance');
    expect(PLATFORM_CGV).toContain('article 28');
  });

  it('précise que Palova ne vérifie pas la conformité des documents publiés par le club', () => {
    expect(PLATFORM_CGV).toMatch(/ne vérifie ni l'exactitude\s+ni la conformité juridique/);
  });

  it('confidentialité : cookies fonctionnels + mesure d\'audience soumise au consentement', () => {
    expect(PLATFORM_CONFIDENTIALITE).toContain('token');
    expect(PLATFORM_CONFIDENTIALITE).toContain('Google Analytics');
    expect(PLATFORM_CONFIDENTIALITE).toContain('consentement');
    expect(PLATFORM_CONFIDENTIALITE).toContain('Gérer les cookies');
  });

  // RGPD art. 13 : transparence sur qui peut accéder aux données (cf. décision 7 de
  // docs/superpowers/specs/2026-07-30-diagnostic-club-impersonation-design.md).
  it('confidentialité : mentionne l\'accès de diagnostic support et sa journalisation', () => {
    expect(PLATFORM_CONFIDENTIALITE).toMatch(/diagnostic/i);
    expect(PLATFORM_CONFIDENTIALITE).toContain('30 minutes');
    expect(PLATFORM_CONFIDENTIALITE).toMatch(/journalis/i);
  });
});

// Modèle gratuit (2026-11-28) : Palova gratuit pour les clubs, frais de réservation en ligne
// payé par le joueur. Le droit de faire évoluer ces frais repose sur le préavis de 3 mois des
// conditions club — et aucun texte ne doit promettre « aucune commission ».
describe('modèle gratuit pour les clubs', () => {
  it('les conditions club prévoient les frais en ligne et le préavis de 3 mois', () => {
    expect(PLATFORM_CGV).toContain('gratuite pour le Club');
    expect(PLATFORM_CGV).toContain('frais\nde réservation en ligne');
    expect(PLATFORM_CGV).toContain('au moins trois (3) mois');
    expect(PLATFORM_CGV).toContain('293 B');
    expect(PLATFORM_CGV).not.toMatch(/paliers?|membres actifs/);
  });

  // Les frais en ligne sont une commission due par le club, facturée chaque mois (article 4).
  it('l’article 3 ne dit pas que Palova ne facture rien, et annonce la facture mensuelle', () => {
    expect(PLATFORM_CGV).not.toMatch(/ne\s+facture\s+rien\s+au\s+Club/);
    expect(PLATFORM_CGV).toContain('facture mensuelle');
  });

  it('les CGU informent le joueur des frais et de leur remboursement', () => {
    expect(PLATFORM_CGU).toContain('frais de réservation en ligne');
    expect(PLATFORM_CGU).toContain('pas\nremboursés si l\'utilisateur annule lui-même');
  });

  it('aucun texte ne promet « aucune commission »', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const landing = JSON.stringify(require('../../../lib/club/landingContent'));
    for (const doc of [PLATFORM_CGU, PLATFORM_CGV, landing]) {
      expect(doc.toLowerCase()).not.toMatch(/aucune commission|ne prend aucune commission/);
    }
  });
});
