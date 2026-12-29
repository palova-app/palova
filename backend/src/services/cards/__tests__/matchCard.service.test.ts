import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

// Uploads dans un tmpdir jetable (même patron que icon.routes.test.ts).
jest.mock('../../../utils/uploads', () => {
  const fsm = require('fs') as typeof import('fs');
  const osm = require('os') as typeof import('os');
  const pathm = require('path') as typeof import('path');
  const UPLOADS_DIR = fsm.mkdtempSync(pathm.join(osm.tmpdir(), 'palova-ogcards-'));
  const dirs = {
    UPLOADS_DIR,
    AVATARS_DIR: pathm.join(UPLOADS_DIR, 'avatars'),
    ICONS_DIR: pathm.join(UPLOADS_DIR, 'icons'),
    SPONSORS_DIR: pathm.join(UPLOADS_DIR, 'sponsors'),
    LOGOS_DIR: pathm.join(UPLOADS_DIR, 'logos'),
    COVERS_DIR: pathm.join(UPLOADS_DIR, 'covers'),
    OGCARDS_DIR: pathm.join(UPLOADS_DIR, 'ogcards'),
  };
  for (const d of Object.values(dirs)) fsm.mkdirSync(d, { recursive: true });
  return { ...dirs, ensureUploadDirs: () => {}, EXT_BY_MIME: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } };
});

jest.mock('../../match/openMatch.service', () => {
  const getOpenMatch = jest.fn();
  return { OpenMatchService: jest.fn().mockImplementation(() => ({ getOpenMatch })) };
});

import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { OGCARDS_DIR, AVATARS_DIR } from '../../../utils/uploads';
import { OpenMatchService } from '../../match/openMatch.service';
import { matchCardService, fallbackCardPath } from '../matchCard.service';

const getOpenMatch = (new (OpenMatchService as any)()).getOpenMatch as jest.Mock;

const clubStub = {
  slug: 'demo', name: 'Padel Arena', status: 'ACTIVE', sitePublished: true, timezone: 'Europe/Paris',
  accentColor: '#0f6bff', logoUrl: null, levelSystemEnabled: true,
};

const dtoStub = {
  id: 'm1', resourceName: 'Court 2', sport: { key: 'padel', name: 'Padel' },
  startTime: '2026-07-04T16:00:00.000Z', endTime: '2026-07-04T17:30:00.000Z',
  maxPlayers: 4, spotsLeft: 2, full: false, pricePerPlayer: '6.25',
  viewerIsParticipant: false, viewerIsOrganizer: false,
  targetLevelMin: 6, targetLevelMax: 7, competitive: true, gender: null, levelSystemEnabled: true,
  players: [
    { userId: 'u1', firstName: 'Émil', lastName: 'N', avatarUrl: null, isOrganizer: true, level: { level: 6.1, tier: 'Confirmé', isProvisional: false, reliability: 1 }, team: 1, slot: 0 },
    { userId: 'u2', firstName: 'Léa', lastName: 'B', avatarUrl: null, isOrganizer: false, level: null, team: 2, slot: 0 },
  ],
  lastMessageAt: null, unreadCount: 0, cardVersion: 'abc123def456',
};

