// Wipes every table and loads rows into it, in one transaction. `pnpm db:seed` (./index.ts) and the
// demo's reset (src/demo) both use it, so the demo world is exactly what the seed script makes.
import { getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import type { Db } from '../client';
import * as schema from '../schema';

export type SeedRows = readonly (readonly [PgTable, readonly object[]])[];

const ALL_TABLES = (Object.values(schema) as unknown[]).filter((value): value is PgTable =>
  is(value, PgTable),
);

/** Empties every table (sessions included, so everyone is signed out) and inserts `rows`. */
export const loadRows = async (db: Db, rows: SeedRows) => {
  await db.transaction(async (tx) => {
    const names = ALL_TABLES.map((table) => `"${getTableName(table)}"`).join(', ');
    await tx.execute(sql.raw(`truncate table ${names} restart identity cascade`));
    for (const [table, tableRows] of rows) {
      // Stay well under Postgres's 65,535 bind-parameter limit.
      for (let i = 0; i < tableRows.length; i += 1000) {
        await tx.insert(table).values(tableRows.slice(i, i + 1000) as never);
      }
    }
    // children and media point at each other, so a child's photo is linked once both exist.
    await tx.execute(sql`
      update children c set photo_media_id = m.id
      from media m where m.child_id = c.id and m.purpose = 'child_photo'`);
  });
};
