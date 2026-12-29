import { test, expect, type Page } from '@playwright/test';
import { enter, login } from '../fixtures';

// Seule la panne 503 provoquée par le test est attendue. Les autres erreurs font échouer.
function watch(page: Page, expectedPath: string) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    if (message.text().includes('503') && message.location().url.includes(expectedPath)) return;
    errors.push(message.text());
  });
  page.on('response', response => {
    const pathname = new URL(response.url()).pathname;
    if (response.status() >= 500 && !(response.status() === 503 && pathname === expectedPath)) {
      errors.push(`HTTP ${response.status()} ${pathname}`);
    }
  });
  return errors;
}

test('les activités expliquent la catégorie indisponible puis reprennent', async ({ page }) => {
  const path = '/api/clubs/e2e/lessons';
  const errors = watch(page, path);
  const failure = page.getByRole('alert').filter({ hasText: 'Impossible d’actualiser' });
  await enter(page);
  await page.route(`**${path}`, route => route.fulfill({ status: 503, json: { error: 'TEST_UNAVAILABLE' } }));
  await page.goto('/events');
  await expect(failure).toContainText('cours');
  await expect(page.getByText('Rien de prévu pour le moment.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Filtres', exact: true })).toBeVisible();
  await page.unroute(`**${path}`);
  const restored = page.waitForResponse(response => new URL(response.url()).pathname === path);
  await page.getByRole('button', { name: 'Réessayer', exact: true }).click();
  expect((await restored).ok()).toBe(true);
  await expect(failure).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Filtres', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('une panne des cours laisse les réservations visibles pendant la reprise', async ({ page }) => {
  const path = '/api/me/lessons';
  const errors = watch(page, path);
  const failure = page.getByRole('alert').filter({ hasText: 'Impossible d’actualiser' });
  await enter(page);
  await login(page, 'player1');
  let release!: () => void;
  const retryReady = new Promise<void>(resolve => { release = resolve; });
  let attempts = 0;
  await page.route(`**${path}`, async route => {
    if (++attempts === 1) {
      await route.fulfill({ status: 503, json: { error: 'TEST_UNAVAILABLE' } });
    } else {
      await retryReady;
      await route.continue();
    }
  });
  await page.goto('/me/reservations');
  await expect(failure).toContainText('cours');
  await page.getByRole('button', { name: /À venir/ }).click();
  const reservation = page.locator('[data-agenda-band]').first();
  await expect(reservation).toBeVisible();
  await page.getByRole('button', { name: 'Réessayer', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Actualisation…', exact: true })).toBeDisabled();
  await expect(reservation).toBeVisible();
  release();
  await expect(failure).toHaveCount(0);
  await expect(reservation).toBeVisible();
  expect(errors).toEqual([]);
});
