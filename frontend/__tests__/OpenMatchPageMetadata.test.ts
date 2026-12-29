/** Teste generateMetadata (composant serveur) en isolant next/headers et l'enfant client. */

jest.mock('next/headers', () => ({
  headers: jest.fn(async () => ({ get: (k: string) => (k === 'x-club-slug' ? 'demo' : null) })),
}));
jest.mock('../components/match/OpenMatchDetail', () => ({ OpenMatchDetail: () => null }));
jest.mock('../lib/api', () => ({
  api: { getClub: jest.fn(), getOpenMatch: jest.fn() },
  assetUrl: (u: string) => u,
}));

import { generateMetadata } from '../app/parties/[id]/page';
import { api } from '../lib/api';
import { CANONICAL_ROOT } from '../lib/access/roots';

const getClub = api.getClub as jest.Mock;
const getOpenMatch = api.getOpenMatch as jest.Mock;

// ⚠️ Date dans un futur LOINTAIN : le titre dépend maintenant de « la partie est-elle passée ? ».
// Une date figée dans le passé faisait rendre « Partie jouée » à tous les cas.
const matchStub = {
  id: 'm1', resourceName: 'Court 2',
  startTime: '2099-12-19T19:00:00.000Z', endTime: '2099-12-19T20:30:00.000Z',
  maxPlayers: 4, spotsLeft: 2, full: false, players: [],
  viewerIsParticipant: false, viewerIsOrganizer: false,
  targetLevelMin: 6, targetLevelMax: 7, lastMessageAt: null, unreadCount: 0,
  cardVersion: 'abc123def456',
};

describe('generateMetadata /parties/[id]', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getClub.mockResolvedValue({ name: 'Padel Arena', timezone: 'Europe/Paris' });
    getOpenMatch.mockResolvedValue(matchStub);
  });

  it('og:image = carte dynamique versionnée, format summary_large_image', async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ id: 'm1' }) });
    const img = (meta.openGraph?.images as Array<{ url: string; width?: number; height?: number }>)[0];
    expect(img.url).toContain('/api/clubs/demo/open-matches/m1/card.png?v=abc123def456');
    expect(img.width).toBe(1200);
    expect(img.height).toBe(630);
    expect((meta.twitter as { card?: string }).card).toBe('summary_large_image');
  });

  it('échec du fetch → repli neutre sans throw', async () => {
    getOpenMatch.mockRejectedValue(new Error('boom'));
    const meta = await generateMetadata({ params: Promise.resolve({ id: 'm1' }) });
    expect(meta.title).toBe('Partie ouverte · Palova');
  });

  // ⚠️ AUCUN `noindex` sur cette page, dans aucune branche. Elle en portait un jusqu'au
  // 2026-08-05, au nom de « contenu éphémère, mais reste crawlable pour l'unfurling social ».
  // MESURÉ EN PRODUCTION ce jour-là : c'est faux. WhatsApp respecte `noindex` et refuse de
  // fabriquer l'aperçu — la page de partie n'en a JAMAIS produit un seul, là où la page de
  // tournoi (qui n'a pas cette balise) marche du premier coup, toutes choses égales par
  // ailleurs. On ne peut pas avoir les deux : ou la page est noindex, ou elle est partageable.
  // Le partage a été jugé prioritaire sur le référencement d'une page datée.
  // ⚠️ Le debugger Facebook ne peut PAS servir de contre-preuve : il force la lecture et
  // ignore le noindex — il affichait la carte pendant que WhatsApp la refusait.
  it('ne porte AUCUN noindex, dans les deux branches (sinon WhatsApp refuse l\'aperçu)', async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ id: 'm1' }) });
    expect(meta.robots).toBeUndefined();

    getOpenMatch.mockRejectedValue(new Error('boom'));
    const metaFallback = await generateMetadata({ params: Promise.resolve({ id: 'm1' }) });
    expect(metaFallback.robots).toBeUndefined();
  });

  // Le titre est la ligne en GRAS de l'aperçu : il doit porter l'hameçon (ce qui manque, quand),
  // pas la nomenclature interne (« Partie ouverte · Court 2 »).
  it('le titre porte ce qui manque et quand', async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ id: 'm1' }) });
    expect(meta.title).toBe('Il reste 2 places · sam. 19 déc. 20h00');
  });

  it('la description porte le contexte : club, terrain, niveau, prix', async () => {
    getOpenMatch.mockResolvedValue({ ...matchStub, pricePerPlayer: '6.25' });
    const meta = await generateMetadata({ params: Promise.resolve({ id: 'm1' }) });
    expect(meta.description).toBe('Padel Arena · Court 2 · Niveau 6 à 7 · 6,25 € par joueur');
  });

  it('partie complète : le titre le dit', async () => {
    getOpenMatch.mockResolvedValue({ ...matchStub, spotsLeft: 0, full: true });
    const meta = await generateMetadata({ params: Promise.resolve({ id: 'm1' }) });
    expect(meta.title).toBe('Complet · sam. 19 déc. 20h00');
  });

  it('partie déjà jouée : le titre le dit aussi', async () => {
    getOpenMatch.mockResolvedValue({ ...matchStub, startTime: '2020-01-04T16:00:00.000Z', endTime: '2020-01-04T17:30:00.000Z' });
    const meta = await generateMetadata({ params: Promise.resolve({ id: 'm1' }) });
    expect(meta.title).toContain('Partie jouée');
  });

  // ⚠️ WhatsApp IGNORE la canonique, Facebook la RESPECTE : sans le `?s=`, une partie partagée
  // à 2 places garde cet aperçu une fois complète (mesuré des deux côtés le 2026-08-05).
  it('la canonique porte l’état de la carte, pour que Facebook re-crawle', async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ id: 'm1' }) });
    expect(meta.alternates?.canonical).toBe(`https://demo.${CANONICAL_ROOT}/parties/m1?s=abc123def456`);
  });
});
