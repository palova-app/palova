import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';
import { EventService } from '../../services/event/event.service';
import { MessagingService } from '../../services/chat/messaging.service';

// Mock StripeService avant tout import de l'app (hoist garanti par jest.mock).
jest.mock('../../services/caisse/stripe.service', () => {
  const createRegistrationPaymentIntent = jest.fn().mockResolvedValue({ clientSecret: 'cs_ev_payment' });
  const createRegistrationSetupIntent   = jest.fn().mockResolvedValue({ clientSecret: 'cs_ev_setup' });
  return {
    StripeService: jest.fn().mockImplementation(() => ({
      createRegistrationPaymentIntent,
      createRegistrationSetupIntent,
    })),
  };
});

import { StripeService } from '../../services/caisse/stripe.service';
const stripeInstance = new (StripeService as any)();
const createRegistrationPaymentIntent = stripeInstance.createRegistrationPaymentIntent as jest.Mock;
const createRegistrationSetupIntent   = stripeInstance.createRegistrationSetupIntent   as jest.Mock;

const SECRET = process.env.JWT_SECRET!;
if (!SECRET) throw new Error('JWT_SECRET manquant dans l environnement de test (.env)');

const token1 = jwt.sign({ id: 'user-1', email: 'u@x.fr' }, SECRET, { expiresIn: '1h' });

