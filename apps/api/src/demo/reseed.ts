// Loads the demo's sample data into staging (docs/deploy-demo.md): `node dist/reseed.js` from the
// api component's console on App Platform, or `pnpm demo:seed` from a trusted machine.
//
// It EMPTIES EVERY TABLE first, so it asks for the database's name back: RESEED_CONFIRM must equal
// the name in DATABASE_URL (staging's is `defaultdb`). The data is the fixture world with every
// address made undeliverable and no passwords (./staging-rows.ts). Staff accounts made with
// `staff:create` are gone afterwards; make them again.
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../db/schema';
import { loadRows } from '../db/seed/load';
import { stagingDemoRows } from './staging-rows';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is not set');
const dbName = new URL(databaseUrl).pathname.slice(1);
if (process.env.RESEED_CONFIRM !== dbName) {
  throw new Error(
    `This empties every table in "${dbName}". Run it again with RESEED_CONFIRM=${dbName} to go ahead.`,
  );
}

const client = postgres(databaseUrl, { max: 1, onnotice: () => {} });
try {
  const started = Date.now();
  // Photos are served by the portal (apps/portal/public/demo-media).
  const mediaBase = process.env.PORTAL_URL?.replace(/\/$/, '');
  await loadRows(drizzle(client, { schema }), stagingDemoRows({ mediaBase }));
  console.log(`Loaded the demo data into ${dbName} in ${Date.now() - started} ms`);
} finally {
  await client.end();
}
