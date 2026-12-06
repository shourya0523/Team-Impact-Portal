// Migration 0010: one list name per company, ignoring case and outer spaces. Runs on PGlite (or
// the test Postgres when TEST_DATABASE_URL is set): up, down and up again, and the renaming of
// duplicates the API may have let through before the index existed.
import { readFileSync } from 'node:fs';
import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isUniqueViolation } from '../routes/lists';
import { createTestDb, DB_TIMEOUT_MS, type TestDb } from '../test/db';
import { orgs, shortlists } from './schema';

const read = (path: string) =>
  readFileSync(new URL(`../../drizzle/${path}`, import.meta.url), 'utf8');
const UP = read('0010_list_name_unique.sql');
const DOWN = read('down/0010_list_name_unique.sql');

const ORG = '00000000-0000-4000-8000-00000000a001';
const OTHER_ORG = '00000000-0000-4000-8000-00000000a002';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(orgs).values([
    { id: ORG, name: 'Northbeam' },
    { id: OTHER_ORG, name: 'Harbor' },
  ]);
}, DB_TIMEOUT_MS);
afterAll(() => t?.close());

const up = async () => {
  for (const statement of UP.split('--> statement-breakpoint')) {
    await t.db.execute(sql.raw(statement));
  }
};
const down = () => t.db.execute(sql.raw(DOWN));
const indexExists = async () =>
  (await t.rows(sql`select 1 from pg_indexes where indexname = 'shortlists_org_name_key'`))
    .length === 1;
const names = async (orgId: string) =>
  (
    await t.db
      .select({ name: shortlists.name })
      .from(shortlists)
      .where(eq(shortlists.orgId, orgId))
      .orderBy(asc(shortlists.createdAt), asc(shortlists.id))
  ).map((r) => r.name);
const at = (minute: number) => new Date(Date.UTC(2026, 9, 1, 12, minute));

describe('migration 0010: unique list names per company', () => {
  it('is applied by the migrations, and refuses a duplicate in any case or spacing', async () => {
    expect(await indexExists()).toBe(true);
    await t.db.insert(shortlists).values({ orgId: ORG, name: 'Spring' });
    const clash = await t.db
      .insert(shortlists)
      .values({ orgId: ORG, name: '  SPRING ' })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(isUniqueViolation(clash, 'shortlists_org_name_key')).toBe(true);
    expect(isUniqueViolation(clash, 'some_other_key')).toBe(false);
    // Another company may use the name.
    await t.db.insert(shortlists).values({ orgId: OTHER_ORG, name: 'spring' });
    await t.db.delete(shortlists);
  });

  it('goes down and up again, renaming later duplicates deterministically', async () => {
    await down();
    expect(await indexExists()).toBe(false);
    // What a race could have left: four "Spring"s and one list already called "Spring (2)".
    await t.db.insert(shortlists).values([
      { orgId: ORG, name: 'Spring', createdAt: at(1) },
      { orgId: ORG, name: ' spring ', createdAt: at(2) },
      { orgId: ORG, name: 'Spring (2)', createdAt: at(3) },
      { orgId: ORG, name: 'SPRING', createdAt: at(4) },
      { orgId: ORG, name: 'Fall', createdAt: at(5) },
      { orgId: OTHER_ORG, name: 'Spring', createdAt: at(6) },
    ]);

    await up();
    expect(await indexExists()).toBe(true);
    // The oldest keeps its name; the others take the lowest free number, oldest first.
    expect(await names(ORG)).toEqual(['Spring', 'spring (3)', 'Spring (2)', 'SPRING (4)', 'Fall']);
    expect(await names(OTHER_ORG)).toEqual(['Spring']);

    // Down keeps the names; up again has nothing to rename.
    await down();
    expect(await indexExists()).toBe(false);
    await up();
    expect(await indexExists()).toBe(true);
    expect(await names(ORG)).toEqual(['Spring', 'spring (3)', 'Spring (2)', 'SPRING (4)', 'Fall']);
  });
});
