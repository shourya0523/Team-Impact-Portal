// Migration 0016 (open community) over live data: alumni roles, medical and private communities,
// pending community join requests and default lists, as the schema held them before. Runs on
// PGlite (or the test Postgres when TEST_DATABASE_URL is set): down to 0015, old-shape rows in,
// up again, then down once more.
import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, DB_TIMEOUT_MS, type TestDb } from '../test/db';

const read = (path: string) =>
  readFileSync(new URL(`../../drizzle/${path}`, import.meta.url), 'utf8');
const UP = read('0016_open_community.sql');
const DOWN = read('down/0016_open_community.sql');

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
}, DB_TIMEOUT_MS);
afterAll(() => t?.close());

const up = async () => {
  for (const statement of UP.split('--> statement-breakpoint')) {
    await t.db.execute(sql.raw(statement));
  }
};
// Down files are plain `;`-ended statements, run one at a time like `db:rollback` runs them.
const down = async () => {
  const statements = DOWN.split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')
    .split(/;\s*$/m)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const statement of statements) await t.db.execute(sql.raw(statement));
};
const exec = (text: string) => t.db.execute(sql.raw(text));

const U = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const C = (n: number) => `00000000-0000-4000-8000-0000000c00${String(n).padStart(2, '0')}`;
const ORG = '00000000-0000-4000-8000-00000000a001';
const LIST = '00000000-0000-4000-8000-00000000b001';
const at = (minute: number) => `'2026-10-01T12:${String(minute).padStart(2, '0')}:00Z'`;

const user = async (n: number, type: string, extra = '') =>
  exec(
    `insert into users (id, email, first_name, last_name, user_type, dob${extra ? `, ${extra.split('=')[0]}` : ''})
     values ('${U(n)}', 'u${n}@example.com', 'U', '${n}', '${type}', '1990-01-01'${extra ? `, ${extra.split('=')[1]}` : ''})`,
  );
const community = (
  n: number,
  kind: string,
  name: string,
  opts: { private?: boolean; status?: string; minute?: number } = {},
) =>
  exec(
    `insert into communities (id, kind, name, private, status, created_at)
     values ('${C(n)}', '${kind}', '${name}', ${opts.private ?? false}, '${opts.status ?? 'approved'}', ${at(opts.minute ?? n)})`,
  );

