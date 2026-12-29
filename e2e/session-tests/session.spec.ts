import { test, expect, Page } from '@playwright/test';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';
import { createServer as createHttpsServer, Server as HttpsServer } from 'node:https';
import { readFileSync } from 'node:fs';

const backendDir = path.resolve(__dirname, '../../backend');
const backendRequire = createRequire(path.join(backendDir, 'package.json'));
backendRequire('dotenv').config({ path: path.join(backendDir, '.env'), quiet: true });
const dbHost = new URL(process.env.DATABASE_URL || 'http://invalid').hostname;
if (process.env.SESSION_AUDIT_ALLOWED !== '1' || !['localhost', '127.0.0.1', '[::1]'].includes(dbHost)) {
  throw new Error('Local database and SESSION_AUDIT_ALLOWED=1 required; never run against a remote environment');
}
const { PrismaClient } = backendRequire('@prisma/client');
const { PrismaPg } = backendRequire('@prisma/adapter-pg');
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 3 }) });
const bcrypt = backendRequire('bcrypt');
const jwt = backendRequire('jsonwebtoken');
const ROOT = 'http://palova.test:8080';
const ROOT2 = 'http://palova2.test:8080';
const password = 'Session-audit-local-2026!';
const suffix = randomUUID().slice(0, 8);
const slug = 'session-audit-' + suffix;
const CLUB = 'http://' + slug + '.palova.test:8080';
let club: { id: string };
const actors: Record<string, { id: string; email: string; tokenVersion: number }> = {};
const createdUserIds: string[] = [];
let httpsProxy: HttpsServer | undefined;
const foreignServer = createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html><body>Session audit foreign origin</body></html>');
});

test.beforeAll(async () => {
  if (process.env.SESSION_AUDIT_HTTPS === '1') {
    const dir = path.resolve(__dirname, '../test-results/local-tls');
    httpsProxy = createHttpsServer({ key: readFileSync(path.join(dir, 'key.pem')), cert: readFileSync(path.join(dir, 'cert.pem')) }, (req, res) => {
      if (!req.url?.startsWith('/api/')) {
        res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html><body>Local TLS session audit</body></html>'); return;
      }
      const upstream = httpRequest({ hostname: '127.0.0.1', port: 3003, path: req.url, method: req.method,
        headers: { ...req.headers, 'x-forwarded-proto': 'https', 'x-forwarded-host': req.headers.host } }, response => {
        res.writeHead(response.statusCode || 502, response.headers); response.pipe(res);
      });
      upstream.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(upstream);
    });
    await new Promise<void>((resolve, reject) => {
      httpsProxy!.once('error', reject); httpsProxy!.listen(8443, '127.0.0.1', () => resolve());
    });
  }
  await new Promise<void>((resolve, reject) => {
    foreignServer.once('error', reject); foreignServer.listen(5580, '127.0.0.1', () => resolve());
  });
  club = await prisma.club.create({ data: {
    slug, name: 'Session audit ' + suffix, status: 'ACTIVE', sitePublished: true,
    address: '1 rue des Tests', city: 'Paris', postalCode: '75001', country: 'FR', timezone: 'Europe/Paris',
    billingExempt: true, listedInDirectory: false, listTournamentsNationally: false, listOpenMatchesNationally: false,
  } });
  const hashed = await bcrypt.hash(password, 10);
  for (const who of ['admin', 'player', 'other']) {
    const user = await prisma.user.create({ data: {
      email: who + '-' + suffix + '@session.palova.test', password: hashed,
      firstName: 'Audit', lastName: who, emailVerified: true, isSuperAdmin: who === 'admin',
    } });
    createdUserIds.push(user.id);
    actors[who] = user;
    await prisma.clubMembership.create({ data: { clubId: club.id, userId: user.id, status: 'ACTIVE' } });
    await prisma.legalAcceptance.createMany({ data: [
      { userId: user.id, document: 'CGU', version: '2026-07-28', context: 'session-audit' },
      { userId: user.id, document: 'PRIVACY', version: '2026-08-10', context: 'session-audit' },
    ] });
  }
});

