import fs from 'fs';
import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';

// Propagation de l'arrêt vers Stripe : mockée. L'import du service vient APRÈS, sans quoi la
// fabrique de jest.mock lirait `setCancelAtMock` avant son initialisation (TDZ).
const setCancelAtMock = jest.fn();
jest.mock('../../caisse/stripe.service', () => ({
  StripeService: jest.fn().mockImplementation(() => ({ setSubscriptionCancelAt: setCancelAtMock })),
}));

import { SubscriptionService } from '../subscription.service';
import { addMonths } from '../subscriptionPeriod';

const SPORTS = [{ key: 'padel' }, { key: 'squash' }];

describe('SubscriptionService — createPlan', () => {
  let service: SubscriptionService;
  beforeEach(() => {
    service = new SubscriptionService();
    prismaMock.sport.findMany.mockResolvedValue(SPORTS as any);
  });

  it('crée un plan INCLUDED valide', async () => {
    prismaMock.subscriptionPlan.create.mockResolvedValue({ id: 'plan-1' } as any);
    await service.createPlan('club-1', {
      name: 'Abo Padel', sportKeys: ['padel'], periodPrice: 69, periodMonths: 12, billingMode: 'ONE_OFF',
      offPeakOnly: true, benefit: 'INCLUDED',
    });
    expect(prismaMock.subscriptionPlan.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        clubId: 'club-1', sportKeys: ['padel'], offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null,
      }),
    }));
  });

  it('exige discountPercent (1..100) si DISCOUNT', async () => {
    await expect(service.createPlan('club-1', {
      name: 'x', sportKeys: ['padel'], periodPrice: 69, periodMonths: 12, billingMode: 'ONE_OFF', benefit: 'DISCOUNT',
    })).rejects.toThrow('VALIDATION_ERROR');
    await expect(service.createPlan('club-1', {
      name: 'x', sportKeys: ['padel'], periodPrice: 69, periodMonths: 12, billingMode: 'ONE_OFF', benefit: 'DISCOUNT', discountPercent: 150,
    })).rejects.toThrow('VALIDATION_ERROR');
  });

  it('refuse un sportKey hors catalogue', async () => {
    await expect(service.createPlan('club-1', {
      name: 'x', sportKeys: ['tennis'], periodPrice: 69, periodMonths: 12, billingMode: 'ONE_OFF', benefit: 'INCLUDED',
    })).rejects.toThrow('VALIDATION_ERROR');
  });

  it('refuse sportKeys vide, prix ≤ 0, période < 1, mode de facturation inconnu, cap ≤ 0', async () => {
    const base = { name: 'x', sportKeys: ['padel'], periodPrice: 69, periodMonths: 12, billingMode: 'ONE_OFF', benefit: 'INCLUDED' as const };
    await expect(service.createPlan('club-1', { ...base, sportKeys: [] })).rejects.toThrow('VALIDATION_ERROR');
    await expect(service.createPlan('club-1', { ...base, periodPrice: 0 })).rejects.toThrow('VALIDATION_ERROR');
    await expect(service.createPlan('club-1', { ...base, periodMonths: 0 })).rejects.toThrow('VALIDATION_ERROR');
    await expect(service.createPlan('club-1', { ...base, billingMode: 'MENSUEL' })).rejects.toThrow('VALIDATION_ERROR');
    await expect(service.createPlan('club-1', { ...base, dailyCap: 0 })).rejects.toThrow('VALIDATION_ERROR');
  });

  it('stocke la description complète (trim), null si absente', async () => {
    prismaMock.subscriptionPlan.create.mockResolvedValue({ id: 'plan-2' } as any);
    await service.createPlan('club-1', {
      name: 'Abo Padel', sportKeys: ['padel'], periodPrice: 69, periodMonths: 12, billingMode: 'ONE_OFF', benefit: 'INCLUDED',
      description: '  Accès illimité en heures creuses.  ',
    });
    expect(prismaMock.subscriptionPlan.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ description: 'Accès illimité en heures creuses.' }),
    }));
    await service.createPlan('club-1', { name: 'x', sportKeys: ['padel'], periodPrice: 69, periodMonths: 12, billingMode: 'ONE_OFF', benefit: 'INCLUDED' });
    expect(prismaMock.subscriptionPlan.create).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ description: null }),
    }));
  });
});

