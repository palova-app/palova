import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

// On capture l'amountCents transmis au service Stripe pour vérifier la part facturée.
// jest.mock est hoisté : les fns sont créées DANS la factory (singletons partagés par
// toutes les instances `new StripeService()`) puis récupérées via le module mocké.
jest.mock('../../services/caisse/stripe.service', () => {
  const createPaymentIntent = jest.fn().mockResolvedValue({ clientSecret: 'cs_test' });
  const createSetupIntent = jest.fn().mockResolvedValue({ clientSecret: 'cs_setup' });
  return {
    StripeService: jest.fn().mockImplementation(() => ({ createPaymentIntent, createSetupIntent })),
  };
});

import { StripeService } from '../../services/caisse/stripe.service';
import { ClubPageService } from '../../services/club/clubPage.service';

// Récupère les fns singletons en instanciant une fois le service mocké.
const stripeInstance = new (StripeService as any)();
const createPaymentIntent = stripeInstance.createPaymentIntent as jest.Mock;
const createSetupIntent = stripeInstance.createSetupIntent as jest.Mock;

const SECRET = process.env.JWT_SECRET!;
if (!SECRET) throw new Error('JWT_SECRET manquant');
const token = jwt.sign({ id: 'user-1', email: 'u@x.fr' }, SECRET, { expiresIn: '1h' });

const url = '/api/clubs/club-demo/stripe/intent';

// Réservation avec un sport/format donné et un prix total (en euros).
const mockResa = (sportKey: string, format: string, totalPrice: number) =>
  prismaMock.reservation.findUnique.mockResolvedValue({
    totalPrice,
    userId: 'user-1',
    status: 'PENDING',
    // `clubId` doit correspondre au club du slug : la route refuse désormais un intent
    // créé sur le compte Stripe d'un club pour la réservation d'un autre.
    resource: { clubId: 'club-1', attributes: { format }, clubSport: { sport: { key: sportKey } } },
  } as any);

beforeEach(() => {
  createPaymentIntent.mockClear();
  createSetupIntent.mockClear();
  prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', stripeAccountId: 'acct_1' } as any);
  // Défaut : rien encaissé sur le terrain — reste dû = total. Les tests du plafond
  // (§ « participant d'une partie ouverte ») posent leur propre agrégat.
  prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: null, refundedAmount: null } } as any);
});

describe('POST /api/clubs/:slug/stripe/intent — payShare', () => {
  it('payShare:true sur un padel double (capacité 4) facture le quart du total', async () => {
    mockResa('padel', 'double', 40); // 4000 cents / 4 = 1000
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`)
      .send({ reservationId: 'res-1', type: 'payment', payShare: true });

    expect(res.status).toBe(200);
    expect(createPaymentIntent).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 1000 }));
  });

  it('payShare omis facture le total complet', async () => {
    mockResa('padel', 'double', 40);
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`)
      .send({ reservationId: 'res-1', type: 'payment' });

    expect(res.status).toBe(200);
    expect(createPaymentIntent).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 4000 }));
  });

  it('payShare:false facture le total complet', async () => {
    mockResa('padel', 'double', 40);
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`)
      .send({ reservationId: 'res-1', type: 'payment', payShare: false });

    expect(res.status).toBe(200);
    expect(createPaymentIntent).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 4000 }));
  });

  it('tennis (capacité 2) : la part est la moitié du total', async () => {
    mockResa('tennis', 'double', 40); // 4000 / 2 = 2000
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`)
      .send({ reservationId: 'res-1', type: 'payment', payShare: true });

    expect(res.status).toBe(200);
    expect(createPaymentIntent).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 2000 }));
  });

  it('amountCents < 50 → 400 AMOUNT_TOO_SMALL et aucun intent créé', async () => {
    mockResa('padel', 'double', 1); // 100 cents / 4 = 25 cents < 50
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`)
      .send({ reservationId: 'res-1', type: 'payment', payShare: true });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('AMOUNT_TOO_SMALL');
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });

  it('409 LEGAL_INFO_INCOMPLETE si le socle légal du club est incomplet (assertCanSellOnline)', async () => {
    mockResa('padel', 'double', 40);
    createPaymentIntent.mockRejectedValueOnce(new Error('LEGAL_INFO_INCOMPLETE'));

    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`)
      .send({ reservationId: 'res-1', type: 'payment' });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'LEGAL_INFO_INCOMPLETE' });
  });

  it('type:setup reste inchangé (pas de montant)', async () => {
    mockResa('padel', 'double', 40);
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`)
      .send({ reservationId: 'res-1', type: 'setup' });

    expect(res.status).toBe(200);
    expect(createSetupIntent).toHaveBeenCalled();
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });

  it('propage customerSessionClientSecret renvoyé par le service', async () => {
    mockResa('padel', 'double', 40);
    createPaymentIntent.mockResolvedValueOnce({ clientSecret: 'cs_test', customerSessionClientSecret: 'cuss_x' });

    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`)
      .send({ reservationId: 'res-1', type: 'payment' });

    expect(res.status).toBe(200);
    expect(res.body.customerSessionClientSecret).toBe('cuss_x');
  });
});

