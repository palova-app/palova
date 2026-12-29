import { PrismaClient } from '@prisma/client';
import {
  seedDefaultOffers, seedDefaultSubscriptionPlans,
  DEFAULT_PACKAGE_OFFERS, DEFAULT_SUBSCRIPTION_PLANS,
} from '../seedOffers';

/**
 * Le catalogue par défaut couvre padel ET squash (le club de dev a les deux). Servi tel quel à
 * une démonstration de prospect montée sur ses seuls terrains de padel, il posait un
 * « Abonnement Squash » en tête du Club-house d'un club de padel.
 */
function prismaAvec(sportKeys: string[]) {
  const packagesCrees: string[] = [];
  const plansCrees: string[] = [];
  const prisma = {
    clubSport: {
      findMany: jest.fn().mockResolvedValue(sportKeys.map((key) => ({ sport: { key } }))),
    },
    packageTemplate: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(({ data }: { data: { name: string } }) => {
        packagesCrees.push(data.name); return Promise.resolve(data);
      }),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    subscriptionPlan: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(({ data }: { data: { name: string } }) => {
        plansCrees.push(data.name); return Promise.resolve(data);
      }),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  } as unknown as PrismaClient;
  return { prisma, packagesCrees, plansCrees };
}

describe('offres par défaut : seulement les sports du club', () => {
  it('un club de padel seul ne reçoit aucune offre de squash', async () => {
    const { prisma, packagesCrees, plansCrees } = prismaAvec(['padel']);

    await seedDefaultOffers(prisma, 'club-1');
    await seedDefaultSubscriptionPlans(prisma, 'club-1');

    expect(packagesCrees.length).toBeGreaterThan(0);
    expect(plansCrees.length).toBeGreaterThan(0);
    expect([...packagesCrees, ...plansCrees].filter((n) => /squash/i.test(n))).toEqual([]);
  });

  it('un club qui a les deux sports reçoit tout le catalogue', async () => {
    const { prisma, packagesCrees, plansCrees } = prismaAvec(['padel', 'squash']);

    const nbPackages = await seedDefaultOffers(prisma, 'club-1');
    const nbPlans = await seedDefaultSubscriptionPlans(prisma, 'club-1');

    expect(nbPackages).toBe(DEFAULT_PACKAGE_OFFERS.length);
    expect(nbPlans).toBe(DEFAULT_SUBSCRIPTION_PLANS.length);
    expect(packagesCrees).toHaveLength(DEFAULT_PACKAGE_OFFERS.length);
    expect(plansCrees).toHaveLength(DEFAULT_SUBSCRIPTION_PLANS.length);
  });

  it('un club sans aucun sport ouvert ne reçoit rien', async () => {
    const { prisma, packagesCrees, plansCrees } = prismaAvec([]);

    expect(await seedDefaultOffers(prisma, 'club-1')).toBe(0);
    expect(await seedDefaultSubscriptionPlans(prisma, 'club-1')).toBe(0);
    expect([...packagesCrees, ...plansCrees]).toEqual([]);
  });
});

describe('offres portant sur un sport que le club n’ouvre PAS', () => {
  /** Ce que le seed a demandé à Prisma de désactiver, par table. */
  function retraits(prisma: PrismaClient) {
    const p = prisma as unknown as {
      packageTemplate: { updateMany: jest.Mock };
      subscriptionPlan: { updateMany: jest.Mock };
    };
    return {
      packages: p.packageTemplate.updateMany.mock.calls,
      plans: p.subscriptionPlan.updateMany.mock.calls,
    };
  }

  it('les retire de la VENTE, sans les supprimer', async () => {
    // ⚠️ Le filtre à la création ne suffit pas : il empêche d'en poser de nouvelles, il ne touche
    // pas à celles qui existent déjà. Le club vitrine, semé avant ce filtre, gardait « Abonnement
    // Squash — heures creuses » en tête de son Club-house et de /offres, alors qu'il n'a que des
    // terrains de padel. Un club qui ferme un sport est dans le même cas.
    // ⚠️ On DÉSACTIVE, on ne supprime pas : un carnet vendu référence son template en
    // `onDelete: Restrict`, et l'historique de vente doit rester lisible.
    const { prisma } = prismaAvec(['padel']);
    await seedDefaultOffers(prisma, 'club-1');
    await seedDefaultSubscriptionPlans(prisma, 'club-1');

    const { packages, plans } = retraits(prisma);
    expect(packages).toHaveLength(1);
    expect(plans).toHaveLength(1);
    for (const [arg] of [...packages, ...plans]) {
      expect(arg.data).toEqual({ isActive: false });
      expect(arg.where.clubId).toBe('club-1');
      expect(arg.where.isActive).toBe(true);          // ne réécrit pas ce qui est déjà retiré
      expect(arg.where.NOT.sportKeys.hasSome).toEqual(['padel']);
    }
  });

  it('ne retire RIEN quand le club ouvre tous les sports du catalogue', async () => {
    const { prisma } = prismaAvec(['padel', 'squash']);
    await seedDefaultOffers(prisma, 'club-1');
    await seedDefaultSubscriptionPlans(prisma, 'club-1');

    const { packages, plans } = retraits(prisma);
    for (const [arg] of [...packages, ...plans]) {
      expect(arg.where.NOT.sportKeys.hasSome).toEqual(['padel', 'squash']);
    }
  });

  it('ne touche à RIEN quand le club n’ouvre aucun sport', async () => {
    // ⚠️ Sans cette garde, `hasSome: []` retirerait TOUTES les offres du club de la vente —
    // un club dont la fiche sport n'est pas encore remplie perdrait son catalogue entier.
    const { prisma } = prismaAvec([]);
    await seedDefaultOffers(prisma, 'club-1');
    await seedDefaultSubscriptionPlans(prisma, 'club-1');

    const { packages, plans } = retraits(prisma);
    expect([...packages, ...plans]).toEqual([]);
  });
});
