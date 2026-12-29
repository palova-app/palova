// Local PostgreSQL integration; creates an isolated disposable database, never uses club data.
require('dotenv/config');
const { Client } = require('pg');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const source = new URL(process.env.DATABASE_URL || 'http://invalid');
if (!['localhost', '127.0.0.1', '[::1]'].includes(source.hostname)) throw Error('Local PostgreSQL required');
const database = 'palova_cash_verify_' + Date.now();
if (!/^palova_cash_verify_\d+$/.test(database)) throw Error('Invalid test database');
const admin = new Client({ connectionString: source.href });
let db, prisma;
(async () => {
  await admin.connect();
  await admin.query('CREATE DATABASE "' + database + '"');
  const testUrl = new URL(source.href); testUrl.pathname = '/' + database;
  process.env.DATABASE_URL = testUrl.href;
  db = new Client({ connectionString: testUrl.href }); await db.connect();
  await db.query(`
    CREATE TYPE "PaymentMethod" AS ENUM ('CASH','CARD','TRANSFER','ONLINE','OTHER','VOUCHER','CHEQUE','CLUB','PACK_CREDIT','WALLET','MEMBER','SUBSCRIPTION');
    CREATE TYPE "PaymentStatus" AS ENUM ('CAPTURED','PARTIALLY_REFUNDED','REFUNDED','PENDING','AUTHORIZED','FAILED');
    CREATE TABLE clubs (id TEXT PRIMARY KEY, timezone TEXT NOT NULL);
    CREATE TABLE users (id TEXT PRIMARY KEY, first_name TEXT, last_name TEXT);
    CREATE TABLE payments (id TEXT PRIMARY KEY, club_id TEXT, amount DECIMAL(10,2), method "PaymentMethod", status "PaymentStatus", created_at TIMESTAMP(3));
    CREATE TABLE refunds (id TEXT PRIMARY KEY, club_id TEXT, amount DECIMAL(10,2), method "PaymentMethod", created_at TIMESTAMP(3));
    CREATE TABLE cash_sessions (
      id TEXT PRIMARY KEY, club_id TEXT NOT NULL, business_date TEXT NOT NULL,
      opening_float DECIMAL(10,2) NOT NULL DEFAULT 0, counted_cash DECIMAL(10,2), expected_cash DECIMAL(10,2),
      note TEXT, opened_by_user_id TEXT, closed_by_user_id TEXT, closed_at TIMESTAMP(3),
      created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(club_id, business_date)
    );
    INSERT INTO clubs VALUES ('test-a','Europe/Paris'), ('test-b','Pacific/Auckland');
    INSERT INTO users VALUES ('operator','Camille','Test'), ('admin','Alex','Test');
    INSERT INTO cash_sessions (id,club_id,business_date,opening_float,expected_cash,counted_cash,closed_at,closed_by_user_id,note)
      VALUES ('legacy','test-a','2026-09-01',50,80,78,'2026-09-01 20:00:00','operator','Signature ancienne'),
        ('legacy-incomplete','test-a','2026-08-01',0,NULL,NULL,'2026-08-01 20:00:00',NULL,NULL);
  `);
  await db.query(fs.readFileSync(path.join(__dirname, '../prisma/migrations/20261018160000_cash_session_history/migration.sql'), 'utf8'));
  ({ prisma } = require('../src/db/prisma'));
  const { CashSessionService } = require('../src/services/caisse/cashSession.service');
  const service = new CashSessionService();
  const legacy = await service.getDay('test-a','2026-09-01');
  assert.equal(legacy.snapshotComplete,false); assert.equal(legacy.cashInCents,null); assert.equal(legacy.expectedCents,8000);
  assert.equal((await service.history('test-a','2026-09-01')).items[0].snapshotComplete,false);
  const incomplete = await service.getDay('test-a','2026-08-01');
  assert.equal(incomplete.expectedCents,null); assert.equal(incomplete.varianceCents,null);
  assert.equal((await service.listClosed('test-a','2026-08-01','2026-08-01'))[0].varianceCents,null);
  await assert.rejects(service.history('test-a','2026-09-01','9999999999999999999'),/VALIDATION_ERROR/);
  const opens = await Promise.allSettled([service.open('test-a','2026-10-18',5000,'operator',0),service.open('test-a','2026-10-18',6000,'operator',0)]);
  assert.equal(opens.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(opens.filter(r=>r.status==='rejected')[0].reason.message,'CASH_SESSION_CHANGED');
  let day = await service.getDay('test-a','2026-10-18');
  await db.query("INSERT INTO payments VALUES ('p1','test-a',30,'CASH','CAPTURED','2026-10-18 10:00'),('p2','test-a',100,'CARD','CAPTURED','2026-10-18 10:00')");
  const closes = await Promise.allSettled([service.close('test-a','2026-10-18',7800,'écart accepté','operator',day.version),service.close('test-a','2026-10-18',9000,null,'admin',day.version)]);
  assert.equal(closes.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await service.history('test-a','2026-10-18')).items.length,1);
  day = await service.getDay('test-a','2026-10-18');
  const snapshot = { opening: day.openingFloatCents, received: day.cashInCents, refunded: day.cashOutCents, expected: day.expectedCents, counted: day.countedCents, variance: day.varianceCents };
  await db.query("INSERT INTO payments VALUES ('later','test-a',20,'CASH','CAPTURED','2026-10-18 21:00'); INSERT INTO refunds VALUES ('refund','test-a',10,'CASH','2026-10-18 21:15')");
  const later = await service.getDay('test-a','2026-10-18');
  assert.deepEqual({ opening: later.openingFloatCents, received: later.cashInCents, refunded: later.cashOutCents, expected: later.expectedCents, counted: later.countedCents, variance: later.varianceCents },snapshot);
  assert.equal(later.liveCashInCents,5000); assert.equal(later.liveCashOutCents,1000);
  const reopens = await Promise.allSettled([service.reopen('test-a','2026-10-18','admin','Correction',day.version),service.reopen('test-a','2026-10-18','operator',null,day.version)]);
  assert.equal(reopens.filter(r=>r.status==='fulfilled').length,1);
  const history = await service.history('test-a','2026-10-18',undefined,1);
  assert.equal(history.items[0].kind,'REOPEN'); assert.ok(history.items[0].operatorId); assert.ok(history.nextCursor);
  assert.equal((await service.history('test-a','2026-10-18',history.nextCursor,1)).items[0].kind,'CLOSE');
  await assert.rejects(service.history('test-b','2026-10-18',history.nextCursor),/VALIDATION_ERROR/);
  await assert.rejects(db.query('UPDATE cash_session_events SET note=$1 WHERE id=$2',['changed',history.items[0].id]),/append-only/);
  await assert.rejects(db.query('DELETE FROM cash_session_events WHERE id=$1',[history.items[0].id]),/append-only/);
  day = await service.getDay('test-a','2026-10-18');
  await assert.rejects(service.close('test-a','2026-10-18',8000,null,'operator',day.version-1),/CASH_SESSION_CHANGED/);
  await service.close('test-a','2026-10-18',50,null,'operator',day.version);
  assert.equal((await service.history('test-a','2026-10-18')).items.length,3);
  // DST: the Paris day is 25 hours on 25 October; both repeated hours belong to it.
  await db.query("INSERT INTO payments VALUES ('dst1','test-a',1,'CASH','CAPTURED','2026-10-24 22:00'),('dst2','test-a',2,'CASH','CAPTURED','2026-10-25 22:59'),('outside','test-a',50,'CASH','CAPTURED','2026-10-25 23:00')");
  assert.equal((await service.getDay('test-a','2026-10-25')).cashInCents,300);
  await assert.rejects(service.getDay('test-a','2026-02-30'),/VALIDATION_ERROR/);
  console.log(JSON.stringify({database, result:'passed', scenarios:['additive migration and legacy','concurrent open','concurrent close','frozen snapshot after operations','concurrent reopen','actor and history pagination','club isolation','database immutability','stale version','second signature','DST 25h','invalid date']}));
})().catch(e=>{ console.error(e.message); process.exitCode=1; })
.finally(async()=>{ if(prisma)await prisma.$disconnect(); if(db)await db.end(); await admin.end(); });
