import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { PreRegistrationService, settleAcceptedPreRegistration } from '../preRegistration.service';
import { notifyPreRegistrationCreated, notifyPreRegistrationDecided } from '../../../email/notifications';

jest.mock('../../../email/notifications', () => ({
  notifyPreRegistrationCreated: jest.fn().mockResolvedValue(undefined),
  notifyPreRegistrationDecided: jest.fn().mockResolvedValue(undefined),
}));

const svc = new PreRegistrationService();
const club = { id: 'c1', status: 'ACTIVE' };
const plan = {
  id: 'p1', clubId: 'c1', isActive: true, preRegistration: true, billingMode: 'ONE_OFF',
  periodPrice: 80, periodMonths: 12, commitmentMonths: 0,
  fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
};
const tpl = { id: 't1', clubId: 'c1', isActive: true, preRegistration: true };

beforeEach(() => {
  prismaMock.club.findUnique.mockResolvedValue(club as never);
  prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as never);
  prismaMock.subscriptionPlan.findUnique.mockResolvedValue(plan as never);
  prismaMock.packageTemplate.findUnique.mockResolvedValue(tpl as never);
  prismaMock.offerPreRegistration.findFirst.mockResolvedValue(null);
  prismaMock.subscription.findFirst.mockResolvedValue(null);
  prismaMock.offerPreRegistration.create.mockResolvedValue({ id: 'r1', status: 'PENDING' } as never);
});

describe('PreRegistrationService — demander', () => {
  it('crée une demande PENDING, commentaire nettoyé, et prévient le club', async () => {
    await svc.requestPlan('club-slug', 'u1', 'p1', '  Pour Léa et Tom  ');
    expect(prismaMock.offerPreRegistration.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { clubId: 'c1', userId: 'u1', planId: 'p1', comment: 'Pour Léa et Tom' },
    }));
    expect(notifyPreRegistrationCreated).toHaveBeenCalledWith('r1');
  });

  it('un commentaire vide devient null', async () => {
    await svc.requestPlan('club-slug', 'u1', 'p1', '   ');
    expect(prismaMock.offerPreRegistration.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ comment: null }),
    }));
  });

  it("refuse une offre qui n'est pas sur pré-inscription", async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ ...plan, preRegistration: false } as never);
    await expect(svc.requestPlan('club-slug', 'u1', 'p1', null)).rejects.toThrow('OFFER_NOT_FOUND');
  });

  it("refuse l'offre d'un autre club", async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ ...plan, clubId: 'autre' } as never);
    await expect(svc.requestPlan('club-slug', 'u1', 'p1', null)).rejects.toThrow('OFFER_NOT_FOUND');
  });

  it('refuse une offre hors période de vente', async () => {
    prismaMock.subscriptionPlan.findUnique.mockResolvedValue({ ...plan, saleClosesAt: new Date('2000-01-01') } as never);
    await expect(svc.requestPlan('club-slug', 'u1', 'p1', null)).rejects.toThrow('PLAN_NOT_SELLABLE');
  });

  it('une seule demande ouverte par joueur et par offre', async () => {
    prismaMock.offerPreRegistration.findFirst.mockResolvedValue({ id: 'r0' } as never);
    await expect(svc.requestPlan('club-slug', 'u1', 'p1', null)).rejects.toThrow('PRE_REGISTRATION_EXISTS');
  });

  it('pas de demande pour une adhésion déjà en cours', async () => {
    prismaMock.subscription.findFirst.mockResolvedValue({ id: 's1' } as never);
    await expect(svc.requestPlan('club-slug', 'u1', 'p1', null)).rejects.toThrow('ALREADY_SUBSCRIBED');
  });

  it('commentaire trop long refusé', async () => {
    await expect(svc.requestPlan('club-slug', 'u1', 'p1', 'x'.repeat(501))).rejects.toThrow('VALIDATION_ERROR');
  });

  it('un carnet se demande aussi', async () => {
    await svc.requestPackage('club-slug', 'u1', 't1', null);
    expect(prismaMock.offerPreRegistration.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { clubId: 'c1', userId: 'u1', packageTemplateId: 't1', comment: null },
    }));
  });

  it("un carnet qui n'est pas sur pré-inscription est refusé", async () => {
    prismaMock.packageTemplate.findUnique.mockResolvedValue({ ...tpl, preRegistration: false } as never);
    await expect(svc.requestPackage('club-slug', 'u1', 't1', null)).rejects.toThrow('OFFER_NOT_FOUND');
  });
});

