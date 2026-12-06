// The migration chain as a whole: the journal, snapshots and down files agree, a fresh database
// takes every migration in order, and each migration from 0006 on rolls back with its
// drizzle/down file and applies again to the same schema. Runs on PGlite (or the test Postgres
// when TEST_DATABASE_URL is set).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, DB_TIMEOUT_MS, type TestDb } from '../test/db';

const dir = new URL('../../drizzle/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, dir), 'utf8');

const journal = JSON.parse(read('meta/_journal.json')) as {
  entries: { idx: number; tag: string; when: number }[];
};
const entries = journal.entries;

/** The migrations the integration branch added; each must roll back and apply again cleanly. */
const REVERSIBLE_FROM = 6;

/** Up files are split by drizzle-kit's breakpoints; down files are plain `;`-ended statements. */
const upStatements = (tag: string) =>
  read(`${tag}.sql`)
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter(Boolean);
const downStatements = (tag: string) =>
  read(`down/${tag}.sql`)
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')
    .split(/;\s*$/m)
    .map((s) => s.trim())
    .filter(Boolean);

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
}, DB_TIMEOUT_MS);
afterAll(() => t?.close());

const run = async (statements: string[]) => {
  for (const s of statements) await t.db.execute(sql.raw(s));
};

/** Everything a migration can change in `public`, as sorted lines, so two states compare. */
const schemaOf = async () => {
  const parts = await Promise.all([
    t.rows(sql`
      select table_name || '.' || column_name || ' ' || udt_name || ' ' || is_nullable || ' ' ||
        coalesce(column_default, '') as line
      from information_schema.columns where table_schema = 'public'`),
    t.rows(sql`select indexdef as line from pg_indexes where schemaname = 'public'`),
    t.rows(sql`
      select c.conrelid::regclass || ' ' || c.conname || ' ' || pg_get_constraintdef(c.oid) as line
      from pg_constraint c join pg_namespace n on n.oid = c.connamespace
      where n.nspname = 'public'`),
    t.rows(sql`
      select t.typname || ' ' || string_agg(e.enumlabel, ',' order by e.enumsortorder) as line
      from pg_type t join pg_enum e on e.enumtypid = t.oid
      join pg_namespace n on n.oid = t.typnamespace
      where n.nspname = 'public' group by t.typname`),
  ]);
  return parts
    .flat()
    .map((r) => String(r.line))
    .sort();
};

