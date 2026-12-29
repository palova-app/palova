import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

// Les uploads écrivent dans un tmpdir (jamais dans le dossier du repo pendant les tests) —
// même pattern que admin.sponsors.routes.test.ts, adapté à COURTS_DIR.
jest.mock('../../utils/uploads', () => {
  const fsm = require('fs');
  const pathm = require('path');
  const osm = require('os');
  const actual = jest.requireActual('../../utils/uploads');
  const UPLOADS_DIR = fsm.mkdtempSync(pathm.join(osm.tmpdir(), 'palova-courts-'));
  const COURTS_DIR = pathm.join(UPLOADS_DIR, 'courts');
  return {
    ...actual,
    UPLOADS_DIR,
    COURTS_DIR,
    ensureUploadDirs: () => fsm.mkdirSync(COURTS_DIR, { recursive: true }),
  };
});

import { COURTS_DIR } from '../../utils/uploads';
import app from '../../app';

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant dans l environnement de test (.env)');
const token = () => jwt.sign({ id: 'u1', email: 'owner@x.fr' }, process.env.JWT_SECRET!);

describe('admin resources routes — fiche vitrine', () => {
  // requireClubMember('ADMIN') : u1 est ADMIN de club-1 par défaut.
  beforeEach(() => {
    prismaMock.clubMember.findUnique.mockResolvedValue({ userId: 'u1', clubId: 'club-1', role: 'ADMIN' } as any);
  });

  it('PATCH /resources/:id accepte description et sponsorId', async () => {
    prismaMock.resource.findUnique.mockResolvedValue({
      id: 'r1', clubId: 'club-1', openHour: 8, closeHour: 22, price: 25,
    } as any);
    prismaMock.sponsor.findUnique.mockResolvedValue({ clubId: 'club-1' } as any);
    prismaMock.resource.update.mockResolvedValue({ id: 'r1', description: 'Central', sponsorId: 'sponsor-1' } as any);

    const res = await request(app)
      .patch('/api/clubs/club-1/admin/resources/r1')
      .set('Authorization', `Bearer ${token()}`)
      .send({ description: 'Central', sponsorId: 'sponsor-1' });

    expect(res.status).toBe(200);
    expect(res.body.description).toBe('Central');
  });

  describe('POST /resources/:id/photo', () => {
    let PNG: Buffer;
    beforeAll(async () => {
      PNG = await sharp({ create: { width: 4, height: 4, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toBuffer();
    });

    it('rejette un fichier dont le contenu réel n’est pas une image supportée (400)', async () => {
      const res = await request(app)
        .post('/api/clubs/club-1/admin/resources/r1/photo')
        .set('Authorization', `Bearer ${token()}`)
        .attach('photo', Buffer.from('pas une image'), { filename: 'court.gif', contentType: 'image/gif' });

      expect(res.status).toBe(400);
    });

    it('enregistre la photo et renvoie la ressource mise à jour', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({
        id: 'r1', clubId: 'club-1', openHour: 8, closeHour: 22, price: 25, photoUrl: null,
      } as any);
      prismaMock.resource.update.mockResolvedValue({ id: 'r1', photoUrl: '/uploads/courts/r1-1.png' } as any);

      const res = await request(app)
        .post('/api/clubs/club-1/admin/resources/r1/photo')
        .set('Authorization', `Bearer ${token()}`)
        .attach('photo', PNG, { filename: 'court.png', contentType: 'image/png' });

      expect(res.status).toBe(200);
      const written = path.join(COURTS_DIR, path.basename(prismaMock.resource.update.mock.calls[0][0].data.photoUrl as string));
      expect(fs.existsSync(written)).toBe(true);
    });
  });
});