test.afterAll(async () => {
  // Delete only objects created by this run; remove private images before their DB rows cascade.
  const imageSets = await Promise.all([
    prisma.directMessage.findMany({ where: { authorId: { in: createdUserIds }, imageUrl: { not: null } }, select: { imageUrl: true } }),
    prisma.groupChatMessage.findMany({ where: { authorId: { in: createdUserIds }, imageUrl: { not: null } }, select: { imageUrl: true } }),
    prisma.openMatchMessage.findMany({ where: { userId: { in: createdUserIds }, imageUrl: { not: null } }, select: { imageUrl: true } }),
  ]);
  for (const [i, images] of imageSets.entries()) {
    const dir = path.resolve(backendDir, process.env.PRIVATE_UPLOADS_DIR || 'uploads-private', ['dm', 'group-chat', 'open-match-chat'][i]);
    for (const image of images) {
      const file = path.resolve(dir, image.imageUrl);
      if (!file.startsWith(dir + path.sep)) throw new Error('Unsafe fixture image path');
      await fs.rm(file, { force: true });
      await fs.rmdir(path.dirname(file)).catch(() => {});
    }
  }
  if (club) {
    await prisma.reservation.deleteMany({ where: { resource: { clubId: club.id } } });
    await prisma.tournament.deleteMany({ where: { clubId: club.id } });
    await prisma.clubEvent.deleteMany({ where: { clubId: club.id } });
    await prisma.club.delete({ where: { id: club.id } });
  }
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.$disconnect();
  if (httpsProxy) await new Promise<void>(resolve => httpsProxy!.close(() => resolve()));
  await new Promise<void>(resolve => foreignServer.close(() => resolve()));
});