describe('SubscriptionService — validation des nouveaux champs', () => {
  let service: SubscriptionService;
  beforeEach(() => {
    service = new SubscriptionService();
    prismaMock.sport.findMany.mockResolvedValue(SPORTS as any);
  });
  const base = {
    name: 'Abo', sportKeys: ['padel'], periodPrice: 69, periodMonths: 12,
    benefit: 'INCLUDED' as const, billingMode: 'ONE_OFF' as const, commitmentMonths: 0,
  };

  it('refuse periodMonths < 1', async () => {
    await expect(service.createPlan('club-1', { ...base, periodMonths: 0 }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('refuse un engagement sur une offre à paiement unique', async () => {
    await expect(service.createPlan('club-1', { ...base, commitmentMonths: 12 }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('accepte un engagement sur une offre reconduite', async () => {
    prismaMock.subscriptionPlan.create.mockResolvedValue({ id: 'p' } as any);
    await service.createPlan('club-1', { ...base, billingMode: 'RECURRING', periodMonths: 1, commitmentMonths: 12 });
    expect(prismaMock.subscriptionPlan.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ billingMode: 'RECURRING', commitmentMonths: 12 }),
    }));
  });

  it('refuse une fenêtre fixe dont la fin précède le début', async () => {
    await expect(service.createPlan('club-1', {
      ...base,
      fixedStartAt: '2026-09-01T00:00:00Z', fixedEndAt: '2026-08-01T00:00:00Z',
    })).rejects.toThrow('VALIDATION_ERROR');
  });

  it('refuse une fenêtre fixe à une seule borne', async () => {
    await expect(service.createPlan('club-1', { ...base, fixedStartAt: '2026-09-01T00:00:00Z' }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('refuse une saison reconduite plus courte qu’une période', async () => {
    await expect(service.createPlan('club-1', {
      ...base, billingMode: 'RECURRING', periodMonths: 12,
      fixedStartAt: '2026-09-01T00:00:00Z', fixedEndAt: '2026-12-01T00:00:00Z',
    })).rejects.toThrow('VALIDATION_ERROR');
  });

  it('persiste les 7 nouveaux champs', async () => {
    prismaMock.subscriptionPlan.create.mockResolvedValue({ id: 'p' } as any);
    await service.createPlan('club-1', {
      ...base, billingMode: 'RECURRING', periodMonths: 1, commitmentMonths: 12,
      fixedStartAt: null, fixedEndAt: null,
      saleOpensAt: '2026-06-01T00:00:00Z', saleClosesAt: '2026-10-31T00:00:00Z',
    });
    expect(prismaMock.subscriptionPlan.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        billingMode: 'RECURRING', periodMonths: 1, commitmentMonths: 12,
        saleOpensAt: new Date('2026-06-01T00:00:00Z'),
        saleClosesAt: new Date('2026-10-31T00:00:00Z'),
      }),
    }));
  });
});

describe('SubscriptionService — updatePlan', () => {
  let service: SubscriptionService;
  beforeEach(() => {
    service = new SubscriptionService();
    prismaMock.sport.findMany.mockResolvedValue(SPORTS as any);
  });

  it('refuse un plan d\'un autre club', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ id: 'plan-1', clubId: 'autre' } as any);
    await expect(service.updatePlan('plan-1', 'club-1', { isActive: false })).rejects.toThrow('PLAN_NOT_FOUND');
  });

  it('met à jour les champs fournis (avec revalidation)', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      id: 'plan-1', clubId: 'club-1', name: 'Abo', sportKeys: ['padel'], periodPrice: 69,
      periodMonths: 12, commitmentMonths: 0, billingMode: 'ONE_OFF',
      fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
      offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
    } as any);
    prismaMock.subscriptionPlan.update.mockResolvedValue({ id: 'plan-1' } as any);
    await service.updatePlan('plan-1', 'club-1', { periodPrice: 75, isActive: false });
    const data = prismaMock.subscriptionPlan.update.mock.calls[0][0].data as any;
    expect(Number(data.periodPrice)).toBe(75);
    expect(data.isActive).toBe(false);
  });

  // Garde-fou du piège maison : updatePlan revalide sur `merged` PUIS recompose `data`
  // champ par champ — un champ oublié dans `data` est validé puis jamais écrit.
  it('écrit réellement les nouveaux champs (merged ET data)', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      id: 'plan-1', clubId: 'club-1', name: 'Abo', sportKeys: ['padel'], periodPrice: 69,
      periodMonths: 12, commitmentMonths: 0, billingMode: 'ONE_OFF',
      fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
      offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
    } as any);
    prismaMock.subscriptionPlan.update.mockResolvedValue({ id: 'plan-1' } as any);
    await service.updatePlan('plan-1', 'club-1', {
      billingMode: 'RECURRING', periodMonths: 1, commitmentMonths: 12,
      fixedStartAt: '2026-09-01T00:00:00Z', fixedEndAt: '2027-06-30T00:00:00Z',
      saleOpensAt: '2026-06-01T00:00:00Z', saleClosesAt: '2026-10-31T00:00:00Z',
    });
    const data = prismaMock.subscriptionPlan.update.mock.calls[0][0].data as any;
    expect(data).toEqual(expect.objectContaining({
      billingMode: 'RECURRING', periodMonths: 1, commitmentMonths: 12,
      fixedStartAt: new Date('2026-09-01T00:00:00Z'), fixedEndAt: new Date('2027-06-30T00:00:00Z'),
      saleOpensAt: new Date('2026-06-01T00:00:00Z'), saleClosesAt: new Date('2026-10-31T00:00:00Z'),
    }));
  });

  // L'état fusionné doit être revalidé : un engagement posé sur un plan resté ONE_OFF
  // n'est refusable que si `merged` reprend bien le billingMode existant.
  it('revalide sur l’état fusionné (engagement seul sur un plan ONE_OFF)', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      id: 'plan-1', clubId: 'club-1', name: 'Abo', sportKeys: ['padel'], periodPrice: 69,
      periodMonths: 12, commitmentMonths: 0, billingMode: 'ONE_OFF',
      fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
      offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
    } as any);
    await expect(service.updatePlan('plan-1', 'club-1', { commitmentMonths: 12 }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('met à jour la description (efface si chaîne vide)', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      id: 'plan-1', clubId: 'club-1', name: 'Abo', sportKeys: ['padel'], periodPrice: 69,
      periodMonths: 12, commitmentMonths: 0, billingMode: 'ONE_OFF',
      fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
      offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
    } as any);
    prismaMock.subscriptionPlan.update.mockResolvedValue({ id: 'plan-1' } as any);
    await service.updatePlan('plan-1', 'club-1', { description: 'Nouveau texte' });
    expect(prismaMock.subscriptionPlan.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ description: 'Nouveau texte' }),
    }));
    await service.updatePlan('plan-1', 'club-1', { description: '   ' });
    expect(prismaMock.subscriptionPlan.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ description: null }),
    }));
  });

  it('updatePlan avec imageUrl:null supprime le fichier existant', async () => {
    const unlink = jest.spyOn(fs.promises, 'unlink').mockResolvedValue();
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      id: 'plan-1', clubId: 'club-1', name: 'Abo', sportKeys: ['padel'], periodPrice: 69,
      periodMonths: 12, commitmentMonths: 0, billingMode: 'ONE_OFF',
      fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
      offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
      imageUrl: '/uploads/offers/plan-1-111.jpg',
    } as any);
    prismaMock.subscriptionPlan.update.mockResolvedValue({ id: 'plan-1' } as any);
    await service.updatePlan('plan-1', 'club-1', { imageUrl: null });
    expect(unlink).toHaveBeenCalledWith(expect.stringContaining('plan-1-111.jpg'));
    expect(prismaMock.subscriptionPlan.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ imageUrl: null }),
    }));
    unlink.mockRestore();
  });

  it('setImage pose la nouvelle URL et supprime l’ancien fichier uploadé', async () => {
    const unlink = jest.spyOn(fs.promises, 'unlink').mockResolvedValue();
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ id: 'plan-1', clubId: 'club-1', imageUrl: '/uploads/offers/plan-1-111.jpg' } as any);
    prismaMock.subscriptionPlan.update.mockResolvedValue({ id: 'plan-1', imageUrl: '/uploads/offers/plan-1-222.jpg' } as any);
    await service.setImage('plan-1', 'club-1', '/uploads/offers/plan-1-222.jpg');
    expect(unlink).toHaveBeenCalledWith(expect.stringContaining('plan-1-111.jpg'));
    expect(prismaMock.subscriptionPlan.update).toHaveBeenCalledWith({ where: { id: 'plan-1' }, data: { imageUrl: '/uploads/offers/plan-1-222.jpg' } });
    unlink.mockRestore();
  });

  it('setImage refuse un plan d’un autre club', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ id: 'plan-1', clubId: 'autre' } as any);
    await expect(service.setImage('plan-1', 'club-1', '/uploads/offers/x.jpg')).rejects.toThrow('PLAN_NOT_FOUND');
  });
});

