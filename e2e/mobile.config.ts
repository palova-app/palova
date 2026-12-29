import { defineConfig } from '@playwright/test';
import desktop from './playwright.config';

// La remise à zéro du club E2E doit précéder ce passage : rejoindre et encaisser écrivent.
export default defineConfig({
  ...desktop,
  testDir: '.',
  testMatch: ['**/tests/0[1-5]-*.spec.ts', '**/reliability-tests/*.spec.ts'],
  outputDir: 'test-results-mobile',
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report-mobile' }]] : 'list',
  projects: [{ name: 'chromium-mobile', use: {
    browserName: 'chromium', viewport: { width: 390, height: 844 },
    isMobile: true, hasTouch: true,
  } }],
});
