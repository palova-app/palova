jest.mock('next/headers', () => ({
  headers: jest.fn(async () => ({ get: (k: string) => (k === 'host' ? (globalThis as { __host?: string }).__host : null) })),
}));
jest.mock('../lib/api', () => ({ api: { getClub: jest.fn(), getClubTournaments: jest.fn(), getClubEvents: jest.fn() } }));

import sitemap from '../app/sitemap';
import { api } from '../lib/api';

const getClub = api.getClub as jest.Mock;
const getClubTournaments = api.getClubTournaments as jest.Mock;
const getClubEvents = api.getClubEvents as jest.Mock;

describe('sitemap route', () => {
  afterEach(() => jest.clearAllMocks());

  it('hôte plateforme → pages statiques seules, pas de fetch club', async () => {
    (globalThis as { __host?: string }).__host = 'palova.fr';
    const entries = await sitemap();
    expect(entries.map((e) => e.url)).toContain('https://palova.fr/pour-les-clubs');
    expect(getClubTournaments).not.toHaveBeenCalled();
  });

  it('démo → sitemap vide, sans lire le club', async () => {
    (globalThis as { __host?: string }).__host = 'demo.localhost';
    expect(await sitemap()).toEqual([]);
    expect(getClub).not.toHaveBeenCalled();
  });

  it('hôte club, fetch OK → statique + dynamique combinés', async () => {
    // ROOT_DOMAINS vaut ['localhost'] sous jest par défaut (aucune env var posée) : le host
    // de test DOIT se terminer par ".localhost" pour que clubSlugFromHost y extraie un slug
    // (cf. lib/access/host.ts) — "mon-club.palova.fr" retomberait sur null (traité comme plateforme).
    (globalThis as { __host?: string }).__host = 'mon-club.localhost';
    getClub.mockResolvedValue({ legalReady: true });
    getClubTournaments.mockResolvedValue([{ id: 't1', status: 'PUBLISHED' }]);
    getClubEvents.mockResolvedValue([{ id: 'e1', status: 'PUBLISHED' }]);
    const entries = await sitemap();
    const urls = entries.map((e) => e.url);
    expect(urls).toContain('https://mon-club.localhost/');
    expect(urls).toContain('https://mon-club.localhost/tournois/t1');
    expect(urls).toContain('https://mon-club.localhost/events/e1');
  });

  it('hôte club, legalReady=false → sitemap vide (club désindexé)', async () => {
    (globalThis as { __host?: string }).__host = 'mon-club.localhost';
    getClub.mockResolvedValue({ legalReady: false });
    getClubTournaments.mockResolvedValue([]);
    getClubEvents.mockResolvedValue([]);
    const entries = await sitemap();
    expect(entries).toEqual([]);
  });

  // ⚠️ Miroir exact d'`app/robots.ts`, qui désindexe pour DEUX raisons distinctes. Sans ce
  // cas, un club non publié servait `Disallow: /` dans son robots.txt tout en annonçant dans
  // son sitemap l'URL de chacune de ses pages, de ses tournois et de ses events.
  it('hôte club, sitePublished=false → sitemap vide (site fermé, rien à annoncer)', async () => {
    (globalThis as { __host?: string }).__host = 'mon-club.localhost';
    getClub.mockResolvedValue({ legalReady: true, sitePublished: false });
    getClubTournaments.mockResolvedValue([{ id: 't1', status: 'PUBLISHED' }]);
    getClubEvents.mockResolvedValue([]);
    const entries = await sitemap();
    expect(entries).toEqual([]);
  });

  it("hôte club, fetch en échec → repli sur les pages statiques seules, pas d'exception", async () => {
    (globalThis as { __host?: string }).__host = 'mon-club.localhost';
    getClub.mockResolvedValue({ legalReady: true });
    getClubTournaments.mockRejectedValue(new Error('boom'));
    getClubEvents.mockResolvedValue([]);
    const entries = await sitemap();
    expect(entries.map((e) => e.url)).toEqual([
      'https://mon-club.localhost/', 'https://mon-club.localhost/club', 'https://mon-club.localhost/events', 'https://mon-club.localhost/parties',
    ]);
  });
});
