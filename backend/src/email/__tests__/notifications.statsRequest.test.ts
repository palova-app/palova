import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';

const mockDispatch = jest.fn();
jest.mock('../../services/notification/dispatcher', () => ({ dispatch: (...a: unknown[]) => mockDispatch(...a) }));

import { notifyStatsAccessRequested } from '../notifications';

describe('notifyStatsAccessRequested', () => {
  beforeEach(() => {
    mockDispatch.mockReset().mockResolvedValue(undefined);
    prismaMock.user.findUnique.mockResolvedValue({ firstName: 'Karim', lastName: 'Bennali' } as any);
    prismaMock.notification.findFirst.mockResolvedValue(null);
  });

  it('dispatche une notif SOCIAL stats.access_requested, sans email, sans clubId', async () => {
    await notifyStatsAccessRequested('u1', 'u2');
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    const arg = mockDispatch.mock.calls[0][0];
    expect(arg).toMatchObject({ userId: 'u2', clubId: null, category: 'SOCIAL', type: 'stats.access_requested', data: { requesterId: 'u1' } });
    expect(arg.email).toBeFalsy();
    expect(arg.url).toBe('/me/profile?tab=confidentialite');
  });

  it('throttle : ne renotifie pas le même émetteur dans les 30 jours', async () => {
    prismaMock.notification.findFirst.mockResolvedValue({ id: 'n1' } as any);
    await notifyStatsAccessRequested('u1', 'u2');
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('filtre le throttle par émetteur ET par fenêtre de 30 jours dans la requête', async () => {
    await notifyStatsAccessRequested('u1', 'u2');
    const arg = prismaMock.notification.findFirst.mock.calls[0][0] as any;
    expect(arg?.where).toMatchObject({ userId: 'u2', type: 'stats.access_requested', data: { path: ['requesterId'], equals: 'u1' } });
    expect(arg?.where?.createdAt?.gt).toBeInstanceOf(Date);
  });
});
