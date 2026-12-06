// The real guards and keyset paging, on a seeded database (PGlite) with real Better Auth sessions.
import { desc, eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { colleges, orgs, users } from '../db/schema';
import { id, SIGN_IN_AS, USERS } from '../mock/fixtures';
import { backendHarness, type BackendApp } from '../test/backends';
import { DB_TIMEOUT_MS } from '../test/db';
import { actorOf, GUARD_MESSAGES, realGuards } from './context';
import { decodeCursor, paginate } from './paginate';

const h = backendHarness('real');
afterEach(h.closeAll);
afterAll(h.dispose, DB_TIMEOUT_MS);

/** A real app with two probe routes on the real guards: anyone signed in, and staff only. */
const start = async (): Promise<BackendApp> => {
  const b = await h.start();
  const guards = realGuards({ db: b.db!.db, authenticate: b.app.authenticate });
  b.app.get('/test/viewer', async (request) => {
    const v = await guards.viewer(request);
    return { ...v, actor: await actorOf(b.db!.db, v) };
  });
  b.app.get('/test/staff', async (request) => guards.requireRole(request, 'staff'));
  return b;
};

describe('real guards', { timeout: DB_TIMEOUT_MS }, () => {
  it('answers 401 with the mock’s message without a session', async () => {
    const res = await (await start()).anonymous().get('/test/viewer');
    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({ code: 'unauthenticated', message: 'Sign in first' });
  });

  it('returns the signed-in user row, with their teams for `can()`', async () => {
    const b = await start();
    const coach = await b.signInAs('coach');
    const res = await coach.get('/test/viewer');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: USERS.coach.id,
      role: 'coach',
      firstName: USERS.coach.firstName,
      email: USERS.coach.email,
      companyId: null,
      actor: { id: USERS.coach.id, role: 'coach', teamIds: [id(201)], companyId: null },
    });
    const recruiter = await b.signInAs('recruiter');
    expect((await recruiter.get('/test/viewer')).body.companyId).toBe(id(801));
  });

  it('refuses a role that isn’t allowed, with the mock’s message', async () => {
    const b = await start();
    const res = await (await b.signInAs('coach')).get('/test/staff');
    expect(res.status).toBe(403);
    expect(res.body.error.message).toBe(GUARD_MESSAGES.role);
    expect((await (await b.signInAs('staff')).get('/test/staff')).status).toBe(200);
  });

  it('refuses a suspended account with 403, then the session is gone', async () => {
    const b = await start();
    const athlete = await b.signInAs('athlete');
    await b.db!.db.update(users).set({ status: 'suspended' }).where(eq(users.id, USERS.jordan.id));
    const res = await athlete.get('/test/viewer');
    expect(res.status).toBe(403);
    expect(res.body.error.message).toBe(GUARD_MESSAGES.accountSuspended);
    // Better Auth deleted the account's sessions on that request (identity/session.ts).
    expect((await athlete.get('/test/viewer')).status).toBe(401);
  });

  it('refuses a recruiter whose company is suspended with 403', async () => {
    const b = await start();
    const recruiter = await b.signInAs('recruiter');
    const company = SIGN_IN_AS.recruiter.companyId!;
    await b.db!.db.update(orgs).set({ status: 'suspended' }).where(eq(orgs.id, company));
    const res = await recruiter.get('/test/viewer');
    expect(res.status).toBe(403);
    expect(res.body.error.message).toBe(GUARD_MESSAGES.companySuspended);
  });

  it('treats a deleted account as signed out', async () => {
    const b = await start();
    const athlete = await b.signInAs('athlete');
    await b
      .db!.db.update(users)
      .set({ deletedAt: new Date() })
      .where(eq(users.id, USERS.jordan.id));
    expect((await athlete.get('/test/viewer')).status).toBe(401);
  });
});

describe('keyset paging', { timeout: DB_TIMEOUT_MS }, () => {
  it('walks every row once, newest first, ties and microseconds included', async () => {
    const { db } = (await h.start()).db!;
    // Three rows share one instant (the id breaks the tie); two differ only in microseconds,
    // which a JS Date would round away.
    const stamps = [
      '2026-03-01T10:00:00.000001Z',
      '2026-03-01T10:00:00.000002Z',
      '2026-03-01T10:00:00.000002Z',
      '2026-03-01T10:00:00.000002Z',
      '2026-03-02T09:00:00.000000Z',
    ];
    for (const [i, at] of stamps.entries()) {
      await db.insert(colleges).values({ name: `Paging ${i}`, createdAt: sql`${at}::timestamptz` });
    }
    const expected = (
      await db
        .select({ id: colleges.id })
        .from(colleges)
        .orderBy(desc(colleges.createdAt), desc(colleges.id))
    ).map((r) => r.id);

    const seen: string[] = [];
    let cursor: string | undefined;
    for (let pages = 0; pages < 20; pages++) {
      const page = await paginate({
        createdAt: colleges.createdAt,
        id: colleges.id,
        cursor,
        limit: 2,
        fetch: ({ where, orderBy, limit, cursorKey }) =>
          db
            .select({ id: colleges.id, cursorKey })
            .from(colleges)
            .where(where)
            .orderBy(...orderBy)
            .limit(limit),
        map: (row) => row.id,
      });
      seen.push(...page.items);
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(seen).toEqual(expected);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('answers 400 for a cursor it didn’t make', () => {
    for (const bad of ['nope', Buffer.from('2026-01-01|x').toString('base64url'), '']) {
      let status: number | undefined;
      try {
        decodeCursor(bad);
      } catch (e) {
        status = (e as { statusCode?: number }).statusCode;
      }
      expect(status, bad).toBe(400);
    }
  });
});
