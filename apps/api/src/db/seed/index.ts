// `pnpm db:seed`: wipes every table and fills it with the mock API's fixtures (`./fixtures.ts`),
// so the database and `MOCK_API=1` serve the same world. `pnpm db:seed:bulk` loads the large
// Faker dataset (`./bulk.ts`) instead. Both are safe to re-run. Every seeded password is
// team-impact-dev.
import { getTableName } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../schema';
import { fixtureRows } from './fixtures';
import { loadRows } from './load';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is not set');
const target = new URL(databaseUrl);
const dbName = target.pathname.slice(1);

const ORDER = process.argv.includes('--bulk') ? (await import('./bulk')).BULK_ROWS : fixtureRows();

const client = postgres(databaseUrl, { max: 1, onnotice: () => {} });
const db = drizzle(client, { schema });
const started = Date.now();
try {
  await loadRows(db, ORDER);
  const counts = ORDER.map(([table, tableRows]) => `${getTableName(table)} ${tableRows.length}`);
  console.log(
    `Seeded ${target.hostname}/${dbName} in ${Date.now() - started} ms\n  ${counts.join('\n  ')}`,
  );
} finally {
  await client.end();
}