describe('SubscriptionService — sellSubscription', () => {
  let service: SubscriptionService;
  const plan = {
    id: 'plan-1', clubId: 'club-1', name: 'Abo Padel', sportKeys: ['padel'], periodPrice: 69,
    periodMonths: 12, commitmentMonths: 0, billingMode: 'ONE_OFF', offPeakOnly: true,
    benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null, isActive: true,
    fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
  };
  beforeEach(() => {
    service = new SubscriptionService();
    prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
    prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
  });
  afterEach(() => { jest.useRealTimers(); });

  it('refuse de vendre une offre reconduite en caisse', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ ...plan, billingMode: 'RECURRING' } as any);
    await expect(service.sellSubscription('club-1', 'u1', { planId: 'plan-1' }))
      .rejects.toThrow('PLAN_NOT_SELLABLE');
  });

  it('refuse une offre hors fenêtre de commercialisation', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      ...plan, saleClosesAt: new Date('2020-01-01T00:00:00Z'),
    } as any);
    await expect(service.sellSubscription('club-1', 'u1', { planId: 'plan-1' }))
      .rejects.toThrow('PLAN_NOT_SELLABLE');
  });

  it('sur une saison, encaisse le prorata et expire à la date fixe', async () => {
    const now = new Date('2027-02-01T00:00:00Z');
    jest.useFakeTimers().setSystemTime(now);
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      ...plan, periodPrice: 300, periodMonths: 10,
      fixedStartAt: new Date('2026-09-01T00:00:00Z'),
      fixedEndAt:   new Date('2027-07-01T00:00:00Z'),
    } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'm1' } as any);
    prismaMock.subscription.create.mockResolvedValue({ id: 's1' } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay1' } as any);

    await service.sellSubscription('club-1', 'u1', { planId: 'plan-1', method: 'CASH' });

    expect(prismaMock.subscription.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        startedAt: now,                                  // achat en cours de saison
        expiresAt: new Date('2027-07-01T00:00:00Z'),     // fin imposée par la saison
      }),
    }));
    // 150 jours restants sur 303 → 300 € × 150/303 ≈ 148,51 € RÉELLEMENT encaissés
    const amount = prismaMock.payment.create.mock.calls[0][0].data.amount;
    expect(Number(amount)).toBeCloseTo(148.51, 2);
    // …et le tarif figé du membre reste le plein tarif de la période.
    const subData = prismaMock.subscription.create.mock.calls[0][0].data as any;
    expect(Number(subData.periodPriceSnapshot)).toBe(300);
  });

  // Chemin le plus fréquent d'une offre de saison : le club ouvre les inscriptions en juin
  // pour une saison qui démarre en septembre. Plein tarif, et les droits ne s'ouvrent qu'au
  // premier jour de la saison — pas au jour de l'achat.
  it('vendue avant son ouverture, une saison est au plein tarif et démarre à fixedStartAt', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-15T00:00:00Z'));
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      ...plan, periodPrice: 300, periodMonths: 10,
      fixedStartAt: new Date('2026-09-01T00:00:00Z'),
      fixedEndAt:   new Date('2027-07-01T00:00:00Z'),
      saleOpensAt:  new Date('2026-06-01T00:00:00Z'),
      saleClosesAt: new Date('2026-10-31T00:00:00Z'),
    } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'm1' } as any);
    prismaMock.subscription.create.mockResolvedValue({ id: 's1' } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay1' } as any);

    await service.sellSubscription('club-1', 'u1', { planId: 'plan-1', method: 'CASH' });

    expect(prismaMock.subscription.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        startedAt: new Date('2026-09-01T00:00:00Z'),  // pas la date d'achat
        expiresAt: new Date('2027-07-01T00:00:00Z'),
      }),
    }));
    expect(Number(prismaMock.payment.create.mock.calls[0][0].data.amount)).toBe(300); // aucun prorata
  });

  it('pose commitmentEndsAt seulement si le plan porte un engagement', async () => {
    const now = new Date('2026-09-15T00:00:00Z');
    jest.useFakeTimers().setSystemTime(now);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'm1' } as any);
    prismaMock.subscription.create.mockResolvedValue({ id: 's1' } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay1' } as any);

    prismaMock.subscriptionPlan.findUnique.mockResolvedValue(plan as any);
    await service.sellSubscription('club-1', 'u1', { planId: 'plan-1' });
    expect((prismaMock.subscription.create.mock.calls[0][0].data as any).commitmentEndsAt).toBeNull();

    prismaMock.subscription.create.mockClear();
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ ...plan, commitmentMonths: 12 } as any);
    await service.sellSubscription('club-1', 'u1', { planId: 'plan-1' });
    expect((prismaMock.subscription.create.mock.calls[0][0].data as any).commitmentEndsAt)
      .toEqual(new Date('2027-09-15T00:00:00Z'));
  });

  it('crée la Subscription (snapshot figé) + le Payment de vente', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue(plan as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb-1' } as any);
    prismaMock.subscription.create.mockResolvedValue({ id: 'sub-1' } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);

    const out = await service.sellSubscription('club-1', 'user-1', { planId: 'plan-1', method: 'CARD', createdByUserId: 'admin-1' });

    const subData = prismaMock.subscription.create.mock.calls[0][0].data as any;
    expect(subData).toEqual(expect.objectContaining({
      clubId: 'club-1', userId: 'user-1', planId: 'plan-1', status: 'ACTIVE',
      sportKeys: ['padel'], offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null,
    }));
    expect(subData.expiresAt).toBeInstanceOf(Date);
    expect(Number(subData.periodPriceSnapshot)).toBe(69);

    expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ clubId: 'club-1', subscriptionId: 'sub-1', method: 'CARD', receiptNo: 1 }),
    }));
    expect(out.subscription.id).toBe('sub-1');
  });

  it('refuse un plan d’un autre club → PLAN_NOT_FOUND', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ ...plan, clubId: 'autre' } as any);
    await expect(service.sellSubscription('club-1', 'user-1', { planId: 'plan-1' })).rejects.toThrow('PLAN_NOT_FOUND');
  });

  // Le plan existe mais n'est plus commercialisable : distinct d'un plan introuvable, pour
  // que la caisse puisse expliquer la disparition d'une offre au lieu d'un 404 muet.
  it('refuse un plan inactif → PLAN_NOT_SELLABLE', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ ...plan, isActive: false } as any);
    await expect(service.sellSubscription('club-1', 'user-1', { planId: 'plan-1' })).rejects.toThrow('PLAN_NOT_SELLABLE');
  });

  it('refuse un non-membre', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue(plan as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null);
    await expect(service.sellSubscription('club-1', 'user-1', { planId: 'plan-1' })).rejects.toThrow('MEMBER_NOT_FOUND');
  });
});

