import { defineConfig, devices } from '@playwright/test';

// Local audit only: creates temporary accounts, including a super-admin.
// Never part of the preproduction/production browser job.
export default defineConfig({
  testDir: './session-tests', outputDir: './test-results/session', workers: 1, fullyParallel: false, retries: 0,
  timeout: 90_000, reporter: 'list',
  use: {
    baseURL: 'http://palova.test:8080', locale: 'fr-FR', timezoneId: 'Europe/Paris',
    actionTimeout: 20_000, navigationTimeout: 60_000,
    // Auth cookies must not be written into traces or videos.
    trace: 'off', video: 'off', screenshot: 'off',
    launchOptions: { args: [
      '--host-resolver-rules=MAP palova.test 127.0.0.1, MAP *.palova.test 127.0.0.1, MAP palova2.test 127.0.0.1, MAP *.palova2.test 127.0.0.1',
      '--no-proxy-server',
    ] },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
