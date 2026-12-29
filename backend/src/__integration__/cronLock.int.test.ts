import { randomUUID } from 'node:crypto';
import { prisma } from '../db/prisma';
import { withCronLock } from '../jobs/cronLock';

jest.mock('../observability/reportError', () => ({ reportError: jest.fn() }));
const prefix = `cron-integration:${randomUUID()}:`;

afterAll(async () => {
  await prisma.$executeRaw`DELETE FROM cron_locks WHERE starts_with(name, ${prefix})`;
  await prisma.$disconnect();
});

it('un seul worker effectue la tâche parmi huit acquisitions simultanées', async () => {
  const task = jest.fn();
  await Promise.all(Array.from({ length: 8 }, () => withCronLock(`${prefix}concurrent`, 60, task)));
  expect(task).toHaveBeenCalledTimes(1);
});

it('un effet partiel reste protégé contre les tentatives suivantes', async () => {
  const name = `${prefix}partial`;
  const effect = jest.fn(() => { throw new Error('partial failure'); });
  await withCronLock(name, 60, effect);
  await Promise.all(Array.from({ length: 4 }, () => withCronLock(name, 60, effect)));
  expect(effect).toHaveBeenCalledTimes(1);
});

it('l’expiration en base permet la prochaine occurrence et les noms restent indépendants', async () => {
  const name = `${prefix}expired`;
  await prisma.$executeRaw`
    INSERT INTO cron_locks (name, owner, expires_at)
    VALUES (${name}, 'old-worker', clock_timestamp() - interval '1 second')
  `;
  const task = jest.fn();
  await withCronLock(name, 60, task);
  await withCronLock(`${prefix}other`, 60, task);
  await withCronLock(name, 60, task);
  expect(task).toHaveBeenCalledTimes(2);
});
