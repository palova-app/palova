import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import app from '../../app';

jest.mock('../../db/stripe', () => ({
  stripe: {
    webhooks: {
      constructEvent: jest.fn(),
    },
  },
}));

jest.mock('../../services/reservation/reservation.service', () => ({
  ReservationService: jest.fn().mockImplementation(() => ({
    confirmReservation: jest.fn().mockResolvedValue({ id: 'r-1', status: 'CONFIRMED' }),
  })),
}));

import { stripe } from '../../db/stripe';
import { ReservationService } from '../../services/reservation/reservation.service';
import { TournamentService } from '../../services/tournament/tournament.service';
import { EventService } from '../../services/event/event.service';
import { OpenMatchService, ParticipantPaymentGoneError } from '../../services/match/openMatch.service';
import { reportError } from '../../observability/reportError';

jest.mock('../../observability/reportError', () => ({ reportError: jest.fn() }));
const mockConstructEvent = stripe.webhooks.constructEvent as jest.Mock;

let mockConfirmReservation: jest.Mock;

const RAW_BODY = Buffer.from(JSON.stringify({ type: 'test' }));
const SIG = 't=1,v1=abc';

describe('POST /api/stripe/webhooks', () => {
  const OLD_SECRET = process.env.STRIPE_WEBHOOK_SECRET;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    mockConfirmReservation = jest.fn().mockResolvedValue({ id: 'r-1', status: 'CONFIRMED' });
    (ReservationService as jest.Mock).mockImplementation(() => ({
      confirmReservation: mockConfirmReservation,
    }));
  });

  afterAll(() => { process.env.STRIPE_WEBHOOK_SECRET = OLD_SECRET; });

  // `??` ne se déclenche que sur undefined, jamais sur la chaîne vide que docker-compose
  // substitue quand la variable manque de .env.prod. constructEvent signe alors avec une
  // clé VIDE — que n'importe qui peut reproduire, donc tout événement forgé est accepté.
  // La seule issue sûre est d'échouer FERMÉ. Même piège que db/stripe.ts, qui s'en défend.
  it.each([['absent', undefined], ['vide', '']])(
    '500 sans jamais vérifier de signature si le secret est %s',
    async (_label, value) => {
      if (value === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
      else process.env.STRIPE_WEBHOOK_SECRET = value;

      const res = await request(app)
        .post('/api/stripe/webhooks')
        .set('stripe-signature', SIG)
        .set('Content-Type', 'application/json')
        .send(RAW_BODY);

      expect(res.status).toBe(500);
      expect(mockConstructEvent).not.toHaveBeenCalled();
      expect(mockConfirmReservation).not.toHaveBeenCalled();
    },
  );

  it('400 si la signature Stripe est invalide', async () => {
    mockConstructEvent.mockImplementation(() => {
      throw new Error('signature invalide');
    });

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(400);
  });

  it('200 + met à jour le statut club sur account.updated', async () => {
    mockConstructEvent.mockReturnValue({
      type: 'account.updated',
      data: {
        object: {
          id: 'acct_123',
          charges_enabled: true,
          details_submitted: true,
        },
      },
    });
    prismaMock.club.findFirst.mockResolvedValue({ id: 'club-1' } as any);
    prismaMock.club.update.mockResolvedValue({ id: 'club-1' } as any);

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
    expect(prismaMock.club.findFirst).toHaveBeenCalledWith({
      where: { stripeAccountId: 'acct_123' },
    });
    expect(prismaMock.club.update).toHaveBeenCalledWith({
      where: { id: 'club-1' },
      data: { stripeAccountStatus: 'ACTIVE' },
    });
  });

  it('200 + confirme la résa si payment_intent.succeeded et résa PENDING', async () => {
    mockConstructEvent.mockReturnValue({
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_123',
          metadata: { reservationId: 'res-1' },
          payment_method: 'pm_card_456',
        },
      },
    });
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'res-1',
      status: 'PENDING',
      userId: 'user-1',
    } as any);

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
    expect(mockConfirmReservation).toHaveBeenCalledWith('res-1', 'user-1', {
      stripePaymentIntentId: 'pi_123',
    });
  });

  it('200 (no-op) si payment_intent.succeeded et résa déjà CONFIRMED (idempotent)', async () => {
    mockConstructEvent.mockReturnValue({
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_123',
          metadata: { reservationId: 'res-1' },
          payment_method: 'pm_card_456',
        },
      },
    });
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'res-1',
      status: 'CONFIRMED',
      userId: 'user-1',
    } as any);

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
    expect(mockConfirmReservation).not.toHaveBeenCalled();
  });

  it('200 + sauvegarde defaultPaymentMethodId sur setup_intent.succeeded', async () => {
    mockConstructEvent.mockReturnValue({
      type: 'setup_intent.succeeded',
      data: {
        object: {
          id: 'si_123',
          metadata: { reservationId: 'res-2' },
          payment_method: 'pm_card_789',
        },
      },
    });
    prismaMock.reservation.findUnique.mockResolvedValue({
      userId: 'user-1',
      resource: { clubId: 'club-demo' },
    } as any);
    prismaMock.clubStripeCustomer.updateMany.mockResolvedValue({ count: 1 });

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
    expect(prismaMock.clubStripeCustomer.updateMany).toHaveBeenCalledWith({
      where: { clubId: 'club-demo', userId: 'user-1', defaultPaymentMethodId: null },
      data: { defaultPaymentMethodId: 'pm_card_789' },
    });
  });

  it('200 (no-op) pour un type d\'événement non géré', async () => {
    mockConstructEvent.mockReturnValue({ type: 'customer.created', data: { object: {} } });

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
    expect(mockConfirmReservation).not.toHaveBeenCalled();
  });

  it('payment_intent.succeeded avec tournamentRegistrationId → confirme l\'inscription tournoi', async () => {
    const spy = jest.spyOn(TournamentService.prototype, 'confirmRegistrationPayment').mockResolvedValue({} as any);
    mockConstructEvent.mockReturnValue({
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_1',
          metadata: { tournamentRegistrationId: 'reg1' },
          payment_method: null,
        },
      },
    });

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith('reg1', { stripePaymentIntentId: 'pi_1', platformFeeCents: 0 });
  });

  it('payment_intent.succeeded avec eventRegistrationId → confirme l\'inscription event', async () => {
    const spy = jest.spyOn(EventService.prototype, 'confirmRegistrationPayment').mockResolvedValue({} as any);
    mockConstructEvent.mockReturnValue({
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_2',
          metadata: { eventRegistrationId: 'reg2' },
          payment_method: null,
        },
      },
    });

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith('reg2', { stripePaymentIntentId: 'pi_2', platformFeeCents: 0 });
  });

  it('payment_intent.succeeded portant participantId confirme la part du joueur', async () => {
    const spy = jest.spyOn(OpenMatchService.prototype, 'confirmParticipantPayment').mockResolvedValue(undefined);
    mockConstructEvent.mockReturnValue({
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_1', amount: 625, payment_method: 'pm_1',
          metadata: { participantId: 'p-1', reservationId: 'res-1', clubId: 'club-1' },
        },
      },
    });

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith('p-1', expect.objectContaining({ stripePaymentIntentId: 'pi_1' }));
  });

  it('ne retombe pas sur le chemin réservation quand participantId est présent', async () => {
    jest.spyOn(OpenMatchService.prototype, 'confirmParticipantPayment').mockResolvedValue(undefined);
    mockConstructEvent.mockReturnValue({
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_1', amount: 625, payment_method: 'pm_1',
          metadata: { participantId: 'p-1', reservationId: 'res-1', clubId: 'club-1' },
        },
      },
    });

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
    expect(mockConfirmReservation).not.toHaveBeenCalled();
    expect(prismaMock.reservation.findUnique).not.toHaveBeenCalled();
  });

  // ⚠️ Décision : contrairement à `onInvoicePaid` (la souscription pas-encore-committée finit
  // par exister, un rejeu a une vraie chance d'aboutir), `participantId` n'entre dans les
  // métadonnées du PaymentIntent QUE pour une ligne déjà committée (stripe.service.ts la reçoit
  // en paramètre, jamais générée à l'avance) : « introuvable » ne peut donc signifier que
  // « supprimée par un départ », jamais « pas encore visible ». Rejouer ne peut RIEN récupérer.
  it('participant supprimé avant l\'arrivée du webhook (départ) → 200, pas de rejeu Stripe', async () => {
    jest.spyOn(OpenMatchService.prototype, 'confirmParticipantPayment').mockRejectedValue(
      new ParticipantPaymentGoneError('p-1'),
    );
    mockConstructEvent.mockReturnValue({
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_1', amount: 625, payment_method: 'pm_1',
          metadata: { participantId: 'p-1', reservationId: 'res-1', clubId: 'club-1' },
        },
      },
    });

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
    // Le PaymentIntent est la SEULE piste pour rapprocher à la main la charge orpheline dans
    // le dashboard Stripe : sans lui, l'alerte journalisée est inexploitable.
    expect(reportError).toHaveBeenCalledWith(
      expect.any(ParticipantPaymentGoneError),
      expect.objectContaining({ stripePaymentIntentId: 'pi_1', amountCents: 625 }),
    );
  });

  it('participant : une erreur AUTRE que "introuvable" reste transitoire (500, Stripe rejoue)', async () => {
    jest.spyOn(OpenMatchService.prototype, 'confirmParticipantPayment').mockRejectedValue(
      new Error('Cannot reach database server'),
    );
    mockConstructEvent.mockReturnValue({
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_1', amount: 625, payment_method: 'pm_1',
          metadata: { participantId: 'p-1', reservationId: 'res-1', clubId: 'club-1' },
        },
      },
    });

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(500);
  });

  it('500 si un handler lève une erreur INATTENDUE (Stripe doit rejouer)', async () => {
    mockConfirmReservation.mockRejectedValue(new Error('Cannot reach database server')); // pas un code métier
    mockConstructEvent.mockReturnValue({
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_9', metadata: { reservationId: 'res-9' }, payment_method: 'pm_1' } },
    });
    prismaMock.reservation.findUnique.mockResolvedValue({ id: 'res-9', status: 'PENDING', userId: 'u-9' } as any);

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(500);
  });

  // --- Abonnements reconduits -------------------------------------------------------------
  // Les identifiants d'une facture ont déménagé avec l'API 2026-05-27 : la souscription vit
  // sous `parent.subscription_details`, le PaymentIntent sous `payments.data[].payment`.
  const invoicePaidEvent = (over: Record<string, unknown> = {}) => ({
    type: 'invoice.paid',
    data: {
      object: {
        id: 'in_1',
        amount_paid: 3000,
        parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_1' } },
        payments: { data: [{ payment: { type: 'payment_intent', payment_intent: 'pi_inv_1' } }] },
        lines: { data: [{ period: { start: 1, end: Math.floor(Date.UTC(2026, 4, 1) / 1000) } }] },
        ...over,
      },
    },
  });

  it('invoice.paid → encaisse et prolonge la période de l’abonné', async () => {
    mockConstructEvent.mockReturnValue(invoicePaidEvent());
    prismaMock.$transaction.mockImplementation(((cb: any) => cb(prismaMock)) as any);
    prismaMock.payment.findFirst.mockResolvedValue(null);
    prismaMock.subscription.findUnique.mockResolvedValue({
      id: 's1', clubId: 'club-1', userId: 'u1', status: 'PAST_DUE', billingMode: 'RECURRING',
      periodMonths: 1, commitmentEndsAt: null, expiresAt: new Date('2026-04-01T00:00:00Z'),
      plan: { name: 'Abo' },
    } as any);
    prismaMock.clubCounter.upsert.mockResolvedValue({ value: 3 } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay' } as any);
    prismaMock.subscription.update.mockResolvedValue({ id: 's1' } as any);

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
    expect(prismaMock.subscription.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { stripeSubscriptionId: 'sub_1' },
    }));
    expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ stripePaymentIntentId: 'pi_inv_1', method: 'ONLINE' }),
    }));
    expect(prismaMock.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'ACTIVE', expiresAt: new Date('2026-05-01T00:00:00Z') }),
    }));
  });

  // ⚠️ Course de la PREMIÈRE facture : Stripe peut livrer `invoice.paid` avant que la
  // souscription synchrone ait committé sa ligne. Un 200 rendrait l'événement terminal —
  // Stripe ne rejouerait JAMAIS et le paiement serait perdu (débité, sans droits ouverts).
  it('invoice.paid sur un abonnement pas encore committé → 500, pour que Stripe rejoue', async () => {
    mockConstructEvent.mockReturnValue(invoicePaidEvent());
    prismaMock.$transaction.mockImplementation(((cb: any) => cb(prismaMock)) as any);
    prismaMock.payment.findFirst.mockResolvedValue(null);
    prismaMock.subscription.findUnique.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(500);
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('invoice.paid d’une facture hors abonnement → 200 sans rien toucher', async () => {
    mockConstructEvent.mockReturnValue(invoicePaidEvent({ parent: null }));

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
    expect(prismaMock.subscription.findUnique).not.toHaveBeenCalled();
  });

  it('invoice.payment_failed → PAST_DUE', async () => {
    mockConstructEvent.mockReturnValue({
      type: 'invoice.payment_failed',
      data: { object: { id: 'in_2', parent: { subscription_details: { subscription: 'sub_9' } } } },
    });
    prismaMock.subscription.updateMany.mockResolvedValue({ count: 1 } as any);

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
    expect(prismaMock.subscription.updateMany).toHaveBeenCalledWith({
      where: { stripeSubscriptionId: 'sub_9' }, data: { status: 'PAST_DUE' },
    });
  });

  it('customer.subscription.deleted → CANCELLED', async () => {
    mockConstructEvent.mockReturnValue({
      type: 'customer.subscription.deleted',
      data: { object: { id: 'sub_9' } },
    });
    prismaMock.subscription.updateMany.mockResolvedValue({ count: 1 } as any);

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
    expect(prismaMock.subscription.updateMany).toHaveBeenCalledWith({
      where: { stripeSubscriptionId: 'sub_9' }, data: { status: 'CANCELLED' },
    });
  });

  it('200 si un handler lève un CODE MÉTIER terminal (pas de retry Stripe)', async () => {
    mockConfirmReservation.mockRejectedValue(new Error('SLOT_NO_LONGER_AVAILABLE')); // terminal
    mockConstructEvent.mockReturnValue({
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_10', metadata: { reservationId: 'res-10' }, payment_method: 'pm_1' } },
    });
    prismaMock.reservation.findUnique.mockResolvedValue({ id: 'res-10', status: 'PENDING', userId: 'u-10' } as any);

    const res = await request(app)
      .post('/api/stripe/webhooks')
      .set('stripe-signature', SIG)
      .set('Content-Type', 'application/json')
      .send(RAW_BODY);

    expect(res.status).toBe(200);
  });
});
