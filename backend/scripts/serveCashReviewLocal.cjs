// Local UI review on the existing fictional clubs. Never runs against a remote database.
require('dotenv/config');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const dbUrl = new URL(process.env.DATABASE_URL || 'http://invalid');
if (!['localhost', '127.0.0.1'].includes(dbUrl.hostname) || dbUrl.pathname !== '/palova') {
  throw Error('Local palova test database required');
}
const migration = '20261018160000_cash_session_history';

(async () => {
  const db = new Client({ connectionString: dbUrl.href });
  await db.connect();
  let clubs;
  try {
    clubs = (await db.query("SELECT id, slug FROM clubs WHERE slug IN ('demo', 'padel-arena-paris')")).rows;
    if (!clubs.length) throw Error('No local fictional club found');
    if (process.argv.includes('--prepare')) {
      await db.query('BEGIN');
      try {
        await db.query("SELECT pg_advisory_xact_lock(hashtext('palova-local-cash-review'))");
        const columns = await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='cash_sessions' AND column_name IN ('closed_cash_in','closed_cash_out','version','reopened_by_user_id')");
        const events = (await db.query("SELECT to_regclass('public.cash_session_events') IS NOT NULL AS present")).rows[0].present;
        if (columns.rows.length === 0 && !events) {
          await db.query(fs.readFileSync(path.join(__dirname, '../prisma/migrations', migration, 'migration.sql'), 'utf8'));
          console.log('Additive cash migration applied to local palova.');
        } else if (columns.rows.length !== 4 || !events) {
          throw Error('Partial cash schema found; no automatic repair performed');
        } else console.log('Local cash schema is already ready.');
        await db.query('COMMIT');
      } catch (e) { await db.query('ROLLBACK'); throw e; }
      console.log('Record this migration with: npx prisma migrate resolve --applied ' + migration);
      return;
    }
    const exists = (await db.query("SELECT to_regclass('public.cash_session_events') IS NOT NULL AS present")).rows[0].present;
    if (!exists) throw Error('Run this script once with --prepare before starting the review');
  } finally { await db.end(); }

  const enabled = !process.argv.includes('--legacy');
  process.env.PALOVA_CASH_UI = JSON.stringify(Object.fromEntries(clubs.map(c => [c.id, { common: enabled, sales: enabled, day: enabled }])));
  process.env.FRONTEND_ROOT_DOMAINS = 'localhost';
  for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'GLITCHTIP_DSN', 'SENTRY_DSN', 'STRIPE_SECRET_KEY', 'VAPID_PRIVATE_KEY']) process.env[key] = '';
  require('../src/email/mailer').sendMail = async () => {};
  require('../src/services/notification/push').deliverPush = async () => {};
  const stripePath = require.resolve('../src/db/stripe');
  require.cache[stripePath] = { id: stripePath, filename: stripePath, loaded: true,
    exports: { stripe: new Proxy({}, { get: () => { throw Error('External payments disabled in local review'); } }) } };
  const { prisma } = require('../src/db/prisma');
  const { redis } = require('../src/redis/client');
  await prisma.$connect();
  await redis.connect();
  require('../src/app').default.listen(3001, '127.0.0.1', () => {
    console.log('Local cash review ready on port 3001 (' + (enabled ? 'new screens' : 'legacy screens') + '): ' + clubs.map(c => c.slug).join(', '));
  });
})().catch(e => { console.error(e.message); process.exit(1); });
