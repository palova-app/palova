import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { pairBlocked } from '../userBlock';

describe('pairBlocked', () => {
  it('vrai si a a bloqué b', async () => {
    prismaMock.userBlock.findFirst.mockResolvedValue({ id: 'b1' } as any);
    expect(await pairBlocked('u1', 'u2')).toBe(true);
  });

  it('interroge les DEUX sens dans le WHERE (peu importe qui a bloqué qui)', async () => {
    prismaMock.userBlock.findFirst.mockResolvedValue(null);
    await pairBlocked('u1', 'u2');
    const arg = prismaMock.userBlock.findFirst.mock.calls[0][0] as any;
    expect(arg?.where?.OR).toEqual([{ blockerId: 'u1', blockedId: 'u2' }, { blockerId: 'u2', blockedId: 'u1' }]);
  });

  it('faux si aucun blocage', async () => {
    prismaMock.userBlock.findFirst.mockResolvedValue(null);
    expect(await pairBlocked('u1', 'u2')).toBe(false);
  });
});
