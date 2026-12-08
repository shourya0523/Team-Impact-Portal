// The open community (docs/open-community.md) over HTTP, on both backends: member accounts and
// their switches, the people directory, alumni on the roster, and recruiter list decks.
import { eq, sql } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import type { TrackedEventName } from '@team-impact/contracts';
import * as schema from '../db/schema';
import { id, USERS } from '../mock/fixtures';
import { type BackendApp, describeBackends } from './backends';

const SOCCER = id(201);
const TEAM = id(301);
const CARE = id(303); // care & resources interest community
const FIRST_GEN = id(304); // official interest community
const FALL_INTERNS = id(901); // Elena's, filtered to Economics; Jordan on it
const SOCCER_LIST = id(902); // Tom's, filtered to Soccer; Sam on it
const CLASS_OF_2027 = id(903); // Elena's, class of 2027 in the northeast, empty
const NORTHBEAM = id(801);

const people = (body: { items: { user: { id: string } }[] }) => body.items.map((p) => p.user.id);
const deckIds = (body: { items: { card: { athleteId: string } }[] }) =>
  body.items.map((i) => i.card.athleteId);

/** The logged events named `name`, on either backend. */
const logged = async (app: BackendApp, name: TrackedEventName) => {
  if (app.world) return app.world.eventsLog.filter((e) => e.event === name);
  return app.db!.db.select().from(schema.eventsLog).where(eq(schema.eventsLog.event, name));
};

describeBackends('session', 'member accounts', (h) => {
  it('signs a member in on no team, with their switches', async () => {
    const chris = await h.signInAs('member');
    const me = await chris.get('/me');
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({
      role: 'member',
      teamIds: [],
      openToMentoring: true,
      openToHiring: false,
      teamImpactAlum: true,
    });
  });

  it('lets adults switch mentoring and hiring, never teens, and the alum badge never for staff', async () => {
    const chris = await h.signInAs('member');
    const on = await chris.patch('/me', { openToHiring: true, openToMentoring: false });
    expect(on.status).toBe(200);
    expect(on.body).toMatchObject({ openToHiring: true, openToMentoring: false });
    expect((await chris.get('/me')).body.openToHiring).toBe(true);

    const noah = await chris.app.signInAs('teen');
    expect((await noah.patch('/me', { openToMentoring: true })).status).toBe(403);
    expect((await noah.patch('/me', { openToHiring: true })).status).toBe(403);
    expect((await noah.patch('/me', { teamImpactAlum: true })).status).toBe(200);

    const staff = await chris.app.signInAs('staff');
    expect((await staff.patch('/me', { teamImpactAlum: true })).status).toBe(403);
    expect((await staff.patch('/me', { openToHiring: true })).status).toBe(403);
  });
});

