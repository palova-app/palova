import { defineConfig, devices } from '@playwright/test';

/**
 * Parcours navigateur contre la PRÉPROD (par défaut). Un seul worker : la VM a 2 cœurs et porte
 * aussi la préprod. Une seule nouvelle tentative — un parcours qui ne passe qu'au 2ᵉ essai est
 * affiché « flaky » dans le rapport, jamais caché.
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'https://e2e.preprod.palova.fr',
    locale: 'fr-FR',
    // Le fuseau du CLUB : les libellés de jour et d'heure de la grille sont calculés dedans.
    timezoneId: 'Europe/Paris',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } }],
});