async function call(page: Page, url: string, body?: unknown) {
  return page.evaluate(async ({ url, body }) => {
    const r = await fetch(url, { method: body === undefined ? 'GET' : 'POST',
      credentials: 'include', ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
    return { status: r.status, body: await r.json().catch(() => null) };
  }, { url, body });
}
async function login(page: Page, who = 'player', origin = ROOT) {
  await page.goto(origin + '/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Adresse e-mail').fill(actors[who].email);
  await page.getByRole('textbox', { name: /^Mot de passe/ }).fill(password);
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/auth/login' && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  const signedIn = await response;
  expect(signedIn.status()).toBe(200);
  expect((await signedIn.json()).user.email).toBe(actors[who].email);
  await expect.poll(async () => (await page.context().cookies(origin)).some(c => c.name === 'pv_session')).toBe(true);
  // Wait for the full navigation initiated by finishAuth before another evaluate/goto.
  await page.waitForURL(url => url.pathname !== '/login', { waitUntil: 'domcontentloaded' });
}
async function assertPrivate(page: Page) {
  const cookies = await page.context().cookies(page.url());
  expect(cookies.find(c => c.name === 'pv_session')?.httpOnly).toBe(true);
  const visible = await page.evaluate(() => ({ cookies: document.cookie, storage: JSON.stringify({ ...localStorage, ...sessionStorage }) }));
  expect(visible.cookies).not.toMatch(/(?:^|;\s*)(?:token|pv_session|pv_restore)=/);
  expect(visible.storage).not.toMatch(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
}
async function impersonate(page: Page) {
  await login(page, 'admin');
  const started = await call(page, '/api/platform/clubs/' + club.id + '/impersonate', { targetUserId: actors.player.id, reason: 'Local browser session audit' });
  expect(started.status).toBe(200);
  // Discard the transitional token response; it is never stored by the page.
  await page.goto(CLUB + '/me/profile', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('alert').filter({ hasText: 'Vous agissez' })).toBeVisible();
  expect((await call(page, '/api/auth/session')).body.userId).toBe(actors.player.id);
  await assertPrivate(page);
  return started.body.session.id as string;
}

test('platform login shares HttpOnly session with club; second root stays independent', async ({ page }) => {
  await login(page);
  await assertPrivate(page);
  await page.goto(CLUB + '/me/profile', { waitUntil: 'domcontentloaded' });
  expect((await call(page, '/api/auth/session')).body.userId).toBe(actors.player.id);
  await assertPrivate(page);
  await page.goto(ROOT2 + '/login', { waitUntil: 'domcontentloaded' });
  expect((await call(page, '/api/auth/session')).status).toBe(401);
  await login(page, 'other', ROOT2);
  expect((await call(page, '/api/auth/session')).body.userId).toBe(actors.other.id);
  await page.goto(ROOT + '/me/profile', { waitUntil: 'domcontentloaded' });
  expect((await call(page, '/api/auth/session')).body.userId).toBe(actors.player.id);
});

test('direct club login and logout clear the session across the root domain', async ({ page }) => {
  await login(page, 'player', CLUB);
  await assertPrivate(page);
  expect((await call(page, '/api/auth/logout', {})).status).toBe(200);
  expect((await page.context().cookies(ROOT)).some(c => c.name === 'pv_session')).toBe(false);
  await page.goto(ROOT + '/login', { waitUntil: 'domcontentloaded' });
  expect((await call(page, '/api/auth/session')).status).toBe(401);
});

test('password change keeps caller session and revokes another browser context immediately', async ({ page, browser }) => {
  await login(page);
  const second = await browser.newContext();
  try {
    const otherPage = await second.newPage();
    await login(otherPage);
    // Keep the revoked browser on an API document so its UI logout cannot race the checks.
    expect((await otherPage.goto(ROOT + '/api/auth/session', { waitUntil: 'domcontentloaded' }))?.status()).toBe(200);
    const changed = await call(page, '/api/me/password', { currentPassword: password, newPassword: password + '-changed' });
    expect(changed.status).toBe(200);
    expect((await call(page, '/api/auth/session')).status).toBe(200);
    for (const endpoint of ['/api/auth/session', '/api/me/notifications/unread-count']) {
      const response = await otherPage.goto(ROOT + endpoint, { waitUntil: 'domcontentloaded' });
      expect(response?.status()).toBe(401);
      expect((await response!.request().allHeaders()).cookie.includes('pv_session=')).toBe(true);
    }
    expect((await call(page, '/api/me/password', { currentPassword: password + '-changed', newPassword: password })).status).toBe(200);
  } finally { await second.close(); }
});

test('expired JWT is rejected even while its cookie and auth hint remain', async ({ page }) => {
  await login(page);
  const current = await prisma.user.findUniqueOrThrow({ where: { id: actors.player.id } });
  const expired = jwt.sign({ id: current.id, email: current.email, tokenVersion: current.tokenVersion }, process.env.JWT_SECRET, { expiresIn: -1 });
  await page.context().addCookies([{ name: 'pv_session', value: expired, domain: '.palova.test', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  // Direct browser requests avoid a mounted app racing to redirect on 401.
  for (const endpoint of ['/api/auth/session', '/api/me/notifications/unread-count']) {
    const response = await page.goto(ROOT + endpoint, { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(401);
    expect((await response!.request().allHeaders()).cookie.includes('pv_session=')).toBe(true);
  }
});

test('legacy readable token is migrated and removed by the Next proxy', async ({ page }) => {
  const current = await prisma.user.findUniqueOrThrow({ where: { id: actors.player.id } });
  const legacy = jwt.sign({ id: current.id, email: current.email, tokenVersion: current.tokenVersion }, process.env.JWT_SECRET, { expiresIn: '7d' });
  await page.context().addCookies([{ name: 'token', value: legacy, domain: '.palova.test', path: '/', sameSite: 'Lax' }]);
  await page.goto(CLUB + '/me/profile', { waitUntil: 'domcontentloaded' });
  expect((await call(page, '/api/auth/session')).status).toBe(200);
  expect((await page.context().cookies(CLUB)).some(c => c.name === 'token')).toBe(false);
  await assertPrivate(page);
});

test('impersonation Quitter restores the super-admin through its HttpOnly cookie', async ({ page }) => {
  const sessionId = await impersonate(page);
  expect((await page.context().cookies(CLUB)).find(c => c.name === 'pv_restore')?.httpOnly).toBe(true);
  await page.getByRole('button', { name: 'Quitter', exact: true }).click();
  await page.waitForURL(ROOT + '/superadmin/clubs', { waitUntil: 'domcontentloaded' });
  expect((await call(page, '/api/auth/session')).body.userId).toBe(actors.admin.id);
  expect((await page.context().cookies(ROOT)).some(c => c.name === 'pv_restore')).toBe(false);
  expect((await prisma.impersonationSession.findUniqueOrThrow({ where: { id: sessionId } })).endedAt).not.toBeNull();
});

test('expired impersonation is refused by server and countdown restores super-admin', async ({ page }) => {
  await page.clock.install();
  const sessionId = await impersonate(page);
  await prisma.impersonationSession.update({ where: { id: sessionId }, data: { expiresAt: new Date(Date.now() - 1000) } });
  expect((await call(page, '/api/auth/session')).status).toBe(401);
  // Advance only browser time: server expiry was independently set in PostgreSQL above.
  await page.clock.fastForward(31 * 60 * 1000);
  await page.waitForURL(ROOT + '/superadmin/clubs', { waitUntil: 'domcontentloaded' });
  expect((await call(page, '/api/auth/session')).body.userId).toBe(actors.admin.id);
});

test('missing restore cookie ends impersonation safely at login', async ({ page }) => {
  await impersonate(page);
  await page.context().clearCookies({ name: 'pv_restore' });
  await page.getByRole('button', { name: 'Quitter', exact: true }).click();
  await page.waitForURL(ROOT + '/login', { waitUntil: 'domcontentloaded' });
  expect((await call(page, '/api/auth/session')).status).toBe(401);
  expect((await page.context().cookies(ROOT)).some(c => c.name === 'pv_session' || c.name === 'pv_auth')).toBe(false);
});

test('private DM photo and EventSource use cookies with no token query', async ({ page, browser }) => {
  await login(page);
  const conv = await call(page, '/api/me/conversations', { otherUserId: actors.other.id, clubSlug: slug });
  expect(conv.status).toBe(200);
  const id = conv.body.id;
  const receiverContext = await browser.newContext();
  try {
    const receiver = await receiverContext.newPage();
    const secretRequests: string[] = [];
    receiver.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname.endsWith('/stream') || url.pathname.endsWith('/image')) {
        if (url.searchParams.has('token') || request.headers().authorization) secretRequests.push(url.pathname);
      }
    });
    await login(receiver, 'other');
    await receiver.evaluate(async (id) => {
      const w = window as any;
      w.auditEvents = [];
      w.auditStreams = ['/api/me/notifications/stream', '/api/conversations/' + id + '/stream'].map(url => {
        const stream = new EventSource(url);
        stream.onmessage = event => w.auditEvents.push(JSON.parse(event.data));
        return stream;
      });
      await Promise.all(w.auditStreams.map((s: EventSource) => new Promise<void>((resolve, reject) => {
        s.onopen = () => resolve(); s.onerror = () => reject(new Error('SSE connection failed'));
      })));
    }, id);
    const posted = await call(page, '/api/conversations/' + id + '/messages', { body: 'Session audit live message' });
    expect(posted.status).toBe(200);
    await expect.poll(() => receiver.evaluate(() => JSON.stringify((window as any).auditEvents))).toContain('Session audit live message');
    const photo = await page.evaluate(async id => {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 4;
      canvas.getContext('2d')!.fillRect(0, 0, 4, 4);
      const blob = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!), 'image/png'));
      const form = new FormData(); form.append('image', blob, 'audit.png');
      const response = await fetch('/api/conversations/' + id + '/images', { method: 'POST', body: form });
      return { status: response.status, body: await response.json() };
    }, id);
    expect(photo.status).toBe(200);
    const imageUrl = '/api/conversations/' + id + '/messages/' + photo.body.id + '/image';
    const dimensions = await receiver.evaluate(async url => {
      const image = new Image(); image.src = url; await image.decode(); return [image.naturalWidth, image.naturalHeight];
    }, imageUrl);
    expect(dimensions).toEqual([4, 4]);
    expect(secretRequests).toEqual([]);
    const anonymous = await browser.newContext();
    try {
      const outsider = await anonymous.newPage(); await outsider.goto(ROOT + '/login', { waitUntil: 'domcontentloaded' });
      expect((await outsider.evaluate(async url => (await fetch(url)).status, imageUrl))).toBe(401);
    } finally { await anonymous.close(); }
    await receiver.evaluate(() => (window as any).auditStreams.forEach((s: EventSource) => s.close()));
    expect((await call(receiver, '/api/auth/logout', {})).status).toBe(200);
    await receiver.goto(ROOT + '/login', { waitUntil: 'domcontentloaded' });
    expect(await responseStatus(receiver, imageUrl)).toBe(401);
    await assertPrivate(page);
  } finally { await receiverContext.close(); }
});

test('foreign origin cannot mutate an authenticated session', async ({ page }) => {
  await login(page);
  // Explicit cookie request proves origin middleware, independent of browser SameSite protection.
  const cookies = await page.context().cookies(ROOT);
  const response = await fetch('http://127.0.0.1:3003/api/auth/logout', {
    method: 'POST', headers: { Origin: 'https://foreign.invalid', 'Content-Type': 'application/json',
      Cookie: cookies.map(c => c.name + '=' + c.value).join('; ') }, body: '{}',
  });
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ error: 'CSRF_ORIGIN' });
  expect((await call(page, '/api/auth/session')).status).toBe(200);
  // Real browser cross-site POST: Lax strips the session cookie, protected write returns 401.
  await page.goto('http://127.0.0.1:5580/', { waitUntil: 'domcontentloaded' });
  const blocked = page.waitForResponse(r => r.url() === ROOT + '/api/me/password');
  await page.evaluate(root => {
    const frame = document.createElement('iframe'); frame.name = 'audit-result'; document.body.append(frame);
    const form = document.createElement('form'); form.method = 'POST'; form.target = frame.name; form.action = root + '/api/me/password';
    document.body.append(form); form.submit();
  }, ROOT);
  expect((await blocked).status()).toBe(401);
  await page.goto(ROOT + '/me/profile', { waitUntil: 'domcontentloaded' });
  expect((await call(page, '/api/auth/session')).status).toBe(200);
});

