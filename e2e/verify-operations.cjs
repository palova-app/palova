// Local browser + real operations router + isolated PostgreSQL. Other screens use synthetic fixtures.
const { chromium, expect } = require('@playwright/test');
const { createRequire } = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
const backend = path.resolve(__dirname, '../backend');
const br = createRequire(path.join(backend, 'package.json'));
br('dotenv/config');
const source = new URL(process.env.DATABASE_URL || 'http://invalid');
const database = process.env.OPERATIONS_TEST_DATABASE;
const base = process.env.OPERATIONS_UI_BASE || 'http://demo.localhost:3003';
if (!['localhost', '127.0.0.1', '[::1]'].includes(source.hostname) || !/^palova_operations_\d+_int$/.test(database || '')) throw Error('Isolated local PostgreSQL required');
if (!['demo.localhost', 'localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw Error('Local frontend required');
source.pathname = '/' + database; process.env.DATABASE_URL = source.href;
process.env.JWT_SECRET = 'operations-browser-test-only'; process.env.NODE_ENV = 'test';
br('ts-node').register({ project: path.join(backend, 'tsconfig.json'), transpileOnly: true });
const { prisma } = require(path.join(backend, 'src/db/prisma.ts'));
const { makeClub } = require(path.join(backend, 'src/__integration__/fixtures.ts'));
const { authMiddleware } = require(path.join(backend, 'src/middleware/auth.ts'));
const { requireClubMember } = require(path.join(backend, 'src/middleware/requireClubMember.ts'));
const operations = require(path.join(backend, 'src/routes/admin/operations.ts')).default;
const app = br('express')(); app.use(br('express').json());
app.use('/api/clubs/:clubId/admin', authMiddleware, requireClubMember('STAFF'), operations);
app.use((error, req, res, next) => { console.error(error.message); res.status(500).json({ error: 'INTERNAL_ERROR' }); });
const output = path.join(__dirname, 'artifacts/operations'); fs.mkdirSync(output, { recursive: true });
let browser, server;
(async () => {
  const fixture = await makeClub(2);
  const actor = fixture.users[0];
  await prisma.clubMember.create({ data: { clubId: fixture.club.id, userId: actor.id, role: 'STAFF' } });
  await prisma.user.update({ where: { id: fixture.users[1].id }, data: { firstName: 'Éléonore', lastName: 'Durand', phone: '+33 6 12 34 56 78' } });
  const booking = await prisma.reservation.create({ data: { resourceId: fixture.resource.id, userId: fixture.users[1].id, status: 'CONFIRMED', title: 'Recherche comptoir', startTime: new Date('2026-07-10T22:30:00Z'), endTime: new Date('2026-07-10T23:30:00Z'), totalPrice: 40 } });
  const token = br('jsonwebtoken').sign({ id: actor.id, email: actor.email }, process.env.JWT_SECRET, { expiresIn: '1h' });
  server = await new Promise((resolve) => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  const apiBase = `http://127.0.0.1:${server.address().port}`;
  const club = { id: fixture.club.id, slug: 'demo', name: 'Club Test Comptoir', address: 'Adresse fictive', timezone: 'Europe/Paris', accentColor: '#086c65', backgroundTint: 'neutral', defaultThemeMode: 'light', status: 'ACTIVE', sitePublished: true,
    cashUi: { common: true, sales: true, day: true }, quickPaymentMethods: ['CARD', 'CASH'], customPaymentMethods: [], offPeakHours: null,
    memberBookingDays: 14, publicBookingDays: 7, cancellationCutoffHours: 24, refundOnCancelWithinCutoff: true, requireOnlinePayment: false, requireCardFingerprint: false, levelSystemEnabled: false,
    clubSports: [{ id: 'cs', slotStepMin: 30, durationsMin: [60], sport: { id: 'padel', key: 'padel', name: 'Padel', resourceNoun: 'Terrain', defaultSlotStepMin: 30, defaultDurationsMin: [60], surfaces: [], hasLighting: false }, resources: [{ id: fixture.resource.id, name: 'Terrain 1', attributes: {}, price: '40.00', openHour: 8, closeHour: 22 }] }] };
  const resource = { ...club.clubSports[0].resources[0], isActive: true, clubSport: club.clubSports[0], offPeakPrice: null };
  const member = { id: 'membership', userId: fixture.users[1].id, firstName: 'Éléonore', lastName: 'Durand', email: fixture.users[1].email, status: 'ACTIVE' };
  const rv = { id: booking.id, resourceId: resource.id, startTime: booking.startTime.toISOString(), endTime: booking.endTime.toISOString(), type: 'COURT', status: 'CONFIRMED', title: booking.title, totalPrice: '40.00', dueAmount: '40.00', paidAmount: '0.00', resource, user: { id: member.userId, firstName: member.firstName, lastName: member.lastName, email: member.email }, payments: [], participants: [] };
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  await context.addCookies([{ name: 'pv_session', value: 'fixture', url: base, httpOnly: true }, { name: 'pv_auth', value: '1', url: base }]);
  let failTasks = false;
  await context.route('**/api/**', async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    if (/\/admin\/(counter-search|tasks)(\/|$)/.test(p)) {
      if (failTasks && p.endsWith('/tasks') && req.method() === 'GET') {
        failTasks = false;
        return route.fulfill({ status: 503, json: { error: 'Service indisponible' } });
      }
      const response = await context.request.fetch(apiBase + p + url.search, { method: req.method(), headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(req.postData() ? { data: req.postData() } : {}) });
      return route.fulfill({ response });
    }
    let result = [];
    if (p === '/api/clubs/demo') result = club;
    else if (p === '/api/me/clubs') result = [{ clubId: club.id, role: 'STAFF', club }];
    else if (p.endsWith('/profile')) result = { id: actor.id, firstName: actor.firstName, lastName: actor.lastName, email: actor.email };
    else if (p.endsWith('/admin') || p.endsWith('/admin/')) result = club;
    else if (p.endsWith('/admin/resources')) result = [resource];
    else if (p.endsWith('/admin/reservations') && req.method() === 'GET') result = { reservations: [rv], summary: { total: '40', paid: '0', paidTotal: '0', outstanding: '40' } };
    else if (p.endsWith('/admin/members')) result = [member];
    else if (p.includes('/reports')) result = { items: [] };
    else if (p.endsWith('/legal/status')) result = { required: false };
    else if (p.endsWith('/unread') || p.endsWith('/unread-count')) result = { count: 0 };
    else if (p.includes('/notifications')) result = { items: [], nextCursor: null, count: 0 };
    if (p.includes('/stream')) return route.fulfill({ status: 200, contentType: 'text/event-stream', body: ': fixture\n\n' });
    return route.fulfill({ status: 200, json: result });
  });
  const page = await context.newPage(); const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  const go = async (target) => page.goto(base + target, { waitUntil: 'networkidle', timeout: 120000 });
  const shot = async (name) => {
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) throw Error('Horizontal overflow: ' + name);
    await page.screenshot({ path: path.join(output, name + '.png'), fullPage: true });
  };
  await go('/admin/actions');
  await expect(page.getByRole('heading', { name: 'À traiter', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Nouvelle tâche', exact: true }).click();
  await page.getByLabel('Action à réaliser').fill('Rappeler Éléonore pour son abonnement');
  await page.getByLabel('Consigne').fill('Disponible après 18 h. Préparer la proposition avant de rappeler.');
  await page.getByLabel('Responsable', { exact: true }).selectOption(actor.id);
  await page.getByLabel('Échéance').fill('2026-10-28');
  await shot('nouvelle-tache');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByText('Rappeler Éléonore pour son abonnement', { exact: true })).toBeVisible();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByText('Disponible après 18 h. Préparer la proposition avant de rappeler.')).toBeVisible();
  const stored = await prisma.clubTask.findFirstOrThrow({ where: { clubId: club.id } });
  expect(stored.assigneeId).toBe(actor.id);
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    if (width <= 768 && await page.getByRole('button', { name: 'Masquer le menu' }).isVisible()) await page.getByRole('button', { name: 'Masquer le menu' }).click();
    await shot('suivi-' + width);
  }
  await page.getByRole('button', { name: 'Prendre en charge', exact: true }).click();
  await expect(page.getByText('Pris en charge', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Reporter', exact: true }).click();
  await page.getByLabel('Échéance').fill('2026-10-30');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByText('Reporté', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Terminer', exact: true }).click();
  await expect(page.getByText(/Aucune consigne en attente/)).toBeVisible();
  await page.getByLabel('Statut des tâches').selectOption('done');
  await page.getByRole('button', { name: 'Rouvrir', exact: true }).click();
  await page.getByLabel('Statut des tâches').selectOption('active');
  await expect(page.getByText('Rappeler Éléonore pour son abonnement', { exact: true })).toBeVisible();
  console.log('Creation, persistence, assignment, deferral, completion, reopening and responsive layouts passed');
  failTasks = true; await page.getByRole('button', { name: 'Actualiser', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Le suivi n’a pas pu être chargé' })).toBeVisible();
  await page.getByRole('button', { name: 'Réessayer', exact: true }).click();
  await expect(page.getByText('Rappeler Éléonore pour son abonnement', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  await page.getByLabel('Consigne').fill('Saisie conservée malgré un conflit');
  const current = await prisma.clubTask.findUniqueOrThrow({ where: { id: stored.id } });
  const changed = await context.request.patch(`${apiBase}/api/clubs/${club.id}/admin/tasks/${stored.id}`, { headers: { Authorization: `Bearer ${token}` }, data: { version: current.version, note: 'Modification du collègue' } });
  expect(changed.status()).toBe(200);
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByText(/Un collègue a modifié cette tâche/)).toBeVisible();
  await expect(page.getByLabel('Consigne')).toHaveValue('Saisie conservée malgré un conflit');
  await shot('conflit'); await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByText('Modification du collègue')).toBeVisible();
  console.log('Unavailable API retry and actual 409 conflict passed');
  await page.keyboard.press('Control+k');
  await page.getByRole('searchbox').fill('06 12 34 56 78');
  await expect(page.getByRole('region', { name: 'Membres trouvés' })).toContainText('Éléonore Durand');
  await expect(page.getByRole('region', { name: 'Réservations trouvées' })).toContainText('11/07/2026');
  await shot('recherche-mobile');
  await page.setViewportSize({ width: 1440, height: 1000 }); await shot('recherche-desktop');
  await page.getByRole('link', { name: /Recherche comptoir/ }).click();
  await expect(page).toHaveURL(new RegExp('reservation=' + booking.id));
  await expect(page.getByRole('button', { name: 'Fermer', exact: true })).toBeVisible();
  await expect(page.getByText('11/07/2026 00:30', { exact: false }).first()).toBeVisible();
  await shot('reservation-ciblee');
  expect(errors).toEqual([]);
  console.log(JSON.stringify({ result: 'passed', database, clubId: club.id, browserErrors: errors, artifacts: output }));
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close(); if (server) await new Promise((resolve) => server.close(resolve)); await prisma.$disconnect();
  // Shared services instantiate a lazy Redis client; no external requests are made by these routes.
  const { redis } = require(path.join(backend, 'src/redis/client.ts')); redis.disconnect();
});
