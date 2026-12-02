// Applies pending migrations, then exits. Deployed, it runs before the server starts
// (`node dist/migrate.js`), using only runtime dependencies: drizzle-kit is a dev tool and isn't
// installed there. Locally `pnpm --filter @team-impact/api db:migrate` (drizzle-kit) does the same.
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is not set');

// One level up from both src/migrate.ts and the bundled dist/migrate.js.
const migrationsFolder = new URL('../drizzle', import.meta.url).pathname;

const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
try {
  await migrate(drizzle(sql), { migrationsFolder });
  console.log('Migrations are up to date.');
} finally {
  await sql.end();
}
