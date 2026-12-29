import fs from 'fs';
import path from 'path';
import { rootDomains, rootForHost, scopedCookieName } from '../rootDomains';

const OLD_ENV = { ...process.env };
afterEach(() => { process.env = { ...OLD_ENV }; });

describe('rootDomains', () => {
  it('lit FRONTEND_ROOT_DOMAINS, la 1re est canonique', () => {
    process.env.FRONTEND_ROOT_DOMAINS = 'palova.fr, Palova.app';
    expect(rootDomains()).toEqual(['palova.fr', 'palova.app']);
  });
  it('repli localhost', () => {
    delete process.env.FRONTEND_ROOT_DOMAINS; delete process.env.FRONTEND_ROOT_DOMAIN;
    expect(rootDomains()).toEqual(['localhost']);
  });
});

describe('rootForHost', () => {
  beforeEach(() => { process.env.FRONTEND_ROOT_DOMAINS = 'palova.fr,palova.app'; });
  it('apex, sous-domaine et port', () => {
    expect(rootForHost('palova.fr')).toBe('palova.fr');
    expect(rootForHost('demo.palova.app:8080')).toBe('palova.app');
    expect(rootForHost('api.palova.fr')).toBe('palova.fr');
  });
  it('hôte inconnu, ou qui se contente de FINIR par la racine', () => {
    expect(rootForHost('evil.com')).toBeNull();
    expect(rootForHost('evilpalova.fr')).toBeNull();
  });
});

describe('scopedCookieName', () => {
  it('nu en prod et en dev, suffixé sur une racine à 3 étiquettes', () => {
    expect(scopedCookieName('pv_session', 'palova.fr')).toBe('pv_session');
    expect(scopedCookieName('pv_session', 'localhost')).toBe('pv_session');
    expect(scopedCookieName('pv_session', 'preprod.palova.fr')).toBe('pv_session_preprod');
  });

  // Miroir gardé par lecture de la source frontend (modèle scoreFormat.test.ts) : si l'un
  // des deux change sa règle de suffixe, les cookies posés par le serveur ne seraient plus
  // ceux que lit le site.
  it('reste aligné sur frontend/lib/access/roots.ts', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../../../frontend/lib/access/roots.ts'), 'utf8');
    expect(src).toContain('if (labels.length < 3) return base;');
    expect(src).toContain("const suffix = labels[0].normalize('NFD').replace(/[^a-zA-Z0-9]/g, '');");
    expect(src).toContain('return suffix ? `${base}_${suffix}` : base;');
  });
});