test('development bridge exchanges an opaque code once for a host-only cookie', async ({ page, browser }) => {
  await login(page);
  const issued = await call(page, '/api/auth/bridge-code', {});
  expect(issued.status).toBe(200);
  const targetContext = await browser.newContext();
  try {
    const target = await targetContext.newPage();
    await target.goto('http://localhost:3002/login', { waitUntil: 'domcontentloaded' });
    const exchanged = await call(target, '/api/auth/bridge', { code: issued.body.code });
    expect(exchanged.status).toBe(200);
    expect((await call(target, '/api/auth/session')).body.userId).toBe(actors.player.id);
    expect((await targetContext.cookies('http://localhost:3002')).find(c => c.name === 'pv_session')?.domain).toBe('localhost');
    expect((await call(target, '/api/auth/bridge', { code: issued.body.code })).status).toBe(400);
    await assertPrivate(target);
  } finally { await targetContext.close(); }
});

// These fixtures create existing threads directly; registration/group creation is outside this audit.
async function chatFixture(kind: 'open-match' | 'tournament' | 'event') {
  let clubSport = await prisma.clubSport.findFirst({ where: { clubId: club.id } });
  if (!clubSport) {
    const sport = await prisma.sport.findUniqueOrThrow({ where: { key: 'padel' } });
    clubSport = await prisma.clubSport.create({ data: { clubId: club.id, sportId: sport.id, durationsMin: [90] } });
  }
  const startTime = new Date(Date.now() + 24 * 60 * 60 * 1000);
  if (kind === 'open-match') {
    const resource = await prisma.resource.create({ data: { clubId: club.id, clubSportId: clubSport.id, name: 'Audit court', price: 0 } });
    const reservation = await prisma.reservation.create({ data: {
      resourceId: resource.id, userId: actors.player.id, startTime, endTime: new Date(startTime.getTime() + 90 * 60 * 1000),
      status: 'CONFIRMED', visibility: 'PUBLIC', competitive: false, totalPrice: 0,
      participants: { create: [
        { userId: actors.player.id, share: 0, isOrganizer: true }, { userId: actors.other.id, share: 0 },
      ] },
    } });
    return '/api/clubs/' + slug + '/open-matches/' + reservation.id + '/chat';
  }
  const common = { clubId: club.id, name: 'Audit group', startTime, registrationDeadline: new Date(), clubSportId: clubSport.id };
  const object = kind === 'tournament'
    ? await prisma.tournament.create({ data: { ...common, category: 'P25', gender: 'MEN', pairsVisibility: 'OPEN' } })
    : await prisma.clubEvent.create({ data: { ...common, kind: 'SOIREE' } });
  await prisma.groupChat.create({ data: {
    ...(kind === 'tournament' ? { tournamentId: object.id } : { eventId: object.id }),
    members: { create: [{ userId: actors.player.id }, { userId: actors.other.id }] },
  } });
  return '/api/clubs/' + slug + '/' + (kind === 'tournament' ? 'tournaments' : 'events') + '/' + object.id + '/group-chat';
}