describe('SubscriptionService — listes & cancel', () => {
  let service: SubscriptionService;
  beforeEach(() => { service = new SubscriptionService(); });

  it('listMySubscriptionsBySlug : club ACTIVE, abos COUVRANTS non expirés', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
    prismaMock.subscription.findMany.mockResolvedValue([{ id: 'sub-1' }] as any);
    const out = await service.listMySubscriptionsBySlug('mon-club', 'user-1');
    expect(out).toHaveLength(1);
    const where = prismaMock.subscription.findMany.mock.calls[0]![0]!.where as any;
    expect(where.clubId).toBe('club-1');
    expect(where.userId).toBe('user-1');
    // PAST_DUE reste listé : relance Stripe en cours ≠ droits coupés (cf. COVERING_STATUSES).
    expect(where.status).toEqual({ in: ['ACTIVE', 'PAST_DUE'] });
    expect(where.expiresAt).toHaveProperty('gt');
  });

  it('listMySubscriptionsBySlug : club inconnu/suspendu → CLUB_NOT_FOUND', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'SUSPENDED' } as any);
    await expect(service.listMySubscriptionsBySlug('x', 'user-1')).rejects.toThrow('CLUB_NOT_FOUND');
  });

  it('cancelSubscription : passe en CANCELLED', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({ id: 'sub-1', clubId: 'club-1' } as any);
    prismaMock.subscription.update.mockResolvedValue({ id: 'sub-1', status: 'CANCELLED' } as any);
    await service.cancelSubscription('sub-1', 'club-1');
    expect(prismaMock.subscription.update).toHaveBeenCalledWith({ where: { id: 'sub-1' }, data: { status: 'CANCELLED' } });
  });

  it('cancelSubscription : autre club → SUBSCRIPTION_NOT_FOUND', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({ id: 'sub-1', clubId: 'autre' } as any);
    await expect(service.cancelSubscription('sub-1', 'club-1')).rejects.toThrow('SUBSCRIPTION_NOT_FOUND');
  });
});

