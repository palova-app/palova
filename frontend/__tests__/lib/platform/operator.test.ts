import { readFileSync } from 'fs';
import { join } from 'path';

const readFile = jest.fn();
jest.mock('node:fs/promises', () => ({ readFile: (...a: unknown[]) => readFile(...a) }));
jest.mock('next/headers', () => ({ headers: async () => ({ get: () => null }) }));

const ENV = { ...process.env };
afterEach(() => { process.env = { ...ENV }; readFile.mockReset(); });

/** Recharge les modules comme les verrait un site construit pour ce domaine. */
function site(root: string, extra: Record<string, string> = {}) {
  process.env = { ...ENV, NEXT_PUBLIC_ROOT_DOMAINS: root, ...extra };
  jest.resetModules();
  /* eslint-disable @typescript-eslint/no-require-imports -- relire les modules avec un autre domaine */
  return {
    op: require('@/lib/platform/operator') as typeof import('@/lib/platform/operator'),
    legal: require('@/lib/platform/legalTexts') as typeof import('@/lib/platform/legalTexts'),
    home: require('@/lib/access/platformHome') as typeof import('@/lib/access/platformHome'),
    help: require('@/lib/admin/helpContent') as typeof import('@/lib/admin/helpContent'),
    map: require('@/lib/seo/sitemapEntries') as typeof import('@/lib/seo/sitemapEntries'),
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
}

const KINDS = ['mentions-legales', 'cgu', 'cgv', 'confidentialite'] as const;

it('le backend reconnaît exactement les mêmes domaines', () => {
  const list = (p: string) => /const PALOVA_ROOTS = (\[[^\]]+\]);/.exec(readFileSync(join(__dirname, p), 'utf8'))![1];
  expect(list('../../../lib/platform/operator.ts')).toBe(list('../../../../backend/src/utils/operator.ts'));
});

describe('palova.fr sans nouveau réglage', () => {
  const s = () => site('palova.fr,palova.app');

  it('garde son adresse, son nom et ses pages, sans lien ajouté', () => {
    const { op, home } = s();
    expect([op.SELF_HOSTED, op.SITE_DOMAIN, op.CONTACT_EMAIL, op.OPERATOR_NAME, op.SOURCE_CODE_URL])
      .toEqual([false, 'palova.fr', 'contact@palova.fr', 'Palova', '']);
    expect(op.isPalovaOfferPage(null, '/tarifs')).toBe(false);
    expect(home.visitorHomeFor(null, '/', false)).toBe('/pour-les-clubs');
  });

  it('sert nos textes légaux, sans lire de fichier', async () => {
    const { legal } = s();
    for (const k of KINDS) expect(await legal.platformLegalText(k)).toMatch(/Version du .*2026/);
    expect(readFile).not.toHaveBeenCalled();
  });
});

describe('installation tierce', () => {
  const s = (extra = {}) => site('padel.monclub.fr', { NEXT_PUBLIC_OPERATOR_NAME: 'Mon Club', NEXT_PUBLIC_OPERATOR_CONTACT_EMAIL: 'bureau@monclub.fr', ...extra });

  it('ne se rabat JAMAIS sur nos textes légaux', async () => {
    const { legal } = s();
    readFile.mockRejectedValue(new Error('ENOENT'));
    for (const k of KINDS) {
      const text = await legal.platformLegalText(k);
      expect(text).toContain('pas encore été publiée');
      expect(text).toContain('bureau@monclub.fr');
      expect(text).not.toMatch(/palova|SIRET/i);
    }
    readFile.mockResolvedValue('  \n');
    expect(await legal.platformLegalText('cgu')).toContain('pas encore été publiée');
  });

  it('affiche le texte déposé par l’exploitant', async () => {
    const { legal } = s();
    readFile.mockResolvedValue('# Nos CGU');
    expect(await legal.platformLegalText('cgu')).toBe('# Nos CGU');
    expect(String(readFile.mock.calls[0][0])).toMatch(/exploitant[\\/]cgu\.md$/);
  });

  it('ne parle ni d’annuaire Palova ni de calendrier national', () => {
    const { op } = s();
    expect(`${op.DIRECTORY_NAME} ${op.TOURNAMENT_CALENDAR}`).not.toMatch(/palova|national/i);
  });

  it('propose le code source : le dépôt public, ou le sien', () => {
    expect(s().op.SOURCE_CODE_URL).toBe('https://github.com/palova-app/palova');
    expect(s({ NEXT_PUBLIC_SOURCE_CODE_URL: 'https://git.monclub.fr/x' }).op.SOURCE_CODE_URL).toBe('https://git.monclub.fr/x');
  });

  it('n’a ni nos tarifs ni notre présentation ; les pages du club restent', () => {
    const { op, home, map } = s();
    for (const p of ['/tarifs', '/pour-les-clubs', '/pour-les-clubs/caisse', '/offres', '/faq', '/archive/x']) {
      expect(op.isPalovaOfferPage(null, p)).toBe(true);
    }
    expect(op.isPalovaOfferPage('lac', '/offres')).toBe(false);
    expect(op.isPalovaOfferPage('lac', '/tarifs')).toBe(true);
    expect(op.isPalovaOfferPage(null, '/contact')).toBe(false);
    expect(home.visitorHomeFor(null, '/', false)).toBeNull();
    expect(map.platformEntries('padel.monclub.fr').map((e) => e.url)).not.toContain('https://padel.monclub.fr/tarifs');
  });

  it('l’aide du gérant n’annonce ni frais Palova ni adresse en palova.fr', () => {
    const text = JSON.stringify(s().help.HELP_ENTRIES);
    expect(text).not.toMatch(/Frais Palova|0,10|palova\.fr/);
    expect(text).toContain('votreclub.padel.monclub.fr');
  });
});
