// Interactive demo for this branch. Local test database only; no jobs or external deliveries.
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const dotenv = require('dotenv');
const config = process.env.OPERATIONS_ENV_FILE ? dotenv.parse(fs.readFileSync(process.env.OPERATIONS_ENV_FILE)) : {};
const source = new URL(process.env.DATABASE_URL || config.DATABASE_URL || 'http://invalid');
const database = process.env.OPERATIONS_TEST_DATABASE;
if (!['localhost', '127.0.0.1', '[::1]'].includes(source.hostname) || !/^palova_operations_\d+_int$/.test(database || '')) throw Error('Dedicated local operations database required');
source.pathname = '/' + database;
process.env.DATABASE_URL = source.href;
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.REDIS_URL = 'redis://127.0.0.1:6379/13';
process.env.FRONTEND_ROOT_DOMAINS = 'localhost';
process.env.FRONTEND_URL = 'http://comptoir.localhost:3003';
process.env.PALOVA_CASH_UI = 'common,sales,day';
// Prevent dotenv/config imports from loading another environment later in startup.
process.env.DOTENV_CONFIG_PATH = path.resolve(__dirname, '../.env.operations-demo-unused');
for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'GLITCHTIP_DSN', 'SENTRY_DSN', 'STRIPE_SECRET_KEY', 'STRIPE_PLATFORM_SECRET_KEY', 'VAPID_PRIVATE_KEY']) process.env[key] = '';
require('ts-node').register({ project: path.resolve(__dirname, '../tsconfig.json'), transpileOnly: true });
require('../src/email/mailer').sendMail = async () => {};
require('../src/services/notification/push').deliverPush = async () => {};
const stripePath = require.resolve('../src/db/stripe');
require.cache[stripePath] = { id: stripePath, filename: stripePath, loaded: true, exports: { stripe: new Proxy({}, { get: () => { throw Error('Paiements externes désactivés dans cette démo locale'); } }) } };
const { prisma } = require('../src/db/prisma');
const { redis } = require('../src/redis/client');
const { DateTime } = require('luxon');
const { TasksService } = require('../src/services/club/tasks.service');

async function start() {
  await prisma.$connect(); await redis.connect();
  const sport = await prisma.sport.upsert({ where: { key: 'padel' }, update: {}, create: { key: 'padel', name: 'Padel' } });
  const club = await prisma.club.upsert({
    where: { slug: 'comptoir' }, update: {},
    create: { slug: 'comptoir', name: 'Palova · Test comptoir', address: 'Club fictif de démonstration locale', timezone: 'Europe/Paris', sitePublished: true, levelSystemEnabled: false, accentColor: '#086c65', requireOnlinePayment: false, requireCardFingerprint: false, weeklyHours: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((day) => [day, { open: '08:00', close: '23:00' }])) },
  });
  const clubSport = await prisma.clubSport.upsert({ where: { clubId_sportId: { clubId: club.id, sportId: sport.id } }, update: {}, create: { clubId: club.id, sportId: sport.id, durationsMin: [60], slotStepMin: 30 } });
  const resource = await prisma.resource.upsert({ where: { id: 'operations-demo-court' }, update: {}, create: { id: 'operations-demo-court', clubId: club.id, clubSportId: clubSport.id, name: 'Terrain 1', price: 40, attributes: { format: 'double', coverage: 'indoor' } } });
  const users = [];
  for (const [email, firstName, lastName, phone] of [
    ['operations-emil@example.invalid', 'Émil', 'Test', null],
    ['operations-camille@example.invalid', 'Camille', 'Test', null],
    ['operations-eleonore@example.invalid', 'Éléonore', 'Durand', '+33 6 12 34 56 78'],
  ]) {
    const user = await prisma.user.upsert({ where: { email }, update: {}, create: { email, firstName, lastName, phone, password: await require('bcrypt').hash(randomBytes(24).toString('hex'), 10), emailVerified: true } });
    await prisma.clubMembership.upsert({ where: { userId_clubId: { userId: user.id, clubId: club.id } }, update: {}, create: { userId: user.id, clubId: club.id, membershipNo: users.length === 2 ? 'DEMO-123' : null } });
    users.push(user);
  }
  for (const user of users.slice(0, 2)) await prisma.clubMember.upsert({ where: { userId_clubId: { userId: user.id, clubId: club.id } }, update: {}, create: { userId: user.id, clubId: club.id, role: 'STAFF' } });
  const today = DateTime.now().setZone(club.timezone).startOf('day');
  for (const day of [today, today.plus({ days: 1 })]) {
    const id = `operations-demo-booking-${day.toISODate()}`;
    await prisma.reservation.upsert({ where: { id }, update: {}, create: { id, resourceId: resource.id, userId: users[2].id, title: 'Partie d’Éléonore', startTime: day.plus({ hours: 18 }).toJSDate(), endTime: day.plus({ hours: 19 }).toJSDate(), totalPrice: 40, priceSet: true, status: 'CONFIRMED' } });
  }
  if (await prisma.clubTask.count({ where: { clubId: club.id } }) === 0) {
    const tasks = new TasksService();
    await tasks.create(club.id, users[0].id, { title: 'Rappeler Éléonore pour son abonnement', note: 'Disponible après 18 h. Préparer la proposition avant de rappeler.', dueDate: today.toISODate(), assigneeId: users[0].id });
    await tasks.create(club.id, users[0].id, { title: 'Vérifier le matériel du terrain 1', note: 'Faire le point sur les balles et les raquettes de prêt.', dueDate: today.plus({ days: 1 }).toISODate(), assigneeId: users[1].id, status: 'DOING' });
  }
  const app = require('express')();
  app.get('/api/demo/session', (_req, res) => {
    const token = require('jsonwebtoken').sign({ id: users[0].id, email: users[0].email, tokenVersion: users[0].tokenVersion }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.cookie('pv_session', token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 7 * 86400 * 1000 });
    res.cookie('pv_auth', '1', { sameSite: 'lax', path: '/', maxAge: 7 * 86400 * 1000 });
    res.redirect(303, '/admin/actions');
  });
  app.get('/api/demo/status', (_req, res) => res.json({ ready: true, slug: club.slug, database, label: 'Démonstration locale — données fictives' }));
  app.use(require('../src/app').default);
  const server = app.listen(3013, '127.0.0.1', () => console.log('Démo prête : http://comptoir.localhost:3003/api/demo/session'));
  const stop = () => server.close(async () => { await prisma.$disconnect(); redis.disconnect(); process.exit(0); });
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
start().catch(async (error) => { console.error(error.message); await prisma.$disconnect(); redis.disconnect(); process.exitCode = 1; });
