import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

// On capture les paramètres transmis au service Stripe pour vérifier le relais de
// cgvAcceptedAtIso (jest.mock est hoisté : les fns sont créées DANS la factory —
// singletons partagés par toutes les instances `new StripeService()`).
jest.mock('../../services/caisse/stripe.service', () => {
  const createOfferPaymentIntent = jest.fn().mockResolvedValue({ clientSecret: 'cs_offer', customerSessionClientSecret: null });
  const createOfferSetupIntent = jest.fn().mockResolvedValue({ clientSecret: 'cs_setup', customerSessionClientSecret: null });
  const attachCardFromSetupIntent = jest.fn().mockResolvedValue(undefined);
  return {
    StripeService: jest.fn().mockImplementation(() => ({
      createOfferPaymentIntent, createOfferSetupIntent, attachCardFromSetupIntent,
    })),
  };
});

// La souscription reconduite délègue au service de facturation d'abonnement.
jest.mock('../../services/subscription/subscriptionBilling.service', () => {
  const subscribe = jest.fn().mockResolvedValue({ id: 'sub-1', expiresAt: new Date('2026-09-08T00:00:00Z') });
  return { SubscriptionBillingService: jest.fn().mockImplementation(() => ({ subscribe })) };
});

import { StripeService } from '../../services/caisse/stripe.service';
import { SubscriptionBillingService } from '../../services/subscription/subscriptionBilling.service';

const stripeInstance = new (StripeService as any)();
const createOfferPaymentIntent = stripeInstance.createOfferPaymentIntent as jest.Mock;
const createOfferSetupIntent = stripeInstance.createOfferSetupIntent as jest.Mock;
const attachCardFromSetupIntent = stripeInstance.attachCardFromSetupIntent as jest.Mock;
const subscribe = new (SubscriptionBillingService as any)().subscribe as jest.Mock;

const SECRET = process.env.JWT_SECRET!;
if (!SECRET) throw new Error('JWT_SECRET manquant');
const token = jwt.sign({ id: 'user-1', email: 'u@x.fr' }, SECRET, { expiresIn: '1h' });
/** Jeton signé À L'APPEL : sous `useFakeTimers`, un jeton signé au chargement du module
 *  est déjà « expiré » vis-à-vis de l'horloge simulée et l'auth renverrait 401. */
const bearer = () => `Bearer ${jwt.sign({ id: 'user-1', email: 'u@x.fr' }, SECRET, { expiresIn: '1h' })}`;

beforeEach(() => {
  createOfferPaymentIntent.mockClear();
  createOfferSetupIntent.mockClear();
  attachCardFromSetupIntent.mockClear();
  subscribe.mockClear();
  // Sert à la fois ensureActiveMembership (id/status) et la relecture showOffersPublicly/stripeAccountId.
  prismaMock.club.findUnique.mockResolvedValue({
    id: 'club-1', status: 'ACTIVE', showOffersPublicly: true, stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
  } as any);
  prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
  // Défaut pour resolveLegalRevision (Lot C, cgvRevisionId sur l'achat d'offre).
  prismaMock.clubPage.findFirst.mockResolvedValue(null as any);
  prismaMock.clubPageRevision.upsert.mockResolvedValue({ id: 'rev-default' } as any);
});

