import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import app from '../../app';
import { prospectToken } from '../../services/prospect/prospectToken';

describe('POST /api/invite/visit', () => {
  beforeEach(() => jest.clearAllMocks());

  it('code valide → 200 { prospectId } et visite enregistrée', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue({ id: 'p1', firstVisitAt: null } as never);
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);

    const res = await request(app).post('/api/invite/visit').send({ code: 'K7M2QX' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ prospectId: 'p1', demoSlug: null });
    expect(prismaMock.prospectClub.update).toHaveBeenCalled();
  });

  it('code inconnu → 404 INVALID_CODE', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(null as never);
    const res = await request(app).post('/api/invite/visit').send({ code: 'K7M2QX' });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'INVALID_CODE' });
  });

  it('la route est publique (aucun Authorization requis)', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(null as never);
    const res = await request(app).post('/api/invite/visit').send({ code: 'K7M2QX' });
    expect(res.status).not.toBe(401);
  });

  // ⚠️ Le user-agent vient du CORPS, pas de l'en-tête : l'appelant est le middleware Next,
  // côté serveur — l'en-tête de cette requête-ci serait celui de `fetch`, jamais celui du
  // visiteur. C'est le premier indice qui trahit un antivirus de messagerie.
  it('enregistre le user-agent relayé par le proxy', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue({ id: 'p1', firstVisitAt: null } as never);
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);

    const res = await request(app)
      .post('/api/invite/visit')
      .send({ code: 'K7M2QX', userAgent: 'Barracuda Link Protect' });

    expect(res.status).toBe(200);
    const arg = prismaMock.prospectClub.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.lastUserAgent).toBe('Barracuda Link Protect');
  });
});

describe('POST /api/invite/seen', () => {
  beforeEach(() => jest.clearAllMocks());

  it('enregistre le battement de présence du prospect', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue({ id: 'p1', firstHumanVisitAt: null } as never);
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);

    const res = await request(app).post('/api/invite/seen').send({ prospectId: 'p1' });

    expect(res.status).toBe(204);
    const arg = prismaMock.prospectClub.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.humanVisitCount).toEqual({ increment: 1 });
  });

  // ⚠️ 204 aussi sur un id inconnu : c'est un battement de fond, jamais une réponse que le
  // navigateur exploite. Un 404 ferait rougir la console d'un visiteur dont le cookie a
  // survécu à la purge de son prospect.
  it('prospect inconnu → 204 quand même, sans écriture', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(null as never);
    const res = await request(app).post('/api/invite/seen').send({ prospectId: 'fantome' });
    expect(res.status).toBe(204);
    expect(prismaMock.prospectClub.update).not.toHaveBeenCalled();
  });

  it('corps vide → 204, aucune requête', async () => {
    const res = await request(app).post('/api/invite/seen').send({});
    expect(res.status).toBe(204);
    expect(prismaMock.prospectClub.findUnique).not.toHaveBeenCalled();
  });
});

describe('GET /api/invite/stop', () => {
  beforeEach(() => jest.clearAllMocks());

  it('token valide → 200, prospect désinscrit', async () => {
    prismaMock.prospectClub.updateMany.mockResolvedValue({ count: 1 } as never);
    const res = await request(app).get(`/api/invite/stop?token=${prospectToken('p1')}`);
    expect(res.status).toBe(200);
    expect(res.text).toContain('ne recevrez plus');
    expect(prismaMock.prospectClub.updateMany).toHaveBeenCalledWith({
      where: { id: 'p1' }, data: { status: 'UNSUBSCRIBED' },
    });
  });

  it('token invalide → 400 sans écriture', async () => {
    const res = await request(app).get('/api/invite/stop?token=xxx');
    expect(res.status).toBe(400);
    expect(prismaMock.prospectClub.updateMany).not.toHaveBeenCalled();
  });

  // ⚠️ Dernière page qu'un club démarché voit de nous : sans expéditeur ni adresse de réponse,
  // elle ressemble à un formulaire de spammeur. Et `noindex` parce qu'elle porte un token.
  it('la page de sortie nous identifie et donne un contact', async () => {
    prismaMock.prospectClub.updateMany.mockResolvedValue({ count: 1 } as never);
    const res = await request(app).get(`/api/invite/stop?token=${prospectToken('p1')}`);
    expect(res.text).toContain('Palova');
    expect(res.text).toContain('contact@palova.fr');
    expect(res.text).toContain('noindex');
  });

  // ⚠️ Le mail annonce `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058) : Gmail
  // et Yahoo envoient alors un POST, jamais un GET, quand l'abonné clique « Se désabonner »
  // dans leur interface. Une route en GET seul répond 404 à ce POST — la désinscription
  // échoue en silence, et c'est précisément le signal que ces fournisseurs pénalisent.
  it('POST (un clic depuis Gmail/Yahoo) → 200, prospect désinscrit', async () => {
    prismaMock.prospectClub.updateMany.mockResolvedValue({ count: 1 } as never);
    const res = await request(app)
      .post(`/api/invite/stop?token=${prospectToken('p1')}`)
      .type('form')
      .send('List-Unsubscribe=One-Click');
    expect(res.status).toBe(200);
    expect(prismaMock.prospectClub.updateMany).toHaveBeenCalledWith({
      where: { id: 'p1' }, data: { status: 'UNSUBSCRIBED' },
    });
  });

  it('POST avec un token invalide → 400 sans écriture', async () => {
    const res = await request(app).post('/api/invite/stop?token=xxx').type('form').send('List-Unsubscribe=One-Click');
    expect(res.status).toBe(400);
    expect(prismaMock.prospectClub.updateMany).not.toHaveBeenCalled();
  });
});

describe('POST /api/invite/demo-request', () => {
  beforeEach(() => jest.clearAllMocks());

  it('adresse valide → 200 { prospectId }', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(null as never);
    prismaMock.prospectClub.create.mockResolvedValue({ id: 'n1' } as never);
    const res = await request(app).post('/api/invite/demo-request')
      .send({ email: 'gerant@club.fr', club: 'TC Exemple', via: 'instagram' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ prospectId: 'n1' });
  });

  it('adresse illisible → 400 INVALID_EMAIL', async () => {
    const res = await request(app).post('/api/invite/demo-request').send({ email: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'INVALID_EMAIL' });
  });

  // Pot de miel : 200 sans rien écrire (un 4xx apprendrait au robot que le piège existe).
  it('pot de miel rempli → 200 sans prospect, rien d’écrit', async () => {
    const res = await request(app).post('/api/invite/demo-request')
      .send({ email: 'robot@spam.fr', website: 'http://x' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ prospectId: null });
    expect(prismaMock.prospectClub.create).not.toHaveBeenCalled();
  });

  it('les champs non textuels sont ignorés, pas relayés', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(null as never);
    prismaMock.prospectClub.create.mockResolvedValue({ id: 'n1' } as never);
    await request(app).post('/api/invite/demo-request').send({ email: 'a@b.fr', club: { $ne: 1 }, via: ['x'] });
    const data = prismaMock.prospectClub.create.mock.calls[0]![0]!.data as Record<string, unknown>;
    expect(data).toMatchObject({ name: 'a@b.fr', source: 'reseaux' });
  });
});
