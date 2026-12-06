// Recruiter search, cards and lists on both backends (./README.md): the recruiter and lists areas.
// The hard rules they carry (CLAUDE.md): only adult athletes with a published card and
// open-to-recruiting on ever reach a recruiter, never a child, teen, suspended, deleted or blocked
// one, not even by a guessed id; identity search is flagged, opt-in and always logged; lists
// belong to a company.
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import type { TrackedEventName } from '@team-impact/contracts';
import * as schema from '../db/schema';
import { DEV_PASSWORD_HASH } from '../db/seed/fixtures';
import { CHILDREN, id, type MockUser, USERS } from '../mock/fixtures';
import { deleteAccount } from '../mock/safety';
import { type BackendApp, describeBackends } from './backends';

const MEDICAL = id(303);
const FIRST_GEN = id(304); // official interest community: Jordan and Priya opted in, Sam didn't
const NORTHBEAM = id(801);
const FALL_INTERNS = id(901); // Elena's: Jordan, and Riley (recruiting off)
const TECH_PIPELINE = id(902); // Tom's: Sam
const CLASS_OF_2027 = id(903); // Elena's: filters classYear 2027, northeast
const MATEO = CHILDREN[0]!.id; // Lisa's son, under 13: a child profile, never an account

type Card = { athleteId: string };
const athleteIds = (body: { items: Card[] }) => body.items.map((c) => c.athleteId);
const ids = (body: { id: string }[]) => body.map((x) => x.id);

interface LoggedEvent {
  userId: string | null;
  subjectId: string | null;
  properties: Record<string, unknown>;
  occurredAt: string;
}

/**
 * Changes to the fixture world the routes can't make themselves (other areas' routes, or data that
 * should never exist), the same on both backends.
 */
const poke = (app: BackendApp) => {
  const world = app.world;
  const db = app.db?.db;
  const rowsOf = async (name: TrackedEventName): Promise<LoggedEvent[]> => {
    if (world) {
      return world.eventsLog
        .filter((e) => e.event === name)
        .map((e) => ({ ...e, properties: e.properties as Record<string, unknown> }));
    }
    const rows = await db!
      .select()
      .from(schema.eventsLog)
      .where(eq(schema.eventsLog.event, name))
      .orderBy(schema.eventsLog.occurredAt);
    return rows.map((r) => ({
      userId: r.userId,
      subjectId: r.subjectId,
      properties: r.properties,
      occurredAt: r.occurredAt.toISOString(),
    }));
  };

  return {
    events: rowsOf,

    /** `blocker` blocked `blocked`. */
    block: async (blocker: string, blocked: string) => {
      if (world)
        world.blocks.push({
          blockerId: blocker,
          blockedId: blocked,
          createdAt: new Date().toISOString(),
        });
      else await db!.insert(schema.blocks).values({ blockerId: blocker, blockedId: blocked });
    },

    suspend: async (userId: string) => {
      if (world) {
        world.staffTools.suspensions.push({
          userId,
          reason: null,
          byId: USERS.staff.id,
          ticketId: null,
          suspendedAt: new Date().toISOString(),
        });
      } else {
        await db!
          .update(schema.users)
          .set({ status: 'suspended' })
          .where(eq(schema.users.id, userId));
      }
    },

    /** Deleted: the mock erases at once, the database marks it and erases later. */
    deleteAccount: async (userId: string) => {
      if (world) expect(deleteAccount(world, world.user(userId)!)).toBeNull();
      else {
        await db!
          .update(schema.users)
          .set({ deletedAt: new Date() })
          .where(eq(schema.users.id, userId));
      }
    },

    /**
     * A teen with a published card, open to recruiting and sharing everything: data that should
     * never exist (teens can't have cards), to prove the recruiter rule doesn't rely on that.
     */
    teenCard: async (teen: MockUser) => {
      const visibility = {
        published: true,
        openToRecruiting: true,
        familiesSee: { email: true, phone: true, linkedin: true },
        recruitersSee: { email: true, phone: true, linkedin: true },
      };
      if (world) {
        const jordan = world.cards.find((c) => c.face.athleteId === USERS.jordan.id)!;
        world.cards.push({
          face: { ...jordan.face, id: randomUUID(), athleteId: teen.id, firstName: teen.firstName },
          contact: { ...jordan.contact, email: teen.email },
          visibility,
        });
        return;
      }
      await db!
        .update(schema.users)
        .set({ openToRecruiting: true })
        .where(eq(schema.users.id, teen.id));
      await db!.insert(schema.cards).values({
        athleteId: teen.id,
        season: '2026',
        status: 'published',
        sport: 'Soccer',
        gradYear: 2027,
        major: 'Economics',
        region: 'northeast',
        city: 'Medford',
        division: 'III',
        payload: { teamId: id(201), experience: [], skills: [] },
      });
      await db!.insert(schema.contactVisibility).values(
        (['email', 'phone', 'linkedin'] as const).map((channel) => ({
          userId: teen.id,
          scope: 'recruiter' as const,
          channel,
          visible: true,
        })),
      );
    },

    /** Puts `athleteId` on a list directly, as if it had happened before they were hidden. */
    addEntry: async (listId: string, athleteId: string) => {
      const entryId = randomUUID();
      if (world) {
        world.lists
          .find((l) => l.id === listId)!
          .entries.push({
            id: entryId,
            athleteId,
            addedById: USERS.elena.id,
            addedAt: new Date().toISOString(),
          });
      } else {
        await db!
          .insert(schema.shortlistEntries)
          .values({ id: entryId, shortlistId: listId, athleteId, addedBy: USERS.elena.id });
      }
      return entryId;
    },

    /** A recruiter at a second, active company. */
    otherRecruiter: async (): Promise<MockUser> => {
      const companyId = randomUUID();
      const u: MockUser = {
        id: randomUUID(),
        firstName: 'Iris',
        lastName: 'Vance',
        role: 'recruiter',
        email: 'iris.vance@harbor.example',
        createdAt: new Date().toISOString(),
        companyId,
      };
      if (world) {
        world.companies.push({
          id: companyId,
          name: 'Harbor Group',
          domains: ['harbor.example'],
          status: 'active',
          createdAt: u.createdAt,
        });
        world.users.push(u);
      } else {
        await db!.insert(schema.orgs).values({ id: companyId, name: 'Harbor Group' });
        await db!.insert(schema.users).values({
          id: u.id,
          userType: 'recruiter',
          email: u.email,
          firstName: u.firstName,
          lastName: u.lastName,
          dob: '1990-01-01',
          emailVerified: true,
          twoFactorEnabled: true,
          orgId: companyId,
        });
        await db!.insert(schema.authAccounts).values({
          userId: u.id,
          accountId: u.id,
          providerId: 'credential',
          password: DEV_PASSWORD_HASH,
        });
      }
      return u;
    },
  };
};

