import { test, expect, enter, COURT_1, dayChipLabel } from '../fixtures';

test('un visiteur parcourt le club, les activités et les disponibilités', async ({ page }) => {
  await enter(page);
  await expect(page.getByText('Club E2E', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Mon profil/ })).toHaveCount(0);
  await page.goto('/events');
  await expect(page.getByText('Activités', { exact: true }).last()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filtres', exact: true })).toBeVisible();
  await page.goto('/reserver');
  await page.getByRole('button', { name: 'Vue grille', exact: true }).click();
  // Demain reste réservable même après le dernier créneau du jour.
  await page.getByRole('button', { name: dayChipLabel(1), exact: true }).click();
  await expect(page.getByRole('table', { name: 'Créneaux disponibles', exact: true })).toBeVisible();
  await expect(page.getByRole('rowheader', { name: new RegExp('^' + COURT_1 + ' ') })).toBeVisible();
});