describeBackends('people', 'people directory', (h) => {
  it('lists adults only: never teens, children or recruiters, and refuses recruiters', async () => {
    const jordan = await h.signInAs('athlete');
    const res = await jordan.get('/people?limit=100');
    expect(res.status).toBe(200);
    const listed = people(res.body);
    expect(listed).toEqual(
      expect.arrayContaining([USERS.chris.id, USERS.priya.id, USERS.coach.id]),
    );
    for (const hidden of [USERS.noah, USERS.eli, USERS.elena, USERS.tom, USERS.jordan]) {
      expect(listed, hidden.firstName).not.toContain(hidden.id);
    }
    expect(res.text).not.toContain('Mateo');
    expect(res.text).not.toContain('@');
    const recruiter = await jordan.app.signInAs('recruiter');
    expect((await recruiter.get('/people')).status).toBe(403);
  });

  h.itNeeds(['safety'])('drops people across a block, both ways', async () => {
    const jordan = await h.signInAs('athlete');
    expect((await jordan.post(`/blocks/${USERS.chris.id}`)).status).toBeLessThan(300);
    expect(people((await jordan.get('/people?limit=100')).body)).not.toContain(USERS.chris.id);
    const chris = await jordan.app.signInAs('member');
    expect(people((await chris.get('/people?limit=100')).body)).not.toContain(USERS.jordan.id);
  });

  it('filters by alumni, mentoring, hiring, Team IMPACT alum, sport, city and name', async () => {
    const coach = await h.signInAs('coach');
    const q = async (query: string) => people((await coach.get(`/people?limit=100&${query}`)).body);
    const alumni = await q('alumni=true');
    expect(alumni).toContain(USERS.priya.id);
    expect(alumni).not.toContain(USERS.jordan.id);
    expect(alumni).not.toContain(USERS.chris.id);
    expect((await q('mentoring=true')).sort()).toEqual([USERS.priya.id, USERS.chris.id].sort());
    const hiring = await q('hiring=true');
    expect(hiring).toEqual(expect.arrayContaining([USERS.priya.id, USERS.mark.id]));
    expect(hiring).not.toContain(USERS.chris.id);
    expect(await q('teamImpactAlum=true')).toEqual([USERS.chris.id]);
    const soccer = await q('sport=soccer');
    expect(soccer).toContain(USERS.jordan.id);
    expect(soccer).not.toContain(USERS.chris.id);
    expect(await q('city=somerville')).toEqual([USERS.chris.id]);
    const priya = (await coach.get('/people?q=priya')).body.items[0];
    expect(priya).toMatchObject({
      user: { id: USERS.priya.id },
      alumni: true,
      openToMentoring: true,
      openToHiring: true,
    });
  });

  it('pages through everyone once, by last name, and logs the search', async () => {
    const coach = await h.signInAs('coach');
    const all = people((await coach.get('/people?limit=100')).body);
    const walked: string[] = [];
    let cursor: string | null = null;
    for (let n = 0; n < 50; n++) {
      const qs: URLSearchParams = new URLSearchParams({
        limit: '2',
        ...(cursor ? { cursor } : {}),
      });
      const page: { items: { user: { id: string } }[]; nextCursor: string | null } = (
        await coach.get(`/people?${qs}`)
      ).body;
      walked.push(...people(page));
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    expect(walked).toEqual(all);
    const runs = await logged(coach.app, 'search.run');
    expect(runs.some((e) => (e.properties as { surface?: string }).surface === 'people')).toBe(
      true,
    );
  });
});

describeBackends('team', 'team roster', (h) => {
  it('keeps alumni on their team, marked as alumni', async () => {
    const coach = await h.signInAs('coach');
    const roster = (await coach.get(`/teams/${SOCCER}/members`)).body;
    const alumniOf = (userId: string) =>
      roster.athletes.find((m: { user: { id: string } }) => m.user.id === userId)?.alumni;
    expect(alumniOf(USERS.priya.id)).toBe(true);
    expect(alumniOf(USERS.jordan.id)).toBe(false);
  });
});

describeBackends('communities', 'open communities', (h) => {
  it('opens every interest community in one tap, with no request', async () => {
    const chris = await h.signInAs('member');
    for (const c of [CARE, FIRST_GEN]) {
      const joined = await chris.post(`/communities/${c}/join`, {});
      expect(joined.status, c).toBe(200);
      expect(joined.body.myMembership, c).not.toBeNull();
    }
    expect((await chris.get(`/communities/${CARE}`)).body.category).toBe('care_resources');
    // A team's community stays the team's.
    expect((await chris.post(`/communities/${TEAM}/join`, {})).status).not.toBe(200);
  });
});

describeBackends(['recruiter', 'lists'], 'recruiter list decks', (h) => {
  const identityDeck = async (recruiter: Awaited<ReturnType<typeof h.signInAs>>) => {
    const made = await recruiter.post('/lists', {
      name: 'First generation',
      color: '#1E3F7B',
      filters: { communityId: FIRST_GEN },
    });
    expect(made.status).toBe(201);
    return `/lists/${made.body.id}/deck`;
  };

  h.itNeeds(['staff'])('F4a logs a community-filtered deck for staff', async () => {
    const elena = await h.signInAs('recruiter');
    const staff = await elena.app.signInAs('staff');
    const deck = await identityDeck(elena);
    const dealt = await elena.get(`${deck}?limit=1`);
    expect(dealt.status).toBe(200);
    expect(dealt.body.items).toHaveLength(1);

    const audit = await staff.get('/staff/identity-searches');
    expect(audit.status).toBe(200);
    expect(audit.body).toMatchObject([
      {
        recruiter: { id: USERS.elena.id },
        company: { id: NORTHBEAM },
        community: { id: FIRST_GEN },
        searchedAt: expect.any(String),
      },
    ]);
    expect(await logged(elena.app, 'search.identity_filter')).toMatchObject([
      {
        userId: USERS.elena.id,
        subjectId: null,
        properties: { communityId: FIRST_GEN, companyId: NORTHBEAM, filters: [], resultCount: 1 },
      },
    ]);
  });

  h.itNeeds(['staff'])('does not log an identity search whose cursor is refused', async () => {
    const elena = await h.signInAs('recruiter');
    const staff = await elena.app.signInAs('staff');
    const deck = await identityDeck(elena);
    expect(
      (await elena.get(`/search/athletes?communityId=${FIRST_GEN}&cursor=bad-cursor`)).status,
    ).toBe(400);
    expect((await elena.get(`${deck}?cursor=bad-cursor`)).status).toBe(400);
    expect((await staff.get('/staff/identity-searches')).body).toEqual([]);
    expect(await logged(elena.app, 'search.identity_filter')).toEqual([]);
  });

  it('F4b logs eligible and ineligible community-filtered deck decisions', async () => {
    const elena = await h.signInAs('recruiter');
    const deck = await identityDeck(elena);
    expect((await elena.post(`${deck}/${USERS.sam.id}`, { decision: 'save' })).status).toBe(409);
    expect((await elena.post(`${deck}/${USERS.jordan.id}`, { decision: 'save' })).status).toBe(204);
    const events = await logged(elena.app, 'search.identity_filter');
    expect(events).toHaveLength(2);
    for (const resultCount of [0, 1]) {
      expect(events).toContainEqual(
        expect.objectContaining({
          userId: USERS.elena.id,
          subjectId: null,
          properties: expect.objectContaining({
            communityId: FIRST_GEN,
            companyId: NORTHBEAM,
            filters: [],
            resultCount,
          }),
        }),
      );
    }
  });

  it('F4b fails closed on both decision outcomes when the identity audit is unavailable', async () => {
    const elena = await h.signInAs('recruiter');
    const deck = await identityDeck(elena);
    const { world, db } = elena.app;
    const pass = (athleteId: string) => elena.post(`${deck}/${athleteId}`, { decision: 'pass' });
    const track = world?.track;
    const mock =
      world &&
      vi.spyOn(world, 'track').mockImplementation((userId, events) => {
        const list = 'name' in events ? [events] : events;
        if (list.some((e) => e.name === 'search.identity_filter'))
          throw new Error('Audit unavailable');
        track!(userId, events);
      });
    if (db) {
      await db.db.execute(sql`alter table events_log add constraint identity_audit_down
        check (event <> 'search.identity_filter') not valid`);
    }
    try {
      const denied = await pass(USERS.sam.id);
      const eligible = await pass(USERS.jordan.id);
      expect([denied.status, eligible.status]).toEqual([500, 500]);
      expect(await logged(elena.app, 'list.athlete_passed')).toEqual([]);
    } finally {
      if (db) await db.db.execute(sql`alter table events_log drop constraint identity_audit_down`);
      mock?.mockRestore();
    }
    expect((await pass(USERS.jordan.id)).status).toBe(204);
  });

  h.itNeeds(['staff-admin'])('F6 excludes a staff-removed community from saved decks', async () => {
    const elena = await h.signInAs('recruiter');
    const staff = await elena.app.signInAs('staff');
    const deck = await identityDeck(elena);
    expect(deckIds((await elena.get(deck)).body)).toContain(USERS.jordan.id);
    expect((await staff.delete(`/staff/communities/${FIRST_GEN}`)).status).toBe(204);

    const dealt = await elena.get(deck);
    const decision = await elena.post(`${deck}/${USERS.jordan.id}`, { decision: 'save' });
    expect(dealt.status).toBe(200);
    expect([deckIds(dealt.body), decision.status]).toEqual([[], 409]);
  });

  it('deals the cards that match each list’s filters, minus those on the list', async () => {
    const elena = await h.signInAs('recruiter');
    // Economics: Jordan is already on the list, so only Priya is left.
    expect(deckIds((await elena.get(`/lists/${FALL_INTERNS}/deck`)).body)).toEqual([
      USERS.priya.id,
    ]);
    expect(deckIds((await elena.get(`/lists/${CLASS_OF_2027}/deck`)).body)).toEqual([
      USERS.jordan.id,
    ]);
    // Never a child, teen or athlete who isn't open to recruiting, and never contact-free.
    const soccer = (await elena.get(`/lists/${SOCCER_LIST}/deck`)).body;
    for (const hidden of [USERS.noah, USERS.riley, USERS.ava, USERS.sam]) {
      expect(deckIds(soccer), hidden.firstName).not.toContain(hidden.id);
    }
    expect(soccer.items[0]).toHaveProperty('card.contact');
  });

  it('saves to the list or passes for that list only, and refuses stale decisions', async () => {
    const elena = await h.signInAs('recruiter');
    const deck = `/lists/${FALL_INTERNS}/deck`;
    expect((await elena.post(`${deck}/${USERS.priya.id}`, { decision: 'pass' })).status).toBe(204);
    expect(deckIds((await elena.get(deck)).body)).toEqual([]);
    // Passing is per list: Priya is still in the soccer list's deck.
    expect(deckIds((await elena.get(`/lists/${SOCCER_LIST}/deck`)).body)).toContain(USERS.priya.id);
    // Gone from this deck, so a second decision is stale.
    expect((await elena.post(`${deck}/${USERS.priya.id}`, { decision: 'save' })).status).toBe(409);
    expect((await elena.post(`${deck}/${USERS.priya.id}`, { decision: 'pass' })).status).toBe(409);

    const save = await elena.post(`/lists/${SOCCER_LIST}/deck/${USERS.priya.id}`, {
      decision: 'save',
    });
    expect(save.status).toBe(204);
    const list = (await elena.get(`/lists/${SOCCER_LIST}`)).body;
    const saved = list.entries
      .filter((e: { available: boolean }) => e.available)
      .map((e: { card: { athleteId: string } }) => e.card.athleteId);
    expect(saved).toContain(USERS.priya.id);
    expect(deckIds((await elena.get(`/lists/${SOCCER_LIST}/deck`)).body)).not.toContain(
      USERS.priya.id,
    );
    expect(await logged(elena.app, 'list.athlete_passed')).toHaveLength(1);
    expect((await logged(elena.app, 'list.athlete_saved')).length).toBeGreaterThan(0);
    // A teen or an athlete off the employer portal is never in a deck.
    for (const athlete of [USERS.noah, USERS.riley]) {
      const res = await elena.post(`/lists/${SOCCER_LIST}/deck/${athlete.id}`, {
        decision: 'save',
      });
      expect(res.status, athlete.firstName).toBe(409);
    }
  });

  it('pages a deck by athlete, so deciding on a card doesn’t shift the next page', async () => {
    const elena = await h.signInAs('recruiter');
    const deck = `/lists/${SOCCER_LIST}/deck`;
    const all = deckIds((await elena.get(deck)).body);
    expect(all.length).toBeGreaterThan(1);
    const first = (await elena.get(`${deck}?limit=1`)).body;
    expect(deckIds(first)).toEqual(all.slice(0, 1));
    expect(first.nextCursor).not.toBeNull();
    const next = (await elena.get(`${deck}?limit=1&cursor=${first.nextCursor}`)).body;
    expect(deckIds(next)).toEqual(all.slice(1, 2));
  });

  it('keeps decks inside the company', async () => {
    const elena = await h.signInAs('recruiter');
    const outsider = await elena.app.signInAs('athlete');
    expect((await outsider.get(`/lists/${FALL_INTERNS}/deck`)).status).toBe(403);
    expect((await elena.app.anonymous().get(`/lists/${FALL_INTERNS}/deck`)).status).toBe(401);
    expect(
      (await elena.post(`/lists/${id(999)}/deck/${USERS.priya.id}`, { decision: 'save' })).status,
    ).toBe(404);
  });

  it('stores filters on create and patch, and refuses a community that isn’t a filter', async () => {
    const elena = await h.signInAs('recruiter');
    const made = await elena.post('/lists', {
      name: 'Midfield',
      color: '#1E3F7B',
      filters: { sport: 'Soccer' },
    });
    expect(made.status).toBe(201);
    expect(made.body.filters).toEqual({ sport: 'Soccer' });
    expect((await elena.get(`/lists/${made.body.id}`)).body.filters).toEqual({ sport: 'Soccer' });
    const patched = await elena.patch(`/lists/${made.body.id}`, { filters: { classYear: 2027 } });
    expect(patched.body.filters).toEqual({ classYear: 2027 });
    const bad = await elena.patch(`/lists/${made.body.id}`, { filters: { communityId: CARE } });
    expect(bad.status).toBe(400);
    const official = await elena.patch(`/lists/${made.body.id}`, {
      filters: { communityId: FIRST_GEN },
    });
    expect(official.status).toBe(200);
    // The deck of a community-filtered list only deals members who opted in to being found.
    const dealt = deckIds((await elena.get(`/lists/${made.body.id}/deck`)).body);
    expect(dealt).not.toContain(USERS.sam.id);
    expect(dealt.length).toBeGreaterThan(0);
  });
});
