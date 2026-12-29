import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import { Prisma } from '@prisma/client';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

// Les uploads écrivent dans un tmpdir (jamais dans le dossier du repo pendant les tests).
jest.mock('../../utils/uploads', () => {
  const fsm = require('fs');
  const pathm = require('path');
  const osm = require('os');
  const actual = jest.requireActual('../../utils/uploads');
  const UPLOADS_DIR = fsm.mkdtempSync(pathm.join(osm.tmpdir(), 'palova-uploads-'));
  const AVATARS_DIR = pathm.join(UPLOADS_DIR, 'avatars');
  return {
    ...actual,
    UPLOADS_DIR,
    AVATARS_DIR,
    ensureUploadDirs: () => fsm.mkdirSync(AVATARS_DIR, { recursive: true }),
  };
});

const getDeletionSummary = jest.fn();
const deleteAccount = jest.fn();
jest.mock('../../services/account/account.service', () => ({
  AccountService: jest.fn().mockImplementation(() => ({ getDeletionSummary, deleteAccount })),
}));

// Changer son mot de passe révoque les jetons (tokenVersion++) : le cache d'identité du
// middleware doit être purgé aussitôt, sinon le NOUVEAU jeton serait refusé pendant le TTL.
const mockInvalidateAuth = jest.fn();
jest.mock('../../middleware/authCache', () => ({
  ...jest.requireActual('../../middleware/authCache'),
  invalidateAuthIdentity: (...a: unknown[]) => mockInvalidateAuth(...a),
}));

import { AVATARS_DIR } from '../../utils/uploads';
import app from '../../app';

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant dans l environnement de test (.env)');

const token = (id = 'u1') => jwt.sign({ id, email: 'test@x.fr' }, process.env.JWT_SECRET!);
const PROFILE = {
  id: 'u1', email: 'test@x.fr', firstName: 'Emil', lastName: 'Norvilede', phone: null, sex: null,
  birthDate: null, avatarUrl: null, locale: 'fr', isSuperAdmin: false, showInLeaderboard: false,
  autoMatchProposals: false, acceptsFriendRequests: false, acceptsDirectMessages: false, pseudo: null,
};

// PNG réel (l'avatar est ré-encodé via sharp — audit pré-MEP §2.3 — donc le contenu
// doit être décodable, un entête tronqué ne suffit plus).
let PNG: Buffer;
beforeAll(async () => {
  PNG = await sharp({ create: { width: 4, height: 4, channels: 3, background: { r: 10, g: 20, b: 30 } } }).png().toBuffer();
});