describeBackends(['recruiter', 'lists'], 'recruiter: who reaches the employer portal', (h) => {
  it('never shows a child, teen, hidden, suspended or deleted athlete, even by a guessed id', async () => {
    const app = await h.start();
    const p = poke(app);
    // Riley isn't open to recruiting and Ava isn't published (fixtures). Now also: a teen with a
    // card that claims to be open, a suspended athlete and a deleted one, all saved to a list.
    await p.teenCard(USERS.noah);
    const teenEntry = await p.addEntry(FALL_INTERNS, USERS.noah.id);
    await p.addEntry(FALL_INTERNS, USERS.priya.id);
    await p.suspend(USERS.priya.id);
    await p.deleteAccount(USERS.sam.id);
    const elena = await app.signInAs('recruiter');

    const search = await elena.get('/search/athletes?limit=100');
    expect(search.status).toBe(200);
    expect(athleteIds(search.body)).toEqual([USERS.jordan.id]);

    const hidden = [USERS.noah, USERS.riley, USERS.ava, USERS.priya, USERS.sam];
    for (const u of hidden) {
      expect((await elena.get(`/cards/${u.id}`)).status, u.firstName).toBe(404);
      const add = await elena.post(`/lists/${TECH_PIPELINE}/athletes/${u.id}`);
      expect(add.status, u.firstName).toBe(404);
      const note = await elena.put(`/lists/${FALL_INTERNS}/athletes/${u.id}/note`, { text: 'x' });
      expect(note.status, u.firstName).toBe(404);
    }
    // A child is never an account: its id answers like any unknown one.
    for (const url of [`/cards/${MATEO}`, `/lists/${FALL_INTERNS}/athletes/${MATEO}`]) {
      const res = url.startsWith('/cards') ? await elena.get(url) : await elena.post(url);
      expect(res.status, url).toBe(404);
      expect(res.text).not.toContain('Mateo');
    }

    // On lists they read "no longer available": no card, name, id or note.
    for (const listId of [FALL_INTERNS, TECH_PIPELINE]) {
      const list = await elena.get(`/lists/${listId}`);
      expect(list.status).toBe(200);
      for (const u of hidden) {
        expect(list.text, u.firstName).not.toContain(u.id);
        expect(list.text, u.firstName).not.toContain(u.email);
        expect(list.text, u.firstName).not.toContain(`"${u.firstName}"`);
      }
    }
    const fall = (await elena.get(`/lists/${FALL_INTERNS}`)).body;
    expect(fall.athleteCount).toBe(1);
    expect(fall.entries.find((e: { id: string }) => e.id === teenEntry)).toEqual({
      id: teenEntry,
      available: false,
      addedBy: expect.objectContaining({ id: USERS.elena.id }),
      addedAt: expect.any(String),
    });
    const lists = await elena.get('/lists');
    expect(lists.status).toBe(200);
    expect(lists.body.find((l: { id: string }) => l.id === TECH_PIPELINE).athleteCount).toBe(0);
  });

  it('never shows an athlete-role account whose birth date makes them a minor', async () => {
    const app = await h.start();
    if (app.db) {
      // Only the database has birth dates; the role check alone would let this through.
      await app.db.db
        .update(schema.users)
        .set({ dob: sql`current_date - interval '15 years'` })
        .where(eq(schema.users.id, USERS.jordan.id));
    } else {
      app.world!.users.find((u) => u.id === USERS.jordan.id)!.role = 'teen';
    }
    const elena = await app.signInAs('recruiter');
    const search = await elena.get('/search/athletes');
    expect(search.status).toBe(200);
    expect(athleteIds(search.body)).not.toContain(USERS.jordan.id);
    expect((await elena.get(`/cards/${USERS.jordan.id}`)).status).toBe(404);
    const list = await elena.get(`/lists/${FALL_INTERNS}`);
    expect(list.status).toBe(200);
    expect(list.text).not.toContain(USERS.jordan.id);
  });

  it('hides each side across a block, both ways, and lists don’t break', async () => {
    const app = await h.start();
    await poke(app).block(USERS.jordan.id, USERS.elena.id);
    await poke(app).block(USERS.tom.id, USERS.sam.id);
    const elena = await app.signInAs('recruiter');
    const search = await elena.get('/search/athletes');
    expect(search.status).toBe(200);
    expect(athleteIds(search.body).sort()).toEqual([USERS.sam.id, USERS.priya.id].sort());
    expect((await elena.get(`/cards/${USERS.jordan.id}`)).status).toBe(404);
    const list = await elena.get(`/lists/${FALL_INTERNS}`);
    expect(list.status).toBe(200);
    expect(list.body.athleteCount).toBe(0);
    expect(list.body.entries.find((e: { id: string }) => e.id === id(951))).toEqual({
      id: id(951),
      available: false,
      addedBy: expect.objectContaining({ id: USERS.elena.id }),
      addedAt: expect.any(String),
    });
    expect(list.text).not.toContain(USERS.jordan.id);
    expect((await elena.post(`/lists/${FALL_INTERNS}/athletes/${USERS.jordan.id}`)).status).toBe(
      404,
    );
    // Tom blocked Sam: Tom loses him, Elena doesn't.
    const tom = await app.signInAs(USERS.tom);
    expect(athleteIds((await tom.get('/search/athletes')).body)).not.toContain(USERS.sam.id);
    expect((await tom.get(`/lists/${TECH_PIPELINE}`)).body.athleteCount).toBe(0);
    expect((await elena.get(`/lists/${TECH_PIPELINE}`)).body.athleteCount).toBe(1);
  });

  it('never shows medical membership in search, cards or lists, and never filters by it', async () => {
    const elena = await h.signInAs('recruiter');
    for (const url of [
      '/search/athletes',
      `/cards/${USERS.jordan.id}`,
      '/lists',
      `/lists/${FALL_INTERNS}`,
    ]) {
      const res = await elena.get(url);
      expect(res.status, url).toBe(200);
      expect(res.text, url).not.toContain(MEDICAL);
      expect(res.text.toLowerCase(), url).not.toContain('medical');
    }
    expect((await elena.get(`/search/athletes?communityId=${MEDICAL}`)).status).toBe(400);
  });

  it('keeps search, cards’ recruiter set and lists to recruiters', async () => {
    for (const role of ['athlete', 'teen', 'parent', 'coach', 'staff'] as const) {
      const u = await h.signInAs(role);
      expect((await u.get('/search/athletes')).status, role).toBe(403);
      expect((await u.get('/lists')).status, role).toBe(403);
      expect((await u.get(`/lists/${FALL_INTERNS}`)).status, role).toBe(403);
      expect((await u.post('/lists', { name: 'Mine', color: '#1E3F7B' })).status, role).toBe(403);
    }
    expect((await (await h.start()).anonymous().get('/search/athletes')).status).toBe(401);
  });

  it('never gives a teen a contact detail, on any card', async () => {
    const teen = await h.signInAs('teen');
    for (const u of [USERS.jordan, USERS.sam]) {
      const card = await teen.get(`/cards/${u.id}`);
      expect(card.status, u.firstName).toBe(200);
      expect(card.body.contact, u.firstName).toEqual({});
      expect(card.text).not.toContain('@');
    }
  });
});

