import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant dans l environnement de test (.env)');
const token = () => jwt.sign({ id: 'u1', email: 'owner@x.fr' }, process.env.JWT_SECRET!);
const auth = { Authorization: `Bearer ${token()}` };
const base = '/api/clubs/club-demo/admin';

beforeEach(() => {
  prismaMock.clubMember.findUnique.mockResolvedValue({ userId: 'u1', clubId: 'club-demo', role: 'OWNER' } as any);
});

describe('admin — pages de contenu', () => {
  it('GET /pages sans token → 401', async () => {
    const res = await request(app).get(`${base}/pages`);
    expect(res.status).toBe(401);
  });

  it('GET /pages → 200 liste', async () => {
    prismaMock.clubPage.findMany.mockResolvedValue([] as any);
    const res = await request(app).get(`${base}/pages`).set(auth);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('PUT /pages/:kind → 200 (upsert)', async () => {
    prismaMock.clubPage.upsert.mockResolvedValue({ id: 'p1', kind: 'CGV' } as any);
    const res = await request(app).put(`${base}/pages/CGV`).set(auth).send({ bodyMarkdown: '# Mes CGV', published: true });
    expect(res.status).toBe(200);
    const arg = (prismaMock.clubPage.upsert as jest.Mock).mock.calls[0][0];
    expect(arg.where).toEqual({ clubId_kind: { clubId: 'club-demo', kind: 'CGV' } });
  });

  it('PUT /pages/:kind type inconnu → 400', async () => {
    const res = await request(app).put(`${base}/pages/BADKIND`).set(auth).send({ bodyMarkdown: '# x' });
    expect(res.status).toBe(400);
  });

  it('PUT /pages/:kind markdown vide → 400', async () => {
    const res = await request(app).put(`${base}/pages/CGV`).set(auth).send({ bodyMarkdown: '   ' });
    expect(res.status).toBe(400);
  });

  it('GET /pages/:kind/template → 200 markdown', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      name: 'Padel Arena', legalEntityName: 'Padel Arena SAS', legalForm: 'SAS', siret: '1', vatNumber: null,
      legalRepresentative: 'C', legalEmail: 'c@a.fr', legalPhone: null, address: '12 rue', city: 'Lyon',
    } as any);
    const res = await request(app).get(`${base}/pages/MENTIONS_LEGALES/template`).set(auth);
    expect(res.status).toBe(200);
    expect(typeof res.body.bodyMarkdown).toBe('string');
    expect(res.body.bodyMarkdown).toContain('Padel Arena SAS');
  });
});

