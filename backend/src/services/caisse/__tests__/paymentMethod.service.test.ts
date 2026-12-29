import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';

const getCardDetails = jest.fn();
const detachCard = jest.fn();
jest.mock('../stripe.service', () => ({
  StripeService: jest.fn().mockImplementation(() => ({ getCardDetails, detachCard })),
}));

import { PaymentMethodService } from '../paymentMethod.service';

const ACTIVE = { id: 'club-1', status: 'ACTIVE', requireCardFingerprint: false, stripeAccountId: 'acct_1' };

beforeEach(() => { getCardDetails.mockReset(); detachCard.mockReset(); prismaMock.subscription.count.mockResolvedValue(0 as any); });

describe('PaymentMethodService.getMyPaymentMethod', () => {
  it('null si aucune carte (defaultPaymentMethodId null)', async () => {
    prismaMock.club.findUnique.mockResolvedValue(ACTIVE as any);
    prismaMock.clubStripeCustomer.findUnique.mockResolvedValue({ defaultPaymentMethodId: null } as any);
    expect(await new PaymentMethodService().getMyPaymentMethod('demo', 'u1')).toBeNull();
  });

  it('renvoie les détails stockés sans appeler Stripe', async () => {
    prismaMock.club.findUnique.mockResolvedValue(ACTIVE as any);
    prismaMock.clubStripeCustomer.findUnique.mockResolvedValue({
      defaultPaymentMethodId: 'pm_1', cardBrand: 'visa', cardLast4: '4242', cardExpMonth: 4, cardExpYear: 2027,
    } as any);
    prismaMock.subscription.count.mockResolvedValue(0 as any);
    const res = await new PaymentMethodService().getMyPaymentMethod('demo', 'u1');
    expect(res).toEqual({
      brand: 'visa', last4: '4242', expMonth: 4, expYear: 2027,
      blocking: { recurringSubscriptions: 0, fingerprintRequired: false },
    });
    expect(getCardDetails).not.toHaveBeenCalled();
  });

  it('backfill depuis Stripe quand last4 absent (carte legacy)', async () => {
    prismaMock.club.findUnique.mockResolvedValue(ACTIVE as any);
    prismaMock.clubStripeCustomer.findUnique.mockResolvedValue({ defaultPaymentMethodId: 'pm_1', cardLast4: null } as any);
    getCardDetails.mockResolvedValue({ brand: 'mastercard', last4: '1111', expMonth: 1, expYear: 2030 });
    prismaMock.clubStripeCustomer.update.mockResolvedValue({} as any);
    prismaMock.subscription.count.mockResolvedValue(0 as any);
    const res = await new PaymentMethodService().getMyPaymentMethod('demo', 'u1');
    expect(getCardDetails).toHaveBeenCalledWith('club-1', 'pm_1');
    expect(prismaMock.clubStripeCustomer.update).toHaveBeenCalled();
    expect(res).toEqual({
      brand: 'mastercard', last4: '1111', expMonth: 1, expYear: 2030,
      blocking: { recurringSubscriptions: 0, fingerprintRequired: false },
    });
  });

  it('forme dégradée non bloquante si Stripe échoue au backfill', async () => {
    prismaMock.club.findUnique.mockResolvedValue(ACTIVE as any);
    prismaMock.clubStripeCustomer.findUnique.mockResolvedValue({ defaultPaymentMethodId: 'pm_1', cardLast4: null } as any);
    getCardDetails.mockRejectedValue(new Error('stripe down'));
    prismaMock.subscription.count.mockResolvedValue(0 as any);
    const res = await new PaymentMethodService().getMyPaymentMethod('demo', 'u1');
    expect(res).toEqual({
      brand: null, last4: null, expMonth: null, expYear: null,
      blocking: { recurringSubscriptions: 0, fingerprintRequired: false },
    });
  });

  it('CLUB_NOT_FOUND si club inexistant ou suspendu', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    await expect(new PaymentMethodService().getMyPaymentMethod('demo', 'u1')).rejects.toThrow('CLUB_NOT_FOUND');
  });
});

