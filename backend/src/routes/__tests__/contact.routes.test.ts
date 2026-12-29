import request from 'supertest';
import express from 'express';

const mockCreatePublicInquiry = jest.fn();
jest.mock('../../services/platform/support.service', () => ({
  SupportService: jest.fn().mockImplementation(() => ({ createPublicInquiry: mockCreatePublicInquiry })),
}));
// La limitation de débit a sa propre suite ; ici on teste la route, pas Redis.
jest.mock('../../middleware/rateLimit', () => ({
  rateLimit: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

const mockSaveSupportAttachments = jest.fn();
jest.mock('../../services/platform/supportAttachment', () => ({
  ...jest.requireActual('../../services/platform/supportAttachment'),
  saveSupportAttachments: (...a: unknown[]) => mockSaveSupportAttachments(...a),
}));

import contactRouter from '../contact';

const app = express();
app.use(express.json());
app.use('/api/contact', contactRouter);

const VALID = { name: 'Camille Rey', email: 'cam@club.fr', club: 'Padel Riviera', message: 'Bonjour, je gère un club.' };

beforeEach(() => {
  jest.clearAllMocks();
  mockSaveSupportAttachments.mockResolvedValue([]);
});

describe('POST /api/contact', () => {
  it('200 et transmet la demande', async () => {
    mockCreatePublicInquiry.mockResolvedValue({ number: 12 });
    const res = await request(app).post('/api/contact').send(VALID);
    expect(res.status).toBe(200);
    expect(mockCreatePublicInquiry).toHaveBeenCalledWith(expect.objectContaining({ email: 'cam@club.fr' }), []);
  });

  // ⚠️ Le pot de miel répond 200 SANS envoyer : un 4xx apprendrait au robot que le piège existe,
  // et il lui suffirait de vider le champ au coup suivant.
  it('pot de miel rempli → 200 muet, rien n’est transmis', async () => {
    const res = await request(app).post('/api/contact').send({ ...VALID, website: 'http://spam.example' });
    expect(res.status).toBe(200);
    expect(mockCreatePublicInquiry).not.toHaveBeenCalled();
  });

  // Signes de robot (contactSpam.ts) : un seul → la demande part, marquée ; deux → 200 muet.
  it('formulaire normal (chrono > 3 s) → transmis sans aucun signe', async () => {
    mockCreatePublicInquiry.mockResolvedValue({ number: 13 });
    await request(app).post('/api/contact').send({ ...VALID, elapsedMs: '45000' });
    expect(mockCreatePublicInquiry).toHaveBeenCalledWith(expect.objectContaining({ spamSignals: [] }), []);
  });

  it('un seul signe (lien dans le message) → transmis, marqué', async () => {
    mockCreatePublicInquiry.mockResolvedValue({ number: 14 });
    await request(app).post('/api/contact').send({ ...VALID, elapsedMs: '45000', message: 'Notre site : https://padel-riviera.fr' });
    expect(mockCreatePublicInquiry).toHaveBeenCalledWith(
      expect.objectContaining({ spamSignals: ['lien dans le message'] }), [],
    );
  });

  // Le cas reçu le 2026-12-07 : adresse jetable + lien de téléchargement.
  it('adresse jetable + lien → 200 muet, rien n’est transmis', async () => {
    const res = await request(app).post('/api/contact').send({
      name: 'Jean Exemple', email: 'jean.exemple9239@lemail.my.id', elapsedMs: '20000',
      message: 'Pouvez-vous ouvrir un accès ? Les détails sont ici : https://dropshare.online/fr/sw/palova',
    });
    expect(res.status).toBe(200);
    expect(mockCreatePublicInquiry).not.toHaveBeenCalled();
    expect(mockSaveSupportAttachments).not.toHaveBeenCalled();
  });

  it('envoyé sans le formulaire + lien → écarté', async () => {
    const res = await request(app).post('/api/contact').send({ ...VALID, message: 'Voir www.exemple.com svp' });
    expect(res.status).toBe(200);
    expect(mockCreatePublicInquiry).not.toHaveBeenCalled();
  });

  it('400 sur saisie invalide', async () => {
    mockCreatePublicInquiry.mockRejectedValue(new Error('VALIDATION_ERROR'));
    const res = await request(app).post('/api/contact').send({ ...VALID, message: 'court' });
    expect(res.status).toBe(400);
  });

  it('503 si ni GitHub ni l’e-mail de repli ne répondent', async () => {
    mockCreatePublicInquiry.mockRejectedValue(new Error('SUPPORT_UNAVAILABLE'));
    const res = await request(app).post('/api/contact').send(VALID);
    expect(res.status).toBe(503);
  });

  // ⚠️ Route PUBLIQUE : un `req.body` étalé laisserait un appelant injecter ce qu'il veut dans
  // le payload du ticket. Les champs sont lus un à un.
  it('ne lit QUE les champs attendus', async () => {
    mockCreatePublicInquiry.mockResolvedValue({ number: null });
    await request(app).post('/api/contact').send({ ...VALID, isSuperAdmin: true, labels: ['bug'] });
    expect(mockCreatePublicInquiry).toHaveBeenCalledWith({
      name: VALID.name, email: VALID.email, club: VALID.club, message: VALID.message,
      spamSignals: ['envoyé sans afficher le formulaire'],
    }, []);
  });

  describe('pièces jointes', () => {
    it('transmet les pièces jointes réencodées à createPublicInquiry', async () => {
      mockSaveSupportAttachments.mockResolvedValue([{ url: 'https://x/a.png?t=y', kind: 'image', label: 'a.png' }]);
      mockCreatePublicInquiry.mockResolvedValue({ number: 1 });

      const res = await request(app).post('/api/contact')
        .field('name', VALID.name).field('email', VALID.email).field('club', VALID.club).field('message', VALID.message)
        .attach('files', Buffer.from('fake-bytes'), { filename: 'a.png', contentType: 'image/png' });

      expect(res.status).toBe(200);
      expect(mockSaveSupportAttachments).toHaveBeenCalledWith([expect.objectContaining({ originalname: 'a.png' })]);
      expect(mockCreatePublicInquiry).toHaveBeenCalledWith(
        expect.objectContaining({ email: VALID.email }),
        [{ url: 'https://x/a.png?t=y', kind: 'image', label: 'a.png' }],
      );
    });

    it('pot de miel rempli + fichier joint → 200 muet, AUCUN fichier traité', async () => {
      const res = await request(app).post('/api/contact')
        .field('name', VALID.name).field('email', VALID.email).field('message', VALID.message)
        .field('website', 'http://spam.example')
        .attach('files', Buffer.from('x'), { filename: 'a.png', contentType: 'image/png' });

      expect(res.status).toBe(200);
      expect(mockSaveSupportAttachments).not.toHaveBeenCalled();
      expect(mockCreatePublicInquiry).not.toHaveBeenCalled();
    });

    it('4 fichiers → 400 TOO_MANY_ATTACHMENTS', async () => {
      let r = request(app).post('/api/contact').field('name', VALID.name).field('email', VALID.email).field('message', VALID.message);
      for (let i = 0; i < 4; i++) r = r.attach('files', Buffer.from('x'), { filename: `f${i}.png`, contentType: 'image/png' });
      const res = await r;
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('TOO_MANY_ATTACHMENTS');
    });

    it('type rejeté par saveSupportAttachments → 400 ATTACHMENT_TYPE_REJECTED', async () => {
      mockSaveSupportAttachments.mockRejectedValue(new Error('ATTACHMENT_TYPE_REJECTED'));
      const res = await request(app).post('/api/contact')
        .field('name', VALID.name).field('email', VALID.email).field('message', VALID.message)
        .attach('files', Buffer.from('x'), { filename: 'a.txt', contentType: 'text/plain' });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('ATTACHMENT_TYPE_REJECTED');
    });
  });
});