describe('overview', () => {
  const svc = new SubscriptionService();
  const now = Date.now();
  const activeSub = (over = {}) => ({
    id: 's1', userId: 'u1', clubId: 'club-1', planId: 'p1', status: 'ACTIVE',
    startedAt: new Date(now - 5 * 86400000), expiresAt: new Date(now + 20 * 86400000),
    periodPriceSnapshot: '39.00', periodMonths: 1, sportKeys: ['padel'],
    user: { id: 'u1', firstName: 'Jean', lastName: 'Dupont', avatarUrl: null },
    plan: { name: 'Padel illimité' }, ...over,
  });

  it('KPIs : abonnés actifs distincts, revenu mensuel, expirations < 30 j', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([
      activeSub(),
      activeSub({ id: 's2', userId: 'u1', expiresAt: new Date(now + 10 * 86400000) }), // même user
      activeSub({ id: 's3', userId: 'u2', periodPriceSnapshot: '29.00', expiresAt: new Date(now + 60 * 86400000) }), // actif mais > 30 j

      activeSub({ id: 's4', userId: 'u3', status: 'CANCELLED' }),                       // exclu
      activeSub({ id: 's5', userId: 'u4', expiresAt: new Date(now - 86400000) }),       // ACTIVE mais expiré → exclu
    ] as any);
    prismaMock.subscriptionPlan.findMany.mockResolvedValue([
      { id: 'p1', name: 'Padel illimité', periodPrice: '39.00', benefit: 'INCLUDED', discountPercent: null, sportKeys: ['padel'], isActive: true, createdAt: new Date() },
    ] as any);

    const out = await svc.overview('club-1');
    expect(out.kpis.activeCount).toBe(2);                 // u1 (2 subs) + u2
    expect(out.kpis.monthlyRevenueCents).toBe(39_00 + 39_00 + 29_00);
    expect(out.kpis.expiringSoonCount).toBe(2);           // s1 (20j) + s2 (10j)
    expect(out.plans[0].activeCount).toBe(3);             // s1+s2+s3 sur p1
    expect(out.subscribers).toHaveLength(5);
    expect(out.subscribers[0].planName).toBe('Padel illimité');
  });

  // Le KPI est un revenu MENSUEL récurrent : depuis que le prix figé est celui d'une
  // PÉRIODE (qui peut valoir 12 mois), il faut le ramener au mois, sinon une offre
  // annuelle gonfle le tableau de bord d'un facteur douze.
  it('normalise au mois : une offre annuelle ne compte pas douze fois', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([
      activeSub({ id: 'm1', userId: 'u1', periodPriceSnapshot: '30.00', periodMonths: 1 }),
      activeSub({ id: 'a1', userId: 'u2', periodPriceSnapshot: '300.00', periodMonths: 12 }),
    ] as any);
    prismaMock.subscriptionPlan.findMany.mockResolvedValue([] as any);

    const out = await svc.overview('club-1');
    expect(out.kpis.monthlyRevenueCents).toBe(30_00 + 25_00); // 5500, pas 33000
  });

  it('expose le revenu par offre avec la durée figée, même si le catalogue a changé', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([
      activeSub({ periodPriceSnapshot: '300.00', periodMonths: 10 }),
      activeSub({ id: 'late', status: 'PAST_DUE', periodPriceSnapshot: '300.00', periodMonths: 10 }),
      activeSub({ id: 'ended', cancelAt: new Date(now - 1000), periodPriceSnapshot: '300.00', periodMonths: 10 }),
      activeSub({ id: 'other', planId: 'p2', periodPriceSnapshot: '60.00', periodMonths: 1 }),
    ] as any);
    prismaMock.subscriptionPlan.findMany.mockResolvedValue([
      { id: 'p1', name: 'Saison', periodPrice: '360.00', periodMonths: 12 },
    ] as any);
    const out = await svc.overview('club-1');
    expect(out.plans[0]).toMatchObject({ periodMonths: 12, monthlyRevenueCents: 3000 });
    expect(out.subscribers[0].periodMonths).toBe(10);
  });

  it('arrondit au centime par abonnement (300 € sur 7 mois → 42,86 €)', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([
      activeSub({ id: 'x1', userId: 'u1', periodPriceSnapshot: '300.00', periodMonths: 7 }),
    ] as any);
    prismaMock.subscriptionPlan.findMany.mockResolvedValue([] as any);

    const out = await svc.overview('club-1');
    expect(out.kpis.monthlyRevenueCents).toBe(4286); // 30000/7 = 4285,71 → 4286
  });
});