describe('PaymentMethodService — blocking (ce que le retrait casserait)', () => {
  const carteEnBase = () => prismaMock.clubStripeCustomer.findUnique.mockResolvedValue({
    defaultPaymentMethodId: 'pm_1', cardBrand: 'visa', cardLast4: '4242', cardExpMonth: 4, cardExpYear: 2027,
  } as any);

  it('compte les abonnements reconduits que le retrait mettrait en echec', async () => {
    prismaMock.club.findUnique.mockResolvedValue(ACTIVE as any);
    carteEnBase();
    prismaMock.subscription.count.mockResolvedValue(2 as any);
    const res = await new PaymentMethodService().getMyPaymentMethod('demo', 'u1');
    expect(res!.blocking.recurringSubscriptions).toBe(2);
    expect(prismaMock.subscription.count).toHaveBeenCalledWith({
      where: {
        clubId: 'club-1', userId: 'u1',
        billingMode: 'RECURRING',
        status: { in: ['ACTIVE', 'PAST_DUE'] },
        stripeSubscriptionId: { not: null },
      },
    });
  });

  // ⚠️ Miroir EXACT de la condition serveur de confirmReservation :
  // `club.requireCardFingerprint && club.stripeAccountId`. Les deux doivent rester d'accord,
  // sinon l'écran annonce une conséquence qui n'arrivera pas (ou tait celle qui arrivera).
  it('annonce l’empreinte quand le club l’exige ET peut la prendre', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ ...ACTIVE, requireCardFingerprint: true } as any);
    carteEnBase();
    prismaMock.subscription.count.mockResolvedValue(0 as any);
    const res = await new PaymentMethodService().getMyPaymentMethod('demo', 'u1');
    expect(res!.blocking.fingerprintRequired).toBe(true);
  });

  it('n’annonce pas l’empreinte si le club n’a pas de compte Stripe', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ ...ACTIVE, requireCardFingerprint: true, stripeAccountId: null } as any);
    carteEnBase();
    prismaMock.subscription.count.mockResolvedValue(0 as any);
    const res = await new PaymentMethodService().getMyPaymentMethod('demo', 'u1');
    expect(res!.blocking.fingerprintRequired).toBe(false);
  });

  it('rien a annoncer par defaut', async () => {
    prismaMock.club.findUnique.mockResolvedValue(ACTIVE as any);
    carteEnBase();
    prismaMock.subscription.count.mockResolvedValue(0 as any);
    const res = await new PaymentMethodService().getMyPaymentMethod('demo', 'u1');
    expect(res!.blocking).toEqual({ recurringSubscriptions: 0, fingerprintRequired: false });
  });
});

describe('PaymentMethodService.removeMyPaymentMethod', () => {
  it('détache puis nullifie la carte', async () => {
    prismaMock.club.findUnique.mockResolvedValue(ACTIVE as any);
    prismaMock.clubStripeCustomer.findUnique.mockResolvedValue({ defaultPaymentMethodId: 'pm_1' } as any);
    detachCard.mockResolvedValue(undefined);
    prismaMock.clubStripeCustomer.update.mockResolvedValue({} as any);
    const res = await new PaymentMethodService().removeMyPaymentMethod('demo', 'u1');
    expect(detachCard).toHaveBeenCalledWith('club-1', 'pm_1');
    expect(prismaMock.clubStripeCustomer.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { defaultPaymentMethodId: null, cardBrand: null, cardLast4: null, cardExpMonth: null, cardExpYear: null },
    }));
    expect(res).toEqual({ ok: true });
  });

  it('nullifie même si le détachement Stripe échoue (best-effort)', async () => {
    prismaMock.club.findUnique.mockResolvedValue(ACTIVE as any);
    prismaMock.clubStripeCustomer.findUnique.mockResolvedValue({ defaultPaymentMethodId: 'pm_1' } as any);
    detachCard.mockRejectedValue(new Error('already detached'));
    prismaMock.clubStripeCustomer.update.mockResolvedValue({} as any);
    const res = await new PaymentMethodService().removeMyPaymentMethod('demo', 'u1');
    expect(prismaMock.clubStripeCustomer.update).toHaveBeenCalled();
    expect(res).toEqual({ ok: true });
  });

  it('ok:true sans rien faire si aucune carte', async () => {
    prismaMock.club.findUnique.mockResolvedValue(ACTIVE as any);
    prismaMock.clubStripeCustomer.findUnique.mockResolvedValue({ defaultPaymentMethodId: null } as any);
    const res = await new PaymentMethodService().removeMyPaymentMethod('demo', 'u1');
    expect(detachCard).not.toHaveBeenCalled();
    expect(res).toEqual({ ok: true });
  });
});
