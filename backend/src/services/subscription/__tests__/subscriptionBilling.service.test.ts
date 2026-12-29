import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';

const createRecurring = jest.fn();
const setSubscriptionCancelAt = jest.fn();
jest.mock('../../caisse/stripe.service', () => ({
  StripeService: jest.fn().mockImplementation(() => ({
    createRecurringSubscription: createRecurring,
    setSubscriptionCancelAt,
  })),
}));

// Importé APRÈS les mocks : `subscriptionBilling.service` charge `stripe.service` dès son
// require, or la fabrique de jest.mock lit `createRecurring` — déclaré ci-dessus.
import { SubscriptionBillingService } from '../subscriptionBilling.service';

const PLAN = {
  id: 'p1', clubId: 'club-1', name: 'Abo', isActive: true, billingMode: 'RECURRING',
  periodPrice: { toString: () => '30' }, periodMonths: 1, commitmentMonths: 12,
  sportKeys: ['padel'], offPeakOnly: false, benefit: 'INCLUDED', discountPercent: null,
  dailyCap: null, weeklyCap: null,
  fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
};

/** Plan trouvé, membre du club trouvé, Stripe qui répond : le chemin nominal. */
function happyPath(plan: Record<string, unknown> = PLAN, stripeResult?: Record<string, unknown>) {
  prismaMock.subscriptionPlan.findUnique.mockResolvedValue(plan as any);
  prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'm1' } as any);
  createRecurring.mockResolvedValue(stripeResult ?? {
    stripeSubscriptionId: 'sub_1', currentPeriodEnd: new Date('2026-04-01T00:00:00Z'),
  });
  prismaMock.subscription.create.mockResolvedValue({ id: 's1' } as any);
}

/** Données passées à `subscription.create` (unique appel du test courant). */
function createdData() {
  return (prismaMock.subscription.create as unknown as jest.Mock).mock.calls[0][0].data;
}

