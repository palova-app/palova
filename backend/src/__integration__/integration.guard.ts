import 'dotenv/config';

// ⚠️ Ces tests ÉCRIVENT en base. Sans cette garde, un `npm run test:integration` lancé avec le
// `.env` de dev remplirait la base de dev (ou pire, une base distante) de clubs de test.
const url = process.env.DATABASE_URL ?? '';
const dbName = url.split('?')[0].split('/').pop() ?? '';
if (!/_(ci|test|int)$/.test(dbName)) {
  throw new Error(
    `Tests sur vraie base refusés : la base « ${dbName || '(aucune)'} » ne finit pas par _ci, _test ou _int.`,
  );
}
