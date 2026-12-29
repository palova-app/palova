import request from 'supertest';
import path from 'path';
import fs from 'fs';
import sharp from 'sharp';

// Redirige SUPPORT_DIR vers un dossier temporaire — même patron que
// admin.club-logo.routes.test.ts pour UPLOADS_DIR/LOGOS_DIR.
jest.mock('../../utils/uploads', () => {
  const fsm = require('fs'); const pathm = require('path'); const osm = require('os');
  const actual = jest.requireActual('../../utils/uploads');
  const PRIVATE_UPLOADS_DIR = fsm.mkdtempSync(pathm.join(osm.tmpdir(), 'palova-support-'));
  const SUPPORT_DIR = pathm.join(PRIVATE_UPLOADS_DIR, 'support');
  fsm.mkdirSync(SUPPORT_DIR, { recursive: true });
  return { ...actual, PRIVATE_UPLOADS_DIR, SUPPORT_DIR, ensureUploadDirs: () => fsm.mkdirSync(SUPPORT_DIR, { recursive: true }) };
});

import app from '../../app';
import { SUPPORT_DIR } from '../../utils/uploads';
import { signAttachment } from '../../services/platform/supportAttachment';

const NAME_PNG = '0123456789abcdef0123456789abcdef.png';
const NAME_PDF = 'fedcba9876543210fedcba9876543210.pdf';

describe('GET /api/support/attachments/:name', () => {
  it('404 sans signature', async () => {
    expect((await request(app).get(`/api/support/attachments/${NAME_PNG}`)).status).toBe(404);
  });

  it('404 avec une signature fausse', async () => {
    expect((await request(app).get(`/api/support/attachments/${NAME_PNG}?t=nimportequoi`)).status).toBe(404);
  });

  it('404 sur un fichier signé mais absent du disque (purgé)', async () => {
    const sig = signAttachment(NAME_PNG);
    expect((await request(app).get(`/api/support/attachments/${NAME_PNG}?t=${sig}`)).status).toBe(404);
  });

  it('sert une image en inline avec le bon Content-Type', async () => {
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: { r: 0, g: 0, b: 0 } } }).png().toBuffer();
    fs.writeFileSync(path.join(SUPPORT_DIR, NAME_PNG), png);
    const sig = signAttachment(NAME_PNG);

    const res = await request(app).get(`/api/support/attachments/${NAME_PNG}?t=${sig}`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['content-disposition']).toContain('inline');
  });

  it('sert un PDF en pièce jointe forcée, jamais rendu en ligne', async () => {
    fs.writeFileSync(path.join(SUPPORT_DIR, NAME_PDF), Buffer.from('%PDF-1.4\n'));
    const sig = signAttachment(NAME_PDF);

    const res = await request(app).get(`/api/support/attachments/${NAME_PDF}?t=${sig}`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain('attachment');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