describe('PreRegistrationService — trancher', () => {
  it('accepte une demande en attente et prévient le joueur', async () => {
    prismaMock.offerPreRegistration.findUnique.mockResolvedValue({ id: 'r1', clubId: 'c1', status: 'PENDING' } as never);
    prismaMock.offerPreRegistration.update.mockResolvedValue({ id: 'r1', status: 'ACCEPTED' } as never);
    await svc.accept('c1', 'r1', 'staff-1');
    expect(prismaMock.offerPreRegistration.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'r1' },
      data: expect.objectContaining({ status: 'ACCEPTED', decidedByUserId: 'staff-1' }),
    }));
    expect(notifyPreRegistrationDecided).toHaveBeenCalledWith('r1');
  });

  it('refuse avec un mot', async () => {
    prismaMock.offerPreRegistration.findUnique.mockResolvedValue({ id: 'r1', clubId: 'c1', status: 'PENDING' } as never);
    prismaMock.offerPreRegistration.update.mockResolvedValue({ id: 'r1', status: 'REFUSED' } as never);
    await svc.refuse('c1', 'r1', 'staff-1', ' Complet cette saison ');
    expect(prismaMock.offerPreRegistration.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'REFUSED', decisionNote: 'Complet cette saison' }),
    }));
  });

  it("ne tranche pas une demande qui n'est plus en attente", async () => {
    prismaMock.offerPreRegistration.findUnique.mockResolvedValue({ id: 'r1', clubId: 'c1', status: 'ACCEPTED' } as never);
    await expect(svc.accept('c1', 'r1', 'staff-1')).rejects.toThrow('PRE_REGISTRATION_NOT_PENDING');
  });

  it("ne tranche pas la demande d'un autre club", async () => {
    prismaMock.offerPreRegistration.findUnique.mockResolvedValue({ id: 'r1', clubId: 'autre', status: 'PENDING' } as never);
    await expect(svc.accept('c1', 'r1', 'staff-1')).rejects.toThrow('PRE_REGISTRATION_NOT_FOUND');
  });

  it('une notification en échec ne fait pas échouer la décision', async () => {
    prismaMock.offerPreRegistration.findUnique.mockResolvedValue({ id: 'r1', clubId: 'c1', status: 'PENDING' } as never);
    prismaMock.offerPreRegistration.update.mockResolvedValue({ id: 'r1', status: 'ACCEPTED' } as never);
    (notifyPreRegistrationDecided as jest.Mock).mockRejectedValueOnce(new Error('smtp'));
    await expect(svc.accept('c1', 'r1', 'staff-1')).resolves.toEqual({ id: 'r1', status: 'ACCEPTED' });
  });
});

describe('PreRegistrationService — annuler (joueur)', () => {
  it('annule sa propre demande en attente', async () => {
    prismaMock.offerPreRegistration.findUnique.mockResolvedValue({ id: 'r1', userId: 'u1', status: 'PENDING', club: { slug: 'club-slug' } } as never);
    prismaMock.offerPreRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as never);
    await svc.cancelMine('club-slug', 'u1', 'r1');
    expect(prismaMock.offerPreRegistration.update).toHaveBeenCalledWith({ where: { id: 'r1' }, data: { status: 'CANCELLED' } });
  });

  it("ne touche pas la demande d'un autre joueur", async () => {
    prismaMock.offerPreRegistration.findUnique.mockResolvedValue({ id: 'r1', userId: 'u2', status: 'PENDING', club: { slug: 'club-slug' } } as never);
    await expect(svc.cancelMine('club-slug', 'u1', 'r1')).rejects.toThrow('PRE_REGISTRATION_NOT_FOUND');
  });

  it("n'annule pas une demande déjà acceptée", async () => {
    prismaMock.offerPreRegistration.findUnique.mockResolvedValue({ id: 'r1', userId: 'u1', status: 'ACCEPTED', club: { slug: 'club-slug' } } as never);
    await expect(svc.cancelMine('club-slug', 'u1', 'r1')).rejects.toThrow('PRE_REGISTRATION_NOT_PENDING');
  });
});

describe('settleAcceptedPreRegistration', () => {
  it('passe à PAID la demande ACCEPTÉE de ce joueur pour ce plan', async () => {
    prismaMock.offerPreRegistration.updateMany.mockResolvedValue({ count: 1 } as never);
    await settleAcceptedPreRegistration(prismaMock as never, { clubId: 'c1', userId: 'u1', planId: 'p1', subscriptionId: 's9' });
    expect(prismaMock.offerPreRegistration.updateMany).toHaveBeenCalledWith({
      where: { clubId: 'c1', userId: 'u1', planId: 'p1', status: 'ACCEPTED' },
      data: expect.objectContaining({ status: 'PAID', subscriptionId: 's9' }),
    });
  });

  it('idem pour un carnet', async () => {
    prismaMock.offerPreRegistration.updateMany.mockResolvedValue({ count: 0 } as never);
    await settleAcceptedPreRegistration(prismaMock as never, { clubId: 'c1', userId: 'u1', packageTemplateId: 't1', memberPackageId: 'mp1' });
    expect(prismaMock.offerPreRegistration.updateMany).toHaveBeenCalledWith({
      where: { clubId: 'c1', userId: 'u1', packageTemplateId: 't1', status: 'ACCEPTED' },
      data: expect.objectContaining({ status: 'PAID', memberPackageId: 'mp1' }),
    });
  });
});
