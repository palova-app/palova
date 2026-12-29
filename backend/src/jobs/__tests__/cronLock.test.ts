jest.mock('node-cron', () => ({ __esModule: true, default: { schedule: jest.fn() } }));
import { prismaMock } from '../../__mocks__/prisma';
jest.mock('../../observability/reportError', () => ({ reportError: jest.fn() }));
import { reportError } from '../../observability/reportError';
import { withCronLock, cronOnce } from '../cronLock';
const acquire = prismaMock.$queryRaw as jest.Mock;
beforeEach(() => jest.clearAllMocks());

it('execute uniquement le gagnant du verrou persistant', async () => {
  acquire.mockResolvedValueOnce([{ name: 'billing:mensuel' }]).mockResolvedValueOnce([]);
  const task = jest.fn();
  await withCronLock('billing:mensuel', 3600, task);
  await withCronLock('billing:mensuel', 3600, task);
  expect(task).toHaveBeenCalledTimes(1);
});
it('bloque les effets et signale une base indisponible', async () => {
  acquire.mockRejectedValueOnce(new Error('database unavailable'));
  const task = jest.fn();
  await expect(withCronLock('billing:mensuel', 3600, task)).resolves.toBeUndefined();
  expect(task).not.toHaveBeenCalled();
  expect(reportError).toHaveBeenCalledWith(expect.any(Error), { source: 'cron:billing:mensuel:lock' });
});
it('ne libere pas le verrou apres un effet partiel suivi dun echec', async () => {
  acquire.mockResolvedValueOnce([{ name: 'billing:mensuel' }]);
  await withCronLock('billing:mensuel', 3600, jest.fn().mockRejectedValue(new Error('partial failure')));
  expect(acquire).toHaveBeenCalledTimes(1);
  expect(reportError).toHaveBeenCalledWith(expect.any(Error), { source: 'cron:billing:mensuel' });
});
it.each([0, -1, 1.5, NaN])('refuse un TTL invalide (%s)', async ttl => {
  await expect(withCronLock('billing:mensuel', ttl, jest.fn())).rejects.toThrow('INVALID_CRON_LOCK_TTL');
  expect(acquire).not.toHaveBeenCalled();
});
it('protege le callback du planificateur', async () => {
  const cron = jest.requireMock('node-cron').default;
  acquire.mockResolvedValue([{ name: 'cleanup:holds' }]);
  const task = jest.fn();
  cronOnce('cleanup:holds', 50, '* * * * *', task, { timezone: 'Europe/Paris' });
  expect(cron.schedule).toHaveBeenCalledWith('* * * * *', expect.any(Function), { timezone: 'Europe/Paris' });
  cron.schedule.mock.calls[0][1]();
  await new Promise(r => setImmediate(r));
  expect(task).toHaveBeenCalledTimes(1);
});
