import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { OfferService } from '../offer.service';

const CLUB_OK = {
  id: 'c1', status: 'ACTIVE', showOffersPublicly: true, stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
  legalEntityName: 'Padel Arena SAS', legalForm: 'SAS', siret: '12345678900012',
  legalRepresentative: 'Camille Dupont', legalEmail: 'contact@arena.fr',
  legalPhone: '0100000000', mediatorName: 'CM2C',
};

/** Plan vendable de référence ; chaque test ne dévie que du champ qu'il éprouve. */
const SELLABLE = {
  id: 'pl1', name: 'Or', isActive: true, billingMode: 'ONE_OFF', periodPrice: '39',
  periodMonths: 12, commitmentMonths: 0,
  fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
};

describe('OfferService.listPublicOffers', () => {
  let service: OfferService;
  beforeEach(() => { service = new OfferService(); });

  it('opt-out → listes vides sans énumération', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'c1', status: 'ACTIVE', showOffersPublicly: false, stripeAccountId: null, stripeAccountStatus: 'NONE' } as any);
    expect(await service.listPublicOffers('slug')).toEqual({ plans: [], packages: [], onlinePurchase: false });
  });

  it('opt-in → plans + packages actifs, onlinePurchase reflète Stripe ACTIVE', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', status: 'ACTIVE', showOffersPublicly: true, stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
      legalEntityName: 'Padel Arena SAS', legalForm: 'SAS', siret: '12345678900012',
      legalRepresentative: 'Camille Dupont', legalEmail: 'contact@arena.fr',
      legalPhone: '0100000000', mediatorName: 'CM2C',
    } as any);
    prismaMock.subscriptionPlan.findMany.mockResolvedValue([SELLABLE] as any);
    prismaMock.packageTemplate.findMany.mockResolvedValue([{ id: 'tp1', name: 'Carnet 10', kind: 'ENTRIES', price: '90' }] as any);
    const r = await service.listPublicOffers('slug');
    expect(r.plans).toHaveLength(1);
    expect(r.packages).toHaveLength(1);
    expect(r.onlinePurchase).toBe(true);
    expect(prismaMock.subscriptionPlan.findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({ description: true, imageUrl: true }),
    }));
    expect(prismaMock.packageTemplate.findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({ description: true, imageUrl: true, sportKeys: true }),
    }));
  });

  // La vendabilité est tranchée EN MÉMOIRE par le module pur : une seule règle pour la
  // vitrine, la caisse et l'achat en ligne, au lieu d'un `where` SQL qui divergerait.
  it('masque les offres non commercialisables (inactive, hors fenêtre, saison finie)', async () => {
    prismaMock.club.findUnique.mockResolvedValue(CLUB_OK as any);
    prismaMock.packageTemplate.findMany.mockResolvedValue([] as any);
    prismaMock.subscriptionPlan.findMany.mockResolvedValue([
      SELLABLE,
      { ...SELLABLE, id: 'off',    isActive: false },
      { ...SELLABLE, id: 'ferme',  saleClosesAt: new Date('2020-01-01T00:00:00Z') },
      { ...SELLABLE, id: 'pasenc', saleOpensAt:  new Date('2999-01-01T00:00:00Z') },
      { ...SELLABLE, id: 'finie',  fixedStartAt: new Date('2019-01-01T00:00:00Z'), fixedEndAt: new Date('2020-01-01T00:00:00Z') },
    ] as any);

    const r = await service.listPublicOffers('slug');
    expect(r.plans.map((p) => p.id)).toEqual(['pl1']);
  });

  it('garde une offre reconduite en vitrine quand le club peut vendre en ligne', async () => {
    prismaMock.club.findUnique.mockResolvedValue(CLUB_OK as any);
    prismaMock.packageTemplate.findMany.mockResolvedValue([] as any);
    prismaMock.subscriptionPlan.findMany.mockResolvedValue([{ ...SELLABLE, billingMode: 'RECURRING' }] as any);
    expect((await service.listPublicOffers('slug')).plans).toHaveLength(1);
  });

  // Sans Stripe (ou socle légal incomplet), le reconduit n'est pas encaissable : il
  // disparaît de la vitrine au lieu d'y rester en trompe-l'oeil.
  it('masque le reconduit si le club ne peut pas vendre en ligne', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', status: 'ACTIVE', showOffersPublicly: true, stripeAccountId: null, stripeAccountStatus: 'NONE',
    } as any);
    prismaMock.packageTemplate.findMany.mockResolvedValue([] as any);
    prismaMock.subscriptionPlan.findMany.mockResolvedValue([
      SELLABLE, { ...SELLABLE, id: 'rec', billingMode: 'RECURRING' },
    ] as any);
    const r = await service.listPublicOffers('slug');
    expect(r.plans.map((p) => p.id)).toEqual(['pl1']);
  });

  it('club suspendu → CLUB_NOT_FOUND', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'c1', status: 'SUSPENDED' } as any);
    await expect(service.listPublicOffers('slug')).rejects.toThrow('CLUB_NOT_FOUND');
  });

  it('onlinePurchase=false si Stripe ACTIVE mais le socle légal est incomplet', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', status: 'ACTIVE', showOffersPublicly: true, stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
      // aucun champ légal renseigné
    } as any);
    prismaMock.subscriptionPlan.findMany.mockResolvedValue([]);
    prismaMock.packageTemplate.findMany.mockResolvedValue([]);
    const res = await service.listPublicOffers('arena');
    expect(res.onlinePurchase).toBe(false);
  });
});