async function responseStatus(page: Page, url: string) {
  return page.evaluate(async url => {
    const controller = new AbortController();
    try { return (await fetch(url, { signal: controller.signal })).status; }
    finally { controller.abort(); }
  }, url);
}

for (const kind of ['open-match', 'tournament', 'event'] as const) {
  test(kind + ' chat: cookie SSE, private photo and blocked membership', async ({ page, browser }) => {
    const base = await chatFixture(kind);
    await login(page);
    const receiverContext = await browser.newContext();
    const anonymousContext = await browser.newContext();
    try {
      const receiver = await receiverContext.newPage();
      const secretRequests: string[] = [];
      receiver.on('request', request => {
        const url = new URL(request.url());
        if (url.pathname.startsWith(base) && (url.searchParams.has('token') || request.headers().authorization)) {
          secretRequests.push(url.pathname);
        }
      });
      await login(receiver, 'other');
      await receiver.evaluate(async url => {
        const w = window as any;
        w.auditEvents = [];
        await new Promise<void>((resolve, reject) => {
          const stream = new EventSource(url); w.auditChatStream = stream;
          stream.onmessage = event => w.auditEvents.push(JSON.parse(event.data));
          stream.onopen = () => resolve(); stream.onerror = () => reject(new Error('Chat SSE connection failed'));
        });
      }, base + '/stream');
      const text = 'Live audit ' + kind;
      expect((await call(page, base + '/messages', { body: text })).status).toBe(200);
      await expect.poll(() => receiver.evaluate(() => JSON.stringify((window as any).auditEvents))).toContain(text);
      const photo = await page.evaluate(async base => {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 4;
        canvas.getContext('2d')!.fillRect(0, 0, 4, 4);
        const blob = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!), 'image/png'));
        const form = new FormData(); form.append('image', blob, 'audit.png');
        const response = await fetch(base + '/images', { method: 'POST', body: form });
        return { status: response.status, body: await response.json() };
      }, base);
      expect(photo.status).toBe(200);
      const imageUrl = base + '/messages/' + photo.body.id + '/image';
      expect(await receiver.evaluate(async url => {
        const image = new Image(); image.src = url; await image.decode(); return [image.naturalWidth, image.naturalHeight];
      }, imageUrl)).toEqual([4, 4]);
      expect(secretRequests).toEqual([]);
      const anonymous = await anonymousContext.newPage();
      await anonymous.goto(ROOT + '/login', { waitUntil: 'domcontentloaded' });
      expect(await responseStatus(anonymous, base + '/stream')).toBe(401);
      expect(await responseStatus(anonymous, imageUrl)).toBe(401);
      await receiver.evaluate(() => (window as any).auditChatStream.close());
      // Existing identity stays valid, but a new request cannot read a blocked club thread.
      await prisma.clubMembership.update({ where: { userId_clubId: { userId: actors.other.id, clubId: club.id } }, data: { status: 'BLOCKED' } });
      expect(await responseStatus(receiver, base + '/stream')).toBe(403);
      expect(await responseStatus(receiver, imageUrl)).toBe(404);
      await assertPrivate(receiver);
    } finally {
      await prisma.clubMembership.update({ where: { userId_clubId: { userId: actors.other.id, clubId: club.id } }, data: { status: 'ACTIVE' } });
      await receiverContext.close(); await anonymousContext.close();
    }
  });
}


