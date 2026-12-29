import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

const chargeNoShowMock = jest.fn().mockResolvedValue('pi_noshow_xyz');
jest.mock('../../services/caisse/stripe.service', () => ({
  StripeService: jest.fn().mockImplementation(() => ({
    createConnectedAccount: jest.fn(),
    syncAccountStatus: jest.fn(),
    createLoginLink: jest.fn(),
    chargeNoShow: (...args: unknown[]) => chargeNoShowMock(...args),
    refundPaymentIntent: jest.fn(),
  })),
}));

const notifyNoShowChargedMock = jest.fn().mockResolvedValue(undefined);
jest.mock('../../email/notifications', () => ({
  notifyNoShowCharged: (...args: unknown[]) => notifyNoShowChargedMock(...args),
}));

const SECRET = process.env.JWT_SECRET!;
if (!SECRET) throw new Error('JWT_SECRET manquant');
const token = jwt.sign({ id: 'admin-1', email: 'a@x.fr' }, SECRET, { expiresIn: '1h' });

const asMember = (role = 'OWNER') =>
  prismaMock.clubMember.findUnique.mockResolvedValue({ role } as any);

describe('POST /api/clubs/club-demo/admin/reservations/:id/no-show-charge', () => {
  const url = '/api/clubs/club-demo/admin/reservations/res-1/no-show-charge';

  beforeEach(() => { notifyNoShowChargedMock.mockClear(); chargeNoShowMock.mockClear(); });

  /**
   * Résa débitable + son argent. ⚠️ `payment.aggregate` sert DEUX questions (le net encaissé
   * sur la résa, et le total déjà débité en absence) et le mock Prisma est unique : `paid`
   * répond aux deux — ce qui reste cohérent, un débit d'absence EST un encaissement.
   */
  const chargeable = (opts: {
    totalPrice?: number; paid?: number; status?: string;
    startTime?: Date; cancelledAt?: Date | null; participants?: unknown[];
  } = {}) => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'res-1',
      type: 'COURT',
      status: opts.status ?? 'CONFIRMED',
      totalPrice: opts.totalPrice ?? 25,
      // ⚠️ Une date FIXE et franchement passée : « facturable » exige que le créneau ait
      // commencé, et un créneau du jour rendrait la suite dépendante de l'heure d'exécution.
      startTime: opts.startTime ?? new Date('2020-01-04T13:30:00.000Z'),
      endTime: new Date('2020-01-04T15:00:00.000Z'),
      cancelledAt: opts.cancelledAt ?? null,
      resource: {
        clubId: 'club-demo', price: 25, offPeakPrice: null,
        club: { offPeakHours: null, timezone: 'Europe/Paris', cancellationCutoffHours: 24 },
      },
      participants: opts.participants ?? [{ id: 'part-1', userId: 'user-1', isOrganizer: true }],
    } as any);
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: opts.paid ?? 0 } } as any);
    prismaMock.refund.aggregate.mockResolvedValue({ _sum: { amount: 0 } } as any);
    prismaMock.payment.findUnique.mockResolvedValue(null as any);
  };

  it('201 + paymentId si carte disponible', async () => {
    asMember();
    chargeable();
    prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 25 });

    expect(res.status).toBe(201);
    expect(res.body.paymentId).toBe('pay-1');
    expect(res.body.stripePaymentIntentId).toBe('pi_noshow_xyz');

    // marqué comme débit d'absence (distinct d'un paiement normal, pour le suivi de récidive)
    expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ noShow: true }),
    }));

    // le joueur débité est notifié (P0 : plus jamais de débit muet)
    expect(notifyNoShowChargedMock).toHaveBeenCalledWith('res-1', 'user-1', 2500);
  });

  it('201 même si la notification échoue (best-effort, ne casse pas le débit)', async () => {
    asMember();
    chargeable();
    prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);
    notifyNoShowChargedMock.mockRejectedValueOnce(new Error('SMTP down'));

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 25 });

    expect(res.status).toBe(201);
    expect(res.body.paymentId).toBe('pay-1');
  });

  it('400 si amount manquant ou invalide', async () => {
    asMember();
    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 0 });

    expect(res.status).toBe(400);
  });

  it('404 si réservation inconnue', async () => {
    asMember();
    prismaMock.reservation.findUnique.mockResolvedValue(null as any);

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 25 });

    expect(res.status).toBe(404);
  });

  it('422 NO_CARD_ON_FILE si pas d\'organisateur avec carte', async () => {
    asMember();
    chargeable({ participants: [] });

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 25 });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('NO_CARD_ON_FILE');
  });

  it('403 si non membre', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 25 });

    expect(res.status).toBe(403);
  });

  // Rang ADMIN, à l'inverse du reste du routeur : c'est le seul geste du back-office qui
  // prélève sur la carte d'un joueur sans qu'il valide quoi que ce soit.
  it('403 pour un STAFF — débiter une carte est réservé au rang ADMIN', async () => {
    asMember('STAFF');
    chargeable();

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 25 });

    expect(res.status).toBe(403);
    expect(chargeNoShowMock).not.toHaveBeenCalled();
  });

  // ⚠️ La route ne testait AUCUN statut ni aucune date : masquer le bouton ne ferme rien.
  it('409 sur un créneau à venir — on ne facture pas une absence qui n\'a pas eu lieu', async () => {
    asMember();
    chargeable({ startTime: new Date(Date.now() + 3 * 3_600_000) });

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 25 });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('NO_SHOW_NOT_CHARGEABLE');
    expect(chargeNoShowMock).not.toHaveBeenCalled();
  });

  it('409 si le joueur avait annulé DANS LES TEMPS (le punir d\'avoir prévenu)', async () => {
    asMember();
    chargeable({ status: 'CANCELLED', cancelledAt: new Date('2020-01-01T09:00:00.000Z') });

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 25 });

    expect(res.status).toBe(409);
    expect(chargeNoShowMock).not.toHaveBeenCalled();
  });

  // Le réflexe du comptoir : « il n'est pas venu, je libère le créneau ». Le recours doit survivre.
  it('201 sur une résa annulée APRÈS la limite (le club a libéré le créneau)', async () => {
    asMember();
    chargeable({ status: 'CANCELLED', cancelledAt: new Date('2020-01-04T13:00:00.000Z') });
    prismaMock.payment.create.mockResolvedValue({ id: 'pay-3' } as any);

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 25 });

    expect(res.status).toBe(201);
    expect(chargeNoShowMock).toHaveBeenCalled();
  });

  // ⚠️ Le plafond est le reste dû du TERRAIN, avec le calcul du comptoir : sans lui, n'importe
  // quel montant partait sur la carte enregistrée du joueur.
  it('409 si le montant dépasse le reste dû, et rien n\'est débité', async () => {
    asMember();
    chargeable({ totalPrice: 25, paid: 0 });

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 250 });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('PAYMENT_EXCEEDS_RESERVATION_DUE');
    expect(chargeNoShowMock).not.toHaveBeenCalled();
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('409 si le terrain est déjà soldé (plus rien à facturer)', async () => {
    asMember();
    chargeable({ totalPrice: 25, paid: 25 });

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 25 });

    expect(res.status).toBe(409);
    expect(chargeNoShowMock).not.toHaveBeenCalled();
  });

  // ⚠️ Seul rempart contre le double débit off-session (retry après timeout, deux onglets) :
  // la clé porte le déjà-débité, donc deux requêtes concurrentes la PARTAGENT.
  it('transmet une clé d\'idempotence portant le déjà-débité', async () => {
    asMember();
    chargeable({ totalPrice: 25, paid: 10 });
    prismaMock.payment.create.mockResolvedValue({ id: 'pay-2' } as any);

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 15 });

    expect(res.status).toBe(201);
    expect(chargeNoShowMock).toHaveBeenCalledWith(expect.objectContaining({
      idempotencyKey: 'noshow:res-1:1000:1500',
    }));
  });

  // Une clé rejouée renvoie le PaymentIntent déjà créé : on rend la ligne existante au lieu
  // d'en tenter une seconde (que `@@unique(stripePaymentIntentId)` refuserait en P2002).
  it('ne crée pas une 2ᵉ ligne de paiement pour un PaymentIntent déjà enregistré', async () => {
    asMember();
    chargeable();
    prismaMock.payment.findUnique.mockResolvedValue({ id: 'pay-deja' } as any);

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 25 });

    expect(res.status).toBe(200);
    expect(res.body.paymentId).toBe('pay-deja');
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });
});

