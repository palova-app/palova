// Creates a fresh local database and runs the actual migrations + PostgreSQL tests.
require('dotenv/config');
const { Client } = require('pg');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const source = new URL(process.env.DATABASE_URL || 'http://invalid');
if (!['localhost', '127.0.0.1', '[::1]'].includes(source.hostname)) throw Error('Local PostgreSQL required');
const reuse = process.argv[2];
const database = reuse || `palova_operations_${Date.now()}_int`;
if (!/^palova_operations_\d+_int$/.test(database)) throw Error('Invalid isolated test database');
const admin = new Client({ connectionString: source.href });
(async () => {
  await admin.connect();
  if (!reuse) await admin.query(`CREATE DATABASE "${database}"`);
  const target = new URL(source.href); target.pathname = '/' + database;
  const cwd = path.resolve(__dirname, '..');
  const env = { ...process.env, DATABASE_URL: target.href, JWT_SECRET: 'operations-local-test-only', NODE_ENV: 'test' };
  const migrationLog = execFileSync(process.execPath, [path.join(cwd, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'], { cwd, env, encoding: 'utf8' });
  console.log(migrationLog.trim().split('\n').slice(-2).join('\n'));
  execFileSync(process.execPath, [path.join(cwd, 'node_modules/jest/bin/jest.js'), '--config', 'jest.integration.config.ts', '--runInBand', '--runTestsByPath', 'src/__integration__/operations.int.test.ts'], { cwd, env, stdio: 'inherit' });
  console.log(JSON.stringify({ database, result: 'passed' }));
})().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => admin.end());