describe('migration 0016: open community', () => {
  it('moves alumni, medical and private communities, join requests and lists over', async () => {
    await down();
    await user(1, 'alumni_mentor', 'mentoring=true');
    await user(2, 'alumni_athlete', 'hiring=true');
    await user(3, 'athlete');
    await user(4, 'recruiter', 'two_factor_enabled=true');
    await exec(`insert into orgs (id, name) values ('${ORG}', 'Northbeam')`);
    await exec(
      `insert into shortlists (id, org_id, name, is_default) values ('${LIST}', '${ORG}', 'Spring', true)`,
    );
    // A medical community named like a live interest one; another named like a removed one.
    await community(1, 'interest', 'Cardiac families');
    await community(2, 'medical', 'cardiac FAMILIES');
    await community(3, 'interest', 'Cardiac families (2)');
    await community(4, 'interest', 'Hearing', { status: 'removed' });
    await community(5, 'medical', 'Hearing');
    await community(6, 'interest', 'Book club', { private: true });
    await exec(
      `insert into community_join_requests (user_id, community_id) values ('${U(3)}', '${C(6)}')`,
    );
    await exec(
      `insert into community_join_requests (user_id, community_id, status) values ('${U(1)}', '${C(6)}', 'declined')`,
    );

    await up();

    const users = await t.rows(
      sql.raw(
        `select id, user_type, team_impact_alum, open_to_mentoring, open_to_hiring from users order by id`,
      ),
    );
    expect(users).toEqual([
      {
        id: U(1),
        user_type: 'member',
        team_impact_alum: true,
        open_to_mentoring: true,
        open_to_hiring: false,
      },
      {
        id: U(2),
        user_type: 'athlete',
        team_impact_alum: false,
        open_to_mentoring: false,
        open_to_hiring: true,
      },
      {
        id: U(3),
        user_type: 'athlete',
        team_impact_alum: false,
        open_to_mentoring: false,
        open_to_hiring: false,
      },
      {
        id: U(4),
        user_type: 'recruiter',
        team_impact_alum: false,
        open_to_mentoring: false,
        open_to_hiring: false,
      },
    ]);

    const communities = await t.rows(
      sql.raw(`select id, kind, category, name from communities order by id`),
    );
    expect(communities).toEqual([
      { id: C(1), kind: 'interest', category: 'general', name: 'Cardiac families' },
      // "(2)" is taken, so the former medical one takes "(3)"; the live interest one keeps its name.
      { id: C(2), kind: 'interest', category: 'care_resources', name: 'cardiac FAMILIES (3)' },
      { id: C(3), kind: 'interest', category: 'general', name: 'Cardiac families (2)' },
      { id: C(4), kind: 'interest', category: 'general', name: 'Hearing' },
      // A removed community never blocks a name.
      { id: C(5), kind: 'interest', category: 'care_resources', name: 'Hearing' },
      { id: C(6), kind: 'interest', category: 'general', name: 'Book club' },
    ]);

    // The pending request is a membership now; the declined one isn't.
    const members = await t.rows(
      sql.raw(`select user_id, source from memberships where community_id = '${C(6)}'`),
    );
    expect(members).toEqual([{ user_id: U(3), source: 'join_request' }]);
    expect(await t.rows(sql.raw(`select to_regclass('community_join_requests') as t`))).toEqual([
      { t: null },
    ]);

    const [list] = await t.rows(sql.raw(`select filter_json from shortlists`));
    expect(list!.filter_json).toEqual({});

    // The new rules hold.
    await expect(
      exec(`update users set open_to_hiring = true where id = '${U(3)}'`),
    ).resolves.toBeDefined();
    await expect(
      exec(
        `insert into communities (kind, name, status) values ('interest', 'CARDIAC families', 'approved')`,
      ),
    ).rejects.toThrow();
    // Only interest communities take a category other than general.
    await expect(
      exec(
        `insert into communities (kind, category, name) values ('team_impact', 'care_resources', 'Team Impact')`,
      ),
    ).rejects.toThrow();
  });

  it('refuses mentoring and hiring for teens and staff, and the alum badge for staff', async () => {
    await user(5, 'teen');
    await exec(
      `insert into users (id, email, first_name, last_name, user_type) values ('${U(6)}', 'u6@example.com', 'S', 'T', 'staff')`,
    );
    await expect(
      exec(`update users set open_to_mentoring = true where id = '${U(5)}'`),
    ).rejects.toThrow();
    await expect(
      exec(`update users set open_to_hiring = true where id = '${U(6)}'`),
    ).rejects.toThrow();
    await expect(
      exec(`update users set team_impact_alum = true where id = '${U(6)}'`),
    ).rejects.toThrow();
    await exec(`update users set team_impact_alum = true where id = '${U(5)}'`);
  });

  it('keeps passes unique per list, and drops them with the list or the athlete', async () => {
    const pass = (athlete: number) =>
      exec(
        `insert into shortlist_passes (shortlist_id, athlete_id, recruiter_id) values ('${LIST}', '${U(athlete)}', '${U(4)}')`,
      );
    await pass(3);
    await expect(pass(3)).rejects.toThrow();
    await pass(2);
    await exec(`delete from users where id = '${U(2)}'`);
    expect(await t.rows(sql.raw(`select athlete_id from shortlist_passes`))).toEqual([
      { athlete_id: U(3) },
    ]);
    await exec(`delete from users where id = '${U(4)}'`);
    expect(await t.rows(sql.raw(`select recruiter_id from shortlist_passes`))).toEqual([
      { recruiter_id: null },
    ]);
    await exec(`delete from shortlists where id = '${LIST}'`);
    expect(await t.rows(sql.raw(`select 1 from shortlist_passes`))).toEqual([]);
  });

  it('goes down again: members are alumni mentors, care & resources communities medical', async () => {
    await exec(`update communities set official = true where id = '${C(5)}'`);
    await down();
    const users = await t.rows(
      sql.raw(`select id, user_type, mentoring, hiring from users order by id`),
    );
    expect(users).toEqual([
      { id: U(1), user_type: 'alumni_mentor', mentoring: true, hiring: null },
      { id: U(3), user_type: 'athlete', mentoring: null, hiring: true },
      { id: U(5), user_type: 'teen', mentoring: null, hiring: null },
      { id: U(6), user_type: 'staff', mentoring: null, hiring: null },
    ]);
    const kinds = await t.rows(sql.raw(`select id, kind, private from communities order by id`));
    expect(kinds.filter((c) => c.id === C(2) || c.id === C(5))).toEqual([
      { id: C(2), kind: 'medical', private: false },
      // An official one stays interest: medical communities were never official.
      { id: C(5), kind: 'interest', private: false },
    ]);
    await up();
  });
});