describe('SubscriptionBillingService — subscribe', () => {
  beforeEach(() => { jest.clearAllMocks(); });
  afterEach(() => { jest.useRealTimers(); });

  it('refuse un plan qui appartient à un autre club', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ ...PLAN, clubId: 'club-2' } as any);
    await expect(new SubscriptionBillingService().subscribe('club-1', 'u1', 'p1'))
      .rejects.toThrow('PLAN_NOT_FOUND');
  });

  // ⚠️ Ici un doublon ne coûte pas une ligne en trop : c'est un SECOND prélèvement mensuel,
  // qui repartira tout seul chaque mois. Un double clic ou un retour en arrière du navigateur
  // suffit — et rien côté Stripe ne dédoublonne (`subscriptions.create` accepte volontiers
  // deux abonnements identiques pour le même client).
  it('refuse un second abonnement au même plan (double clic → double prélèvement)', async () => {
    happyPath();
    prismaMock.subscription.findFirst.mockResolvedValue({ id: 'deja' } as any);

    await expect(new SubscriptionBillingService().subscribe('club-1', 'u1', 'p1'))
      .rejects.toThrow('ALREADY_SUBSCRIBED');

    expect(createRecurring).not.toHaveBeenCalled();
    expect(prismaMock.subscription.create).not.toHaveBeenCalled();
  });

  it('un abonnement ANNULÉ ne bloque pas une nouvelle souscription', async () => {
    happyPath();
    // `findFirst` filtre déjà sur les statuts couvrants : il ne rend rien ici.
    prismaMock.subscription.findFirst.mockResolvedValue(null as any);

    await expect(new SubscriptionBillingService().subscribe('club-1', 'u1', 'p1')).resolves.toBeDefined();
    expect(createRecurring).toHaveBeenCalled();
  });

  it('refuse un plan à paiement unique', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ ...PLAN, billingMode: 'ONE_OFF' } as any);
    await expect(new SubscriptionBillingService().subscribe('club-1', 'u1', 'p1'))
      .rejects.toThrow('PLAN_NOT_SELLABLE');
    expect(createRecurring).not.toHaveBeenCalled();
  });

  it('refuse une offre hors de sa fenêtre de commercialisation', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-03-01T00:00:00Z'));
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      ...PLAN, saleOpensAt: new Date('2026-06-01T00:00:00Z'),
    } as any);
    await expect(new SubscriptionBillingService().subscribe('club-1', 'u1', 'p1'))
      .rejects.toThrow('PLAN_NOT_SELLABLE');
    expect(createRecurring).not.toHaveBeenCalled();
  });

  it('refuse un non-membre sans rien créer chez Stripe', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue(PLAN as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null);
    await expect(new SubscriptionBillingService().subscribe('club-1', 'u1', 'p1'))
      .rejects.toThrow('MEMBER_NOT_FOUND');
    expect(createRecurring).not.toHaveBeenCalled();
  });

  it('crée la ligne Palova en synchrone avec l’id Stripe et l’engagement', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-03-01T00:00:00Z'));
    happyPath();

    await new SubscriptionBillingService().subscribe('club-1', 'u1', 'p1');

    expect(prismaMock.subscription.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        stripeSubscriptionId: 'sub_1',
        billingMode: 'RECURRING',
        expiresAt: new Date('2026-04-01T00:00:00Z'),
        commitmentEndsAt: new Date('2027-03-01T00:00:00Z'),
        renewalDeadlineAt: new Date('2027-03-01T00:00:00Z'),
      }),
    }));
  });

  it('reprend les snapshots du plan (source unique periodCreateData)', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-03-01T00:00:00Z'));
    happyPath({ ...PLAN, sportKeys: ['padel', 'tennis'], offPeakOnly: true, dailyCap: 2 });

    await new SubscriptionBillingService().subscribe('club-1', 'u1', 'p1');

    expect(createdData()).toMatchObject({
      clubId: 'club-1', userId: 'u1', planId: 'p1', status: 'ACTIVE',
      startedAt: new Date('2026-03-01T00:00:00Z'),
      sportKeys: ['padel', 'tennis'], offPeakOnly: true, dailyCap: 2, benefit: 'INCLUDED',
      periodMonths: 1,
    });
  });

  it('mensuel sans engagement : aucune échéance de reconduction à surveiller', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-03-01T00:00:00Z'));
    happyPath({ ...PLAN, commitmentMonths: 0 });

    await new SubscriptionBillingService().subscribe('club-1', 'u1', 'p1');

    expect(createdData()).toMatchObject({ commitmentEndsAt: null, renewalDeadlineAt: null });
  });

  it('sans période renvoyée par Stripe, la fin de période est calculée sur place', async () => {
    // Fenêtre mai → août : un seul régime horaire (l'arithmétique de `addMonths` se fait en
    // heure locale, une fenêtre à cheval sur un changement d'heure décalerait l'instant UTC).
    jest.useFakeTimers().setSystemTime(new Date('2026-05-01T00:00:00Z'));
    happyPath({ ...PLAN, periodMonths: 3 }, { stripeSubscriptionId: 'sub_x', currentPeriodEnd: null });

    await new SubscriptionBillingService().subscribe('club-1', 'u1', 'p1');

    expect(createdData().expiresAt).toEqual(new Date('2026-08-01T00:00:00Z'));
  });

  it('hors saison, ni borne d’arrêt ni calage du cycle', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-03-01T00:00:00Z'));
    happyPath();

    await new SubscriptionBillingService().subscribe('club-1', 'u1', 'p1');

    expect(createRecurring).toHaveBeenCalledWith(expect.objectContaining({
      clubId: 'club-1', userId: 'u1', planId: 'p1', planName: 'Abo',
      priceCents: 3000, periodMonths: 1,
      cancelAt: null, billingCycleAnchor: null,
    }));
  });

  it('sur une saison, borne l’abonnement Stripe à la date de fin', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-09-15T00:00:00Z'));
    happyPath({
      ...PLAN, commitmentMonths: 0,
      fixedStartAt: new Date('2026-09-01T00:00:00Z'),
      fixedEndAt: new Date('2027-07-01T00:00:00Z'),
    }, { stripeSubscriptionId: 'sub_2', currentPeriodEnd: new Date('2026-10-01T00:00:00Z') });

    await new SubscriptionBillingService().subscribe('club-1', 'u1', 'p1');

    expect(createRecurring).toHaveBeenCalledWith(expect.objectContaining({
      cancelAt: new Date('2027-07-01T00:00:00Z'),
      billingCycleAnchor: new Date('2026-10-01T00:00:00Z'),
    }));
  });
});