describe('MatchCardService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.club.findUnique.mockResolvedValue(clubStub as any);
    getOpenMatch.mockResolvedValue(dtoStub);
    for (const f of fs.readdirSync(OGCARDS_DIR)) fs.unlinkSync(path.join(OGCARDS_DIR, f));
  });

  it('rend un PNG 1200×630 nommé <matchId>-<cardVersion>.png', async () => {
    const p = await matchCardService.getMatchCardPath('demo', 'm1');
    expect(path.basename(p)).toBe('m1-abc123def456.png');
    expect(path.dirname(p)).toBe(OGCARDS_DIR);
    const meta = await sharp(p).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(630);
  });

  it('hit de cache : le fichier existant est servi sans re-rendu', async () => {
    const cached = path.join(OGCARDS_DIR, 'm1-abc123def456.png');
    fs.writeFileSync(cached, 'SENTINEL');
    const p = await matchCardService.getMatchCardPath('demo', 'm1');
    expect(p).toBe(cached);
    expect(fs.readFileSync(cached, 'utf8')).toBe('SENTINEL'); // pas réécrit
  });

  it("purge les anciens états du même match (pas ceux d'autres matchs)", async () => {
    fs.writeFileSync(path.join(OGCARDS_DIR, 'm1-oldhash000000.png'), 'old');
    fs.writeFileSync(path.join(OGCARDS_DIR, 'm2-otherhash0000.png'), 'other');
    await matchCardService.getMatchCardPath('demo', 'm1');
    expect(fs.existsSync(path.join(OGCARDS_DIR, 'm1-oldhash000000.png'))).toBe(false);
    expect(fs.existsSync(path.join(OGCARDS_DIR, 'm2-otherhash0000.png'))).toBe(true);
  });

  it("n'expose PLUS la photo : le rendu est identique avec ou sans avatarUrl", async () => {
    // Preuve directe que la carte est publiable sur un canal public : la photo d'un joueur
    // ne sort plus de l'image, quelle que soit sa présence en base.
    const avatar = path.join(AVATARS_DIR, 'u1.jpg');
    await sharp({ create: { width: 40, height: 40, channels: 3, background: { r: 200, g: 60, b: 60 } } }).jpeg().toFile(avatar);

    getOpenMatch.mockResolvedValue({
      ...dtoStub,
      cardVersion: 'withavatar12',
      players: [{ ...dtoStub.players[0], avatarUrl: '/uploads/avatars/u1.jpg' }, dtoStub.players[1]],
    });
    const withPhoto = fs.readFileSync(await matchCardService.getMatchCardPath('demo', 'm1'));

    getOpenMatch.mockResolvedValue({ ...dtoStub, cardVersion: 'noavatar1234' });
    const withoutPhoto = fs.readFileSync(await matchCardService.getMatchCardPath('demo', 'm1'));

    expect(withPhoto.equals(withoutPhoto)).toBe(true);
    const meta = await sharp(withPhoto).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(630);
  });

  // La carte est un PNG servi sans auth ni token (routes/clubs.ts) : c'est la seule surface
  // niveau qu'AUCUN gate client ne peut rattraper. Preuve par comparaison d'octets, comme le
  // test « n'expose PLUS la photo » ci-dessus.
  describe('club à niveau désactivé', () => {
    const off = (over: Record<string, unknown> = {}) => ({
      ...dtoStub, levelSystemEnabled: false, cardVersion: 'lvloff000001', ...over,
    });

    it('le rendu ne dépend plus d’AUCUNE donnée de niveau (fourchette ni note de joueur)', async () => {
      getOpenMatch.mockResolvedValue(off());
      const withLevels = fs.readFileSync(await matchCardService.getMatchCardPath('demo', 'm1'));

      getOpenMatch.mockResolvedValue(off({
        cardVersion: 'lvloff000002',
        targetLevelMin: null, targetLevelMax: null,
        players: dtoStub.players.map((p) => ({ ...p, level: null })),
      }));
      const without = fs.readFileSync(await matchCardService.getMatchCardPath('demo', 'm1'));

      expect(withLevels.equals(without)).toBe(true);
    });

    it('produit bien une image DIFFÉRENTE du même match niveau activé', async () => {
      getOpenMatch.mockResolvedValue({ ...dtoStub, cardVersion: 'lvlon0000001' });
      const on = fs.readFileSync(await matchCardService.getMatchCardPath('demo', 'm1'));
      getOpenMatch.mockResolvedValue(off());
      const offImg = fs.readFileSync(await matchCardService.getMatchCardPath('demo', 'm1'));
      expect(on.equals(offImg)).toBe(false);
    });

    it('reste une carte 1200×630 valide (le genre, lui, subsiste)', async () => {
      getOpenMatch.mockResolvedValue(off({ gender: 'WOMEN', cardVersion: 'lvloff000003' }));
      const meta = await sharp(await matchCardService.getMatchCardPath('demo', 'm1')).metadata();
      expect(meta.width).toBe(1200);
      expect(meta.height).toBe(630);
    });
  });

  it('match introuvable → PNG de repli (jamais de throw)', async () => {
    getOpenMatch.mockRejectedValue(new Error('RESERVATION_NOT_FOUND'));
    await expect(matchCardService.getMatchCardPath('demo', 'nope')).resolves.toBe(fallbackCardPath());
  });

  it('club inconnu ou suspendu → PNG de repli', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    await expect(matchCardService.getMatchCardPath('ghost', 'm1')).resolves.toBe(fallbackCardPath());
    prismaMock.club.findUnique.mockResolvedValue({ ...clubStub, status: 'SUSPENDED' } as any);
    await expect(matchCardService.getMatchCardPath('demo', 'm1')).resolves.toBe(fallbackCardPath());
  });

  // Un club en préparation ne diffuse rien : pas d'aperçu WhatsApp d'une partie de son site.
  it('club non publié → PNG de repli', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ ...clubStub, sitePublished: false } as any);
    await expect(matchCardService.getMatchCardPath('demo', 'm1')).resolves.toBe(fallbackCardPath());
  });

  it('terrain simple (maxPlayers=2, sans G/D) : rend sans erreur', async () => {
    getOpenMatch.mockResolvedValue({
      ...dtoStub,
      cardVersion: 'singles123456',
      maxPlayers: 2, spotsLeft: 0, full: true,
      players: [
        { userId: 'u1', firstName: 'Émil', lastName: 'N', avatarUrl: null, isOrganizer: true, level: null, team: 1, slot: 0 },
        { userId: 'u2', firstName: 'Léa', lastName: 'B', avatarUrl: null, isOrganizer: false, level: null, team: 2, slot: 0 },
      ],
    });
    const p = await matchCardService.getMatchCardPath('demo', 'm1');
    const meta = await sharp(p).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(630);
  });

  // La carte est servie SANS session : le prix qu'elle affiche est la part nominale, jamais un
  // montant propre à un lecteur (abonnement, reste dû).
  it('le prix affiché ne dépend pas du lecteur', async () => {
    getOpenMatch.mockResolvedValue({ ...dtoStub, cardVersion: 'price0000001', subscriptionCoversCents: 0, amountDueCents: 625 });
    const a = fs.readFileSync(await matchCardService.getMatchCardPath('demo', 'm1'));
    getOpenMatch.mockResolvedValue({ ...dtoStub, cardVersion: 'price0000002', subscriptionCoversCents: 625, amountDueCents: 0 });
    const b = fs.readFileSync(await matchCardService.getMatchCardPath('demo', 'm1'));
    expect(a.equals(b)).toBe(true);
  });

  // Un logo injoignable ne doit pas coûter la carte : on retombe sur la pastille d'initiales.
  it('logo de club illisible → carte rendue quand même', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ ...clubStub, logoUrl: 'https://exemple.invalid/logo.png' } as any);
    getOpenMatch.mockResolvedValue({ ...dtoStub, cardVersion: 'logoko000001' });
    const meta = await sharp(await matchCardService.getMatchCardPath('demo', 'm1')).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(630);
  });

  it('id non sûr pour un nom de fichier → repli sans requête', async () => {
    await expect(matchCardService.getMatchCardPath('demo', '../../etc/passwd')).resolves.toBe(fallbackCardPath());
    expect(prismaMock.club.findUnique).not.toHaveBeenCalled();
  });
});