describe('admin — FAQ', () => {
  it('GET /faq → 200 liste', async () => {
    prismaMock.clubFaqItem.findMany.mockResolvedValue([] as any);
    const res = await request(app).get(`${base}/faq`).set(auth);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('POST /faq → 201', async () => {
    prismaMock.clubFaqItem.findFirst.mockResolvedValue(null as any);
    prismaMock.clubFaqItem.create.mockResolvedValue({ id: 'f1' } as any);
    const res = await request(app).post(`${base}/faq`).set(auth).send({ question: 'Q ?', answerMarkdown: 'A' });
    expect(res.status).toBe(201);
  });

  it('POST /faq question vide → 400', async () => {
    const res = await request(app).post(`${base}/faq`).set(auth).send({ question: '  ', answerMarkdown: 'A' });
    expect(res.status).toBe(400);
  });

  it('PATCH /faq/reorder → 200', async () => {
    prismaMock.$transaction.mockResolvedValue([] as any);
    const res = await request(app).patch(`${base}/faq/reorder`).set(auth).send({ orderedIds: ['a', 'b'] });
    expect(res.status).toBe(200);
  });

  it('PATCH /faq/reorder sans tableau → 400', async () => {
    const res = await request(app).patch(`${base}/faq/reorder`).set(auth).send({ orderedIds: 'nope' });
    expect(res.status).toBe(400);
  });

  it('DELETE /faq/:id introuvable → 404', async () => {
    prismaMock.clubFaqItem.findUnique.mockResolvedValue(null as any);
    const res = await request(app).delete(`${base}/faq/inconnu`).set(auth);
    expect(res.status).toBe(404);
  });
});

// Club complet pour le contexte d'aide (HELP_CONTEXT_SELECT) : loadHelpContext lit
// clubSports.map(...), un fixture tronqué comme { id, name, slug } fait planter en 500.
const helpContextClub = {
  id: 'club-demo', name: 'Padel Arena', slug: 'arena', timezone: 'Europe/Paris',
  publicBookingDays: 7, memberBookingDays: 14,
  bookingReleaseMode: 'DAY_AT_HOUR', publicReleaseHour: 8, memberReleaseHour: 7,
  bookingQuotas: null, offPeakHours: null,
  cancellationCutoffHours: 24, playerChangeCutoffHours: 0,
  refundOnCancelWithinCutoff: true, requireOnlinePayment: false, stripeAccountStatus: 'NONE',
  levelSystemEnabled: true,
  legalEmail: 'c@a.fr', legalPhone: null, contactEmail: null, contactPhone: null, openingHoursText: null,
  clubSports: [],
};

const mockHelpFacts = () => {
  prismaMock.packageTemplate.count.mockResolvedValue(0);
  prismaMock.subscriptionPlan.count.mockResolvedValue(0);
  prismaMock.coach.count.mockResolvedValue(0);
  prismaMock.clubEvent.count.mockResolvedValue(0);
};

describe('admin — surcharge du socle', () => {
  it('GET /faq/socle → 200 liste avec état', async () => {
    prismaMock.club.findUnique.mockResolvedValue(helpContextClub as any);
    mockHelpFacts();
    prismaMock.clubFaqItem.findMany.mockResolvedValue([] as any);
    const res = await request(app).get(`${base}/faq/socle`).set(auth);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.find((e: any) => e.id === 'fenetre').state).toBe('PALOVA');
  });

  it('PUT /faq/socle/:socleId enregistre une réécriture', async () => {
    prismaMock.club.findUnique.mockResolvedValue(helpContextClub as any);
    mockHelpFacts();
    prismaMock.clubFaqItem.upsert.mockResolvedValue({ id: 'o1' } as any);
    const res = await request(app).put(`${base}/faq/socle/remboursement`).set(auth)
      .send({ answerMarkdown: 'Aucun remboursement.', published: true });
    expect(res.status).toBe(200);
    const arg = (prismaMock.clubFaqItem.upsert as jest.Mock).mock.calls[0][0];
    expect(arg.where).toEqual({ clubId_socleId: { clubId: 'club-demo', socleId: 'remboursement' } });
  });

  it('PUT /faq/socle/:socleId avec published=false masque', async () => {
    prismaMock.club.findUnique.mockResolvedValue(helpContextClub as any);
    mockHelpFacts();
    prismaMock.clubFaqItem.upsert.mockResolvedValue({ id: 'o1' } as any);
    const res = await request(app).put(`${base}/faq/socle/fenetre`).set(auth).send({ published: false });
    expect(res.status).toBe(200);
  });

  it('DELETE /faq/socle/:socleId rend la main à Palova', async () => {
    prismaMock.clubFaqItem.deleteMany.mockResolvedValue({ count: 1 } as any);
    const res = await request(app).delete(`${base}/faq/socle/fenetre`).set(auth);
    expect(res.status).toBe(200);
    expect((prismaMock.clubFaqItem.deleteMany as jest.Mock).mock.calls[0][0]).toEqual({ where: { clubId: 'club-demo', socleId: 'fenetre' } });
  });

  it('refuse un socleId inconnu', async () => {
    const res = await request(app).put(`${base}/faq/socle/inconnu-xyz`).set(auth).send({ published: false });
    expect(res.status).toBe(400);
  });

  it('répond 403 au STAFF', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue({ userId: 'u1', clubId: 'club-demo', role: 'STAFF' } as any);
    const res = await request(app).put(`${base}/faq/socle/fenetre`).set(auth).send({ published: false });
    expect(res.status).toBe(403);
  });
});
