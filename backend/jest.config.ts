import type { Config } from 'jest';
import { esmTransform } from './jest.esm';

const config: Config = {
  preset: 'ts-jest',
  ...esmTransform,
  testEnvironment: 'node',
  rootDir: 'src',
  // Pose FONTCONFIG_PATH avant la création des workers : c'est le seul moment où fontconfig
  // (donc sharp/librsvg) peut encore la lire. Cf. utils/fonts.ts.
  globalSetup: '<rootDir>/jest.globalSetup.ts',
  setupFilesAfterEnv: [
    '<rootDir>/__mocks__/prisma.ts',
    '<rootDir>/__mocks__/redis.ts',
  ],
  testMatch: ['**/__tests__/**/*.test.ts'],
  collectCoverageFrom: ['**/*.ts', '!**/*.d.ts', '!**/__mocks__/**'],
};

export default config;
