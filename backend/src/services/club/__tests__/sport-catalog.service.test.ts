jest.mock('../../../db/prisma', () => ({
  prisma: { sport: { create: jest.fn(), update: jest.fn(), findMany: jest.fn() }, clubSport: { count: jest.fn() } },
}));

import { prisma } from '../../../db/prisma';
import { SportCatalogService } from '../sport-catalog.service';

const create = prisma.sport.create as jest.Mock;
const update = prisma.sport.update as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  create.mockResolvedValue({ id: 's1' });
  update.mockResolvedValue({ id: 's1' });
});

describe('catalogue des sports — simulateur de golf', () => {
  it('accepte le mot « simulateur »', async () => {
    await new SportCatalogService().createSport({ name: 'Simulateur de golf', resourceNoun: 'simulateur', defaultDurationsMin: [60] });
    expect(create.mock.calls[0][0].data.resourceNoun).toBe('simulateur');
  });

  it('refuse un mot hors registre', async () => {
    await expect(new SportCatalogService().createSport({ name: 'Golf', resourceNoun: 'box', defaultDurationsMin: [60] }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('écrit soldWhole à la création (faux par défaut) et à la mise à jour', async () => {
    const svc = new SportCatalogService();
    await svc.createSport({ name: 'Golf', defaultDurationsMin: [60], soldWhole: true });
    expect(create.mock.calls[0][0].data.soldWhole).toBe(true);
    await svc.createSport({ name: 'Squash 2', defaultDurationsMin: [60] });
    expect(create.mock.calls[1][0].data.soldWhole).toBe(false);
    await svc.updateSport('s1', { soldWhole: false });
    expect(update.mock.calls[0][0].data.soldWhole).toBe(false);
  });

  it('le catalogue lu par le super-admin porte soldWhole', async () => {
    (prisma.sport.findMany as jest.Mock).mockResolvedValue([]);
    await new SportCatalogService().listSports();
    expect((prisma.sport.findMany as jest.Mock).mock.calls[0][0].select.soldWhole).toBe(true);
  });
});
