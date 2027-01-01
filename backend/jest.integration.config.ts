import type { Config } from 'jest';
import { esmTransform } from './jest.esm';

/**
 * Tests sur une VRAIE base Postgres (`npm run test:integration`), à part de la suite unitaire.
 *
 * Ce que les ~4 000 tests unitaires ne peuvent pas prouver, parce que Prisma y est mocké : que
 * la transaction Serializable tient vraiment face à deux requêtes SIMULTANÉES. C'est la garantie
 * « zéro double-réservation » et « la somme des parts = le prix » — celles qui coûtent de
 * l'argent quand elles cassent.
 *
 * ⚠️ Prisma n'est PAS mocké ici ; Redis l'est toujours (le verrou Redis n'est que le premier
 * niveau, c'est la base qu'on éprouve). ⚠️ `integration.guard.ts` refuse de tourner sur une
 * base dont le nom ne finit pas par `_ci`, `_test` ou `_int` : ces tests écrivent.
 */
const config: Config = {
  preset: 'ts-jest',
  ...esmTransform,
  testEnvironment: 'node',
  rootDir: 'src',
  testMatch: ['**/__integration__/**/*.int.test.ts'],
  setupFiles: ['<rootDir>/__integration__/integration.guard.ts'],
  setupFilesAfterEnv: ['<rootDir>/__mocks__/redis.ts', '<rootDir>/__integration__/integration.setup.ts'],
  testTimeout: 60_000,
};

export default config;