describe('PATCH /api/me', () => {
  it('rejette un sexe invalide (400)', async () => {
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ sex: 'X' });
    expect(res.status).toBe(400);
  });

  it.each(['31-12-1990', '2026-02-30', '1990-13-01', 'abcd'])('rejette birthDate invalide « %s » (400)', async (birthDate) => {
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ birthDate });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('birthDate invalide');
  });

  it('rejette une locale hors liste (400)', async () => {
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ locale: 'de' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('locale invalide');
  });

  it('met à jour téléphone, date de naissance et locale', async () => {
    prismaMock.user.update.mockResolvedValue({ ...PROFILE, phone: '0639980001', birthDate: new Date('1973-07-08'), locale: 'en' } as any);
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`)
      .send({ phone: ' 0639980001 ', birthDate: '1973-07-08', locale: 'en' });
    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'u1' },
      data: { phone: '0639980001', birthDate: new Date('1973-07-08'), locale: 'en' },
    }));
  });

  it('efface la date de naissance avec null', async () => {
    prismaMock.user.update.mockResolvedValue(PROFILE as any);
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ birthDate: null });
    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { birthDate: null } }));
  });

  it('rejette showInLeaderboard non booléen (400)', async () => {
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ showInLeaderboard: 'oui' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('showInLeaderboard invalide');
  });

  it('met à jour showInLeaderboard', async () => {
    prismaMock.user.update.mockResolvedValue({ ...PROFILE, showInLeaderboard: true } as any);
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ showInLeaderboard: true });
    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { showInLeaderboard: true } }));
    expect(res.body.showInLeaderboard).toBe(true);
  });

  it('rejette autoMatchProposals non booléen (400)', async () => {
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ autoMatchProposals: 'oui' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('autoMatchProposals invalide');
  });

  it('met à jour autoMatchProposals', async () => {
    prismaMock.user.update.mockResolvedValue({ ...PROFILE, autoMatchProposals: true } as any);
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ autoMatchProposals: true });
    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { autoMatchProposals: true } }));
    expect(res.body.autoMatchProposals).toBe(true);
  });

  it('PATCH /api/me accepte acceptsFriendRequests (booléen)', async () => {
    prismaMock.user.update.mockResolvedValue({ ...PROFILE, acceptsFriendRequests: true } as any);
    const res = await request(app).patch('/api/me').send({ acceptsFriendRequests: true }).set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { acceptsFriendRequests: true } }));
  });

  it('PATCH /api/me rejette acceptsFriendRequests non booléen', async () => {
    const res = await request(app).patch('/api/me').send({ acceptsFriendRequests: 'oui' }).set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(400);
  });

  it('PATCH /api/me accepte acceptsDirectMessages (booléen)', async () => {
    prismaMock.user.update.mockResolvedValue({ ...PROFILE, acceptsDirectMessages: false } as any);
    const res = await request(app).patch('/api/me').send({ acceptsDirectMessages: false }).set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { acceptsDirectMessages: false } }));
  });

  it('PATCH /api/me rejette acceptsDirectMessages non booléen', async () => {
    const res = await request(app).patch('/api/me').send({ acceptsDirectMessages: 'non' }).set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(400);
  });

  it('rejette un statsVisibility invalide (400)', async () => {
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ statsVisibility: 'EVERYONE' });
    expect(res.status).toBe(400);
  });

  it('enregistre statsVisibility', async () => {
    prismaMock.user.update.mockResolvedValue({ ...PROFILE, statsVisibility: 'CLUB_MEMBERS' } as never);
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ statsVisibility: 'CLUB_MEMBERS' });
    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ statsVisibility: 'CLUB_MEMBERS' }) }));
  });

  it('rejette un playingSide invalide (400)', async () => {
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ playingSide: 'UP' });
    expect(res.status).toBe(400);
  });

  it('enregistre playingSide', async () => {
    prismaMock.user.update.mockResolvedValue({ ...PROFILE, playingSide: 'LEFT' } as never);
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ playingSide: 'LEFT' });
    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ playingSide: 'LEFT' }) }));
  });

  it('efface playingSide avec null', async () => {
    prismaMock.user.update.mockResolvedValue({ ...PROFILE, playingSide: null } as never);
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ playingSide: null });
    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ playingSide: null }) }));
  });

  it('rejette un dominantHand invalide (400)', async () => {
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ dominantHand: 'BOTH' });
    expect(res.status).toBe(400);
  });

  it('enregistre dominantHand', async () => {
    prismaMock.user.update.mockResolvedValue({ ...PROFILE, dominantHand: 'RIGHT' } as never);
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ dominantHand: 'RIGHT' });
    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ dominantHand: 'RIGHT' }) }));
  });

  it('efface dominantHand avec null', async () => {
    prismaMock.user.update.mockResolvedValue({ ...PROFILE, dominantHand: null } as never);
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`).send({ dominantHand: null });
    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ dominantHand: null }) }));
  });

  it('PATCH /api/me accepte adresse/CP/ville (trim, vide → null)', async () => {
    prismaMock.user.update.mockResolvedValue({ ...PROFILE, address: '12 rue des Sports', postalCode: '31000', city: null } as any);
    const res = await request(app).patch('/api/me')
      .set('Authorization', `Bearer ${token()}`)
      .send({ address: ' 12 rue des Sports ', postalCode: '31000', city: '' });
    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ address: '12 rue des Sports', postalCode: '31000', city: null }),
    }));
  });

  // Le pseudo a été retiré du site (2026-07-29) : la colonne existe encore en base, mais
  // plus aucun chemin ne doit pouvoir en écrire un. La route ne le rejette pas (pas de 400
  // sur un client qui l'enverrait encore), elle l'IGNORE — c'est ce que ce test verrouille.
  it('ignore un pseudo envoyé (plus aucune écriture possible)', async () => {
    prismaMock.user.update.mockResolvedValue(PROFILE as any);
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token()}`)
      .send({ pseudo: 'SmashMaster', phone: '0601020304' });
    expect(res.status).toBe(200);
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled(); // aucun contrôle d'unicité
    const data = (prismaMock.user.update as jest.Mock).mock.calls[0][0].data;
    expect(data).not.toHaveProperty('pseudo');
    expect(data.phone).toBe('0601020304'); // le reste du corps passe normalement
  });
});

describe('POST /api/me/avatar', () => {
  it('refuse sans token (401)', async () => {
    const res = await request(app).post('/api/me/avatar').attach('avatar', PNG, { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(401);
  });

  it('refuse un fichier dont le contenu réel n’est pas une image supportée (400)', async () => {
    // Le mimetype déclaré par le client n'est plus source de vérité (sharp décode le
    // contenu réel) : un fichier corrompu/non-image est rejeté quel que soit son en-tête HTTP.
    const res = await request(app).post('/api/me/avatar').set('Authorization', `Bearer ${token()}`)
      .attach('avatar', Buffer.from('pas une image'), { filename: 'a.gif', contentType: 'image/gif' });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Format');
  });

  it('enregistre la photo, met à jour avatarUrl et supprime l\'ancienne', async () => {
    const oldName = 'u1-1000.jpg';
    fs.mkdirSync(AVATARS_DIR, { recursive: true });
    fs.writeFileSync(path.join(AVATARS_DIR, oldName), 'old');
    prismaMock.user.findUnique.mockResolvedValue({ avatarUrl: `/uploads/avatars/${oldName}` } as any);
    prismaMock.user.update.mockImplementation((args: any) => Promise.resolve({ ...PROFILE, avatarUrl: args.data.avatarUrl }) as any);

    const res = await request(app).post('/api/me/avatar').set('Authorization', `Bearer ${token()}`)
      .attach('avatar', PNG, { filename: 'photo.png', contentType: 'image/png' });

    expect(res.status).toBe(200);
    expect(res.body.avatarUrl).toMatch(/^\/uploads\/avatars\/[0-9a-f]{32}\.png$/);
    const written = path.join(AVATARS_DIR, path.basename(res.body.avatarUrl));
    expect(fs.existsSync(written)).toBe(true);
    // L'unlink de l'ancienne photo est asynchrone best-effort : on lui laisse un tick.
    await new Promise((r) => setTimeout(r, 50));
    expect(fs.existsSync(path.join(AVATARS_DIR, oldName))).toBe(false);
  });

  // Fuite d'info : /uploads est servi par express.static et l'avatarUrl est publié
  // par des endpoints PUBLICS et ANONYMES (fiche tournoi). Un nom dérivé du compte
  // y publierait le userId → identifiant stable pour corréler/scraper.
  it('ne met jamais le userId dans le nom du fichier', async () => {
    const userId = 'cmqfcjs0w000fokkk3iujuzlj'; // cuid réaliste (forme du cas constaté)
    prismaMock.user.findUnique.mockResolvedValue({ avatarUrl: null } as any);
    prismaMock.user.update.mockImplementation((args: any) => Promise.resolve({ ...PROFILE, avatarUrl: args.data.avatarUrl }) as any);

    const res = await request(app).post('/api/me/avatar').set('Authorization', `Bearer ${token(userId)}`)
      .attach('avatar', PNG, { filename: 'photo.png', contentType: 'image/png' });

    expect(res.status).toBe(200);
    expect(res.body.avatarUrl).not.toContain(userId);
    expect(res.body.avatarUrl).toMatch(/^\/uploads\/avatars\/[0-9a-f]{32}\.png$/);
    // Le fichier réellement écrit sur disque ne porte pas non plus le userId.
    const written = path.basename(res.body.avatarUrl);
    expect(written).not.toContain(userId);
    expect(fs.existsSync(path.join(AVATARS_DIR, written))).toBe(true);
  });

  it('donne un nom différent à deux uploads du même compte', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ avatarUrl: null } as any);
    prismaMock.user.update.mockImplementation((args: any) => Promise.resolve({ ...PROFILE, avatarUrl: args.data.avatarUrl }) as any);

    const upload = () => request(app).post('/api/me/avatar').set('Authorization', `Bearer ${token()}`)
      .attach('avatar', PNG, { filename: 'photo.png', contentType: 'image/png' });
    const [a, b] = [await upload(), await upload()];

    expect(a.body.avatarUrl).not.toBe(b.body.avatarUrl);
  });
});

describe('GET /api/me/reservations', () => {
  const resa = (over: Record<string, unknown> = {}) => ({
    id: 'r-own', startTime: new Date('2026-08-10T17:00:00Z'), endTime: new Date('2026-08-10T18:30:00Z'),
    status: 'CONFIRMED', totalPrice: 25, userId: 'u1', resourceId: 'court-1', type: 'COURT',
    notes: 'code portail 1234', seriesId: 'series-9',
    resource: {
      id: 'court-1', name: 'Court 2', attributes: { format: 'double' },
      clubSport: { sport: { key: 'padel', name: 'Padel' } },
      club: { name: 'Padel Arena Paris', slug: 'padel-arena-paris', timezone: 'Europe/Paris', playerChangeCutoffHours: null, cancellationCutoffHours: null },
    },
    participants: [
      { id: 'p1', userId: 'u9', isOrganizer: true,  share: 12.5, team: null, slot: null, user: { firstName: 'Marie', lastName: 'D', avatarUrl: null } },
      { id: 'p2', userId: 'u1', isOrganizer: false, share: 12.5, team: null, slot: null, user: { firstName: 'Emil',  lastName: 'N', avatarUrl: null } },
    ],
    ...over,
  });

  beforeEach(() => {
    prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-padel', key: 'padel' }] as any);
    prismaMock.playerRating.findMany.mockResolvedValue([] as any);
  });

  it('renvoie les réservations dont je suis titulaire ET celles où je ne suis que joueur', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([
      resa(),                                            // titulaire (userId = u1)
      resa({ id: 'r-joined', userId: 'u9' }),            // rejointe : u1 n'est que participant
    ] as any);

    const res = await request(app).get('/api/me/reservations').set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(200);
    expect(res.body.map((r: any) => r.id)).toEqual(['r-own', 'r-joined']);
    expect(res.body[0].viewerIsOrganizer).toBe(true);
    expect(res.body[1].viewerIsOrganizer).toBe(false);
  });

  it('expose ma part et ne laisse pas fuiter les champs internes de la réservation', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([resa({ userId: 'u9' })] as any);

    const res = await request(app).get('/api/me/reservations').set('Authorization', `Bearer ${token()}`);

    expect(res.body[0].myShare).toBe(12.5);
    expect(res.body[0].notes).toBeUndefined();
    expect(res.body[0].seriesId).toBeUndefined();
    expect(res.body[0].userId).toBeUndefined();
  });
});

describe('GET /api/me/matches', () => {
  it('propage le pseudo des joueurs', async () => {
    prismaMock.matchPlayer.findMany.mockResolvedValue([
      {
        confirmation: 'CONFIRMED', team: 1, ratingAfter: null,
        match: {
          id: 'm9', status: 'CONFIRMED', sets: [[6, 2]], playedAt: new Date('2026-06-20T16:30:00Z'),
          winningTeam: 1, competitive: true, confirmDeadline: null, reservationId: 'r1',
          club: { name: 'Padel Arena Paris', slug: 'padel-arena-paris' },
          sport: { name: 'Padel' }, reservation: { resource: { name: 'Court 2' } },
          players: [{ userId: 'u1', team: 1, confirmation: 'CONFIRMED', user: { firstName: 'Emil', lastName: 'Norvilede', pseudo: 'padlo' } }],
          _count: { comments: 0 },
        },
      },
    ] as any);
    const res = await request(app).get('/api/me/matches').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body[0].players[0].pseudo).toBe('padlo');
  });

  it('expose le slug du club (cloisonnement de l onglet « Mes matchs » dans Mon agenda)', async () => {
    prismaMock.matchPlayer.findMany.mockResolvedValue([
      {
        confirmation: 'CONFIRMED', team: 1, ratingAfter: null,
        match: {
          id: 'm9', status: 'CONFIRMED', sets: [[6, 2]], playedAt: new Date('2026-06-20T16:30:00Z'),
          winningTeam: 1, competitive: true, confirmDeadline: null, reservationId: 'r1',
          club: { name: 'Padel Arena Paris', slug: 'padel-arena-paris' },
          sport: { name: 'Padel' }, reservation: { resource: { name: 'Court 2' } },
          players: [], _count: { comments: 0 },
        },
      },
    ] as any);

    const res = await request(app).get('/api/me/matches').set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(200);
    expect(res.body[0].club).toEqual({ name: 'Padel Arena Paris', slug: 'padel-arena-paris' });
  });

  it('renvoie joueurs, club, sport, terrain et isMe', async () => {
    prismaMock.matchPlayer.findMany.mockResolvedValue([
      {
        confirmation: 'PENDING', team: 2, ratingAfter: null,
        match: {
          id: 'm1', status: 'PENDING', sets: [[6, 4], [6, 3]],
          playedAt: new Date('2026-06-20T16:30:00Z'), winningTeam: 1, competitive: false,
          confirmDeadline: new Date('2026-06-23T16:30:00Z'), reservationId: 'r1',
          club: { name: 'Padel Arena Paris' },
          sport: { name: 'Padel' },
          reservation: { resource: { name: 'Court 2' } },
          players: [
            { userId: 'u1', team: 2, user: { firstName: 'Emil', lastName: 'Norvilede' } },
            { userId: 'u2', team: 2, user: { firstName: 'Marie', lastName: 'Durand' } },
            { userId: 'u3', team: 1, user: { firstName: 'Paul', lastName: 'Roy' } },
            { userId: 'u4', team: 1, user: { firstName: 'Lea', lastName: 'Martin' } },
          ],
          _count: { comments: 0 },
        },
      },
    ] as any);
    const res = await request(app).get('/api/me/matches').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body[0]).toEqual(expect.objectContaining({
      matchId: 'm1',
      competitive: false,
      club: { name: 'Padel Arena Paris' },
      sport: { name: 'Padel' },
      resource: { name: 'Court 2' },
    }));
    expect(res.body[0].players).toEqual(expect.arrayContaining([
      expect.objectContaining({ userId: 'u1', team: 2, firstName: 'Emil', lastName: 'Norvilede', isMe: true }),
      expect.objectContaining({ userId: 'u2', team: 2, firstName: 'Marie', lastName: 'Durand', isMe: false }),
    ]));
  });

  it('expose confirmDeadline + confirmation par joueur', async () => {
    prismaMock.matchPlayer.findMany.mockResolvedValue([
      {
        confirmation: 'PENDING', team: 2, ratingAfter: null,
        match: {
          id: 'm3', status: 'PENDING', sets: [[6, 4], [6, 3]],
          playedAt: new Date('2026-06-20T16:30:00Z'), winningTeam: 1, competitive: true,
          confirmDeadline: new Date('2026-06-23T16:30:00Z'), reservationId: 'r1',
          club: { name: 'Padel Arena Paris' }, sport: { name: 'Padel' },
          reservation: { resource: { name: 'Court 2' } },
          players: [
            { userId: 'u1', team: 2, confirmation: 'PENDING', user: { firstName: 'Emil', lastName: 'N' } },
            { userId: 'u2', team: 2, confirmation: 'CONFIRMED', user: { firstName: 'Marie', lastName: 'D' } },
            { userId: 'u3', team: 1, confirmation: 'PENDING', user: { firstName: 'Paul', lastName: 'R' } },
            { userId: 'u4', team: 1, confirmation: 'CONFIRMED', user: { firstName: 'Lea', lastName: 'M' } },
          ],
          _count: { comments: 0 },
        },
      },
    ] as any);
    const res = await request(app).get('/api/me/matches').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body[0].confirmDeadline).toBe('2026-06-23T16:30:00.000Z');
    expect(res.body[0].players).toEqual(expect.arrayContaining([
      expect.objectContaining({ userId: 'u2', confirmation: 'CONFIRMED' }),
      expect.objectContaining({ userId: 'u3', confirmation: 'PENDING' }),
    ]));
  });

  it('resource = null si le match n a pas de réservation', async () => {
    prismaMock.matchPlayer.findMany.mockResolvedValue([
      {
        confirmation: 'CONFIRMED', team: 1, ratingAfter: 6.2,
        match: {
          id: 'm2', status: 'CONFIRMED', sets: [[6, 0], [6, 0]],
          playedAt: new Date('2026-06-15T10:00:00Z'), winningTeam: 1,
          confirmDeadline: new Date('2026-06-18T10:00:00Z'), reservationId: null,
          club: { name: 'Padel Arena Paris' }, sport: { name: 'Padel' },
          reservation: null,
          players: [
            { userId: 'u1', team: 1, user: { firstName: 'Emil', lastName: 'N' } },
            { userId: 'u2', team: 1, user: { firstName: 'A', lastName: 'B' } },
            { userId: 'u3', team: 2, user: { firstName: 'C', lastName: 'D' } },
            { userId: 'u4', team: 2, user: { firstName: 'E', lastName: 'F' } },
          ],
          _count: { comments: 3 },
        },
      },
    ] as any);
    const res = await request(app).get('/api/me/matches').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body[0].resource).toBeNull();
    expect(res.body[0].ratingAfter).toBe(6.2);
    expect(res.body[0].commentCount).toBe(3);
  });
});

describe('PATCH /api/me — preferredSportId', () => {
  it('PATCH /api/me enregistre preferredSportId après vérif du sport', async () => {
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel', published: true } as any);
    prismaMock.user.update.mockResolvedValue({ id: 'u1', preferredSport: { id: 'sport-padel', key: 'padel', name: 'Padel' } } as any);
    const res = await request(app).patch('/api/me')
      .set('Authorization', `Bearer ${token()}`).send({ preferredSportId: 'sport-padel' });
    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ preferredSportId: 'sport-padel' }),
    }));
  });

  it('PATCH /api/me rejette un preferredSportId inconnu', async () => {
    prismaMock.sport.findUnique.mockResolvedValue(null);
    const res = await request(app).patch('/api/me')
      .set('Authorization', `Bearer ${token()}`).send({ preferredSportId: 'sport-xxx' });
    expect(res.status).toBe(400);
  });

  it('PATCH /api/me efface le sport préféré avec null', async () => {
    prismaMock.user.update.mockResolvedValue({ id: 'u1', preferredSport: null } as any);
    const res = await request(app).patch('/api/me')
      .set('Authorization', `Bearer ${token()}`).send({ preferredSportId: null });
    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ preferredSportId: null }),
    }));
  });
});

describe('GET /api/me/clubs', () => {
  it('expose accentColor par club géré (carte Gestion de Mon Palova, tuile teintée à la marque du club)', async () => {
    prismaMock.clubMember.findMany.mockResolvedValue([
      { role: 'OWNER', club: { id: 'club-demo', slug: 'padel-arena-paris', name: 'Padel Arena Paris', accentColor: '#5e93da' } },
    ] as any);
    const res = await request(app).get('/api/me/clubs').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      { clubId: 'club-demo', slug: 'padel-arena-paris', name: 'Padel Arena Paris', role: 'OWNER', accentColor: '#5e93da' },
    ]);
  });
});

describe('POST /api/me/password', () => {
  it('refuse sans token (401)', async () => {
    const res = await request(app).post('/api/me/password').send({ currentPassword: 'a', newPassword: 'b' });
    expect(res.status).toBe(401);
  });

  it('change le mot de passe avec le bon mot de passe actuel', async () => {
    const current = await bcrypt.hash('oldpass123', 10);
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', email: 'u@x.fr', password: current, tokenVersion: 0 } as any);
    let storedHash = '';
    prismaMock.user.update.mockImplementation((args: any) => { storedHash = args.data.password; return Promise.resolve({}) as any; });

    const res = await request(app).post('/api/me/password').set('Authorization', `Bearer ${token()}`)
      .send({ currentPassword: 'oldpass123', newPassword: 'newpass456' });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'u1' } }));
    // Le nouveau mot de passe est bien stocké hashé (jamais en clair).
    expect(storedHash).not.toBe('newpass456');
    expect(await bcrypt.compare('newpass456', storedHash)).toBe(true);
    // La session de l'appelant survit : le cookie est reposé avec le jeton frais.
    expect((res.headers['set-cookie'] as unknown as string[]).some((c) => c.startsWith(`pv_session=${res.body.token};`))).toBe(true);
  });

  // Un JWT volé restait valide 7 j après que la victime ait changé son mot de passe : le
  // geste de remédiation évident ne coupait rien. /auth/reset-password le faisait déjà.
  it('révoque les sessions ouvertes (tokenVersion++) et purge le cache d identité', async () => {
    const current = await bcrypt.hash('oldpass123', 10);
    // Le jeton de test ne porte pas de tokenVersion : le mock doit rendre 0, sinon c'est
    // authMiddleware qui refuse (401) avant même d'atteindre la route.
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', email: 'u@x.fr', password: current, tokenVersion: 0 } as any);
    prismaMock.user.update.mockResolvedValue({} as any);

    const res = await request(app).post('/api/me/password').set('Authorization', `Bearer ${token()}`)
      .send({ currentPassword: 'oldpass123', newPassword: 'newpass456' });

    expect(res.status).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'u1' },
      data: expect.objectContaining({ tokenVersion: 1 }),
    }));
    expect(mockInvalidateAuth).toHaveBeenCalledWith('u1');
  });

  // …mais l'appelant ne doit pas se déconnecter lui-même en sécurisant son compte.
  it('rend un jeton frais portant le nouveau tokenVersion', async () => {
    const current = await bcrypt.hash('oldpass123', 10);
    // Le jeton de test ne porte pas de tokenVersion : le mock doit rendre 0, sinon c'est
    // authMiddleware qui refuse (401) avant même d'atteindre la route.
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', email: 'u@x.fr', password: current, tokenVersion: 0 } as any);
    prismaMock.user.update.mockResolvedValue({} as any);

    const res = await request(app).post('/api/me/password').set('Authorization', `Bearer ${token()}`)
      .send({ currentPassword: 'oldpass123', newPassword: 'newpass456' });

    expect(typeof res.body.token).toBe('string');
    const decoded = jwt.verify(res.body.token, process.env.JWT_SECRET!) as { id: string; tokenVersion: number };
    expect(decoded.id).toBe('u1');
    expect(decoded.tokenVersion).toBe(1);
  });

  it('rejette un mot de passe actuel incorrect (401 INVALID_PASSWORD)', async () => {
    const current = await bcrypt.hash('oldpass123', 10);
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', password: current } as any);
    const res = await request(app).post('/api/me/password').set('Authorization', `Bearer ${token()}`)
      .send({ currentPassword: 'wrongpass', newPassword: 'newpass456' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('INVALID_PASSWORD');
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('rejette un nouveau mot de passe trop court (400)', async () => {
    const current = await bcrypt.hash('oldpass123', 10);
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', password: current } as any);
    const res = await request(app).post('/api/me/password').set('Authorization', `Bearer ${token()}`)
      .send({ currentPassword: 'oldpass123', newPassword: 'court' });
    expect(res.status).toBe(400);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('rejette un currentPassword non-string sans planter (400)', async () => {
    const current = await bcrypt.hash('oldpass123', 10);
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', password: current } as any);
    const res = await request(app).post('/api/me/password').set('Authorization', `Bearer ${token()}`)
      .send({ currentPassword: 12345, newPassword: 'newpass456' });
    expect(res.status).toBe(400);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('rejette un nouveau mot de passe identique à l\'actuel (400 SAME_PASSWORD)', async () => {
    const current = await bcrypt.hash('oldpass123', 10);
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', password: current } as any);
    const res = await request(app).post('/api/me/password').set('Authorization', `Bearer ${token()}`)
      .send({ currentPassword: 'oldpass123', newPassword: 'oldpass123' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('SAME_PASSWORD');
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });
});

describe('Account deletion routes', () => {
  beforeEach(() => { getDeletionSummary.mockReset(); deleteAccount.mockReset(); });

  it('GET /api/me/account-deletion-summary → 200', async () => {
    getDeletionSummary.mockResolvedValue({ blockingClubs: [], futureReservations: 1, activeSubscriptions: 0, balances: [] });
    const res = await request(app).get('/api/me/account-deletion-summary').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body.futureReservations).toBe(1);
    expect(getDeletionSummary).toHaveBeenCalledWith('u1');
  });

  it('DELETE /api/me sans mot de passe → 400', async () => {
    const res = await request(app).delete('/api/me').set('Authorization', `Bearer ${token()}`).send({});
    expect(res.status).toBe(400);
  });

  it('DELETE /api/me mauvais mot de passe → 401', async () => {
    deleteAccount.mockRejectedValue(new Error('INVALID_PASSWORD'));
    const res = await request(app).delete('/api/me').set('Authorization', `Bearer ${token()}`).send({ password: 'x' });
    expect(res.status).toBe(401);
  });

  it('DELETE /api/me unique OWNER → 409 OWNS_CLUB', async () => {
    deleteAccount.mockRejectedValue(Object.assign(new Error('OWNS_CLUB'), { clubs: ['Club A'] }));
    const res = await request(app).delete('/api/me').set('Authorization', `Bearer ${token()}`).send({ password: 'password123' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('OWNS_CLUB');
    expect(res.body.clubs).toEqual(['Club A']);
  });

  it('DELETE /api/me succès → 200 ok:true', async () => {
    deleteAccount.mockResolvedValue({ ok: true });
    const res = await request(app).delete('/api/me').set('Authorization', `Bearer ${token()}`).send({ password: 'password123' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(deleteAccount).toHaveBeenCalledWith('u1', 'password123');
  });
});

describe('GET /api/me/matches/to-record', () => {
  it('401 sans token', async () => {
    const res = await request(app).get('/api/me/matches/to-record');
    expect(res.status).toBe(401);
  });

  it('renvoie la liste des matchs à saisir', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([{
      id: 'r1',
      startTime: new Date('2026-06-10T18:00:00Z'),
      endTime: new Date('2026-06-10T19:30:00Z'),
      resource: {
        name: 'Court 1', attributes: { format: 'DOUBLE' },
        clubSport: { sport: { key: 'padel', name: 'Padel' } },
        club: { slug: 'arena', name: 'Padel Arena', timezone: 'Europe/Paris' },
      },
      participants: [
        { userId: 'u1', isOrganizer: true, team: 1, slot: 0, user: { firstName: 'A', lastName: 'A', avatarUrl: null } },
        { userId: 'u2', isOrganizer: false, team: 1, slot: 1, user: { firstName: 'B', lastName: 'B', avatarUrl: null } },
        { userId: 'u3', isOrganizer: false, team: 2, slot: 0, user: { firstName: 'C', lastName: 'C', avatarUrl: null } },
        { userId: 'u4', isOrganizer: false, team: 2, slot: 1, user: { firstName: 'D', lastName: 'D', avatarUrl: null } },
      ],
      matches: [],
    }] as any);
    const res = await request(app).get('/api/me/matches/to-record').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].reservationId).toBe('r1');
    expect(res.body[0].players).toHaveLength(4);
  });
});

describe('GET /api/me/matches/to-confirm', () => {
  it('401 sans token', async () => {
    const res = await request(app).get('/api/me/matches/to-confirm');
    expect(res.status).toBe(401);
  });

  it('renvoie la liste des matchs en attente de ma confirmation', async () => {
    prismaMock.matchPlayer.findMany.mockResolvedValue([{
      match: {
        id: 'm1', playedAt: new Date('2026-07-20T18:00:00Z'), sets: [[6, 4], [6, 2]],
        competitive: true, confirmDeadline: new Date('2026-07-23T18:00:00Z'),
        club: { slug: 'arena', name: 'Padel Arena', timezone: 'Europe/Paris' },
        reservation: { resource: { name: 'Court 1' } },
        players: [
          { userId: 'u1', team: 1, user: { firstName: 'Lucas', lastName: 'Moreau', avatarUrl: null } },
          { userId: 'u2', team: 1, user: { firstName: 'Jean', lastName: 'Dupont', avatarUrl: null } },
          { userId: 'u3', team: 2, user: { firstName: 'Celine', lastName: 'Barbier', avatarUrl: null } },
          { userId: 'u4', team: 2, user: { firstName: 'Melanie', lastName: 'Bernard', avatarUrl: null } },
        ],
      },
    }] as any);
    const res = await request(app).get('/api/me/matches/to-confirm').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].matchId).toBe('m1');
    expect(res.body[0].players).toHaveLength(4);
  });
});

describe('statut légal', () => {
  it('GET /profile expose legal { accepted, current } par document', async () => {
    prismaMock.user.findUnique.mockResolvedValue(PROFILE as any);
    prismaMock.legalAcceptance.findMany.mockResolvedValue([{ document: 'CGU', version: '2026-07-18' }] as any);
    prismaMock.clubMember.findFirst.mockResolvedValue(null);
    const res = await request(app).get('/api/me/profile').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body.legal.cgu.accepted).toBe('2026-07-18');
    expect(res.body.legal.privacy.accepted).toBeNull();
    expect(res.body.legal.cgvSaas).toBeUndefined();
  });

  it('POST /legal/accept écrit la version courante avec context update_banner', async () => {
    prismaMock.legalAcceptance.create.mockResolvedValue({ id: 'la1' } as any);
    const res = await request(app).post('/api/me/legal/accept')
      .set('Authorization', `Bearer ${token()}`).send({ document: 'CGU' });
    expect(res.status).toBe(200);
    expect(prismaMock.legalAcceptance.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'u1', document: 'CGU', context: 'update_banner' }),
    });
  });

  it('POST /legal/accept refuse un document inconnu', async () => {
    const res = await request(app).post('/api/me/legal/accept')
      .set('Authorization', `Bearer ${token()}`).send({ document: 'NIMPORTE' });
    expect(res.status).toBe(400);
  });

  it('POST /legal/accept avec clubId vérifie que l’appelant est OWNER de ce club', async () => {
    prismaMock.clubMember.findFirst.mockResolvedValue({ id: 'cm1' } as any);
    prismaMock.legalAcceptance.create.mockResolvedValue({ id: 'la2' } as any);
    const res = await request(app).post('/api/me/legal/accept')
      .set('Authorization', `Bearer ${token()}`).send({ document: 'CGV_SAAS', clubId: 'club-1' });
    expect(res.status).toBe(200);
    expect(prismaMock.clubMember.findFirst).toHaveBeenCalledWith({
      where: { userId: 'u1', clubId: 'club-1', role: 'OWNER' }, select: { id: true },
    });
    expect(prismaMock.legalAcceptance.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'u1', document: 'CGV_SAAS', context: 'admin_gate', clubId: 'club-1' }),
    });
  });

  it('POST /legal/accept ignore un clubId dont l’appelant n’est pas OWNER (accepte sans contexte club)', async () => {
    prismaMock.clubMember.findFirst.mockResolvedValue(null as any);
    prismaMock.legalAcceptance.create.mockResolvedValue({ id: 'la3' } as any);
    const res = await request(app).post('/api/me/legal/accept')
      .set('Authorization', `Bearer ${token()}`).send({ document: 'CGV_SAAS', clubId: 'club-1' });
    expect(res.status).toBe(200);
    expect(prismaMock.legalAcceptance.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ context: 'update_banner', clubId: null }),
    });
  });
});

describe('GET /api/me/export', () => {
  it('renvoie un JSON attaché avec les données du demandeur', async () => {
    prismaMock.user.findUnique.mockResolvedValue(PROFILE as any);
    prismaMock.legalAcceptance.findMany.mockResolvedValue([{ document: 'CGU', version: '2026-07-18' }] as any);
    const res = await request(app).get('/api/me/export').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('palova-mes-donnees.json');
    expect(res.body.legalAcceptances).toHaveLength(1);
    expect(res.body.profile.email).toBe('test@x.fr');
  });

  it('429 si un export a déjà été généré dans l\'heure', async () => {
    jest.spyOn(require('../../services/infra/rateLimit'), 'assertRateLimit').mockRejectedValueOnce(new Error('RATE_LIMITED'));
    const res = await request(app).get('/api/me/export').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(429);
  });
});

describe('GET /api/me/wallet', () => {
  it('401 sans token', async () => {
    const res = await request(app).get('/api/me/wallet');
    expect(res.status).toBe(401);
  });

  it("renvoie l'agrégat cross-club du service", async () => {
    prismaMock.subscription.findMany.mockResolvedValue([
      { id: 's1', status: 'ACTIVE', expiresAt: new Date('2027-01-01'), plan: { name: 'Illimité' },
        club: { slug: 'padel-arena-paris', name: 'Padel Arena Paris', accentColor: '#5e93da' } },
    ] as any);
    prismaMock.memberPackage.findMany.mockResolvedValue([] as any);

    const res = await request(app).get('/api/me/wallet').set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].club.slug).toBe('padel-arena-paris');
    expect(res.body[0].subscriptions).toHaveLength(1);
  });
});

describe('GET /api/me/memberships', () => {
  it('expose isFavorite et demande à Prisma le tri favoris d\'abord', async () => {
    prismaMock.clubMembership.findMany.mockResolvedValue([
      {
        isSubscriber: false, status: 'ACTIVE', isFavorite: true,
        club: {
          id: 'c-b', slug: 'b-club', name: 'B Club', city: null, description: null,
          accentColor: '#000', logoUrl: null, status: 'ACTIVE',
          clubSports: [], _count: { resources: 0 },
        },
      },
      {
        isSubscriber: false, status: 'ACTIVE', isFavorite: false,
        club: {
          id: 'c-a', slug: 'a-club', name: 'A Club', city: null, description: null,
          accentColor: '#000', logoUrl: null, status: 'ACTIVE',
          clubSports: [], _count: { resources: 0 },
        },
      },
    ] as any);

    const res = await request(app).get('/api/me/memberships').set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(200);
    expect(res.body.map((m: { clubId: string }) => m.clubId)).toEqual(['c-b', 'c-a']);
    expect(res.body[0].isFavorite).toBe(true);
    expect(res.body[1].isFavorite).toBe(false);
    expect(prismaMock.clubMembership.findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: [{ isFavorite: 'desc' }, { club: { name: 'asc' } }],
    }));
  });
});

describe('PUT /api/me/memberships/:clubId/favorite', () => {
  it('401 sans token', async () => {
    const res = await request(app).put('/api/me/memberships/club-demo/favorite').send({ favorite: true });
    expect(res.status).toBe(401);
  });

  it('coche le favori et renvoie le nouvel état', async () => {
    prismaMock.clubMembership.updateMany.mockResolvedValue({ count: 1 } as any);

    const res = await request(app).put('/api/me/memberships/club-demo/favorite')
      .set('Authorization', `Bearer ${token()}`).send({ favorite: true });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ clubId: 'club-demo', isFavorite: true });
    expect(prismaMock.clubMembership.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', clubId: 'club-demo' }, data: { isFavorite: true },
    });
  });

  it('décoche le favori', async () => {
    prismaMock.clubMembership.updateMany.mockResolvedValue({ count: 1 } as any);

    const res = await request(app).put('/api/me/memberships/club-demo/favorite')
      .set('Authorization', `Bearer ${token()}`).send({ favorite: false });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ clubId: 'club-demo', isFavorite: false });
  });

  it('400 si favorite absent ou non-booléen (updateMany jamais appelé)', async () => {
    const res = await request(app).put('/api/me/memberships/club-demo/favorite')
      .set('Authorization', `Bearer ${token()}`).send({});
    expect(res.status).toBe(400);

    const res2 = await request(app).put('/api/me/memberships/club-demo/favorite')
      .set('Authorization', `Bearer ${token()}`).send({ favorite: 'yes' });
    expect(res2.status).toBe(400);

    expect(prismaMock.clubMembership.updateMany).not.toHaveBeenCalled();
  });

  it("404 si l'appelant n'est pas membre de ce club (jamais l'adhésion d'un autre joueur)", async () => {
    prismaMock.clubMembership.updateMany.mockResolvedValue({ count: 0 } as any);

    const res = await request(app).put('/api/me/memberships/club-inconnu/favorite')
      .set('Authorization', `Bearer ${token()}`).send({ favorite: true });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('MEMBERSHIP_NOT_FOUND');
  });
});

describe('DELETE /api/me/memberships/:clubId', () => {
  it('401 sans token', async () => {
    const res = await request(app).delete('/api/me/memberships/club-demo');
    expect(res.status).toBe(401);
  });

  it('quitte le club (200 { ok: true })', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb1', status: 'ACTIVE' } as any);
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    prismaMock.clubMembership.delete.mockResolvedValue({} as any);
    prismaMock.$transaction.mockImplementation(((cb: any) => cb(prismaMock)) as any);

    const res = await request(app).delete('/api/me/memberships/club-demo')
      .set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(prismaMock.clubMembership.delete).toHaveBeenCalledWith({ where: { id: 'mb1' } });
  });

  it('409 MEMBER_IS_STAFF si le joueur détient un rôle staff', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb1', status: 'ACTIVE' } as any);
    prismaMock.clubMember.findUnique.mockResolvedValue({ role: 'OWNER' } as any);
    prismaMock.$transaction.mockImplementation(((cb: any) => cb(prismaMock)) as any);

    const res = await request(app).delete('/api/me/memberships/club-demo')
      .set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('MEMBER_IS_STAFF');
  });

  // La route n'a aucune garde de rôle club et reçoit le clubId du client : c'est ici que se
  // joue le refus, pas dans l'UI. Un blocage effacé par « quitter puis réserver » serait un
  // contournement complet de la sanction du club.
  it('409 MEMBERSHIP_BLOCKED si le club a bloqué le joueur', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb1', status: 'BLOCKED' } as any);

    const res = await request(app).delete('/api/me/memberships/club-demo')
      .set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('MEMBERSHIP_BLOCKED');
    expect(prismaMock.clubMembership.delete).not.toHaveBeenCalled();
  });

  it('404 MEMBERSHIP_NOT_FOUND si le joueur n’est pas membre de ce club', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);

    const res = await request(app).delete('/api/me/memberships/club-inconnu')
      .set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('MEMBERSHIP_NOT_FOUND');
  });
});
