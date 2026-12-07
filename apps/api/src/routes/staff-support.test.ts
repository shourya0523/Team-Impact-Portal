// readableItems applies the teen rule (a teen's content shows only in their own team) with one
// team lookup for all the teen authors, not one per author.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Db } from '../db/client';
import { teamIdsFor } from '../community/rows';
import { memberships } from '../db/schema';
import { fixtureRows } from '../db/seed/fixtures';
import { id, USERS } from '../mock/fixtures';
import { createTestDb, DB_TIMEOUT_MS, type TestDb } from '../test/db';
import { actorOf, type Viewer } from './context';
import { readableItems } from './staff-support';

const FINANCE = id(305); // an open interest community: outside every team
const SOCCER_COMMUNITY = id(301);

let testDb: TestDb;
beforeAll(async () => {
  testDb = await createTestDb();
  await testDb.seed(fixtureRows());
  // Eli joins no team in the fixtures: put him on soccer, so both teens have a team.
  await testDb.db.insert(memberships).values({
    userId: USERS.eli.id,
    communityId: SOCCER_COMMUNITY,
    role: 'member',
    source: 'join_request',
  });
}, DB_TIMEOUT_MS);
afterAll(async () => testDb?.close());

/** `db`, counting its `selectDistinct` calls (how the team lookups start). */
const counting = (db: Db) => {
  const counter = { distinct: 0 };
  const wrapped = new Proxy(db, {
    get(target, key, receiver) {
      if (key === 'selectDistinct') counter.distinct += 1;
      const value: unknown = Reflect.get(target, key, receiver);
      return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
    },
  });
  return { db: wrapped, counter };
};

it('shows teens’ items only in their own team, looking their teams up once', async () => {
  const { db } = testDb;
  const viewer = {
    id: USERS.staff.id,
    role: 'staff',
    firstName: USERS.staff.firstName,
    lastName: USERS.staff.lastName,
    email: 'staff@example.test',
    createdAt: new Date().toISOString(),
    companyId: null,
    title: null,
    collegeId: null,
  } as Viewer;
  const actor = await actorOf(db, viewer);
  const teams = await teamIdsFor(db, [USERS.noah.id, USERS.eli.id]);
  const teamOf = (userId: string) => {
    const teamId = teams.get(userId)?.[0];
    if (!teamId) throw new Error(`fixture teen ${userId} has no team`);
    return teamId;
  };

  const place = new Map<string, { kind: 'team' | 'interest'; teamId: string | null }>([
    [`team-${USERS.noah.id}`, { kind: 'team', teamId: teamOf(USERS.noah.id) }],
    [`team-${USERS.eli.id}`, { kind: 'team', teamId: teamOf(USERS.eli.id) }],
    [FINANCE, { kind: 'interest', teamId: null }],
  ]);
  const item = (authorId: string, communityId: string) => ({
    id: randomUUID(),
    authorId,
    communityId,
  });
  const noahInTeam = item(USERS.noah.id, `team-${USERS.noah.id}`);
  const eliInTeam = item(USERS.eli.id, `team-${USERS.eli.id}`);
  const noahOutside = item(USERS.noah.id, FINANCE);
  const eliOutside = item(USERS.eli.id, FINANCE);

  const { db: watched, counter } = counting(db);
  const readable = await readableItems(
    watched,
    viewer,
    actor,
    [noahInTeam, eliInTeam, noahOutside, eliOutside],
    place,
  );
  expect([...readable].sort()).toEqual([noahInTeam.id, eliInTeam.id].sort());
  expect(counter.distinct).toBe(1);
});