describeBackends(['recruiter', 'profiles'], 'recruiter: the email shared on a card', (h) => {
  it('is the one the athlete chose for their card, not their sign-in email', async () => {
    const jordan = await h.signInAs('athlete');
    const set = await jordan.put('/me/settings', {
      contact: { email: 'jordan.recruiting@example.com' },
      recruitersSee: { email: true },
    });
    expect(set.status).toBe(200);
    const elena = await jordan.app.signInAs('recruiter');
    const card = await elena.get(`/cards/${USERS.jordan.id}`);
    expect(card.status).toBe(200);
    expect(card.body.contact.email).toBe('jordan.recruiting@example.com');
    expect(card.text).not.toContain(USERS.jordan.email);
  });
});

describeBackends(['recruiter'], 'recruiter: search', (h) => {
  it('filters by each field', async () => {
    const elena = await h.signInAs('recruiter');
    const found = async (q: string) => {
      const res = await elena.get(`/search/athletes?${q}`);
      expect(res.status, q).toBe(200);
      return athleteIds(res.body).sort();
    };
    expect(await found('experience=credit%20union')).toEqual([USERS.jordan.id]);
    expect(await found('experience=teaching')).toEqual([USERS.sam.id]);
    expect(await found('major=computer')).toEqual([USERS.sam.id]);
    expect(await found('classYear=2028')).toEqual([USERS.sam.id]);
    expect(await found('city=boston')).toEqual([USERS.priya.id]);
    // Priya graduated (an alum) and is still on the soccer team.
    expect(await found('sport=SOCCER')).toEqual(
      [USERS.jordan.id, USERS.sam.id, USERS.priya.id].sort(),
    );
    expect(await found('division=III&region=northeast')).toEqual(
      [USERS.jordan.id, USERS.sam.id, USERS.priya.id].sort(),
    );
    expect(await found('major=econ&city=medford')).toEqual([USERS.jordan.id]);
    // LIKE wildcards are taken literally.
    expect(await found('major=%25')).toEqual([]);
    expect(await found('major=_')).toEqual([]);
  });

  it('pages through every result once', async () => {
    const elena = await h.signInAs('recruiter');
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 5; i++) {
      const q = new URLSearchParams({ limit: '1', ...(cursor ? { cursor } : {}) });
      const res = await elena.get(`/search/athletes?${q}`);
      expect(res.status).toBe(200);
      seen.push(...athleteIds(res.body));
      cursor = res.body.nextCursor;
      if (!cursor) break;
    }
    expect(seen.sort()).toEqual([USERS.jordan.id, USERS.sam.id, USERS.priya.id].sort());
  });

  it('logs every search and who it showed, the identity filter as its own event', async () => {
    const elena = await h.signInAs('recruiter');
    const p = poke(elena.app);
    const found = await elena.get('/search/athletes?sport=Soccer');
    expect(found.status).toBe(200);
    expect(found.body.items.length).toBeGreaterThan(0);
    const [search, ...more] = await p.events('search.run');
    expect(more).toEqual([]);
    expect(search).toMatchObject({
      userId: USERS.elena.id,
      subjectId: null,
      properties: { surface: 'athletes', filters: ['sport'], resultCount: found.body.items.length },
    });
    const { searchId } = search!.properties as { searchId: string };
    const shown = (await p.events('search.result_shown')).filter(
      (e) => e.properties.searchId === searchId,
    );
    expect(
      shown
        .sort((a, b) => (a.properties.position as number) - (b.properties.position as number))
        .map((e) => [e.userId, e.subjectId]),
    ).toEqual(found.body.items.map((c: Card) => [USERS.elena.id, c.athleteId]));

    await elena.get(`/search/athletes?communityId=${FIRST_GEN}`);
    expect(await p.events('search.run')).toHaveLength(1);
    expect(await p.events('search.identity_filter')).toMatchObject([
      { properties: { communityId: FIRST_GEN, companyId: NORTHBEAM, filters: [] } },
    ]);
  });

  it('logs only the page a search returned', async () => {
    const elena = await h.signInAs('recruiter');
    const p = poke(elena.app);
    const first = await elena.get('/search/athletes?limit=2');
    expect(first.body.items).toHaveLength(2);
    expect(first.body.nextCursor).not.toBeNull();
    const second = await elena.get(`/search/athletes?limit=2&cursor=${first.body.nextCursor}`);
    expect(second.body.items).toHaveLength(1);
    const searches = await p.events('search.run');
    expect(searches).toHaveLength(2);
    // Paging isn't a filter, and the count is the whole result.
    for (const s of searches) expect(s.properties).toMatchObject({ filters: [], resultCount: 3 });
    expect(await p.events('search.result_shown')).toHaveLength(3);
  });

  it('logs an identity search with recruiter, company and time, even one that finds nobody', async () => {
    const elena = await h.signInAs('recruiter');
    const p = poke(elena.app);
    const before = Date.now();
    const found = await elena.get(`/search/athletes?communityId=${FIRST_GEN}`);
    const after = Date.now();
    expect(found.status).toBe(200);
    expect(athleteIds(found.body).sort()).toEqual([USERS.jordan.id, USERS.priya.id].sort());
    expect(await p.events('search.run')).toEqual([]);
    const [search] = await p.events('search.identity_filter');
    expect(search).toMatchObject({
      userId: USERS.elena.id,
      subjectId: null,
      properties: { communityId: FIRST_GEN, companyId: NORTHBEAM, filters: [], resultCount: 2 },
    });
    const time = Date.parse(search!.occurredAt);
    expect(time).toBeGreaterThanOrEqual(before - 1000);
    expect(time).toBeLessThanOrEqual(after + 1000);

    const none = await elena.get(`/search/athletes?communityId=${FIRST_GEN}&sport=Curling`);
    expect(none.status).toBe(200);
    expect(none.body.items).toEqual([]);
    const logged = await p.events('search.identity_filter');
    expect(logged).toHaveLength(2);
    expect(logged.map((e) => e.properties.resultCount).sort()).toEqual([0, 2]);
  });

  it('fails an identity search whose log can’t be written, showing nobody', async () => {
    const elena = await h.signInAs('recruiter');
    const url = `/search/athletes?communityId=${FIRST_GEN}`;
    const shown = athleteIds((await elena.get(url)).body);
    expect(shown.length).toBeGreaterThan(0);
    const { world, db } = elena.app;
    if (world) {
      vi.spyOn(world, 'track').mockImplementation(() => {
        throw new Error('events_log is down');
      });
    } else {
      await db!.db.execute(
        sql`alter table events_log add constraint events_log_down check (false) not valid`,
      );
    }
    try {
      const res = await elena.get(url);
      expect(res.status).toBeGreaterThanOrEqual(500);
      for (const athleteId of shown) expect(res.text).not.toContain(athleteId);
    } finally {
      if (db) await db.db.execute(sql`alter table events_log drop constraint events_log_down`);
      vi.restoreAllMocks();
    }
  });

  it('takes only official, open interest communities as filters, behind the flag', async () => {
    const elena = await h.signInAs('recruiter');
    const p = poke(elena.app);
    for (const c of [MEDICAL, id(301), id(302), id(305), id(306), id(307), randomUUID()]) {
      const res = await elena.get(`/search/athletes?communityId=${c}`);
      expect(res.status, c).toBe(400);
      expect(res.body.error.message).toBe('Only official communities can be used as filters');
    }
    expect(await p.events('search.identity_filter')).toEqual([]);

    const off = await h.signInAs('recruiter', {
      flags: { identitySearch: false },
    });
    const res = await off.get(`/search/athletes?communityId=${FIRST_GEN}`);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('The community filter is off');
    expect(await poke(off.app).events('search.identity_filter')).toEqual([]);
  });

  it('finds only members who opted in, and nobody who opted in elsewhere', async () => {
    const app = await h.start();
    if (app.db) {
      // Sam opts in to a community he isn't findable through for First Gen.
      await app.db.db
        .update(schema.memberships)
        .set({ recruiterSearchOptIn: false })
        .where(
          and(
            eq(schema.memberships.userId, USERS.jordan.id),
            eq(schema.memberships.communityId, FIRST_GEN),
          ),
        );
    } else {
      const c = app.world!.communities.find((x) => x.id === FIRST_GEN)!;
      c.members.find((m) => m.userId === USERS.jordan.id)!.recruiterSearchOptIn = false;
    }
    const elena = await app.signInAs('recruiter');
    const res = await elena.get(`/search/athletes?communityId=${FIRST_GEN}`);
    expect(res.status).toBe(200);
    expect(athleteIds(res.body)).toEqual([USERS.priya.id]);
  });
});

