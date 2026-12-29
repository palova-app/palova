import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import { PackageService } from '../caisse/package.service';

const service = new PackageService();

it('borne la page et utilise un ordre stable pour les tickets de même date', async () => {
  const createdAt = new Date('2026-10-19T10:00:00Z');
  prismaMock.payment.findFirst.mockResolvedValue({ id: 'v3', createdAt } as never);
  prismaMock.payment.findMany.mockResolvedValue([{ id: 'v2' }, { id: 'v1' }] as never);
  const page = await service.vouchersPage('club-a', 'PENDING_REIMBURSEMENT', 'v3', 1);
  expect(page).toEqual({ items: [{ id: 'v2' }], nextCursor: 'v2' });
  expect(prismaMock.payment.findMany).toHaveBeenCalledWith(expect.objectContaining({
    take: 2, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    where: { clubId: 'club-a', method: 'VOUCHER', voucherStatus: 'PENDING_REIMBURSEMENT',
      OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: 'v3' } }] },
  }));
  // Le remboursement concurrent de la borne ne rend pas la page inaccessible.
  expect(prismaMock.payment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { clubId: 'club-a', method: 'VOUCHER', id: 'v3' },
  }));
});

it('refuse un curseur absent du club avant de lire les tickets', async () => {
  prismaMock.payment.findFirst.mockResolvedValue(null);
  await expect(service.vouchersPage('club-a', undefined, 'foreign')).rejects.toThrow('VALIDATION_ERROR');
  expect(prismaMock.payment.findMany).not.toHaveBeenCalled();
});

it.each([0, 101, 1.5, NaN])('refuse la taille de page invalide %s', async limit => {
  await expect(service.vouchersPage('club-a', undefined, undefined, limit)).rejects.toThrow('VALIDATION_ERROR');
});

it('termine la pagination sans curseur superflu', async () => {
  prismaMock.payment.findMany.mockResolvedValue([{ id: 'last' }] as never);
  expect(await service.vouchersPage('club-a')).toEqual({ items: [{ id: 'last' }], nextCursor: null });
});