describe('POST /api/clubs/:slug/offers/plans/:id/intent', () => {
  const PLAN = {
    id: 'p1', clubId: 'club-1', isActive: true, billingMode: 'ONE_OFF', periodPrice: '39',
    periodMonths: 1, commitmentMonths: 0,
    fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
  };
  beforeEach(() => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue(PLAN as any);
  });
  afterEach(() => { jest.useRealTimers(); });

  it('facture le prorata sur une saison en cours', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-02-01T00:00:00Z'));
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      ...PLAN, periodPrice: '300', periodMonths: 10,
      fixedStartAt: new Date('2026-09-01T00:00:00Z'),
      fixedEndAt:   new Date('2027-07-01T00:00:00Z'),
    } as any);

    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/plans/p1/intent')
      .set('Authorization', bearer()).send({ cgvAccepted: true });

    expect(res.status).toBe(200);
    // 150 j restants sur 303 → 300 € x 150/303 = 148,51 € (et non 300 €)
    expect(createOfferPaymentIntent).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 14851 }));
  });

  it('refuse une offre hors fenêtre de commercialisation', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      ...PLAN, saleClosesAt: new Date('2020-01-01T00:00:00Z'),
    } as any);

    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/plans/p1/intent')
      .set('Authorization', `Bearer ${token}`).send({ cgvAccepted: true });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('OFFER_NOT_FOUND');
    expect(createOfferPaymentIntent).not.toHaveBeenCalled();
  });

  // Cette route ne sait faire qu'un paiement unique : le reconduit aura la sienne (Task 11).
  it('refuse une offre reconduite', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ ...PLAN, billingMode: 'RECURRING' } as any);

    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/plans/p1/intent')
      .set('Authorization', `Bearer ${token}`).send({ cgvAccepted: true });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('OFFER_NOT_FOUND');
    expect(createOfferPaymentIntent).not.toHaveBeenCalled();
  });

  it('refuse une saison dont le reste à payer passe sous le plancher Stripe', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-06-30T20:00:00Z'));
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      ...PLAN, periodPrice: '300', periodMonths: 10,
      fixedStartAt: new Date('2026-09-01T00:00:00Z'),
      fixedEndAt:   new Date('2027-07-01T00:00:00Z'),
    } as any);

    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/plans/p1/intent')
      .set('Authorization', bearer()).send({ cgvAccepted: true });

    expect(res.status).toBe(404);
    expect(createOfferPaymentIntent).not.toHaveBeenCalled();
  });

  it('intent plan refuse sans cgvAccepted', async () => {
    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/plans/p1/intent')
      .set('Authorization', `Bearer ${token}`).send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('CGV_NOT_ACCEPTED');
    expect(createOfferPaymentIntent).not.toHaveBeenCalled();
  });

  it('intent plan accepte avec cgvAccepted et relaie cgvAcceptedAtIso', async () => {
    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/plans/p1/intent')
      .set('Authorization', `Bearer ${token}`).send({ cgvAccepted: true });

    expect(res.status).toBe(200);
    expect(createOfferPaymentIntent).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'plan', offerId: 'p1', cgvAcceptedAtIso: expect.any(String),
    }));
  });
});

describe('POST /api/clubs/:slug/offers/packages/:id/intent', () => {
  beforeEach(() => {
    prismaMock.packageTemplate.findUnique.mockResolvedValue({
      id: 'tp1', clubId: 'club-1', isActive: true, price: '90',
    } as any);
  });

  it('intent carnet refuse sans cgvAccepted', async () => {
    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/packages/tp1/intent')
      .set('Authorization', `Bearer ${token}`).send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('CGV_NOT_ACCEPTED');
    expect(createOfferPaymentIntent).not.toHaveBeenCalled();
  });

  it('intent carnet accepte avec cgvAccepted et relaie cgvAcceptedAtIso', async () => {
    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/packages/tp1/intent')
      .set('Authorization', `Bearer ${token}`).send({ cgvAccepted: true });

    expect(res.status).toBe(200);
    expect(createOfferPaymentIntent).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'package', offerId: 'tp1', cgvAcceptedAtIso: expect.any(String),
    }));
  });
});