describeBackends(['recruiter', 'lists'], 'recruiter lists', (h) => {
  it('creates, renames, notes and deletes a list', async () => {
    const elena = await h.signInAs('recruiter');
    const created = await elena.post('/lists', { name: 'Spring', color: '#1E3F7B' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      companyId: NORTHBEAM,
      name: 'Spring',
      note: null,
      owner: { id: USERS.elena.id },
      athleteCount: 0,
    });
    const listId = created.body.id;
    expect((await elena.post('/lists', { name: ' spring ', color: '#1E3F7B' })).status).toBe(409);
    const renamed = await elena.patch(`/lists/${listId}`, { name: 'Spring 2027', note: 'Ops' });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ name: 'Spring 2027', note: 'Ops' });
    expect((await elena.patch(`/lists/${listId}`, { name: 'Fall interns' })).status).toBe(409);
    const added = await elena.post(`/lists/${listId}/athletes/${USERS.jordan.id}`);
    expect(added.status).toBe(200);
    expect(added.body.entries).toHaveLength(1);
    expect(added.body.athleteCount).toBe(1);
    expect((await elena.post(`/lists/${listId}/athletes/${USERS.jordan.id}`)).status).toBe(409);
    const note = await elena.put(`/lists/${listId}/athletes/${USERS.jordan.id}/note`, {
      text: 'Call after finals',
    });
    expect(note.status).toBe(200);
    expect(note.body).toMatchObject({
      athleteId: USERS.jordan.id,
      author: { id: USERS.elena.id },
      text: 'Call after finals',
    });
    expect((await elena.get(`/lists/${listId}`)).body.entries[0].latestNote.text).toBe(
      'Call after finals',
    );
    // Notes are the company's: the newest shows on every list the athlete is on.
    expect(
      (await elena.get(`/lists/${FALL_INTERNS}`)).body.entries.find(
        (e: { id: string }) => e.id === id(951),
      ).latestNote.text,
    ).toBe('Call after finals');
    const entryId = added.body.entries[0].id;
    const removed = await elena.delete(`/lists/${listId}/entries/${entryId}`);
    expect(removed.status).toBe(200);
    expect(removed.body.entries).toHaveLength(0);
    expect((await elena.delete(`/lists/${listId}/entries/${entryId}`)).status).toBe(404);
    expect((await elena.delete(`/lists/${listId}`)).status).toBe(204);
    expect((await elena.get(`/lists/${listId}`)).status).toBe(404);
    // The note outlives the list.
    expect(
      (await elena.get(`/lists/${FALL_INTERNS}`)).body.entries.find(
        (e: { id: string }) => e.id === id(951),
      ).latestNote.text,
    ).toBe('Call after finals');
  });

  it('gives one of two simultaneous creates with the same name a 409', async () => {
    const elena = await h.signInAs('recruiter');
    const tom = await elena.app.signInAs(USERS.tom);
    const results = await Promise.all([
      elena.post('/lists', { name: 'Spring  2027', color: '#1E3F7B' }),
      tom.post('/lists', { name: '  spring  2027 ', color: '#D0213C' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const refused = results.find((r) => r.status === 409)!;
    expect(refused.body.error.message).toBe('Your company has a list by that name');
    const lists = (await elena.get('/lists')).body as { name: string }[];
    expect(lists.filter((l) => l.name.trim().toLowerCase() === 'spring  2027')).toHaveLength(1);
  });

  it('refuses to rename a list into a name the company already uses', async () => {
    const elena = await h.signInAs('recruiter');
    const created = await elena.post('/lists', { name: 'Spring', color: '#1E3F7B' });
    expect(created.status).toBe(201);
    for (const name of ['Fall interns', ' TECH PIPELINE ']) {
      const res = await elena.patch(`/lists/${created.body.id}`, { name });
      expect(res.status, name).toBe(409);
      expect(res.body.error.message).toBe('Your company has a list by that name');
    }
    // Its own name in another case is fine.
    expect((await elena.patch(`/lists/${created.body.id}`, { name: 'SPRING' })).status).toBe(200);
  });

  it('logs saving an athlete to a list', async () => {
    const elena = await h.signInAs('recruiter');
    expect((await elena.post(`/lists/${FALL_INTERNS}/athletes/${USERS.sam.id}`)).status).toBe(200);
    expect(await poke(elena.app).events('list.athlete_saved')).toMatchObject([
      { userId: USERS.elena.id, subjectId: USERS.sam.id, properties: { listId: FALL_INTERNS } },
    ]);
  });

  it('never puts a child, teen or athlete who isn’t open to recruiting on a list', async () => {
    const elena = await h.signInAs('recruiter');
    for (const athleteId of [MATEO, USERS.noah.id, USERS.riley.id, USERS.ava.id]) {
      const res = await elena.post(`/lists/${FALL_INTERNS}/athletes/${athleteId}`);
      expect(res.status, athleteId).toBe(404);
      expect(res.text).not.toContain('Mateo');
    }
  });

  it('shares every list and note with everyone at the company; only the owner manages one', async () => {
    const elena = await h.signInAs('recruiter');
    expect(ids((await elena.get('/lists')).body)).toEqual([
      FALL_INTERNS,
      TECH_PIPELINE,
      CLASS_OF_2027,
    ]);
    expect((await elena.post(`/lists/${TECH_PIPELINE}/athletes/${USERS.jordan.id}`)).status).toBe(
      200,
    );
    const note = await elena.put(`/lists/${TECH_PIPELINE}/athletes/${USERS.sam.id}/note`, {
      text: 'Ask about the summer',
    });
    expect(note.status).toBe(200);
    // Tom sees Elena's note on his list.
    const tom = await elena.app.signInAs(USERS.tom);
    const sam = (await tom.get(`/lists/${TECH_PIPELINE}`)).body.entries.find(
      (e: { card?: Card }) => e.card?.athleteId === USERS.sam.id,
    );
    expect(sam.latestNote).toMatchObject({
      text: 'Ask about the summer',
      author: { id: USERS.elena.id },
    });
    // But only Tom renames or deletes it.
    const rename = await elena.patch(`/lists/${TECH_PIPELINE}`, { name: 'Mine' });
    expect(rename.status).toBe(403);
    expect(rename.body.error.message).toBe('Only the list’s owner can do that');
    expect((await elena.delete(`/lists/${TECH_PIPELINE}`)).status).toBe(403);
    expect((await tom.get(`/lists/${TECH_PIPELINE}`)).body.name).toBe('Tech pipeline');
  });

  it('never lets another company read, change or use a list, whatever the id', async () => {
    const app = await h.start();
    const iris = await app.signInAs(await poke(app).otherRecruiter());
    expect((await iris.get('/lists')).body).toEqual([]);
    const tries = [
      iris.get(`/lists/${FALL_INTERNS}`),
      iris.patch(`/lists/${FALL_INTERNS}`, { name: 'Mine' }),
      iris.delete(`/lists/${FALL_INTERNS}`),
      iris.post(`/lists/${FALL_INTERNS}/athletes/${USERS.sam.id}`),
      iris.delete(`/lists/${FALL_INTERNS}/entries/${id(951)}`),
      iris.put(`/lists/${FALL_INTERNS}/athletes/${USERS.jordan.id}/note`, { text: 'Mine now' }),
    ];
    for (const res of await Promise.all(tries)) {
      expect(res.status).toBe(404);
      expect(res.body.error.message).toBe('No such list');
      expect(res.text).not.toContain('Fall interns');
    }
    // A list of their own doesn't clash with Northbeam's names, and Northbeam never sees it.
    expect((await iris.post('/lists', { name: 'Fall interns', color: '#1E3F7B' })).status).toBe(
      201,
    );
    const elena = await app.signInAs('recruiter');
    const fall = await elena.get(`/lists/${FALL_INTERNS}`);
    expect(fall.body).toMatchObject({ name: 'Fall interns', athleteCount: 1 });
    expect(fall.body.entries).toHaveLength(2);
    expect(ids((await elena.get('/lists')).body)).toEqual([
      FALL_INTERNS,
      TECH_PIPELINE,
      CLASS_OF_2027,
    ]);
    // Elena's company note on Jordan isn't Iris's.
    const ownList = (await iris.get('/lists')).body[0].id;
    await iris.post(`/lists/${ownList}/athletes/${USERS.jordan.id}`);
    expect((await iris.get(`/lists/${ownList}`)).body.entries[0].latestNote).toBeNull();
  });

  it('shows an athlete who turned recruiting off as no longer available, naming no one', async () => {
    const elena = await h.signInAs('recruiter');
    const list = await elena.get(`/lists/${FALL_INTERNS}`);
    expect(list.status).toBe(200);
    expect(list.body.athleteCount).toBe(1);
    // Oldest saved first (Riley was saved before Jordan); compare by entry.
    const byId = (es: { id: string }[]) => [...es].sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(list.body.entries)).toEqual([
      expect.objectContaining({
        id: id(951),
        available: true,
        card: expect.objectContaining({
          firstName: 'Jordan',
          contact: {
            email: USERS.jordan.email,
            linkedinUrl: 'https://www.linkedin.com/in/jordan-lee',
          },
        }),
        latestNote: expect.objectContaining({
          author: expect.objectContaining({ id: USERS.elena.id }),
        }),
      }),
      {
        id: id(952),
        available: false,
        addedBy: expect.objectContaining({ id: USERS.elena.id }),
        addedAt: expect.any(String),
      },
    ]);
    expect(list.text).not.toContain('Riley');
    expect(list.text).not.toContain(USERS.riley.id);
    const note = await elena.put(`/lists/${FALL_INTERNS}/athletes/${USERS.riley.id}/note`, {
      text: 'Hi',
    });
    expect(note.status).toBe(404);
    const cleared = await elena.delete(`/lists/${FALL_INTERNS}/entries/${id(952)}`);
    expect(cleared.status).toBe(200);
    expect(cleared.body.entries).toHaveLength(1);
  });

  it('answers a note on a hidden saved athlete exactly as one on an athlete never saved', async () => {
    const elena = await h.signInAs('recruiter');
    const note = (athleteId: string) =>
      elena.put(`/lists/${FALL_INTERNS}/athletes/${athleteId}/note`, { text: 'Hi' });
    const hidden = await note(USERS.riley.id);
    const notSaved = await note(USERS.sam.id);
    const never = await note(MATEO);
    expect(hidden.status).toBe(404);
    expect(hidden.text).toBe(notSaved.text);
    expect(hidden.text).toBe(never.text);
    expect(hidden.text).not.toContain('athlete');
  });

  h.itNeeds(['profiles'])(
    'turns a saved athlete into no longer available while recruiting is off, and back',
    async () => {
      const elena = await h.signInAs('recruiter');
      const jordan = await elena.app.signInAs('athlete');
      const jordanEntry = async () =>
        (await elena.get(`/lists/${FALL_INTERNS}`)).body.entries.find(
          (e: { id: string }) => e.id === id(951),
        );
      await jordan.put('/me/settings', { openToRecruiting: false });
      expect(await jordanEntry()).not.toHaveProperty('card');
      expect((await jordanEntry()).available).toBe(false);
      await jordan.put('/me/settings', { openToRecruiting: true });
      expect(await jordanEntry()).toMatchObject({
        available: true,
        card: { athleteId: USERS.jordan.id },
        latestNote: { text: expect.stringContaining('analyst program') },
      });
    },
  );

  it('keeps a departed owner’s list and notes for the company, for anyone there to manage', async () => {
    const app = await h.start();
    await poke(app).deleteAccount(USERS.elena.id);
    const tom = await app.signInAs(USERS.tom);
    const list = await tom.get(`/lists/${FALL_INTERNS}`);
    expect(list.status).toBe(200);
    expect(list.body.owner).toBeNull();
    expect(list.body.entries.map((e: { addedBy: unknown }) => e.addedBy)).toEqual([null, null]);
    expect(list.body.entries.find((e: { id: string }) => e.id === id(951))).toMatchObject({
      latestNote: { author: { id: USERS.elena.id } },
    });
    expect((await tom.patch(`/lists/${FALL_INTERNS}`, { name: 'Tom’s now' })).status).toBe(200);
  });
});