describe('GET /api/clubs/club-demo/admin/reservations/:id/no-show-preview', () => {
  const url = '/api/clubs/club-demo/admin/reservations/res-1/no-show-preview';

  it('200 avec le nombre de no-show déjà facturés à l\'organisateur (récidive)', async () => {
    asMember();
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'res-1',
      resource: { clubId: 'club-demo' },
      participants: [{ id: 'part-1', userId: 'user-1', isOrganizer: true }],
    } as any);
    prismaMock.payment.count.mockResolvedValue(2);
    prismaMock.payment.findFirst.mockResolvedValue({ createdAt: new Date('2026-06-01T10:00:00Z') } as any);

    const res = await request(app).get(url).set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ previousCount: 2, lastChargedAt: '2026-06-01T10:00:00.000Z' });
    expect(prismaMock.payment.count).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ clubId: 'club-demo', noShow: true, participant: { userId: 'user-1' } }),
    }));
  });

  it('200 { previousCount: 0, lastChargedAt: null } si jamais facturé', async () => {
    asMember();
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'res-1',
      resource: { clubId: 'club-demo' },
      participants: [{ id: 'part-1', userId: 'user-1', isOrganizer: true }],
    } as any);
    prismaMock.payment.count.mockResolvedValue(0);

    const res = await request(app).get(url).set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ previousCount: 0, lastChargedAt: null });
  });

  it('404 si réservation inconnue', async () => {
    asMember();
    prismaMock.reservation.findUnique.mockResolvedValue(null as any);

    const res = await request(app).get(url).set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(404);
  });

  it('403 si non membre', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);

    const res = await request(app).get(url).set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(403);
  });
});