describe('renewSubscription', () => {
  const svc = new SubscriptionService();
  beforeEach(() => {
    prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
    prismaMock.clubCounter.upsert.mockResolvedValue({ value: 7 } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay-r' } as any);
  });

  // L'abonnement porte SON PROPRE periodMonths (snapshot) : rallonger le plan du club ne
  // doit pas rallonger rétroactivement les renouvellements des abonnés déjà en place.
  const renewable = (over = {}) => ({
    id: 's1', clubId: 'club-1', userId: 'u1', status: 'ACTIVE', billingMode: 'ONE_OFF',
    expiresAt: new Date(Date.now() + 10 * 86400000), periodMonths: 1,
    periodPriceSnapshot: '39.00', plan: { name: 'Padel illimité', fixedEndAt: null }, ...over,
  });

  it('prolonge depuis expiresAt futur + paiement au tarif snapshot', async () => {
    const future = new Date(Date.now() + 10 * 86400000);
    prismaMock.subscription.findUnique.mockResolvedValue(renewable({ expiresAt: future }) as any);
    prismaMock.subscription.update.mockResolvedValue({ id: 's1' } as any);

    const out = await svc.renewSubscription('s1', 'club-1', { method: 'CARD', createdByUserId: 'staff-1' });

    const newExpiry = (prismaMock.subscription.update.mock.calls[0][0].data as any).expiresAt as Date;
    // La base du calcul est l'échéance FUTURE (pas maintenant) : c'est ce que garde ce test.
    expect(newExpiry.getTime()).toBe(addMonths(future, 1).getTime());
    expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ method: 'CARD', subscriptionId: 's1', amount: '39.00' }),
    }));
    expect(out.subscription.id).toBe('s1');
  });

  // Fenêtre volontairement située DANS un seul régime horaire (nov → févr, CET des deux
  // côtés) : `addMonths` fait son arithmétique en heure locale, donc une fenêtre à cheval
  // sur un changement d'heure décalerait l'instant UTC attendu d'une heure.
  it('prolonge de periodMonths (celui de l’abonnement), pas de commitmentMonths', async () => {
    // ⚠️ Horloge FIGÉE avant l'échéance du 1er nov. : sans elle, le test cassait dès que la date
    // réelle dépassait cette échéance (le renouvellement repart alors de maintenant). Vu rouge
    // en CI le 2026-12-01.
    jest.useFakeTimers().setSystemTime(new Date('2026-10-15T12:00:00Z'));
    prismaMock.subscription.findUnique.mockResolvedValue(renewable({
      expiresAt: new Date('2026-11-01T00:00:00Z'), periodMonths: 3,
      // Un engagement de 24 mois ne doit RIEN changer à la durée prolongée.
      commitmentEndsAt: new Date('2028-11-01T00:00:00Z'),
    }) as any);
    prismaMock.subscription.update.mockResolvedValue({ id: 's1' } as any);

    await svc.renewSubscription('s1', 'club-1', { method: 'CASH' });

    expect(prismaMock.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ expiresAt: new Date('2027-02-01T00:00:00Z') }),
    }));
    jest.useRealTimers();
  });

  it('abo expiré (ACTIVE) : prolonge depuis MAINTENANT (pas de trou)', async () => {
    const past = new Date(Date.now() - 5 * 86400000);
    prismaMock.subscription.findUnique.mockResolvedValue(renewable({ expiresAt: past, plan: { name: 'X', fixedEndAt: null } }) as any);
    prismaMock.subscription.update.mockResolvedValue({ id: 's1' } as any);

    await svc.renewSubscription('s1', 'club-1', { method: 'CASH' });
    const newExpiry = (prismaMock.subscription.update.mock.calls[0][0].data as any).expiresAt as Date;
    expect(newExpiry.getTime()).toBeGreaterThan(Date.now());
  });

  it('refuse de renouveler un abonnement reconduit (c’est Stripe qui prolonge)', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue(renewable({ billingMode: 'RECURRING' }) as any);
    await expect(svc.renewSubscription('s1', 'club-1', {})).rejects.toThrow('SUBSCRIPTION_NOT_RENEWABLE');
    expect(prismaMock.subscription.update).not.toHaveBeenCalled();
  });

  it('refuse de renouveler un abonnement de saison (la fin est imposée)', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue(renewable({
      expiresAt: new Date('2027-07-01T00:00:00Z'),
      plan: { name: 'Saison', fixedEndAt: new Date('2027-07-01T00:00:00Z') },
    }) as any);
    await expect(svc.renewSubscription('s1', 'club-1', {})).rejects.toThrow('SUBSCRIPTION_NOT_RENEWABLE');
    expect(prismaMock.subscription.update).not.toHaveBeenCalled();
  });

  it('CANCELLED → SUBSCRIPTION_NOT_RENEWABLE', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue(renewable({ status: 'CANCELLED' }) as any);
    await expect(svc.renewSubscription('s1', 'club-1', {})).rejects.toThrow('SUBSCRIPTION_NOT_RENEWABLE');
  });

  // PAST_DUE = facture Stripe impayée, PAS un verrou d'accès : le comptoir doit pouvoir
  // encaisser pour régulariser. Seul CANCELLED ferme la porte.
  it('PAST_DUE reste renouvelable au comptoir', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue(renewable({ status: 'PAST_DUE' }) as any);
    prismaMock.subscription.update.mockResolvedValue({ id: 's1' } as any);
    await expect(svc.renewSubscription('s1', 'club-1', { method: 'CASH' })).resolves.toBeDefined();
  });

  it('autre club → SUBSCRIPTION_NOT_FOUND', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue(renewable({ clubId: 'autre' }) as any);
    await expect(svc.renewSubscription('s1', 'club-1', {})).rejects.toThrow('SUBSCRIPTION_NOT_FOUND');
  });

  it('VOUCHER sans référence → VALIDATION_ERROR', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue(renewable({ expiresAt: new Date(), plan: { name: 'X', fixedEndAt: null } }) as any);
    await expect(svc.renewSubscription('s1', 'club-1', { method: 'VOUCHER' })).rejects.toThrow('VALIDATION_ERROR');
  });
});

describe('changeSubscription', () => {
  const svc = new SubscriptionService();
  beforeEach(() => {
    prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
    prismaMock.clubCounter.upsert.mockResolvedValue({ value: 8 } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'm1' } as any);
    prismaMock.subscription.update.mockResolvedValue({ id: 's1', status: 'CANCELLED' } as any);
    prismaMock.subscription.create.mockResolvedValue({ id: 's-new', status: 'ACTIVE' } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay-c' } as any);
  });

  it('résilie l\'actuel et vend le nouveau (snapshot du nouveau plan)', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({ id: 's1', clubId: 'club-1', userId: 'u1' } as any);
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      id: 'p2', clubId: 'club-1', isActive: true, name: 'Padel illimité', periodPrice: '39.00',
      periodMonths: 1, commitmentMonths: 0, billingMode: 'ONE_OFF', sportKeys: ['padel'], offPeakOnly: false, benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
    } as any);

    const out = await svc.changeSubscription('s1', 'club-1', { planId: 'p2', method: 'CARD', createdByUserId: 'staff-1' });

    expect(prismaMock.subscription.update).toHaveBeenCalledWith({ where: { id: 's1' }, data: { status: 'CANCELLED' } });
    expect(prismaMock.subscription.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ planId: 'p2', userId: 'u1', periodPriceSnapshot: '39.00', status: 'ACTIVE' }),
    }));
    expect(out.subscription.id).toBe('s-new');
  });

  it('plan d’un autre club → PLAN_NOT_FOUND', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({ id: 's1', clubId: 'club-1', userId: 'u1' } as any);
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ id: 'p2', clubId: 'autre', isActive: true } as any);
    await expect(svc.changeSubscription('s1', 'club-1', { planId: 'p2' })).rejects.toThrow('PLAN_NOT_FOUND');
  });

  it('plan inactif → PLAN_NOT_SELLABLE', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({ id: 's1', clubId: 'club-1', userId: 'u1' } as any);
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      id: 'p2', clubId: 'club-1', isActive: false, name: 'X', periodPrice: 39, periodMonths: 1,
      commitmentMonths: 0, billingMode: 'ONE_OFF', fixedStartAt: null, fixedEndAt: null,
      saleOpensAt: null, saleClosesAt: null, sportKeys: ['padel'], offPeakOnly: false,
      benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
    } as any);
    await expect(svc.changeSubscription('s1', 'club-1', { planId: 'p2' })).rejects.toThrow('PLAN_NOT_SELLABLE');
  });

  // Un changement de forfait ne doit pas être une porte dérobée vers le reconduit ni vers
  // le plein tarif d'une saison déjà entamée : mêmes règles que sellSubscription.
  it('refuse de basculer vers une offre reconduite', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({ id: 's1', clubId: 'club-1', userId: 'u1' } as any);
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      id: 'p2', clubId: 'club-1', isActive: true, name: 'X', periodPrice: 30, periodMonths: 1,
      commitmentMonths: 0, billingMode: 'RECURRING', fixedStartAt: null, fixedEndAt: null,
      saleOpensAt: null, saleClosesAt: null, sportKeys: ['padel'], offPeakOnly: false,
      benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
    } as any);
    await expect(svc.changeSubscription('s1', 'club-1', { planId: 'p2' })).rejects.toThrow('PLAN_NOT_SELLABLE');
  });

  it('sur une saison, applique le prorata et la date de fin imposée', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-02-01T00:00:00Z'));
    prismaMock.subscription.findUnique.mockResolvedValue({ id: 's1', clubId: 'club-1', userId: 'u1' } as any);
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      id: 'p2', clubId: 'club-1', isActive: true, name: 'Saison', periodPrice: 300, periodMonths: 10,
      commitmentMonths: 0, billingMode: 'ONE_OFF',
      fixedStartAt: new Date('2026-09-01T00:00:00Z'), fixedEndAt: new Date('2027-07-01T00:00:00Z'),
      saleOpensAt: null, saleClosesAt: null, sportKeys: ['padel'], offPeakOnly: false,
      benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
    } as any);

    await svc.changeSubscription('s1', 'club-1', { planId: 'p2', method: 'CASH' });

    expect((prismaMock.subscription.create.mock.calls[0][0].data as any).expiresAt)
      .toEqual(new Date('2027-07-01T00:00:00Z'));
    expect(Number(prismaMock.payment.create.mock.calls[0][0].data.amount)).toBeCloseTo(148.51, 2);
    jest.useRealTimers();
  });

  it('abo introuvable / autre club → SUBSCRIPTION_NOT_FOUND', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({ id: 's1', clubId: 'autre', userId: 'u1' } as any);
    await expect(svc.changeSubscription('s1', 'club-1', { planId: 'p2' })).rejects.toThrow('SUBSCRIPTION_NOT_FOUND');
  });
});

