import { renderLayout, Brand } from '../templates/layout';

const clubBrand: Brand = {
  name: 'Padel Arena Paris',
  logoUrl: 'http://localhost:3001/uploads/logos/x.png',
  accentColor: '#5e93da',
  address: '12 rue du Padel, Paris',
  phone: '01 23 45 67 89',
  email: 'contact@arena.fr',
  manageUrl: 'https://padel-arena-paris.palova.fr/me/profile',
};

const base = { heading: 'Titre', introHtml: '<p>Corps</p>' };

describe('renderLayout — gabarit « Éditorial épuré »', () => {
  it('liseré en tête à la couleur du club', () => {
    const html = renderLayout({ brand: clubBrand, ...base });
    expect(html).toContain('background:#5e93da');
    expect(html).toContain('height:5px');
  });

  it('en-tête centré : logo + nom en petites capitales', () => {
    const html = renderLayout({ brand: clubBrand, ...base });
    expect(html).toContain('src="http://localhost:3001/uploads/logos/x.png"');
    expect(html).toContain('text-transform:uppercase');
    expect(html).toContain('Padel Arena Paris');
  });

  it('sans logo : tuile encre avec l\'initiale', () => {
    const html = renderLayout({ brand: { ...clubBrand, logoUrl: null }, ...base });
    expect(html).toContain('>P</td>');
    expect(html).toContain('background:#181d26');
  });

  it('titre en serif centré', () => {
    const html = renderLayout({ brand: clubBrand, ...base });
    expect(html).toMatch(/<h1[^>]*Georgia[^>]*>/);
    expect(html).toMatch(/<h1[^>]*text-align:center[^>]*>/);
  });

  it('CTA = pill sombre', () => {
    const html = renderLayout({ brand: clubBrand, ...base, ctaLabel: 'Voir', ctaUrl: 'https://x.fr' });
    expect(html).toContain('border-radius:999px');
    expect(html).toContain('href="https://x.fr"');
    expect(html).toMatch(/bgcolor="#181d26"/);
  });

  it('pied de page : coordonnées du club + « Gérer mes notifications » + Palova', () => {
    const html = renderLayout({ brand: clubBrand, ...base });
    expect(html).toContain('12 rue du Padel, Paris');
    expect(html).toContain('01 23 45 67 89');
    expect(html).toContain('contact@arena.fr');
    expect(html).toContain('href="https://padel-arena-paris.palova.fr/me/profile"');
    expect(html).toContain('Gérer mes notifications');
    expect(html).toContain('Envoyé avec Palova');
  });

  it('coordonnées absentes : lignes omises proprement', () => {
    const html = renderLayout({ brand: { name: 'Palova', logoUrl: null, accentColor: '#5e93da' }, ...base });
    expect(html).not.toContain('Gérer mes notifications');
    expect(html).not.toContain('undefined');
    expect(html).not.toContain('null');
    expect(html).toContain('Envoyé avec Palova');
  });

  it('pied de page : lien « Confidentialité » vers la politique du club', () => {
    const html = renderLayout({
      brand: { ...clubBrand, privacyUrl: 'https://padel-arena-paris.palova.fr/confidentialite' },
      ...base,
    });
    expect(html).toContain('href="https://padel-arena-paris.palova.fr/confidentialite"');
    expect(html).toContain('Confidentialité');
  });

  it('pied de page : raison de réception affichée quand la marque la porte', () => {
    const html = renderLayout({
      brand: { ...clubBrand, receiptNote: 'Vous recevez cet email en tant que membre de Padel Arena Paris.' },
      ...base,
    });
    expect(html).toContain('Vous recevez cet email en tant que membre de Padel Arena Paris.');
  });

  it('email transactionnel (sans désabonnement) : ni « Se désabonner » ni pavé de droits RGPD', () => {
    const html = renderLayout({
      brand: {
        ...clubBrand,
        privacyUrl: 'https://padel-arena-paris.palova.fr/confidentialite',
        rightsEmail: 'contact@arena.fr',
      },
      ...base,
    });
    expect(html).not.toContain('Se désabonner');
    expect(html).not.toContain('portabilité');
  });

  it('email de diffusion : désabonnement + droits RGPD exercés auprès du CLUB', () => {
    const html = renderLayout({
      brand: {
        ...clubBrand,
        privacyUrl: 'https://padel-arena-paris.palova.fr/confidentialite',
        rightsEmail: 'contact@arena.fr',
        unsubscribeUrl: 'https://api.palova.fr/api/unsubscribe?token=abc',
      },
      ...base,
    });
    expect(html).toContain('href="https://api.palova.fr/api/unsubscribe?token=abc"');
    expect(html).toContain('Se désabonner');
    // Liste RGPD complète (la formulation « accès/opposition/rectification » seule est pré-RGPD).
    expect(html).toContain("d'accès");
    expect(html).toContain('de rectification');
    expect(html).toContain("d'effacement");
    expect(html).toContain("d'opposition");
    expect(html).toContain('de limitation');
    expect(html).toContain('de portabilité');
    // Le club est responsable de traitement : jamais une adresse Palova.
    expect(html).toContain('mailto:contact@arena.fr');
    expect(html).not.toContain('mailto:contact@palova.fr');
    // « politique de confidentialité » se lit comme un lien : c'en est un.
    expect(html).toContain('>politique de confidentialité</a>');
  });

  it('diffusion sans adresse de contact : les droits renvoient au nom du club, pas à « undefined »', () => {
    const html = renderLayout({
      brand: { ...clubBrand, rightsEmail: null, unsubscribeUrl: 'https://api.palova.fr/api/unsubscribe?token=abc' },
      ...base,
    });
    expect(html).toContain('de portabilité');
    expect(html).toContain('Padel Arena Paris');
    expect(html).not.toContain('undefined');
    expect(html).not.toContain('mailto:null');
  });

  it('codeBlock (emails plateforme) toujours rendu', () => {
    const html = renderLayout({ brand: clubBrand, ...base, codeBlock: { code: '123456' } });
    expect(html).toContain('123456');
    expect(html).toContain('Courier');
  });

  it('infoRows entre filets fins, valeur à droite', () => {
    const html = renderLayout({ brand: clubBrand, ...base, infoRows: [{ label: 'Date', value: 'demain' }] });
    expect(html).toContain('border-top:1px solid #e8eaee');
    expect(html).toContain('demain');
  });

  it('échappe les valeurs hostiles (nom, coordonnées, URLs) — pas d\'injection HTML', () => {
    const hostileBrand: Brand = {
      name: '<script>alert(1)</script>',
      logoUrl: null,
      accentColor: '#5e93da',
      address: '"><img src=x onerror=alert(1)>',
      phone: '<b>tel</b>',
      email: 'x@x.fr" onmouseover="alert(1)',
      manageUrl: 'https://x.fr" onmouseover="alert(1)',
      privacyUrl: 'https://x.fr" onmouseover="alert(1)',
      rightsEmail: 'x@x.fr" onmouseover="alert(1)',
      receiptNote: '<script>alert(1)</script>',
      unsubscribeUrl: 'https://x.fr" onmouseover="alert(1)',
    };
    const html = renderLayout({
      brand: hostileBrand,
      heading: 'Titre',
      introHtml: '<p>Corps</p>',
      ctaLabel: 'Voir',
      ctaUrl: 'https://x.fr" onmouseover="alert(2)',
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>tel</b>');
    expect(html).not.toContain('onmouseover="alert');
  });
});