beforeEach(() => {
  createRegistrationPaymentIntent.mockClear();
  createRegistrationSetupIntent.mockClear();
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
// POST /api/events/:id/register → { registration, payment }
// ---------------------------------------------------------------------------
describe('POST /api/events/:id/register', () => {
  it('201 — renvoie { registration, payment }', async () => {
    const spy = jest.spyOn(EventService.prototype, 'register').mockResolvedValue({
      registration: { id: 'ereg-1', status: 'CONFIRMED', paymentStatus: 'NONE' },
      payment: null,
    } as any);

    const res = await request(app)
      .post('/api/events/ev-1/register')
      .set('Authorization', `Bearer ${token1}`);

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('registration');
    expect(res.body).toHaveProperty('payment');
    spy.mockRestore();
  });

  it('201 — renvoie payment avec mode quand paiement requis', async () => {
    const spy = jest.spyOn(EventService.prototype, 'register').mockResolvedValue({
      registration: { id: 'ereg-1', status: 'CONFIRMED', paymentStatus: 'DUE' },
      payment: { mode: 'payment' },
    } as any);

    const res = await request(app)
      .post('/api/events/ev-1/register')
      .set('Authorization', `Bearer ${token1}`);

    expect(res.status).toBe(201);
    expect(res.body.payment).toEqual({ mode: 'payment' });
    spy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// POST /api/events/:id/registrations/:regId/intent
// ---------------------------------------------------------------------------
describe('POST /api/events/:id/registrations/:regId/intent', () => {
  it('401 sans token', async () => {
    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-1/intent');
    expect(res.status).toBe(401);
  });

  it('404 si l\'inscription n\'existe pas', async () => {
    prismaMock.eventRegistration.findUnique.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-x/intent')
      .set('Authorization', `Bearer ${token1}`);
    expect(res.status).toBe(404);
  });

  it('403 si l\'inscription n\'appartient pas à l\'appelant', async () => {
    prismaMock.eventRegistration.findUnique.mockResolvedValue({
      userId: 'autre-user',
      status: 'CONFIRMED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      event: { clubId: 'club-1', price: 12, club: { stripeAccountId: 'acct_1' } },
    } as any);

    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-1/intent')
      .set('Authorization', `Bearer ${token1}`);

    expect(res.status).toBe(403);
  });

  it('409 NOT_PAYABLE si paymentStatus !== DUE', async () => {
    prismaMock.eventRegistration.findUnique.mockResolvedValue({
      userId: 'user-1',
      status: 'CONFIRMED',
      paymentStatus: 'PAID',
      paymentDeadline: new Date(Date.now() + 600_000),
      event: { clubId: 'club-1', price: 12, club: { stripeAccountId: 'acct_1' } },
    } as any);

    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-1/intent')
      .set('Authorization', `Bearer ${token1}`);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('NOT_PAYABLE');
  });

  it('409 LEGAL_INFO_INCOMPLETE si le socle légal du club est incomplet (assertCanSellOnline)', async () => {
    prismaMock.eventRegistration.findUnique.mockResolvedValue({
      userId: 'user-1',
      status: 'CONFIRMED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      event: { clubId: 'club-1', price: 12, club: { stripeAccountId: 'acct_1' } },
    } as any);
    createRegistrationPaymentIntent.mockRejectedValueOnce(new Error('LEGAL_INFO_INCOMPLETE'));

    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-1/intent')
      .set('Authorization', `Bearer ${token1}`)
      .send({ cgvAccepted: true });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'LEGAL_INFO_INCOMPLETE' });
  });

  it('200 — CONFIRMED DUE → PaymentIntent + clientSecret + stripeAccountId', async () => {
    prismaMock.eventRegistration.findUnique.mockResolvedValue({
      userId: 'user-1',
      status: 'CONFIRMED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      event: { clubId: 'club-1', price: 12, club: { stripeAccountId: 'acct_1' } },
    } as any);

    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-1/intent')
      .set('Authorization', `Bearer ${token1}`)
      .send({ cgvAccepted: true });

    expect(res.status).toBe(200);
    expect(res.body.clientSecret).toBe('cs_ev_payment');
    expect(res.body.stripeAccountId).toBe('acct_1');
    expect(res.body.type).toBe('payment');
    expect(createRegistrationPaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({ amountCents: 1200, kind: 'event' }),
    );
  });

  it('propage customerSessionClientSecret renvoyé par le service', async () => {
    prismaMock.eventRegistration.findUnique.mockResolvedValue({
      userId: 'user-1',
      status: 'CONFIRMED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      event: { clubId: 'club-1', price: 12, club: { stripeAccountId: 'acct_1' } },
    } as any);
    createRegistrationPaymentIntent.mockResolvedValueOnce({ clientSecret: 'cs_ev_payment', customerSessionClientSecret: 'cuss_ev' });

    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-1/intent')
      .set('Authorization', `Bearer ${token1}`)
      .send({ cgvAccepted: true });

    expect(res.status).toBe(200);
    expect(res.body.customerSessionClientSecret).toBe('cuss_ev');
  });

  it('400 AMOUNT_TOO_SMALL si price donne < 50 centimes', async () => {
    prismaMock.eventRegistration.findUnique.mockResolvedValue({
      userId: 'user-1',
      status: 'CONFIRMED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      event: { clubId: 'club-1', price: 0.40, club: { stripeAccountId: 'acct_1' } },
    } as any);

    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-1/intent')
      .set('Authorization', `Bearer ${token1}`)
      .send({ cgvAccepted: true });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('AMOUNT_TOO_SMALL');
    expect(createRegistrationPaymentIntent).not.toHaveBeenCalled();
  });

  it('200 — WAITLISTED DUE → SetupIntent + stripeAccountId', async () => {
    prismaMock.eventRegistration.findUnique.mockResolvedValue({
      userId: 'user-1',
      status: 'WAITLISTED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      event: { clubId: 'club-1', price: 12, club: { stripeAccountId: 'acct_1' } },
    } as any);

    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-1/intent')
      .set('Authorization', `Bearer ${token1}`)
      .send({ cgvAccepted: true });

    expect(res.status).toBe(200);
    expect(res.body.clientSecret).toBe('cs_ev_setup');
    expect(res.body.type).toBe('setup');
    expect(createRegistrationSetupIntent).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'event' }),
    );
  });

  it('intent refuse sans cgvAccepted (400 CGV_NOT_ACCEPTED)', async () => {
    prismaMock.eventRegistration.findUnique.mockResolvedValue({
      userId: 'user-1',
      status: 'CONFIRMED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      event: { clubId: 'club-1', price: 12, club: { stripeAccountId: 'acct_1' } },
    } as any);

    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-1/intent')
      .set('Authorization', `Bearer ${token1}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('CGV_NOT_ACCEPTED');
    expect(prismaMock.eventRegistration.updateMany).not.toHaveBeenCalled();
    expect(createRegistrationPaymentIntent).not.toHaveBeenCalled();
  });

  it('intent horodate cgvAcceptedAt une seule fois (updateMany conditionnel)', async () => {
    prismaMock.eventRegistration.findUnique.mockResolvedValue({
      userId: 'user-1',
      status: 'CONFIRMED',
      paymentStatus: 'DUE',
      paymentDeadline: new Date(Date.now() + 600_000),
      event: { clubId: 'club-1', price: 12, club: { stripeAccountId: 'acct_1' } },
    } as any);
    prismaMock.eventRegistration.updateMany.mockResolvedValue({ count: 1 });

    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-1/intent')
      .set('Authorization', `Bearer ${token1}`)
      .send({ cgvAccepted: true });

    expect(res.status).toBe(200);
    expect(prismaMock.eventRegistration.updateMany).toHaveBeenCalledWith({
      where: { id: 'ereg-1', cgvAcceptedAt: null },
      data: { cgvAcceptedAt: expect.any(Date), cgvRevisionId: 'rev-default' },
    });
  });
});

// ---------------------------------------------------------------------------
// POST /api/events/:id/registrations/:regId/confirm-payment
// ---------------------------------------------------------------------------
describe('POST /api/events/:id/registrations/:regId/confirm-payment', () => {
  it('401 sans token', async () => {
    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-1/confirm-payment');
    expect(res.status).toBe(401);
  });

  it('400 VALIDATION_ERROR si stripePaymentIntentId absent', async () => {
    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-1/confirm-payment')
      .set('Authorization', `Bearer ${token1}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });

  // `[]` est truthy et `asString([])` rendait '' : le Payment était écrit avec un identifiant
  // Stripe vide, donc un remboursement ultérieur sautait Stripe et sortait du vrai cash.
  it('400 VALIDATION_ERROR si stripePaymentIntentId n est pas une chaîne', async () => {
    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-1/confirm-payment')
      .set('Authorization', `Bearer ${token1}`)
      .send({ stripePaymentIntentId: [] });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });

  // La route DOIT passer par la variante vérifiée : l'ancienne faisait confiance au body.
  it('200 — délègue à confirmRegistrationPaymentFromClient avec l appelant authentifié', async () => {
    const spy = jest.spyOn(EventService.prototype, 'confirmRegistrationPaymentFromClient').mockResolvedValue({
      id: 'ereg-1', paymentStatus: 'PAID',
    } as any);
    const unsafe = jest.spyOn(EventService.prototype, 'confirmRegistrationPayment');

    const res = await request(app)
      .post('/api/events/ev-1/registrations/ereg-1/confirm-payment')
      .set('Authorization', `Bearer ${token1}`)
      .send({ stripePaymentIntentId: 'pi_ev_456' });

    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith('ereg-1', 'user-1', 'pi_ev_456');
    expect(unsafe).not.toHaveBeenCalled();
    expect(res.body.paymentStatus).toBe('PAID');
    spy.mockRestore();
    unsafe.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// POST /api/events/:id/contact-organizer
// ---------------------------------------------------------------------------
// La route délègue à `messaging.getOrCreateConversation`, qui applique `assertRateLimit`
// ('dm:newconv') et lève donc RATE_LIMITED. Absent de l'ERROR_STATUS des events, ce code
// tombait dans le `next(err)` générique : 500 côté joueur + fausse alerte en observabilité,
// alors que tournaments.ts / conversations.ts / clubs.ts le mappent tous en 429.
describe('POST /api/events/:id/contact-organizer', () => {
  it('401 sans token', async () => {
    const res = await request(app).post('/api/events/ev-1/contact-organizer');
    expect(res.status).toBe(401);
  });

  it('429 RATE_LIMITED quand la messagerie plafonne les nouvelles conversations', async () => {
    const gate = jest.spyOn(EventService.prototype, 'assertOrganizerDmAllowed')
      .mockResolvedValue({ organizerUserId: 'u-orga', clubSlug: 'demo' });
    const dm = jest.spyOn(MessagingService.prototype, 'getOrCreateConversation')
      .mockRejectedValue(new Error('RATE_LIMITED'));

    const res = await request(app)
      .post('/api/events/ev-1/contact-organizer')
      .set('Authorization', `Bearer ${token1}`);

    expect(res.status).toBe(429);
    expect(res.body.error).toBe('RATE_LIMITED');
    gate.mockRestore(); dm.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// GET /api/events/:id/organizer-contact
// ---------------------------------------------------------------------------
describe('GET /api/events/:id/organizer-contact', () => {
  it('401 sans token', async () => {
    const res = await request(app).get('/api/events/ev-1/organizer-contact');
    expect(res.status).toBe(401);
  });

  it('rend le canal et la coordonnée', async () => {
    const gate = jest.spyOn(EventService.prototype, 'getOrganizerContact')
      .mockResolvedValue({ channel: 'EMAIL', value: 'lea@palova.fr' } as any);

    const res = await request(app)
      .get('/api/events/ev-1/organizer-contact')
      .set('Authorization', `Bearer ${token1}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ channel: 'EMAIL', value: 'lea@palova.fr' });
    gate.mockRestore();
  });

  it('409 quand l’organisateur n’est pas joignable', async () => {
    const gate = jest.spyOn(EventService.prototype, 'getOrganizerContact')
      .mockRejectedValue(new Error('ORGANIZER_NOT_CONTACTABLE'));

    const res = await request(app)
      .get('/api/events/ev-1/organizer-contact')
      .set('Authorization', `Bearer ${token1}`);

    expect(res.status).toBe(409);
    gate.mockRestore();
  });
});
