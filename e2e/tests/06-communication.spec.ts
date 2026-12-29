import { test, expect, enter, login } from '../fixtures';

test('le staff prépare une communication sans activer les emails', async ({ page }) => {
  await enter(page);
  await login(page, 'staff');
  const audienceResponse = page.waitForResponse((r) => r.url().endsWith('/broadcast/audience') && r.status() === 200);
  await page.goto('/admin/broadcast');
  const audienceUrl = new URL((await audienceResponse).url());
  const clubId = audienceUrl.pathname.split('/')[3];
  await expect(page.getByRole('heading', { name: 'Communication', exact: true })).toBeVisible();
  const title = page.getByPlaceholder('Titre du message');
  await title.fill('Bonjour {{prenom}}');
  await page.locator('.tiptap').fill('Bonjour {{prenom}}, les inscriptions sont ouvertes.');
  const preview = page.frameLocator('iframe[title="Aperçu de l\'email"]');
  await expect(preview.getByText('Bonjour Camille, les inscriptions sont ouvertes.', { exact: true })).toBeVisible();
  await expect(page.getByRole('switch').filter({ hasText: 'Email' })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText('0 email disponible · envoi désactivé')).toBeVisible();
  await page.getByRole('button', { name: 'Choisir les destinataires' }).click();
  await page.getByLabel('Rechercher un membre').fill('Jules');
  await page.getByRole('button', { name: /Ajouter les \d+ résultats/ }).click();
  await page.getByRole('button', { name: 'Fermer la sélection' }).click();
  const sample = page.getByLabel('Personnalisation de l’aperçu');
  const personalizedResponse = page.waitForResponse((r) => r.url().endsWith('/broadcast/preview') && r.status() === 200);
  await sample.selectOption({ label: 'Jules Premier' });
  const rendered = await (await personalizedResponse).json();
  expect(rendered.html).not.toMatch(/<script\b|\bon\w+\s*=/i);
  await expect(page.locator('iframe[title="Aperçu de l\'email"]')).toHaveAttribute('sandbox', '');
  await expect(preview.getByText('Bonjour Jules, les inscriptions sont ouvertes.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Sauvegarder le brouillon' }).click();
  await expect(page.getByText('Brouillon sauvegardé sur ce navigateur. Aucun envoi programmé.')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Reprendre le brouillon' }).click();
  await expect(title).toHaveValue('Bonjour {{prenom}}');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // Seule tentative de diffusion : email explicite, bloqué avant toute écriture.
  const response = await page.request.post(`/api/clubs/${clubId}/admin/broadcast`, {
    headers: { Origin: new URL(page.url()).origin },
    data: { title: 'Email interdit E2E', bodyHtml: '<p>Test</p>', channels: { email: true, inApp: false, push: false } },
  });
  expect(response.status()).toBe(409);
  expect((await response.json()).error).toBe('BROADCAST_EMAIL_DISABLED');
});
