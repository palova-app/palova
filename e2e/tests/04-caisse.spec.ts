import { test, expect, enter, login } from '../fixtures';

test('le staff encaisse les 40 euros dus en espèces', async ({ page }) => {
  await enter(page);
  await login(page, 'staff');
  await page.goto('/admin/encaissement');
  await expect(page.getByRole('heading', { name: 'Caisse', exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'Tout le jour', exact: true }).click();
  await page.getByPlaceholder('Rechercher un client…').fill('Jade');
  await page.getByRole('button', { name: /Réservation à encaisser E2E/ }).click();
  await page.getByRole('button', { name: /^Tout le reste/ }).click();
  const receipts: boolean[] = [];
  page.on('response', (response) => {
    if (response.request().method() === 'POST' && /\/admin\/reservations\/[^/]+\/payments$/.test(new URL(response.url()).pathname)) {
      receipts.push(response.ok());
    }
  });
  await page.getByRole('button', { name: 'Espèces', exact: true }).click();
  // Les quatre écritures sont réelles ; aucun appel API n'est simulé.
  await expect.poll(() => receipts, { timeout: 15_000 }).toEqual([true, true, true, true]);
  await expect(page.getByText(/Soldé · 40(?:,00)?\s*€ réglés/)).toBeVisible();
  await page.reload();
  await page.getByRole('radio', { name: 'Tout le jour', exact: true }).click();
  await expect(page.getByRole('button', { name: /Réservation à encaisser E2E.*Soldé/ })).toBeVisible();
});
