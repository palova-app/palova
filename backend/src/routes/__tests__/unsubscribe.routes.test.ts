import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import app from '../../app';
import { unsubscribeToken } from '../../services/infra/unsubscribeToken';

describe('GET /api/unsubscribe', () => {
  beforeEach(() => jest.clearAllMocks());

  it('token valide → opt-out CLUB_MESSAGES/EMAIL + page de confirmation', async () => {
    prismaMock.notificationPreference.upsert.mockResolvedValue({} as never);
    const res = await request(app).get(`/api/unsubscribe?token=${unsubscribeToken('u1')}`);
    expect(res.status).toBe(200);
    expect(res.text).toContain('désinscrit');
    expect(prismaMock.notificationPreference.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_category_channel: { userId: 'u1', category: 'CLUB_MESSAGES', channel: 'EMAIL' } },
      create: expect.objectContaining({ enabled: false }),
      update: { enabled: false },
    }));
  });

  it('action=resubscribe → enabled true', async () => {
    prismaMock.notificationPreference.upsert.mockResolvedValue({} as never);
    const res = await request(app).get(`/api/unsubscribe?token=${unsubscribeToken('u1')}&action=resubscribe`);
    expect(res.status).toBe(200);
    expect(prismaMock.notificationPreference.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: { enabled: true } }));
  });

  it('token invalide → 400 sans écriture', async () => {
    const res = await request(app).get('/api/unsubscribe?token=xxx');
    expect(res.status).toBe(400);
    expect(prismaMock.notificationPreference.upsert).not.toHaveBeenCalled();
  });

  it('cat=offers → coupe CLUB_OFFERS (email), pas CLUB_MESSAGES', async () => {
    prismaMock.notificationPreference.upsert.mockResolvedValue({} as never);
    const res = await request(app).get(`/api/unsubscribe?token=${unsubscribeToken('u1')}&cat=offers`);
    expect(res.status).toBe(200);
    expect(prismaMock.notificationPreference.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_category_channel: { userId: 'u1', category: 'CLUB_OFFERS', channel: 'EMAIL' } },
    }));
  });

  it('cat=offers + action=resubscribe → réactive CLUB_OFFERS', async () => {
    prismaMock.notificationPreference.upsert.mockResolvedValue({} as never);
    const res = await request(app).get(`/api/unsubscribe?token=${unsubscribeToken('u1')}&cat=offers&action=resubscribe`);
    expect(res.status).toBe(200);
    expect(prismaMock.notificationPreference.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_category_channel: { userId: 'u1', category: 'CLUB_OFFERS', channel: 'EMAIL' } },
      update: { enabled: true },
    }));
  });

  // ⚠️ `broadcast.service` pose `List-Unsubscribe-Post: List-Unsubscribe=One-Click` sur chaque
  // diffusion : Gmail/Yahoo envoient donc un POST, jamais un GET. Sans route POST, le clic
  // « Se désabonner » de leur interface tombe sur un 404 et l'abonné reste inscrit.
  it('POST (un clic depuis Gmail/Yahoo) → 200 et opt-out enregistré', async () => {
    prismaMock.notificationPreference.upsert.mockResolvedValue({} as never);
    const res = await request(app)
      .post(`/api/unsubscribe?token=${unsubscribeToken('u1')}`)
      .type('form')
      .send('List-Unsubscribe=One-Click');
    expect(res.status).toBe(200);
    expect(prismaMock.notificationPreference.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_category_channel: { userId: 'u1', category: 'CLUB_MESSAGES', channel: 'EMAIL' } },
      update: { enabled: false },
    }));
  });

  // Un POST ne doit JAMAIS réabonner : `action=resubscribe` vient d'un bouton de notre page de
  // confirmation (donc d'un GET humain). L'honorer en POST laisserait un one-click mal formé
  // ré-inscrire quelqu'un qui vient de demander l'inverse.
  it('POST action=resubscribe → désinscrit quand même, jamais l’inverse', async () => {
    prismaMock.notificationPreference.upsert.mockResolvedValue({} as never);
    const res = await request(app)
      .post(`/api/unsubscribe?token=${unsubscribeToken('u1')}&action=resubscribe`)
      .type('form')
      .send('List-Unsubscribe=One-Click');
    expect(res.status).toBe(200);
    expect(prismaMock.notificationPreference.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: { enabled: false },
    }));
  });

  it('POST avec un token invalide → 400 sans écriture', async () => {
    const res = await request(app).post('/api/unsubscribe?token=xxx').type('form').send('List-Unsubscribe=One-Click');
    expect(res.status).toBe(400);
    expect(prismaMock.notificationPreference.upsert).not.toHaveBeenCalled();
  });
});