describe('the migration chain', () => {
  it('numbers the journal in order, with times that only go up', () => {
    entries.forEach((e, i) => {
      expect(e.idx).toBe(i);
      expect(e.tag.slice(0, 4)).toBe(String(i).padStart(4, '0'));
      if (i > 0) expect(e.when).toBeGreaterThan(entries[i - 1]!.when);
    });
  });

  it('has an up file, a down file and a snapshot for every entry, and nothing else', () => {
    const sqlFiles = readdirSync(dir).filter((f) => f.endsWith('.sql'));
    expect(sqlFiles.sort()).toEqual(entries.map((e) => `${e.tag}.sql`).sort());
    for (const e of entries) {
      expect(existsSync(new URL(`down/${e.tag}.sql`, dir)), e.tag).toBe(true);
      expect(existsSync(new URL(`meta/${e.tag.slice(0, 4)}_snapshot.json`, dir)), e.tag).toBe(true);
    }
  });

  it('chains each snapshot to the one before', () => {
    const ids = entries.map(
      (e) =>
        JSON.parse(read(`meta/${e.tag.slice(0, 4)}_snapshot.json`)) as {
          id: string;
          prevId: string;
        },
    );
    ids.forEach((s, i) => {
      if (i > 0) expect(s.prevId, entries[i]!.tag).toBe(ids[i - 1]!.id);
    });
    expect(new Set(ids.map((s) => s.id)).size).toBe(ids.length);
  });

  it(
    'applies every migration to a fresh database, in journal order',
    async () => {
      const applied = await t.rows(
        sql`select created_at from drizzle.__drizzle_migrations order by id`,
      );
      expect(applied.map((r) => Number(r.created_at))).toEqual(entries.map((e) => e.when));
    },
    DB_TIMEOUT_MS,
  );

  it(
    'rolls each migration from 0006 back and applies it again to the same schema',
    async () => {
      const full = await schemaOf();
      const reversible = entries.filter((e) => e.idx >= REVERSIBLE_FROM).reverse();
      // Newest first: at each step the database is at that migration, as `db:rollback` finds it.
      for (const e of reversible) {
        const before = await schemaOf();
        await run(downStatements(e.tag));
        const rolledBack = await schemaOf();
        expect(rolledBack, `${e.tag} down changed nothing`).not.toEqual(before);
        await run(upStatements(e.tag));
        expect(await schemaOf(), `${e.tag} up after down`).toEqual(before);
        await run(downStatements(e.tag));
        expect(await schemaOf(), `${e.tag} down twice`).toEqual(rolledBack);
      }
      // And forward again from 0005 to the head.
      for (const e of reversible.reverse()) await run(upStatements(e.tag));
      expect(await schemaOf()).toEqual(full);
    },
    DB_TIMEOUT_MS * 2,
  );

  it(
    'rolls back the recruiter birth-date change over live recruiters without a birth date',
    async () => {
      const tag = entries.find((e) => e.tag.endsWith('_recruiter_no_dob'))!.tag;
      const insert = (email: string, userType: string) =>
        t.db.execute(
          sql.raw(
            // Recruiters always have two-factor on (0015's users_recruiter_two_factor_check).
            `insert into users (email, first_name, last_name, user_type, two_factor_enabled) values ('${email}', 'Sam', 'Lee', '${userType}', ${userType === 'recruiter'})`,
          ),
        );
      await insert('sam@northbeam.com', 'recruiter');

      // Nothing is made up for the recruiter already there: the old rule comes back NOT VALID.
      await run(downStatements(tag));
      const [check] = await t.rows(
        sql`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'users_dob_check'`,
      );
      expect(String(check!.def)).toMatch(/NOT VALID$/);
      const [kept] = await t.rows(sql`select dob from users where email = 'sam@northbeam.com'`);
      expect(kept!.dob).toBeNull();
      // New rows still answer to it.
      await expect(insert('jo@northbeam.com', 'recruiter')).rejects.toThrow();

      await run(upStatements(tag));
      await t.db.execute(sql`delete from users where email = 'sam@northbeam.com'`);
    },
    DB_TIMEOUT_MS,
  );

  it(
    'turns two-factor sign-in on for recruiters already there, and for no one else',
    async () => {
      const tag = entries.find((e) => e.tag.endsWith('_recruiter_two_factor_on'))!.tag;
      // Before 0015: a recruiter could be without it.
      await run(downStatements(tag));
      await t.db.execute(sql`
        insert into users (email, first_name, last_name, user_type, dob, two_factor_enabled) values
          ('old@northbeam.com', 'Old', 'Hand', 'recruiter', null, false),
          ('maya@tufts.edu', 'Maya', 'Lee', 'athlete', '2004-05-06', false)`);

      await run(upStatements(tag));
      const rows = await t.rows(sql`
        select email, two_factor_enabled as on from users
        where email in ('old@northbeam.com', 'maya@tufts.edu') order by email`);
      expect(rows.map((r) => [r.email, r.on])).toEqual([
        ['maya@tufts.edu', false],
        ['old@northbeam.com', true],
      ]);
      // And from now on the database refuses a recruiter without it.
      await expect(
        t.db.execute(
          sql`update users set two_factor_enabled = false where email = 'old@northbeam.com'`,
        ),
      ).rejects.toThrow();
      await t.db.execute(
        sql`delete from users where email in ('old@northbeam.com', 'maya@tufts.edu')`,
      );
    },
    DB_TIMEOUT_MS,
  );
});
