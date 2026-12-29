import { renderClubPageTemplate, renderHostingFallback, TemplateClubContext, HOSTING_PROVIDER } from '../clubPageTemplates';

const full: TemplateClubContext = {
  name: 'Padel Arena',
  legalEntityName: 'Padel Arena SAS',
  legalForm: 'SAS',
  siret: '12345678900012',
  vatNumber: 'FR40123456789',
  legalRepresentative: 'Camille Martin',
  legalEmail: 'contact@arena.fr',
  legalPhone: '01 23 45 67 89',
  address: '12 rue du Padel',
  city: 'Lyon',
  mediatorName: null,
  mediatorUrl: null,
};

const empty: TemplateClubContext = {
  name: 'Padel Arena',
  legalEntityName: null,
  legalForm: null,
  siret: null,
  vatNumber: null,
  legalRepresentative: null,
  legalEmail: null,
  legalPhone: null,
  address: '12 rue du Padel',
  city: null,
  mediatorName: null,
  mediatorUrl: null,
};

describe('renderClubPageTemplate — MENTIONS_LEGALES', () => {
  it('interpole l\'identité légale et nomme l\'hébergeur Palova', () => {
    const md = renderClubPageTemplate('MENTIONS_LEGALES', full);
    expect(md).toContain('Padel Arena SAS');
    expect(md).toContain('12345678900012');
    expect(md).toContain('FR40123456789');
    expect(md).toContain('Camille Martin');
    expect(md).toContain('12 rue du Padel');
    expect(md).toContain(HOSTING_PROVIDER.name);
    expect(md).toContain(HOSTING_PROVIDER.detail);
  });

  it('insère un repère « à compléter » quand l\'identité légale manque', () => {
    const md = renderClubPageTemplate('MENTIONS_LEGALES', empty);
    expect(md).toContain('à compléter');
    expect(md).toContain('Padel Arena');      // le nom d'usage reste présent
    expect(md).toContain(HOSTING_PROVIDER.name);
    expect(md).not.toContain('null');
  });
});

describe('renderClubPageTemplate — autres types', () => {
  it('CGV : titre + raison sociale du marchand', () => {
    const md = renderClubPageTemplate('CGV', full);
    expect(md.toLowerCase()).toContain('conditions générales de vente');
    expect(md).toContain('Padel Arena SAS');
  });

  it('CONFIDENTIALITE : données personnelles + contact', () => {
    const md = renderClubPageTemplate('CONFIDENTIALITE', full);
    expect(md.toLowerCase()).toContain('données personnelles');
    expect(md).toContain('contact@arena.fr');
  });

  it('OFFRES : intro mentionnant le club', () => {
    const md = renderClubPageTemplate('OFFRES', full);
    expect(md).toContain('Padel Arena');
    expect(md.toLowerCase()).toContain('offre');
  });

  it('aucun modèle ne laisse traîner « null » ni « undefined »', () => {
    for (const kind of ['CGV', 'MENTIONS_LEGALES', 'CONFIDENTIALITE', 'OFFRES'] as const) {
      const md = renderClubPageTemplate(kind, empty);
      expect(md).not.toContain('null');
      expect(md).not.toContain('undefined');
      expect(md.length).toBeGreaterThan(0);
    }
  });
});

describe('renderClubPageTemplate — CGV : médiateur de la consommation', () => {
  const CLUB_COMPLET = full;
  const CLUB_MEDIATEUR = { ...CLUB_COMPLET, mediatorName: 'CM2C', mediatorUrl: 'https://cm2c.net' };

  it('CGV : nomme le médiateur de la consommation quand renseigné', () => {
    const md = renderClubPageTemplate('CGV', CLUB_MEDIATEUR);
    expect(md).toContain('CM2C');
    expect(md).toContain('https://cm2c.net');
  });

  it('CGV : médiateur absent → [à compléter]', () => {
    const md = renderClubPageTemplate('CGV', { ...CLUB_COMPLET, mediatorName: null, mediatorUrl: null });
    expect(md).toContain('médiateur');
    expect(md).toContain('[à compléter]');
  });

  it('CGV : renvoie aux CGU Palova et couvre les achats au comptoir', () => {
    const md = renderClubPageTemplate('CGV', CLUB_COMPLET);
    expect(md).toContain('conditions générales d\'utilisation de la plateforme Palova');
    expect(md).toContain('y compris effectuée à l\'accueil du club');
  });
});

