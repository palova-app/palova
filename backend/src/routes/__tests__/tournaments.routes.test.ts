import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';

// Mock StripeService avant tout import de l'app (hoist garanti par jest.mock).
jest.mock('../../services/caisse/stripe.service', () => {
  const createRegistrationPaymentIntent = jest.fn().mockResolvedValue({ clientSecret: 'cs_reg_payment' });
  const createRegistrationSetupIntent   = jest.fn().mockResolvedValue({ clientSecret: 'cs_reg_setup' });
  return {
    StripeService: jest.fn().mockImplementation(() => ({
      createRegistrationPaymentIntent,
      createRegistrationSetupIntent,
    })),
  };
});

// La route contact-referee délègue à la messagerie : on la stubbe (gardes DM testées chez elle).
// ⚠️ Ce bloc DOIT rester avant `import app` (comme le mock Stripe ci-dessus) : `import app`
// charge en cascade `services/chat/moderation.service.ts`, qui importe le vrai MessagingService —
// la factory de mock doit donc être enregistrée AVANT que ce require ne s'exécute.
const getOrCreateConversation = jest.fn();
jest.mock('../../services/chat/messaging.service', () => ({
  MessagingService: jest.fn().mockImplementation(() => ({ getOrCreateConversation })),
}));

import app from '../../app';
import { TournamentService } from '../../services/tournament/tournament.service';
import { StripeService } from '../../services/caisse/stripe.service';
const stripeInstance = new (StripeService as any)();
const createRegistrationPaymentIntent = stripeInstance.createRegistrationPaymentIntent as jest.Mock;
const createRegistrationSetupIntent   = stripeInstance.createRegistrationSetupIntent   as jest.Mock;

const SECRET = process.env.JWT_SECRET!;
if (!SECRET) throw new Error('JWT_SECRET manquant dans l environnement de test (.env)');

const token1 = jwt.sign({ id: 'user-1', email: 'u@x.fr' }, SECRET, { expiresIn: '1h' });
const token2 = jwt.sign({ id: 'user-2', email: 'u2@x.fr' }, SECRET, { expiresIn: '1h' });

beforeEach(() => {
  createRegistrationPaymentIntent.mockClear();
  createRegistrationSetupIntent.mockClear();
  getOrCreateConversation.mockClear();
  // Défaut pour resolveLegalRevision (Lot C, cgvRevisionId) : pas de page CGV publiée →
  // repli sur le modèle Palova, dont le rendu nécessite les champs d'identité légale du club.
  prismaMock.clubPage.findFirst.mockResolvedValue(null as any);
  prismaMock.club.findUnique.mockResolvedValue({
    id: 'club-1', name: 'Padel Arena', legalEntityName: 'Arena SAS', legalForm: 'SAS',
    siret: '123', vatNumber: null, legalRepresentative: 'Cam', legalEmail: 'c@a.fr',
    legalPhone: null, address: '12 rue', city: 'Paris',
  } as any);
  prismaMock.clubPageRevision.upsert.mockResolvedValue({ id: 'rev-default' } as any);
});