// Cette suite authentifie 'org' / 'joueur' / 'intrus' par de vrais JWT signés (le middleware
// vérifie la signature) plutôt que par des chaînes littérales — seul écart avec le libellé
// d'origine de la tâche, le reste (mocks Prisma, assertions) est repris tel quel.
describe('POST /api/clubs/:slug/stripe/intent — participant d’une partie ouverte', () => {
  const orgToken = jwt.sign({ id: 'org', email: 'org@x.fr' }, SECRET, { expiresIn: '1h' });
  const joueurToken = jwt.sign({ id: 'joueur', email: 'joueur@x.fr' }, SECRET, { expiresIn: '1h' });
  const intrusToken = jwt.sign({ id: 'intrus', email: 'intrus@x.fr' }, SECRET, { expiresIn: '1h' });

  it('un participant non-organisateur obtient un intent du montant de SA part', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      totalPrice: '25.00', userId: 'org',
      resource: { clubId: 'club-1', attributes: { format: 'double' },
        clubSport: { sport: { key: 'padel' } } },
    } as any);
    prismaMock.reservationParticipant.findUnique.mockResolvedValue({
      id: 'p-joueur', isOrganizer: false, share: '6.25',
    } as any);

    await request(app)
      .post(url)
      .set('Authorization', `Bearer ${joueurToken}`)
      .send({ reservationId: 'res-1', type: 'payment', payShare: true })
      .expect(200);

    expect(createPaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({ amountCents: 625, participantId: 'p-joueur' }),
    );
  });

  it('un tiers qui n’est ni organisateur ni participant est refusé', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      totalPrice: '25.00', userId: 'org',
      resource: { clubId: 'club-1', attributes: { format: 'double' },
        clubSport: { sport: { key: 'padel' } } },
    } as any);
    prismaMock.reservationParticipant.findUnique.mockResolvedValue(null);

    await request(app)
      .post(url)
      .set('Authorization', `Bearer ${intrusToken}`)
      .send({ reservationId: 'res-1', type: 'payment', payShare: true })
      .expect(403);
  });

  it('type:setup par un participant non-organisateur reste refusé (l’empreinte bancaire reste réservée à l’organisateur)', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      totalPrice: '25.00', userId: 'org',
      resource: { clubId: 'club-1', attributes: { format: 'double' },
        clubSport: { sport: { key: 'padel' } } },
    } as any);
    // Ce joueur EST un participant légitime de la partie (contrairement à « intrus » ci-dessus)
    // — mais pour type:setup ça ne doit RIEN changer : le webhook setup_intent.succeeded résout
    // toujours reservation.userId pour savoir à qui attribuer la carte enregistrée. Le laisser
    // créer un SetupIntent écrirait SA carte comme moyen de paiement par défaut de
    // l'organisateur, alors qu'elle appartient à SON PROPRE Customer Stripe.
    prismaMock.reservationParticipant.findUnique.mockResolvedValue({
      id: 'p-joueur', isOrganizer: false, share: '6.25',
    } as any);

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${joueurToken}`)
      .send({ reservationId: 'res-1', type: 'setup' });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'UNAUTHORIZED' });
    expect(createSetupIntent).not.toHaveBeenCalled();
  });

  it('l’organisateur garde son montant historique (total ÷ capacité), pas sa part en base', async () => {
    // Organisateur seul : sa part en base vaut 25 €, mais « payer ma part » encaisse 6,25 €.
    prismaMock.reservation.findUnique.mockResolvedValue({
      totalPrice: '25.00', userId: 'org',
      resource: { clubId: 'club-1', attributes: { format: 'double' },
        clubSport: { sport: { key: 'padel' } } },
    } as any);
    prismaMock.reservationParticipant.findUnique.mockResolvedValue({
      id: 'p-org', isOrganizer: true, share: '25.00',
    } as any);

    await request(app)
      .post(url)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ reservationId: 'res-1', type: 'payment', payShare: true })
      .expect(200);

    expect(createPaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({ amountCents: 625 }),
    );
    // Ni recalculé depuis participant.share (25 €), ni de participantId : l'organisateur
    // paie sa part au sens historique, pas la part gelée en base de son propre enregistrement.
    expect(createPaymentIntent.mock.calls[0][0].participantId).toBeUndefined();
  });

  it('un participant plafonne sa part au reste dû du terrain (2026-08-13, trouvé en revue)', async () => {
    // Terrain 25 €, part nominale 6,25 € — mais 20 € sont déjà réglés : il ne reste que 5 €.
    // Sans le plafond, ce participant paierait 6,25 € pour un terrain qui n'en doit plus que 5.
    prismaMock.reservation.findUnique.mockResolvedValue({
      totalPrice: '25.00', userId: 'org',
      resource: { clubId: 'club-1', attributes: { format: 'double' },
        clubSport: { sport: { key: 'padel' } } },
    } as any);
    prismaMock.reservationParticipant.findUnique.mockResolvedValue({
      id: 'p-joueur', isOrganizer: false, share: '6.25',
    } as any);
    // ⚠️ Deux agrégats désormais, à distinguer par leur `where` : ce qui est réglé sur le
    // TERRAIN (20 €, par l'organisateur) et ce qui est réglé sur SA place (rien).
    prismaMock.payment.aggregate.mockImplementation(((args: any) =>
      Promise.resolve(args?.where?.participantId
        ? { _sum: { amount: 0, refundedAmount: 0 } }
        : { _sum: { amount: 20, refundedAmount: 0 } })) as any);

    await request(app)
      .post(url)
      .set('Authorization', `Bearer ${joueurToken}`)
      .send({ reservationId: 'res-1', type: 'payment', payShare: true })
      .expect(200);

    expect(createPaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({ amountCents: 500, participantId: 'p-joueur' }),
    );
  });

  it('un participant dont la place est DÉJÀ réglée n est pas refacturé (abonnement, carnet…)', async () => {
    // ⚠️ Le plafond du terrain ne suffit pas : ici il reste 18,75 € à encaisser sur le terrain,
    // mais la place de CE joueur est soldée (couverture par son abonnement, posée au join).
    // Sans le plafond par place, ce formulaire lui refacturait ses 6,25 € déjà couverts.
    prismaMock.reservation.findUnique.mockResolvedValue({
      totalPrice: '25.00', userId: 'org',
      resource: { clubId: 'club-1', attributes: { format: 'double' },
        clubSport: { sport: { key: 'padel' } } },
    } as any);
    prismaMock.reservationParticipant.findUnique.mockResolvedValue({
      id: 'p-joueur', isOrganizer: false, share: '6.25',
    } as any);
    prismaMock.payment.aggregate.mockImplementation(((args: any) =>
      Promise.resolve({ _sum: { amount: 6.25, refundedAmount: 0 } })) as any);

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${joueurToken}`)
      .send({ reservationId: 'res-1', type: 'payment', payShare: true })
      .expect(400);

    expect(res.body.error).toBe('AMOUNT_TOO_SMALL');
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });

  it('un participant sur un terrain déjà soldé : AMOUNT_TOO_SMALL (rien à facturer)', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      totalPrice: '25.00', userId: 'org',
      resource: { clubId: 'club-1', attributes: { format: 'double' },
        clubSport: { sport: { key: 'padel' } } },
    } as any);
    prismaMock.reservationParticipant.findUnique.mockResolvedValue({
      id: 'p-joueur', isOrganizer: false, share: '6.25',
    } as any);
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 25, refundedAmount: 0 } } as any);

    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${joueurToken}`)
      .send({ reservationId: 'res-1', type: 'payment', payShare: true });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'AMOUNT_TOO_SMALL' });
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });
});


describe('consent before intent creation', () => {
  it('records organizer CGV before creating the payable intent', async () => {
    mockResa('padel', 'double', 40);
    jest.spyOn(ClubPageService.prototype, 'resolveLegalRevision').mockResolvedValueOnce('rev-consent');
    prismaMock.reservation.updateMany.mockResolvedValue({ count: 1 } as any);
    const res = await request(app).post(url).set('Authorization', 'Bearer ' + token).send({ reservationId: 'res-1', type: 'payment', cgvAccepted: true });
    expect(res.status).toBe(200);
    expect(prismaMock.reservation.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'res-1', userId: 'user-1', status: 'PENDING', cgvAcceptedAt: null }),
      data: expect.objectContaining({ cgvAcceptedAt: expect.any(Date), cgvRevisionId: 'rev-consent' }),
    }));
    expect(prismaMock.reservation.updateMany.mock.invocationCallOrder[0]).toBeLessThan(createPaymentIntent.mock.invocationCallOrder[0]);
  });

  it('records consent before a setup intent too', async () => {
    mockResa('padel', 'double', 40);
    jest.spyOn(ClubPageService.prototype, 'resolveLegalRevision').mockResolvedValueOnce('rev-setup');
    prismaMock.reservation.updateMany.mockResolvedValue({ count: 1 } as any);
    await request(app).post(url).set('Authorization', 'Bearer ' + token)
      .send({ reservationId: 'res-1', type: 'setup', cgvAccepted: true }).expect(200);
    expect(prismaMock.reservation.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ cgvAcceptedAt: expect.any(Date), cgvRevisionId: 'rev-setup' }),
    }));
    expect(prismaMock.reservation.updateMany.mock.invocationCallOrder[0]).toBeLessThan(createSetupIntent.mock.invocationCallOrder[0]);
  });

  it('does not invent consent when the request does not explicitly accept CGV', async () => {
    mockResa('padel', 'double', 40);
    await request(app).post(url).set('Authorization', 'Bearer ' + token)
      .send({ reservationId: 'res-1', type: 'payment', cgvAccepted: false }).expect(200);
    expect(prismaMock.reservation.updateMany).not.toHaveBeenCalled();
  });

  it('a participant cannot record consent on behalf of the organizer', async () => {
    mockResa('padel', 'double', 40);
    const participantToken = jwt.sign({ id: 'other-user', email: 'other@x.fr' }, SECRET, { expiresIn: '1h' });
    prismaMock.reservationParticipant.findUnique.mockResolvedValue({ id: 'part-1', isOrganizer: false, share: 10 } as any);
    await request(app).post(url).set('Authorization', 'Bearer ' + participantToken)
      .send({ reservationId: 'res-1', type: 'payment', payShare: true, cgvAccepted: true }).expect(200);
    expect(prismaMock.reservation.updateMany).not.toHaveBeenCalled();
  });

});