test('HTTPS sets Secure cookies shared with club but absent over HTTP', async ({ browser }) => {
  test.skip(process.env.SESSION_AUDIT_HTTPS !== '1', 'Optional local TLS certificate/proxy required');
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  try {
    const page = await context.newPage();
    const secureRoot = 'https://palova.test:8443';
    await page.goto(secureRoot + '/', { waitUntil: 'domcontentloaded' });
    expect((await call(page, '/api/auth/login', { email: actors.player.email, password })).status).toBe(200);
    const cookies = await context.cookies(secureRoot);
    for (const name of ['pv_session', 'pv_auth']) {
      const cookie = cookies.find(c => c.name === name);
      expect(cookie?.secure).toBe(true); expect(cookie?.sameSite).toBe('Lax'); expect(cookie?.domain).toBe('.palova.test');
    }
    await assertPrivate(page);
    await page.goto('https://' + slug + '.palova.test:8443/', { waitUntil: 'domcontentloaded' });
    expect((await call(page, '/api/auth/session')).body.userId).toBe(actors.player.id);
    await page.goto(ROOT + '/login', { waitUntil: 'domcontentloaded' });
    expect((await call(page, '/api/auth/session')).status).toBe(401);
    expect((await context.cookies(ROOT)).some(c => c.name === 'pv_session')).toBe(false);
  } finally { await context.close(); }
});
