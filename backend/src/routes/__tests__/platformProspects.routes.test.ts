import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
// ⚠️ Sans ce mock, `campaignMailerReady()` est faux dans l'environnement de test (aucun
// CAMPAIGN_SMTP_*) et tout envoi rend NOT_CONFIGURED : on testerait l'environnement, pas la route.
jest.mock('../../services/prospect/campaignMailer', () => ({
  campaignMailerReady: jest.fn(() => true),
  sendCampaignMail: jest.fn(async () => undefined),
}));

import app from '../../app';

const SECRET = process.env.JWT_SECRET!;
if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant dans l environnement de test (.env)');
const tokenFor = (id: string) => jwt.sign({ id, email: `${id}@x.fr` }, SECRET, { expiresIn: '1h' });
const superToken = tokenFor('super-1');
const auth = (r: request.Test) => r.set('Authorization', `Bearer ${superToken}`);

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as never);
  // ⚠️ `deliver` RÉSERVE le prospect avant d'envoyer (`updateMany` conditionnel) : sans ce
  // défaut, `claim.count` lit `undefined` et la route répond 500.
  prismaMock.prospectClub.updateMany.mockResolvedValue({ count: 1 } as never);
});

describe('GET /api/platform/prospects', () => {
  it('rend la liste et l’état de la campagne', async () => {
    prismaMock.prospectClub.findMany.mockResolvedValue([{ id: 'p1', name: 'A' }] as never);
    prismaMock.prospectCampaign.findUnique.mockResolvedValue({ id: 'campaign', running: false } as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);

    const res = await auth(request(app).get('/api/platform/prospects'));
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.campaign).toBeDefined();
  });

  it('sans super-admin → 403', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: false } as never);
    const res = await auth(request(app).get('/api/platform/prospects'));
    expect(res.status).toBe(403);
  });
});

// ⚠️ Le SEUL déclencheur d'envoi du produit depuis le 2026-09-01 : aucun cron ne cadence plus
// la prospection, ces lettres partent sous le nom d'Emil et ne se rattrapent pas.
describe('POST /api/platform/prospects/send', () => {
  it('envoie le lot demandé et rend le compte rendu', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(
      { id: 'campaign', running: true, dailyQuota: 20, bounceTotal: 0, suspendedAt: null } as never,
    );
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(null as never);

    const res = await auth(request(app).post('/api/platform/prospects/send').send({ count: 3 }));

    expect(res.status).toBe(200);
    expect(res.body.requested).toBe(3);
    expect(res.body.stoppedBy).toBe('DONE');
  });

  it('sans super-admin → 403, rien n’est tenté', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: false } as never);
    const res = await auth(request(app).post('/api/platform/prospects/send').send({ count: 3 }));
    expect(res.status).toBe(403);
    expect(prismaMock.prospectClub.findFirst).not.toHaveBeenCalled();
  });

  it('sans nombre → un seul mail, jamais tout le lot', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(
      { id: 'campaign', running: true, dailyQuota: 20, bounceTotal: 0, suspendedAt: null } as never,
    );
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(null as never);

    const res = await auth(request(app).post('/api/platform/prospects/send').send({}));
    expect(res.body.requested).toBe(1);
  });
});

// ⚠️ Le geste ciblé : avec /prospects/send, le SEUL autre déclencheur d'envoi du produit.
describe('POST /api/platform/prospects/:id/send', () => {
  it('envoie le premier email au prospect désigné', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(
      { id: 'campaign', running: true, dailyQuota: 20, bounceTotal: 0, suspendedAt: null } as never,
    );
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findUnique.mockResolvedValue(
      { id: 'p1', name: 'Padel Altitude', email: 'contact@pa.fr', code: 'K7M2QX', demoClubId: null, status: 'TO_SEND', followUpAt: null } as never,
    );
    prismaMock.prospectClub.update.mockResolvedValue({} as never);

    const res = await auth(request(app).post('/api/platform/prospects/p1/send').send({ kind: 'FIRST' }));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ outcome: 'SENT' });
  });

  it('un genre inconnu → 400', async () => {
    const res = await auth(request(app).post('/api/platform/prospects/p1/send').send({ kind: 'BOTH' }));
    expect(res.status).toBe(400);
  });

  it('un prospect déjà envoyé refuse un second premier envoi → 409', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(
      { id: 'campaign', running: true, dailyQuota: 20, bounceTotal: 0, suspendedAt: null } as never,
    );
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findUnique.mockResolvedValue(
      { id: 'p1', name: 'Padel Altitude', email: 'contact@pa.fr', code: 'K7M2QX', demoClubId: null, status: 'SENT', followUpAt: null } as never,
    );

    const res = await auth(request(app).post('/api/platform/prospects/p1/send').send({ kind: 'FIRST' }));
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'PROSPECT_NOT_ELIGIBLE' });
  });

  it('sans super-admin → 403, rien n’est tenté', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: false } as never);
    const res = await auth(request(app).post('/api/platform/prospects/p1/send').send({ kind: 'FIRST' }));
    expect(res.status).toBe(403);
    expect(prismaMock.prospectClub.findUnique).not.toHaveBeenCalled();
  });
});