// ⚠️ Trou constaté le 2026-08-08 : l'offre « reconduction automatique » était créable par le
// club, VISIBLE par le joueur sur la vitrine… et invendable — la seule route d'achat refusait
// tout ce qui n'est pas ONE_OFF (404 OFFER_NOT_FOUND), et `SubscriptionBillingService.subscribe`
// n'était appelé par aucune route. Le club croyait vendre, le joueur lisait « offre
// introuvable » sous une offre affichée. Voici la route qui manquait.
describe('POST /api/clubs/:slug/offers/plans/:id/subscribe (offre reconduite)', () => {
  const PLAN_RECURRING = {
    id: 'p-rec', clubId: 'club-1', isActive: true, billingMode: 'RECURRING', periodPrice: '39',
    periodMonths: 1, commitmentMonths: 0,
    fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
  };
  beforeEach(() => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue(PLAN_RECURRING as any);
  });

  it('souscrit et rend l’abonnement créé', async () => {
    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/plans/p-rec/subscribe')
      .set('Authorization', bearer()).send({ cgvAccepted: true });

    expect(res.status).toBe(200);
    expect(res.body.id).toBe('sub-1');
    expect(subscribe).toHaveBeenCalledWith('club-1', 'user-1', 'p-rec');
  });

  it('refuse sans acceptation des CGV, et ne souscrit pas', async () => {
    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/plans/p-rec/subscribe')
      .set('Authorization', bearer()).send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('CGV_NOT_ACCEPTED');
    expect(subscribe).not.toHaveBeenCalled();
  });

  // Symétrique du refus de l'autre route : on ne « souscrit » pas à un paiement unique.
  it('refuse une offre à paiement unique', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ ...PLAN_RECURRING, billingMode: 'ONE_OFF' } as any);

    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/plans/p-rec/subscribe')
      .set('Authorization', bearer()).send({ cgvAccepted: true });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('OFFER_NOT_FOUND');
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('refuse une offre hors fenêtre de commercialisation', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      ...PLAN_RECURRING, saleClosesAt: new Date('2020-01-01T00:00:00Z'),
    } as any);

    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/plans/p-rec/subscribe')
      .set('Authorization', bearer()).send({ cgvAccepted: true });

    expect(res.status).toBe(404);
    expect(subscribe).not.toHaveBeenCalled();
  });

  // Le prélèvement mensuel a besoin d'une carte enregistrée : le client vient d'en poser une,
  // on la rattache AVANT de souscrire. L'identifiant est fourni par l'appelant, donc relu
  // chez Stripe côté serveur (même motif que confirmRegistrationPaymentFromClient).
  it('rattache la carte du SetupIntent avant de souscrire', async () => {
    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/plans/p-rec/subscribe')
      .set('Authorization', bearer()).send({ cgvAccepted: true, setupIntentId: 'seti_123' });

    expect(res.status).toBe(200);
    expect(attachCardFromSetupIntent).toHaveBeenCalledWith('club-1', 'user-1', 'seti_123');
    // L'ordre compte : souscrire avant d'avoir la carte échouerait en PAYMENT_METHOD_REQUIRED.
    expect(attachCardFromSetupIntent.mock.invocationCallOrder[0])
      .toBeLessThan(subscribe.mock.invocationCallOrder[0]);
  });

  it('sans carte enregistrée → 409 exploitable par le client', async () => {
    subscribe.mockRejectedValueOnce(new Error('PAYMENT_METHOD_REQUIRED'));

    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/plans/p-rec/subscribe')
      .set('Authorization', bearer()).send({ cgvAccepted: true });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('PAYMENT_METHOD_REQUIRED');
  });
});

describe('POST /api/clubs/:slug/offers/plans/:id/setup (enregistrer la carte)', () => {
  const PLAN_RECURRING = {
    id: 'p-rec', clubId: 'club-1', isActive: true, billingMode: 'RECURRING', periodPrice: '39',
    periodMonths: 1, commitmentMonths: 0,
    fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
  };
  beforeEach(() => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue(PLAN_RECURRING as any);
  });

  it('rend un SetupIntent pour la carte', async () => {
    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/plans/p-rec/setup')
      .set('Authorization', bearer()).send({});

    expect(res.status).toBe(200);
    expect(res.body).toEqual(expect.objectContaining({ clientSecret: 'cs_setup', type: 'setup', stripeAccountId: 'acct_1' }));
    expect(createOfferSetupIntent).toHaveBeenCalledWith(expect.objectContaining({ clubId: 'club-1', userId: 'user-1', planId: 'p-rec' }));
  });

  it('refuse pour une offre à paiement unique (aucune carte à garder)', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ ...PLAN_RECURRING, billingMode: 'ONE_OFF' } as any);

    const res = await request(app)
      .post('/api/clubs/padel-arena-paris/offers/plans/p-rec/setup')
      .set('Authorization', bearer()).send({});

    expect(res.status).toBe(404);
    expect(createOfferSetupIntent).not.toHaveBeenCalled();
  });
});