// ---------------------------------------------------------------------------
// POST /api/tournaments/:id/register → { registration, payment }
// ---------------------------------------------------------------------------
describe('POST /api/tournaments/:id/register', () => {
  it('201 — renvoie { registration, payment }', async () => {
    const spy = jest.spyOn(TournamentService.prototype, 'register').mockResolvedValue({
      registration: { id: 'reg-1', status: 'CONFIRMED', paymentStatus: 'NONE' },
      payment: null,
    } as any);

    const res = await request(app)
      .post('/api/tournaments/tourn-1/register')
      .set('Authorization', `Bearer ${token1}`)
      .send({ partnerUserId: 'user-2' });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('registration');
    expect(res.body).toHaveProperty('payment');
    spy.mockRestore();
  });

  it('201 — renvoie payment avec mode quand paiement requis', async () => {
    const spy = jest.spyOn(TournamentService.prototype, 'register').mockResolvedValue({
      registration: { id: 'reg-1', status: 'CONFIRMED', paymentStatus: 'DUE' },
      payment: { mode: 'payment' },
    } as any);

    const res = await request(app)
      .post('/api/tournaments/tourn-1/register')
      .set('Authorization', `Bearer ${token1}`)
      .send({ partnerUserId: 'user-2' });

    expect(res.status).toBe(201);
    expect(res.body.payment).toEqual({ mode: 'payment' });
    spy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// POST /api/tournaments/:id/registrations/:regId/intent
// ---------------------------------------------------------------------------
describe('POST /api/tournaments/:id/registrations/:regId/intent', () => {
  it('401 sans token', async () => {
    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-1/intent');
    expect(res.status).toBe(401);
  });

  it('404 si l\'inscription n\'existe pas', async () => {
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-x/intent')
      .set('Authorization', `Bearer ${token1}`);
    expect(res.status).toBe(404);
  });

  it('403 si l\'inscription n\'appartient pas à l\'appelant', async () => {
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({
      captainUserId: 'autre-user',
      status: 'CONFIRMED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      tournament: { clubId: 'club-1', entryFee: 15, club: { stripeAccountId: 'acct_1' } },
    } as any);

    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-1/intent')
      .set('Authorization', `Bearer ${token1}`);

    expect(res.status).toBe(403);
  });

  it('409 NOT_PAYABLE si paymentStatus !== DUE', async () => {
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({
      captainUserId: 'user-1',
      status: 'CONFIRMED',
      paymentStatus: 'PAID',
      paymentDeadline: new Date(Date.now() + 600_000),
      tournament: { clubId: 'club-1', entryFee: 15, club: { stripeAccountId: 'acct_1' } },
    } as any);

    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-1/intent')
      .set('Authorization', `Bearer ${token1}`);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('NOT_PAYABLE');
  });

  it('409 LEGAL_INFO_INCOMPLETE si le socle légal du club est incomplet (assertCanSellOnline)', async () => {
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({
      captainUserId: 'user-1',
      status: 'CONFIRMED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      tournament: { clubId: 'club-1', entryFee: 15, club: { stripeAccountId: 'acct_1' } },
    } as any);
    createRegistrationPaymentIntent.mockRejectedValueOnce(new Error('LEGAL_INFO_INCOMPLETE'));

    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-1/intent')
      .set('Authorization', `Bearer ${token1}`)
      .send({ cgvAccepted: true });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'LEGAL_INFO_INCOMPLETE' });
  });

  it('200 — CONFIRMED DUE → PaymentIntent + clientSecret + stripeAccountId', async () => {
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({
      captainUserId: 'user-1',
      status: 'CONFIRMED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      tournament: { clubId: 'club-1', entryFee: 15, club: { stripeAccountId: 'acct_1' } },
    } as any);

    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-1/intent')
      .set('Authorization', `Bearer ${token1}`)
      .send({ cgvAccepted: true });

    expect(res.status).toBe(200);
    expect(res.body.clientSecret).toBe('cs_reg_payment');
    expect(res.body.stripeAccountId).toBe('acct_1');
    expect(res.body.type).toBe('payment');
    expect(createRegistrationPaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({ amountCents: 1500, kind: 'tournament' }),
    );
  });

  it('propage customerSessionClientSecret renvoyé par le service', async () => {
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({
      captainUserId: 'user-1',
      status: 'CONFIRMED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      tournament: { clubId: 'club-1', entryFee: 15, club: { stripeAccountId: 'acct_1' } },
    } as any);
    createRegistrationPaymentIntent.mockResolvedValueOnce({ clientSecret: 'cs_reg_payment', customerSessionClientSecret: 'cuss_reg' });

    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-1/intent')
      .set('Authorization', `Bearer ${token1}`)
      .send({ cgvAccepted: true });

    expect(res.status).toBe(200);
    expect(res.body.customerSessionClientSecret).toBe('cuss_reg');
  });

  it('400 AMOUNT_TOO_SMALL si entryFee donne < 50 centimes', async () => {
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({
      captainUserId: 'user-1',
      status: 'CONFIRMED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      tournament: { clubId: 'club-1', entryFee: 0.40, club: { stripeAccountId: 'acct_1' } },
    } as any);

    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-1/intent')
      .set('Authorization', `Bearer ${token1}`)
      .send({ cgvAccepted: true });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('AMOUNT_TOO_SMALL');
    expect(createRegistrationPaymentIntent).not.toHaveBeenCalled();
  });

  it('200 — WAITLISTED DUE → SetupIntent + stripeAccountId', async () => {
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({
      captainUserId: 'user-1',
      status: 'WAITLISTED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      tournament: { clubId: 'club-1', entryFee: 15, club: { stripeAccountId: 'acct_1' } },
    } as any);

    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-1/intent')
      .set('Authorization', `Bearer ${token1}`)
      .send({ cgvAccepted: true });

    expect(res.status).toBe(200);
    expect(res.body.clientSecret).toBe('cs_reg_setup');
    expect(res.body.type).toBe('setup');
    expect(createRegistrationSetupIntent).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'tournament' }),
    );
  });

  it('intent refuse sans cgvAccepted (400 CGV_NOT_ACCEPTED)', async () => {
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({
      captainUserId: 'user-1',
      status: 'CONFIRMED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      tournament: { clubId: 'club-1', entryFee: 15, club: { stripeAccountId: 'acct_1' } },
    } as any);

    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-1/intent')
      .set('Authorization', `Bearer ${token1}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('CGV_NOT_ACCEPTED');
    expect(prismaMock.tournamentRegistration.updateMany).not.toHaveBeenCalled();
    expect(createRegistrationPaymentIntent).not.toHaveBeenCalled();
  });

  it('intent horodate cgvAcceptedAt une seule fois (updateMany conditionnel)', async () => {
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({
      captainUserId: 'user-1',
      status: 'CONFIRMED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      tournament: { clubId: 'club-1', entryFee: 15, club: { stripeAccountId: 'acct_1' } },
    } as any);
    prismaMock.tournamentRegistration.updateMany.mockResolvedValue({ count: 1 });

    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-1/intent')
      .set('Authorization', `Bearer ${token1}`)
      .send({ cgvAccepted: true });

    expect(res.status).toBe(200);
    expect(prismaMock.tournamentRegistration.updateMany).toHaveBeenCalledWith({
      where: { id: 'reg-1', cgvAcceptedAt: null },
      data: { cgvAcceptedAt: expect.any(Date), cgvRevisionId: 'rev-default' },
    });
  });
});

// ---------------------------------------------------------------------------
// POST /api/tournaments/:id/registrations/:regId/confirm-payment
// ---------------------------------------------------------------------------
describe('POST /api/tournaments/:id/registrations/:regId/confirm-payment', () => {
  it('401 sans token', async () => {
    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-1/confirm-payment');
    expect(res.status).toBe(401);
  });

  it('400 VALIDATION_ERROR si stripePaymentIntentId absent', async () => {
    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-1/confirm-payment')
      .set('Authorization', `Bearer ${token1}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });

  // `[]` est truthy et `asString([])` rendait '' : le Payment était écrit avec un identifiant
  // Stripe vide, donc un remboursement ultérieur sautait Stripe et sortait du vrai cash.
  it('400 VALIDATION_ERROR si stripePaymentIntentId n est pas une chaîne', async () => {
    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-1/confirm-payment')
      .set('Authorization', `Bearer ${token1}`)
      .send({ stripePaymentIntentId: [] });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });

  // La route DOIT passer par la variante vérifiée : l'ancienne faisait confiance au body.
  it('200 — délègue à confirmRegistrationPaymentFromClient avec l appelant authentifié', async () => {
    const spy = jest.spyOn(TournamentService.prototype, 'confirmRegistrationPaymentFromClient').mockResolvedValue({
      id: 'reg-1', paymentStatus: 'PAID',
    } as any);
    const unsafe = jest.spyOn(TournamentService.prototype, 'confirmRegistrationPayment');

    const res = await request(app)
      .post('/api/tournaments/tourn-1/registrations/reg-1/confirm-payment')
      .set('Authorization', `Bearer ${token1}`)
      .send({ stripePaymentIntentId: 'pi_test_123' });

    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith('reg-1', 'user-1', 'pi_test_123');
    expect(unsafe).not.toHaveBeenCalled();
    expect(res.body.paymentStatus).toBe('PAID');
    spy.mockRestore();
    unsafe.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// GET /api/tournaments/:id/referee-contact
// ---------------------------------------------------------------------------
describe('GET /api/tournaments/:id/referee-contact', () => {
  it('401 sans token', async () => {
    const res = await request(app).get('/api/tournaments/t-1/referee-contact');
    expect(res.status).toBe(401);
  });

  it('rend tous les canaux ouverts', async () => {
    const gate = jest.spyOn(TournamentService.prototype, 'getRefereeContact')
      .mockResolvedValue({ messaging: true, phone: '06 12 34 56 78', email: null });

    const res = await request(app)
      .get('/api/tournaments/t-1/referee-contact')
      .set('Authorization', `Bearer ${token1}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ messaging: true, phone: '06 12 34 56 78', email: null });
    expect(gate).toHaveBeenCalledWith('t-1', 'user-1');
    gate.mockRestore();
  });

  it('409 quand le J/A n\'est pas joignable', async () => {
    const gate = jest.spyOn(TournamentService.prototype, 'getRefereeContact')
      .mockRejectedValue(new Error('REFEREE_NOT_CONTACTABLE'));

    const res = await request(app)
      .get('/api/tournaments/t-1/referee-contact')
      .set('Authorization', `Bearer ${token1}`);

    expect(res.status).toBe(409);
    gate.mockRestore();
  });

  // Lire un canal ne doit JAMAIS créer de conversation : seul le POST ouvre le DM.
  it('ne touche pas à la messagerie', async () => {
    const gate = jest.spyOn(TournamentService.prototype, 'getRefereeContact')
      .mockResolvedValue({ messaging: true, phone: null, email: null });

    const res = await request(app)
      .get('/api/tournaments/t-1/referee-contact')
      .set('Authorization', `Bearer ${token1}`);

    // Le 200 n'est pas décoratif : sans lui, une route disparue rendrait 404 et
    // « la messagerie n'a pas été appelée » serait vrai sans rien prouver.
    expect(res.status).toBe(200);
    expect(getOrCreateConversation).not.toHaveBeenCalled();
    gate.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// POST /api/tournaments/:id/contact-referee
// ---------------------------------------------------------------------------
describe('POST /api/tournaments/:id/contact-referee', () => {
  it('401 sans token', async () => {
    const res = await request(app).post('/api/tournaments/t1/contact-referee');
    expect(res.status).toBe(401);
  });

  it('200 — porte OK → délègue à la messagerie et renvoie la conversation', async () => {
    const spy = jest.spyOn(TournamentService.prototype, 'assertRefereeDmAllowed')
      .mockResolvedValue({ refereeUserId: 'u-ref', clubSlug: 'demo' });
    getOrCreateConversation.mockResolvedValue({ id: 'conv-1', other: { userId: 'u-ref' } });

    const res = await request(app)
      .post('/api/tournaments/t1/contact-referee')
      .set('Authorization', `Bearer ${token1}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe('conv-1');
    expect(getOrCreateConversation).toHaveBeenCalledWith('user-1', 'u-ref', 'demo');
    spy.mockRestore();
  });

  it('403 NOT_REGISTERED (réservé aux inscrits)', async () => {
    const spy = jest.spyOn(TournamentService.prototype, 'assertRefereeDmAllowed')
      .mockRejectedValue(new Error('NOT_REGISTERED'));
    const res = await request(app)
      .post('/api/tournaments/t1/contact-referee')
      .set('Authorization', `Bearer ${token1}`);
    expect(res.status).toBe(403);
    expect(getOrCreateConversation).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('409 REFEREE_NOT_CONTACTABLE', async () => {
    const spy = jest.spyOn(TournamentService.prototype, 'assertRefereeDmAllowed')
      .mockRejectedValue(new Error('REFEREE_NOT_CONTACTABLE'));
    const res = await request(app)
      .post('/api/tournaments/t1/contact-referee')
      .set('Authorization', `Bearer ${token1}`);
    expect(res.status).toBe(409);
    spy.mockRestore();
  });

  it('les gardes DM restent souveraines : DM_DISABLED relayé en 409', async () => {
    const spy = jest.spyOn(TournamentService.prototype, 'assertRefereeDmAllowed')
      .mockResolvedValue({ refereeUserId: 'u-ref', clubSlug: 'demo' });
    getOrCreateConversation.mockRejectedValue(new Error('DM_DISABLED'));
    const res = await request(app)
      .post('/api/tournaments/t1/contact-referee')
      .set('Authorization', `Bearer ${token1}`);
    expect(res.status).toBe(409);
    spy.mockRestore();
  });
});
