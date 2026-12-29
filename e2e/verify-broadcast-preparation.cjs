// Vérification locale uniquement : aucune diffusion ni notification n'est déclenchée.
const { chromium } = require('@playwright/test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const base = process.env.BROADCAST_REVIEW_URL || 'http://padel-arena-paris.localhost:3000';
const target = new URL(base);
if (target.protocol !== 'http:' || !target.hostname.endsWith('.localhost')) throw Error('Local club URL required');
const output = path.join(os.tmpdir(), 'palova-broadcast-20261018');
fs.mkdirSync(output, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  let page;
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const login = await context.request.post('http://127.0.0.1:3001/api/auth/login', {
      data: { email: process.env.BROADCAST_REVIEW_EMAIL || 'owner@palova.fr', password: process.env.BROADCAST_REVIEW_PASSWORD || 'password123' },
    });
    assert.equal(login.status(), 200, 'local login');
    const loginState = await context.storageState();
    await context.addCookies(loginState.cookies.filter((cookie) => ['pv_session', 'pv_auth'].includes(cookie.name))
      .map((cookie) => ({ name: cookie.name, value: cookie.value, url: base, httpOnly: cookie.httpOnly, sameSite: 'Lax' })));
    await context.storageState({ path: path.join(output, 'session.json') });
    const forbidden = [];
    await context.route('**/api/**', async (route) => {
      const r = route.request(); const pathname = new URL(r.url()).pathname;
      const safe = ['GET', 'HEAD', 'OPTIONS'].includes(r.method())
        || /\/admin\/broadcast\/(audience|preview)$/.test(pathname);
      if (!safe) { forbidden.push(pathname); await route.abort(); }
      else await route.continue();
    });
    page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + '/admin/broadcast', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.getByRole('heading', { name: 'Communication', exact: true }).waitFor({ timeout: 60000 });
    const editor = page.locator('.tiptap');
    await editor.waitFor();
    await page.getByPlaceholder('Titre du message').fill('Bonjour {{prenom}}');
    await editor.fill('Bonjour {{prenom}}, les inscriptions sont ouvertes.');
    await page.frameLocator('iframe[title="Aperçu de l\'email"]').getByText('Bonjour Camille, les inscriptions sont ouvertes.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('switch').filter({ hasText: 'Email' }).getAttribute('aria-disabled'), 'true');
    await page.getByRole('button', { name: 'Choisir les destinataires' }).click();
    await page.getByLabel('Rechercher un membre').waitFor();
    await page.getByLabel('Groupe', { exact: true }).selectOption('subscribed');
    await page.getByRole('button', { name: /Ajouter les \d+ résultats/ }).waitFor();
    await page.getByRole('button', { name: /Ajouter les \d+ résultats/ }).click();
    await page.getByRole('button', { name: 'Fermer la sélection' }).click();
    await page.getByRole('button', { name: 'Sauvegarder le brouillon' }).click();
    await page.getByText('Brouillon sauvegardé sur ce navigateur. Aucun envoi programmé.').waitFor();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Reprendre le brouillon' }).click();
    assert.equal(await page.getByPlaceholder('Titre du message').inputValue(), 'Bonjour {{prenom}}');
    const selection = page.getByLabel('Personnalisation de l’aperçu');
    const options = await selection.locator('option').all();
    if (options.length > 1) {
      await selection.selectOption(await options[1].getAttribute('value'));
      const response = await page.waitForResponse((r) => r.url().endsWith('/broadcast/preview') && r.status() === 200);
      assert.equal((await response.json()).sampleIsFictional, false);
    }
    const sizes = [1440, 768, 390, 320];
    for (const width of sizes) {
      await page.setViewportSize({ width, height: 1000 });
      await page.locator('iframe[title="Aperçu de l\'email"]').scrollIntoViewIfNeeded();
      await page.frameLocator('iframe[title="Aperçu de l\'email"]').getByText(/les inscriptions sont ouvertes/).waitFor();
      await page.waitForTimeout(250);
      if (width === 390) await page.locator('iframe[title="Aperçu de l\'email"]').screenshot({ path: path.join(output, 'apercu-mobile.png') });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no overflow at ' + width);
      await page.screenshot({ path: path.join(output, 'communication-' + width + '.png'), fullPage: true });
    }
    await context.addCookies([{ name: 'palova_theme', value: 'floodlit', url: base }]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Communication', exact: true }).waitFor();
    await page.screenshot({ path: path.join(output, 'communication-dark.png'), fullPage: true });
    // Écarte uniquement un éventuel battement de présence d'un compte de démo, jamais un envoi.
    assert.equal(forbidden.filter((p) => /broadcast$|\/emails\/.*\/test$/.test(p)).length, 0);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ widths: sizes, browserErrors: errors.length, broadcastsSent: 0, output }));
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally { await browser.close(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
