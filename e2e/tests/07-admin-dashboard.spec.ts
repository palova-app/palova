import { test, expect, enter, login } from '../fixtures';

test('le staff retrouve les encaissements nets et navigue avec le menu mobile', async ({ page }) => {
  await enter(page);
  await login(page, 'staff');
  await page.goto('/admin');
  const cashTile = page.locator('[data-tile]').filter({ has: page.getByText('Encaissé net', { exact: true }) });
  await expect(cashTile).toContainText('toutes ventes · remboursements déduits');
  const renderedAmount = await cashTile.locator(':scope > div').nth(1).locator('span').first().innerText();
  expect(renderedAmount.trim()).toMatch(/^\d+(?:[,.]\d{2})?$/);

  await page.setViewportSize({ width: 390, height: 844 });
  const menuButton = page.getByRole('button', { name: 'Afficher le menu', exact: true });
  await expect(menuButton).toBeVisible();
  const mainWidth = await page.locator('main').evaluate((element) => element.getBoundingClientRect().width);
  await menuButton.click();
  const menu = page.getByRole('dialog', { name: 'Navigation du club', exact: true });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Masquer le menu', exact: true })).toBeFocused();
  await expect(menu.getByRole('link', { name: /^Listes d/ })).toHaveCount(1);
  expect(await page.locator('main').evaluate((element) => element.getBoundingClientRect().width)).toBeCloseTo(mainWidth);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu).not.toBeVisible();
  await expect(menuButton).toBeFocused();
  await menuButton.click();
  await menu.getByRole('link', { name: /^Listes d/ }).click();
  await page.waitForURL('**/admin/demandes');
  await expect(page.getByRole('heading', { name: 'Chaque créneau compte.' })).toBeVisible();
  await expect(menu).not.toBeVisible();
});