describe('renderClubPageTemplate — CGV, droit de rétractation', () => {
  it('distingue prestations à date déterminée (exclues) et abonnements/carnets en ligne (14 jours)', () => {
    const cgv = renderClubPageTemplate('CGV', full);
    expect(cgv).toContain('L221-28');
    expect(cgv).toContain('14 jours');
    expect(cgv).toContain('L221-5');
  });

  // L221-28 4° = biens périssables. L'exception « activités de loisirs à une date ou une
  // période déterminée » est le 12°. Le fond était juste, la référence pointait à côté.
  it('cite le bon alinéa de L221-28 (12°, activités de loisirs datées) et jamais le 4°', () => {
    const cgv = renderClubPageTemplate('CGV', full);
    expect(cgv).toContain('L221-28 12°');
    expect(cgv).not.toContain('L221-28 4°');
  });

  // Dès lors que le droit de rétractation s'applique (abonnements, carnets), l'art. L221-5
  // impose de FOURNIR le formulaire type de l'annexe à l'art. R221-1 — la seule mention des
  // modalités d'exercice ne suffit pas.
  it('fournit le formulaire type de rétractation avec les coordonnées du vendeur', () => {
    const cgv = renderClubPageTemplate('CGV', full);
    expect(cgv).toContain('Formulaire type de rétractation');
    expect(cgv).toContain('R221-1');
    expect(cgv).toContain('Padel Arena SAS');
    expect(cgv).toContain('contact@arena.fr');
  });
});

describe('renderClubPageTemplate — CGV : qui est le vendeur', () => {
  // L'architecture Stripe (direct charges sur le compte connecté ; seul le frais de réservation
  // en ligne passe en application_fee, depuis le 2026-11-28)
  // fait déjà du club le seul vendeur ; encore faut-il que les CGV le DISENT — c'est ce qui
  // protège Palova si un client cherche à se retourner contre la plateforme.
  it('énonce que le contrat est conclu avec le club et que Palova n\'y est pas partie', () => {
    const cgv = renderClubPageTemplate('CGV', full);
    expect(cgv).toContain('Padel Arena SAS');
    expect(cgv).toContain('seul vendeur');
    expect(cgv).toContain('n\'est pas partie au contrat');
  });

  it('annonce le frais de réservation en ligne et sa règle de remboursement', () => {
    const cgv = renderClubPageTemplate('CGV', full);
    expect(cgv).toContain('frais de réservation en ligne');
    expect(cgv).toContain('ne sont pas remboursés lorsque le client annule lui-même');
    expect(cgv).toContain('Aucun frais ne s\'applique au paiement sur place');
  });

  it('reste lisible sans identité légale renseignée', () => {
    const cgv = renderClubPageTemplate('CGV', empty);
    expect(cgv).toContain('seul vendeur');
    expect(cgv).not.toContain('null');
    expect(cgv).not.toContain('undefined');
  });
});

describe('renderHostingFallback', () => {
  it('ne contient jamais "[à compléter]" et mentionne l’hébergeur Palova', () => {
    const body = renderHostingFallback('MENTIONS_LEGALES');
    expect(body).not.toContain('[à compléter]');
    // La phrase que `ClubPageView.tsx` (frontend) reconnaît pour afficher son bandeau.
    expect(body).toContain('Palova détient les données');
    // Le nom du fondateur n'est pas public (2026-12-28).
    expect(body).not.toMatch(/Norvilr|123456789|Exemple/);
    expect(body).toContain('contact@palova.fr');
  });

  it('couvre les 3 types légaux', () => {
    for (const kind of ['CGV', 'MENTIONS_LEGALES', 'CONFIDENTIALITE'] as const) {
      expect(renderHostingFallback(kind).trim().length).toBeGreaterThan(0);
    }
  });
});