describe('OfferService.fulfillPaidIntent', () => {
  let service: OfferService;
  beforeEach(() => {
    service = new OfferService();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  });
  const meta = { offerPlanId: 'pl1', offerUserId: 'u1', clubId: 'c1' };

  it('crée Subscription (snapshot) + Payment ONLINE avec receiptNo', async () => {
    prismaMock.payment.findFirst.mockResolvedValue(null as any);
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      id: 'pl1', clubId: 'c1', isActive: true, name: 'Or', periodPrice: '39',
      periodMonths: 12, commitmentMonths: 0, billingMode: 'ONE_OFF', sportKeys: ['padel'], offPeakOnly: true, benefit: 'INCLUDED',
      discountPercent: null, dailyCap: null, weeklyCap: null,
    } as any);
    prismaMock.clubCounter.upsert.mockResolvedValue({ value: 7 } as any);
    prismaMock.subscription.create.mockResolvedValue({ id: 'sub1' } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay1' } as any);
    const r = await service.fulfillPaidIntent(meta, 'pi_1', 3900);
    expect(r).toEqual({ kind: 'plan', id: 'sub1' });
    expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ method: 'ONLINE', status: 'CAPTURED', stripePaymentIntentId: 'pi_1', receiptNo: 7, subscriptionId: 'sub1' }),
    }));
  });

  // L'achat en ligne doit produire EXACTEMENT les mêmes snapshots que la vente en caisse :
  // deux constructeurs de Subscription qui divergent finiraient par diverger pour de bon.
  // Fenêtre volontairement DANS un seul régime horaire (nov → févr / nov, CET partout) :
  // `addMonths` calcule en heure locale, un saut d'heure décalerait l'instant UTC attendu.
  it('pose les mêmes snapshots que la caisse (billingMode, periodMonths, commitmentEndsAt)', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-15T00:00:00Z'));
    prismaMock.payment.findFirst.mockResolvedValue(null as any);
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      id: 'pl1', clubId: 'c1', isActive: true, name: 'Or', periodPrice: '39',
      periodMonths: 3, commitmentMonths: 12, billingMode: 'ONE_OFF',
      fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
      sportKeys: ['padel'], offPeakOnly: true, benefit: 'INCLUDED',
      discountPercent: null, dailyCap: null, weeklyCap: null,
    } as any);
    prismaMock.clubCounter.upsert.mockResolvedValue({ value: 9 } as any);
    prismaMock.subscription.create.mockResolvedValue({ id: 'sub1' } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay1' } as any);

    await service.fulfillPaidIntent(meta, 'pi_9', 3900);

    expect(prismaMock.subscription.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        billingMode: 'ONE_OFF', periodMonths: 3,
        startedAt: new Date('2026-11-15T00:00:00Z'),
        expiresAt: new Date('2027-02-15T00:00:00Z'),
        commitmentEndsAt: new Date('2027-11-15T00:00:00Z'),
      }),
    }));
    jest.useRealTimers();
  });

  it('sur une saison, ouvre la fenêtre fixe et encaisse le montant réellement payé', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-02-01T00:00:00Z'));
    prismaMock.payment.findFirst.mockResolvedValue(null as any);
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      id: 'pl1', clubId: 'c1', isActive: true, name: 'Saison', periodPrice: '300',
      periodMonths: 10, commitmentMonths: 0, billingMode: 'ONE_OFF',
      fixedStartAt: new Date('2026-09-01T00:00:00Z'), fixedEndAt: new Date('2027-07-01T00:00:00Z'),
      saleOpensAt: null, saleClosesAt: null,
      sportKeys: ['padel'], offPeakOnly: true, benefit: 'INCLUDED',
      discountPercent: null, dailyCap: null, weeklyCap: null,
    } as any);
    prismaMock.clubCounter.upsert.mockResolvedValue({ value: 10 } as any);
    prismaMock.subscription.create.mockResolvedValue({ id: 'sub1' } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay1' } as any);

    await service.fulfillPaidIntent(meta, 'pi_10', 14851); // prorata facturé par l'intent

    expect(prismaMock.subscription.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        startedAt: new Date('2027-02-01T00:00:00Z'),
        expiresAt: new Date('2027-07-01T00:00:00Z'),
      }),
    }));
    // Le Payment porte ce que Stripe a RÉELLEMENT encaissé, pas le plein tarif.
    expect(Number(prismaMock.payment.create.mock.calls[0][0].data.amount)).toBeCloseTo(148.51, 2);
    jest.useRealTimers();
  });

  it('idempotent : Payment existant pour ce PaymentIntent → null, rien créé', async () => {
    prismaMock.payment.findFirst.mockResolvedValue({ id: 'pay1' } as any);
    expect(await service.fulfillPaidIntent(meta, 'pi_1', 3900)).toBeNull();
    expect(prismaMock.subscription.create).not.toHaveBeenCalled();
  });

  it('carnet : crée MemberPackage avec crédits + expiration validityDays', async () => {
    prismaMock.payment.findFirst.mockResolvedValue(null as any);
    prismaMock.packageTemplate.findUnique.mockResolvedValue({
      id: 'tp1', clubId: 'c1', isActive: true, name: 'Carnet 10', kind: 'ENTRIES',
      price: '90', entriesCount: 10, walletAmount: null, validityDays: 365,
    } as any);
    prismaMock.clubCounter.upsert.mockResolvedValue({ value: 8 } as any);
    prismaMock.memberPackage.create.mockResolvedValue({ id: 'pkg1' } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay2' } as any);
    const r = await service.fulfillPaidIntent({ offerPackageTemplateId: 'tp1', offerUserId: 'u1', clubId: 'c1' }, 'pi_2', 9000);
    expect(r).toEqual({ kind: 'package', id: 'pkg1' });
    expect(prismaMock.memberPackage.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ creditsTotal: 10, creditsRemaining: 10 }),
    }));
  });

  it('plan désactivé entre intent et confirm → OFFER_NOT_FOUND', async () => {
    prismaMock.payment.findFirst.mockResolvedValue(null as any);
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ id: 'pl1', clubId: 'c1', isActive: false } as any);
    await expect(service.fulfillPaidIntent(meta, 'pi_3', 3900)).rejects.toThrow('OFFER_NOT_FOUND');
  });

  it('fulfillPaidIntent pose cgvAcceptedAt ET cgvRevisionId sur le Payment quand la metadata les porte (carnet)', async () => {
    prismaMock.payment.findFirst.mockResolvedValue(null as any);
    prismaMock.packageTemplate.findUnique.mockResolvedValue({
      id: 'tp1', clubId: 'c1', isActive: true, name: 'Carnet 10', kind: 'ENTRIES',
      price: '90', entriesCount: 10, walletAmount: null, validityDays: null,
    } as any);
    prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
    prismaMock.memberPackage.create.mockResolvedValue({ id: 'pkg1' } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay1' } as any);

    await service.fulfillPaidIntent(
      { offerPackageTemplateId: 'tp1', offerUserId: 'u1', clubId: 'c1', offerCgvAcceptedAt: '2026-07-18T10:00:00.000Z', offerCgvRevisionId: 'rev-1' },
      'pi_1',
      4000,
    );

    expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ cgvAcceptedAt: new Date('2026-07-18T10:00:00.000Z'), cgvRevisionId: 'rev-1' }),
    }));
  });

  it('fulfillPaidIntent pose cgvAcceptedAt ET cgvRevisionId sur le Payment quand la metadata les porte (abonnement)', async () => {
    prismaMock.payment.findFirst.mockResolvedValue(null as any);
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      id: 'pl1', clubId: 'c1', isActive: true, name: 'Or', periodPrice: '39',
      periodMonths: 12, commitmentMonths: 0, billingMode: 'ONE_OFF', sportKeys: ['padel'], offPeakOnly: true, benefit: 'INCLUDED',
      discountPercent: null, dailyCap: null, weeklyCap: null,
    } as any);
    prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
    prismaMock.subscription.create.mockResolvedValue({ id: 'sub1' } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay1' } as any);

    await service.fulfillPaidIntent(
      { offerPlanId: 'pl1', offerUserId: 'u1', clubId: 'c1', offerCgvAcceptedAt: '2026-07-18T10:00:00.000Z', offerCgvRevisionId: 'rev-1' },
      'pi_1',
      3900,
    );

    expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ cgvAcceptedAt: new Date('2026-07-18T10:00:00.000Z'), cgvRevisionId: 'rev-1' }),
    }));
  });
});