describe('SubscriptionService.coverageFor', () => {
  const incl = { sportKeys: ['padel'], offPeakOnly: true, benefit: 'INCLUDED' as const, discountPercent: null };
  const disc = { sportKeys: ['padel'], offPeakOnly: true, benefit: 'DISCOUNT' as const, discountPercent: 50 };

  it('INCLUDED creux → couvert, coverCents = dû', () => {
    expect(SubscriptionService.coverageFor(incl, { sportKey: 'padel', isOffPeak: true, dueCents: 1300 }))
      .toEqual({ covered: true, coverCents: 1300 });
  });

  it('offPeakOnly + créneau plein → non couvert', () => {
    expect(SubscriptionService.coverageFor(incl, { sportKey: 'padel', isOffPeak: false, dueCents: 1300 }))
      .toEqual({ covered: false, coverCents: 0 });
  });

  it('sport hors liste → non couvert', () => {
    expect(SubscriptionService.coverageFor(incl, { sportKey: 'squash', isOffPeak: true, dueCents: 1300 }))
      .toEqual({ covered: false, coverCents: 0 });
  });

  it('DISCOUNT 50 % → coverCents = moitié (arrondi)', () => {
    expect(SubscriptionService.coverageFor(disc, { sportKey: 'padel', isOffPeak: true, dueCents: 1300 }))
      .toEqual({ covered: true, coverCents: 650 });
  });
});

