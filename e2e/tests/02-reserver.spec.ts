import { test, expect, enter, login, dayChipLabel, COURT_2 } from '../fixtures';

test('un joueur réserve, retrouve sa réservation puis l’annule', async ({ page }) => {
  await enter(page);
  await login(page, 'player1');
  await page.goto('/reserver');
  await page.getByRole('button', { name: 'Vue grille', exact: true }).click();
  await page.getByRole('button', { name: dayChipLabel(1), exact: true }).click();
  await page.getByRole('button', { name: `${COURT_2} 18h00`, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Réserver un créneau', exact: true });
  await expect(dialog).toBeFocused();
  for (let step = 0; step < 12; step++) {
    await page.keyboard.press(step % 2 ? 'Shift+Tab' : 'Tab');
    await expect.poll(() => dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
  }
  await page.getByText('Régler au club', { exact: true }).click();
  await page.getByRole('button', { name: 'Confirmer la réservation', exact: true }).click();
  await expect(page.getByText('Réservation confirmée !', { exact: true })).toBeVisible();
  await page.goto('/me/reservations');
  await page.getByRole('button', { name: /À venir/ }).click();
  // Le billet n'a pas de rôle accessible. Son bandeau porte déjà cet attribut.
  const card = page.locator('[data-agenda-band]').locator('..')
    .filter({ hasText: COURT_2 }).filter({ hasText: '18h00' });
  await expect(card).toHaveCount(1);
  await card.getByRole('button', { name: 'Annuler', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Annuler la réservation', exact: true }).click();
  await expect(card).toHaveCount(0);
  const reloaded = page.waitForResponse(response => new URL(response.url()).pathname === '/api/me/reservations');
  await page.reload();
  expect((await reloaded).ok()).toBe(true);
  await expect(page.getByText('Chargement…', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /À venir/ }).click();
  await expect(card).toHaveCount(0);
});
