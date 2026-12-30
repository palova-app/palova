import { isPalovaRoot, isSelfHosted, operatorContactEmail, operatorHosting, operatorName, siteDomain } from '../operator';
import { isPlatformFeeEnabled, platformFeeCents } from '../../services/caisse/platformFee';
import { renderClubPageTemplate, renderHostingFallback, TemplateClubContext } from '../../content/clubPageTemplates';
import { campaignMailerReady } from '../../services/prospect/campaignMailer';

const ENV = { ...process.env };
afterEach(() => { process.env = { ...ENV }; });
const on = (root: string, extra: Record<string, string> = {}) => {
  process.env = { ...ENV, FRONTEND_ROOT_DOMAINS: root, ...extra };
};

const club: TemplateClubContext = {
  name: 'TC du Lac', legalEntityName: 'TC du Lac', legalForm: 'Association', siret: null, vatNumber: null,
  legalRepresentative: null, legalEmail: null, legalPhone: null, address: '1 rue du Lac', city: 'Annecy',
  mediatorName: null, mediatorUrl: null,
};

describe('qui exploite cette installation', () => {
  it.each(['palova.fr', 'preprod.palova.fr', 'palova.app', 'localhost', 'palova.test'])('%s : nous', (r) => {
    expect(isPalovaRoot(r)).toBe(true);
  });

  // Un domaine qui CONTIENT le nôtre n'est pas le nôtre.
  it.each(['monclub.fr', 'padel.monclub.fr', 'monpalova.fr', 'palova.fr.monclub.fr', 'essai.localhost'])('%s : un tiers', (r) => {
    expect(isPalovaRoot(r)).toBe(false);
  });

  it('sur palova.fr, les réglages d’exploitant sont ignorés', () => {
    on('palova.fr,palova.app', { OPERATOR_NAME: 'X', OPERATOR_CONTACT_EMAIL: 'x@x.fr', OPERATOR_HOSTING: 'X' });
    expect([isSelfHosted(), siteDomain(), operatorContactEmail(), operatorName()])
      .toEqual([false, 'palova.fr', 'contact@palova.fr', 'Palova']);
    expect(operatorHosting()).toContain('Hetzner');
  });

  it('ailleurs, sans réglage, rien ne ramène à nous', () => {
    on('monclub.fr');
    expect([siteDomain(), operatorContactEmail(), operatorName()]).toEqual(['monclub.fr', 'contact@monclub.fr', 'monclub.fr']);
    expect(operatorHosting()).toContain('à compléter');
  });
});

describe('installation tierce', () => {
  beforeEach(() => on('monclub.fr', {
    OPERATOR_NAME: 'Mon Club SAS', OPERATOR_CONTACT_EMAIL: 'bureau@monclub.fr', OPERATOR_HOSTING: 'Hébergeur X, 1 rue Y',
    PLATFORM_FEE_ENABLED: '1', CAMPAIGN_SMTP_HOST: 'smtp.x.fr',
  }));

  it('pas de frais Palova, même allumés par erreur (les factures sont à notre nom)', () => {
    expect(isPlatformFeeEnabled()).toBe(false);
    expect(platformFeeCents(4)).toBe(0);
  });

  it('pas de lettres de prospection signées de notre nom', () => {
    expect(campaignMailerReady()).toBe(false);
  });

  it('aucune page de club ne cite notre hébergeur, notre adresse ni nos frais', () => {
    const pages = [
      ...(['CGV', 'MENTIONS_LEGALES', 'CONFIDENTIALITE', 'OFFRES'] as const).map((k) => renderClubPageTemplate(k, club)),
      renderHostingFallback('MENTIONS_LEGALES'),
    ].join('\n');
    expect(pages).not.toMatch(/palova\.fr|Hetzner|frais de réservation/i);
    expect(pages).toContain('Hébergeur X, 1 rue Y');
    expect(pages).toContain('bureau@monclub.fr');
    expect(pages).toContain('https://monclub.fr/cgu');
    expect(pages).toContain("Mon Club SAS détient les données d'identification");
  });
});

it('sur palova.fr, les frais suivent toujours leur interrupteur', () => {
  on('palova.fr,palova.app', { PLATFORM_FEE_ENABLED: '1' });
  expect(platformFeeCents(4)).toBe(40);
});