describe('SubscriptionBillingService — onInvoicePaid', () => {
  const NOW = new Date('2026-04-01T00:00:00Z');
  const SUB = {
    id: 's1', clubId: 'club-1', userId: 'u1', status: 'PAST_DUE',
    billingMode: 'RECURRING', periodMonths: 1,
    commitmentEndsAt: new Date('2027-03-01T00:00:00Z'),
    expiresAt: new Date('2026-04-01T00:00:00Z'),
    plan: { name: 'Abo' },
  };
  const INVOICE = {
    stripeSubscriptionId: 'sub_1', paymentIntentId: 'pi_1',
    amountCents: 3000, periodEnd: new Date('2026-05-01T00:00:00Z'),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(NOW);
    prismaMock.$transaction.mockImplementation(((cb: any) => cb(prismaMock)) as any);
    prismaMock.clubCounter.upsert.mockResolvedValue({ value: 7 } as any);
  });
  afterEach(() => { jest.useRealTimers(); });

  it('crée le paiement, prolonge les droits et repasse en ACTIVE', async () => {
    prismaMock.payment.findFirst.mockResolvedValue(null);
    prismaMock.subscription.findUnique.mockResolvedValue(SUB as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay' } as any);
    prismaMock.subscription.update.mockResolvedValue({ id: 's1' } as any);

    await new SubscriptionBillingService().onInvoicePaid(INVOICE);

    expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        clubId: 'club-1', subscriptionId: 's1',
        method: 'ONLINE', status: 'CAPTURED', stripePaymentIntentId: 'pi_1', receiptNo: 7,
      }),
    }));
    expect(prismaMock.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 's1' },
      data: expect.objectContaining({ status: 'ACTIVE', expiresAt: new Date('2026-05-01T00:00:00Z') }),
    }));
  });

  it('est idempotent : un rejeu ne crée pas un second paiement', async () => {
    prismaMock.payment.findFirst.mockResolvedValue({ id: 'pay-existant' } as any);

    await new SubscriptionBillingService().onInvoicePaid(INVOICE);

    expect(prismaMock.payment.create).not.toHaveBeenCalled();
    expect(prismaMock.subscription.update).not.toHaveBeenCalled();
  });

  it('recalcule l’échéance de l’avis pour la nouvelle période', async () => {
    prismaMock.payment.findFirst.mockResolvedValue(null);
    prismaMock.subscription.findUnique.mockResolvedValue({
      ...SUB, commitmentEndsAt: null, periodMonths: 12,
    } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay' } as any);
    prismaMock.subscription.update.mockResolvedValue({ id: 's1' } as any);

    await new SubscriptionBillingService().onInvoicePaid({
      ...INVOICE, paymentIntentId: 'pi_2', amountCents: 30000,
      periodEnd: new Date('2027-05-01T00:00:00Z'),
    });

    expect(prismaMock.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ renewalDeadlineAt: new Date('2027-05-01T00:00:00Z') }),
    }));
  });

  it('un mensuel sans engagement reste hors du champ de l’avis', async () => {
    prismaMock.payment.findFirst.mockResolvedValue(null);
    prismaMock.subscription.findUnique.mockResolvedValue({ ...SUB, commitmentEndsAt: null } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay' } as any);
    prismaMock.subscription.update.mockResolvedValue({ id: 's1' } as any);

    await new SubscriptionBillingService().onInvoicePaid(INVOICE);

    expect(prismaMock.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ renewalDeadlineAt: null }),
    }));
  });

  it('abonnement introuvable → erreur NON terminale (Stripe doit rejouer)', async () => {
    prismaMock.payment.findFirst.mockResolvedValue(null);
    prismaMock.subscription.findUnique.mockResolvedValue(null);

    const err = await new SubscriptionBillingService().onInvoicePaid(INVOICE).catch((e) => e);

    expect(err).toBeInstanceOf(Error);
    // Le tri de `stripe-webhooks.ts` : un message en UPPER_SNAKE_CASE serait TERMINAL (200,
    // aucun rejeu) et le paiement encaissé serait perdu — la course avec la souscription
    // synchrone se répare d'elle-même au rejeu suivant.
    expect((err as Error).message).not.toMatch(/^[A-Z][A-Z0-9_]{2,}$/);
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });
});

describe('SubscriptionBillingService — échec et suppression côté Stripe', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it('une facture impayée passe l’abonnement en PAST_DUE', async () => {
    prismaMock.subscription.updateMany.mockResolvedValue({ count: 1 } as any);
    await new SubscriptionBillingService().onInvoiceFailed('sub_1');
    expect(prismaMock.subscription.updateMany).toHaveBeenCalledWith({
      where: { stripeSubscriptionId: 'sub_1' }, data: { status: 'PAST_DUE' },
    });
  });

  it('une souscription supprimée chez Stripe passe en CANCELLED', async () => {
    prismaMock.subscription.updateMany.mockResolvedValue({ count: 1 } as any);
    await new SubscriptionBillingService().onStripeSubscriptionDeleted('sub_1');
    expect(prismaMock.subscription.updateMany).toHaveBeenCalledWith({
      where: { stripeSubscriptionId: 'sub_1' }, data: { status: 'CANCELLED' },
    });
  });
});