describe('GET /api/platform/prospects/:id/mails', () => {
  it('rend les deux lettres de ce prospect', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(
      { id: 'p1', name: 'Padel Altitude', code: 'K7M2QX', demoClubId: null } as never,
    );

    const res = await auth(request(app).get('/api/platform/prospects/p1/mails'));

    expect(res.status).toBe(200);
    // ⚠️ Le club est nommé dans le CORPS de la lettre d'ouverture, pas dans son objet : depuis le
    // 2026-09-12 celui-ci est le même pour tous, parce qu'un nom de club tombe après la coupe des
    // ~35 caractères d'un téléphone. La relance, elle, le garde dans son objet.
    expect(res.body.first.text).toContain('Padel Altitude');
    expect(res.body.followUp.subject).toContain('Padel Altitude');
    expect(res.body.first.html).toContain('<!doctype html>');
  });

  it('prospect inconnu → 404', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(null as never);
    const res = await auth(request(app).get('/api/platform/prospects/nope/mails'));
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'PROSPECT_NOT_FOUND' });
  });

  it('sans super-admin → 403, rien n’est composé', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: false } as never);
    const res = await auth(request(app).get('/api/platform/prospects/p1/mails'));
    expect(res.status).toBe(403);
    expect(prismaMock.prospectClub.findUnique).not.toHaveBeenCalled();
  });
});

describe('POST /api/platform/prospects/import', () => {
  it('rend le compte des créés / exclus / doublons', async () => {
    prismaMock.prospectClub.findMany.mockResolvedValue([] as never);
    prismaMock.prospectClub.createMany.mockResolvedValue({ count: 1 } as never);

    const res = await auth(request(app).post('/api/platform/prospects/import').send({
      source: 'liste-53',
      rows: [{ name: 'Padel Altitude', email: 'contact@pa.fr' }],
    }));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ created: 1, excluded: 0, duplicates: 0 });
  });

  it('un corps sans lignes → 400 VALIDATION_ERROR', async () => {
    const res = await auth(request(app).post('/api/platform/prospects/import').send({ source: 'x', rows: [] }));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'VALIDATION_ERROR' });
  });
});

describe('POST /api/platform/prospects/campaign', () => {
  it('action=pause arrête la campagne', async () => {
    prismaMock.prospectCampaign.upsert.mockResolvedValue({ id: 'campaign', running: false } as never);
    const res = await auth(request(app).post('/api/platform/prospects/campaign').send({ action: 'pause' }));
    expect(res.status).toBe(200);
    expect(prismaMock.prospectCampaign.upsert).toHaveBeenCalled();
  });

  it('action inconnue → 400', async () => {
    const res = await auth(request(app).post('/api/platform/prospects/campaign').send({ action: 'boum' }));
    expect(res.status).toBe(400);
  });
});

describe('PATCH /api/platform/prospects/:id', () => {
  it('met à jour le statut', async () => {
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1', status: 'REPLIED' } as never);
    const res = await auth(request(app).patch('/api/platform/prospects/p1').send({ status: 'REPLIED' }));
    expect(res.status).toBe(200);
    expect(prismaMock.prospectClub.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { status: 'REPLIED' } });
  });

  it('un champ totalement inconnu échoue plutôt que de répondre 200 sans rien écrire', async () => {
    const res = await auth(request(app).patch('/api/platform/prospects/p1').send({ bogus: 'x' }));
    expect(res.status).toBe(400);
    expect(prismaMock.prospectClub.update).not.toHaveBeenCalled();
  });

  it('écrit le carnet en un seul appel', async () => {
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);
    const res = await auth(request(app).patch('/api/platform/prospects/p1').send({
      contactName: 'Marc Dubois', contactPhone: '05 61 00 00 00',
      callbackAt: '2026-09-10T09:00:00.000Z', note: 'Rappeler le mardi',
    }));

    expect(res.status).toBe(200);
    const arg = prismaMock.prospectClub.update.mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(arg.data.contactName).toBe('Marc Dubois');
    expect(arg.data.note).toBe('Rappeler le mardi');
  });

  // ⚠️ La garde de type protège du même défaut que le champ inconnu : un client qui envoie
  // autre chose qu'un texte doit échouer, pas écrire n'importe quoi.
  it('un champ du carnet mal typé → 400, rien n’est écrit', async () => {
    const res = await auth(request(app).patch('/api/platform/prospects/p1').send({ contactPhone: 42 }));
    expect(res.status).toBe(400);
    expect(prismaMock.prospectClub.update).not.toHaveBeenCalled();
  });
});