describe('SubscriptionService — scheduleCancel', () => {
  let service: SubscriptionService;
  const NOW = new Date('2026-06-01T00:00:00Z');
  const SUB = {
    id: 's1', clubId: 'club-1', userId: 'u1', status: 'ACTIVE', billingMode: 'RECURRING',
    stripeSubscriptionId: 'sub_1', commitmentEndsAt: new Date('2027-01-01T00:00:00Z'),
    freeExitSince: null, expiresAt: new Date('2026-07-01T00:00:00Z'),
  };
  beforeEach(() => {
    jest.clearAllMocks();
    service = new SubscriptionService();
    jest.useFakeTimers().setSystemTime(NOW);
    prismaMock.subscription.update.mockResolvedValue({ id: 's1' } as any);
  });
  afterEach(() => { jest.useRealTimers(); });

  it('refuse un arrêt avant la fin d’engagement sans privilège', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue(SUB as any);
    await expect(service.scheduleCancel('s1', 'club-1', {
      cancelAt: new Date('2026-08-01T00:00:00Z'), actorUserId: 'u2', canForce: false,
    })).rejects.toThrow('COMMITMENT_NOT_ENDED');
    expect(prismaMock.subscription.update).not.toHaveBeenCalled();
    expect(setCancelAtMock).not.toHaveBeenCalled();
  });

  it('un ADMIN peut forcer, et le geste est tracé', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue(SUB as any);
    await service.scheduleCancel('s1', 'club-1', {
      cancelAt: new Date('2026-08-01T00:00:00Z'), actorUserId: 'admin-1', canForce: true,
    });
    expect(prismaMock.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        cancelAt: new Date('2026-08-01T00:00:00Z'), cancelIsEarly: true, cancelSetByUserId: 'admin-1',
      }),
    }));
  });

  it('la sortie libre autorise l’arrêt immédiat sans forçage et sans le marquer anticipé', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({
      ...SUB, freeExitSince: new Date('2026-05-01T00:00:00Z'),
    } as any);
    await service.scheduleCancel('s1', 'club-1', { cancelAt: NOW, actorUserId: 'u1', canForce: false });
    expect(prismaMock.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ cancelIsEarly: false }),
    }));
  });

  // Sans obligation, la borne EST l'instant présent : un `cancelAt` fabriqué par le client
  // quelques secondes plus tôt lui serait antérieur. Le refuser transformerait « j'arrête
  // maintenant », le geste le plus courant, en forçage réservé aux ADMIN.
  it('un arrêt daté de quelques secondes plus tôt, sans engagement, n’est pas un forçage', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({ ...SUB, commitmentEndsAt: null } as any);
    await service.scheduleCancel('s1', 'club-1', {
      cancelAt: new Date(NOW.getTime() - 5_000), actorUserId: 'u1', canForce: false,
    });
    expect(prismaMock.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ cancelIsEarly: false }),
    }));
  });

  it('un engagement déjà échu ne borne plus rien', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({
      ...SUB, commitmentEndsAt: new Date('2026-01-01T00:00:00Z'),
    } as any);
    await service.scheduleCancel('s1', 'club-1', {
      cancelAt: new Date('2026-06-15T00:00:00Z'), actorUserId: 'u1', canForce: false,
    });
    expect(prismaMock.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ cancelIsEarly: false }),
    }));
  });

  it('propage cancel_at à Stripe pour un abonnement reconduit', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({ ...SUB, commitmentEndsAt: null } as any);
    await service.scheduleCancel('s1', 'club-1', {
      cancelAt: new Date('2026-09-01T00:00:00Z'), actorUserId: 'u1', canForce: false,
    });
    expect(setCancelAtMock).toHaveBeenCalledWith('club-1', 'sub_1', new Date('2026-09-01T00:00:00Z'));
  });

  it('un abonnement à paiement unique n’appelle pas Stripe', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({
      ...SUB, billingMode: 'ONE_OFF', stripeSubscriptionId: null, commitmentEndsAt: null,
    } as any);
    await service.scheduleCancel('s1', 'club-1', {
      cancelAt: new Date('2026-09-01T00:00:00Z'), actorUserId: 'u1', canForce: false,
    });
    expect(setCancelAtMock).not.toHaveBeenCalled();
    expect(prismaMock.subscription.update).toHaveBeenCalled();
  });

  it('un abonnement d’un autre club est introuvable', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({ ...SUB, clubId: 'club-2' } as any);
    await expect(service.scheduleCancel('s1', 'club-1', {
      cancelAt: NOW, actorUserId: 'u1', canForce: true,
    })).rejects.toThrow('SUBSCRIPTION_NOT_FOUND');
  });

  it('un abonnement déjà résilié n’est plus programmable', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({ ...SUB, status: 'CANCELLED' } as any);
    await expect(service.scheduleCancel('s1', 'club-1', {
      cancelAt: NOW, actorUserId: 'u1', canForce: true,
    })).rejects.toThrow('SUBSCRIPTION_NOT_FOUND');
  });
});

describe('SubscriptionService — pré-inscription sur un plan', () => {
  const service = new SubscriptionService();
  const base = { name: 'Adhésion', sportKeys: ['padel'], periodPrice: 80, periodMonths: 12, benefit: 'INCLUDED' as const };
  beforeEach(() => { prismaMock.sport.findMany.mockResolvedValue([{ key: 'padel' }] as never); });

  it('pose preRegistration sur un plan à paiement unique', async () => {
    prismaMock.subscriptionPlan.create.mockResolvedValue({ id: 'p1' } as never);
    await service.createPlan('club-1', { ...base, billingMode: 'ONE_OFF', preRegistration: true });
    expect(prismaMock.subscriptionPlan.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ preRegistration: true }),
    }));
  });

  it('un plan sans la case naît sans pré-inscription', async () => {
    prismaMock.subscriptionPlan.create.mockResolvedValue({ id: 'p1' } as never);
    await service.createPlan('club-1', { ...base, billingMode: 'ONE_OFF' });
    expect(prismaMock.subscriptionPlan.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ preRegistration: false }),
    }));
  });

  it("refuse la pré-inscription sur un plan reconduit (il ne se paie qu'en ligne)", async () => {
    await expect(service.createPlan('club-1', { ...base, billingMode: 'RECURRING', preRegistration: true }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('refuse de passer en reconduit un plan déjà sur pré-inscription', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
      id: 'p1', clubId: 'club-1', name: 'x', sportKeys: ['padel'], periodPrice: 80, periodMonths: 12,
      commitmentMonths: 0, billingMode: 'ONE_OFF', fixedStartAt: null, fixedEndAt: null,
      saleOpensAt: null, saleClosesAt: null, benefit: 'INCLUDED', discountPercent: null,
      dailyCap: null, weeklyCap: null, preRegistration: true,
    } as never);
    await expect(service.updatePlan('p1', 'club-1', { billingMode: 'RECURRING' })).rejects.toThrow('VALIDATION_ERROR');
  });
});

describe('SubscriptionService — la vente solde la pré-inscription', () => {
  const plan = {
    id: 'plan-1', clubId: 'club-1', name: 'Adhésion', sportKeys: ['padel'], periodPrice: 80,
    periodMonths: 12, commitmentMonths: 0, billingMode: 'ONE_OFF', offPeakOnly: false,
    benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null, isActive: true,
    fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
  };
  beforeEach(() => {
    prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
    prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue(plan as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'm1' } as any);
    prismaMock.subscription.create.mockResolvedValue({ id: 's1' } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay1' } as any);
    prismaMock.offerPreRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
  });

  it('toute vente au comptoir de ce plan à ce joueur solde sa demande acceptée', async () => {
    await new SubscriptionService().sellSubscription('club-1', 'u1', { planId: 'plan-1', method: 'CASH' });
    expect(prismaMock.offerPreRegistration.updateMany).toHaveBeenCalledWith({
      where: { clubId: 'club-1', userId: 'u1', planId: 'plan-1', status: 'ACCEPTED' },
      data: expect.objectContaining({ status: 'PAID', subscriptionId: 's1' }),
    });
  });
});
