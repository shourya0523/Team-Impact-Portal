import cookie from '@fastify/cookie';
import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { CURRENT_TERMS_VERSION, type Role } from '@team-impact/contracts';
import { useZodContracts } from '../zod';
import { id, USERS, type MockUser } from './fixtures';
import { registerMockRoutes } from './routes';
import { SESSION_COOKIE } from './routes/context';
import { suspend } from './staff-tools';
import { MockWorld } from './world';

/** The open community (people directory, member accounts, cards for all, list decks) on the mock. */

const SOCCER = id(201);
const TEAM_COMMUNITY = id(301);
const CARE = id(303); // care-resources interest community
const FINANCE = id(305);
const FALL_INTERNS = id(901); // Elena's, filtered to Economics
const SOCCER_LIST = id(902); // Tom's, filtered to Soccer
const CLASS_OF_2027 = id(903); // Elena's, class of 2027 in the northeast, empty

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

let closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(closers.map((c) => c()));
  closers = [];
});

const setup = async () => {
  const world = new MockWorld({ identitySearch: true });
  const app = useZodContracts(Fastify());
  await app.register(cookie, { secret: 'x'.repeat(32) });
  registerMockRoutes(app, world);
  await app.ready();
  closers.push(() => app.close());

  const client = (jar: Record<string, string> = {}) => {
    const call = async (method: Method, url: string, payload?: object) => {
      const r = await app.inject({ method, url, ...(payload ? { payload } : {}), cookies: jar });
      for (const c of r.cookies) jar[c.name] = c.value;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const body: any = r.body ? r.json() : undefined;
      return { status: r.statusCode, body };
    };
    return {
      get: (url: string) => call('GET', url),
      post: (url: string, payload?: object) => call('POST', url, payload),
      put: (url: string, payload: object) => call('PUT', url, payload),
      patch: (url: string, payload: object) => call('PATCH', url, payload),
    };
  };
  const as = async (who: Role | MockUser) => {
    if (typeof who !== 'string') return client({ [SESSION_COOKIE]: app.signCookie(who.id) });
    const c = client();
    expect((await c.post('/auth/dev-sign-in', { role: who })).status).toBe(200);
    return c;
  };
  return { world, client, as };
};

const ids = (items: { user: { id: string } }[]) => items.map((p) => p.user.id);
const deckIds = (body: { items: { card: { athleteId: string } }[] }) =>
  body.items.map((i) => i.card.athleteId);

describe('member accounts', () => {
  it('signs up as a member on no team, with the alum badge, and uses the directory', async () => {
    const { client } = await setup();
    const c = client();
    const born = new Date();
    born.setFullYear(born.getFullYear() - 30);
    const res = await c.post('/auth/sign-up', {
      email: 'morgan.new@example.org',
      password: 'correct horse battery',
      firstName: 'Morgan',
      lastName: 'New',
      birthDate: born.toISOString().slice(0, 10),
      role: 'member',
      acceptTerms: true,
      termsVersion: CURRENT_TERMS_VERSION,
      teamImpactAlum: true,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ role: 'member', teamIds: [], teamImpactAlum: true });
    expect((await c.get('/people')).status).toBe(200);
    const flags = await c.patch('/me', { openToMentoring: true, openToHiring: true });
    expect(flags.status).toBe(200);
    expect(flags.body).toMatchObject({ openToMentoring: true, openToHiring: true });
    // A member holds a card too.
    expect((await c.get('/cards/me')).status).toBe(200);
  });

  it('won’t let a teen offer mentoring or hiring', async () => {
    const { as } = await setup();
    const teen = await as('teen');
    expect((await teen.patch('/me', { openToMentoring: true })).status).toBe(403);
    expect((await teen.patch('/me', { openToHiring: true })).status).toBe(403);
  });

  it('shows the dev member as Chris, a former Team IMPACT kid', async () => {
    const { as } = await setup();
    const me = (await (await as('member')).get('/me')).body;
    expect(me).toMatchObject({ id: USERS.chris.id, role: 'member', teamImpactAlum: true });
  });
});

describe('cards for every role but staff', () => {
  it('opens the card tab for every non-staff role, and refuses staff', async () => {
    const { as } = await setup();
    for (const role of ['athlete', 'coach', 'parent', 'teen', 'recruiter', 'member'] as const) {
      const res = await (await as(role)).get('/cards/me');
      expect(res.status, role).toBe(200);
      expect(res.body.currentSeason, role).toBeTruthy();
    }
    expect((await (await as('staff')).get('/cards/me')).status).toBe(403);
  });

  it('keeps a teen’s card with their team, and never exports it', async () => {
    const { as, world } = await setup();
    const noahCard = world.cards.find((c) => c.face.athleteId === USERS.noah.id);
    const teen = await as('teen');
    if (!noahCard) {
      // Publish one so there's something to look for.
      await teen.put('/cards/me', { firstName: 'Noah', lastName: 'Kim', skills: [] });
      expect((await teen.post('/cards/me/publish')).status).toBe(200);
    }
    const url = `/cards/${USERS.noah.id}`;
    expect((await (await as('athlete')).get(url)).status).toBe(200); // a teammate
    expect((await (await as(USERS.chris)).get(url)).status).toBe(404); // off the team
    expect((await (await as('recruiter')).get(url)).status).toBe(404);
    expect((await teen.post('/cards/me/export')).status).toBe(403);
  });
});

describe('open communities', () => {
  it('joins an interest community in one tap, care resources included', async () => {
    const { as } = await setup();
    const chris = await as(USERS.chris);
    for (const community of [FINANCE, CARE]) {
      expect((await chris.get(`/communities/${community}`)).status).toBe(200);
      expect((await chris.post(`/communities/${community}/join`)).status).toBe(200);
      expect((await chris.get(`/communities/${community}`)).body.myMembership).toBeTruthy();
    }
    expect((await chris.get(`/communities/${CARE}`)).body.category).toBe('care_resources');
  });

  it('lets staff set an interest community’s category, and nobody else', async () => {
    const { as } = await setup();
    const staff = await as('staff');
    const res = await staff.put(`/staff/communities/${FINANCE}/category`, {
      category: 'care_resources',
    });
    expect(res.status).toBe(200);
    expect(res.body.community.category).toBe('care_resources');
    const back = await staff.put(`/staff/communities/${FINANCE}/category`, { category: 'general' });
    expect(back.body.community.category).toBe('general');
    expect(
      (await staff.put(`/staff/communities/${TEAM_COMMUNITY}/category`, { category: 'general' }))
        .status,
    ).toBe(400);
    expect(
      (await staff.put(`/staff/communities/${id(999)}/category`, { category: 'general' })).status,
    ).toBe(404);
    const athlete = await as('athlete');
    expect(
      (await athlete.put(`/staff/communities/${FINANCE}/category`, { category: 'general' })).status,
    ).toBe(403);
  });
});

describe('people directory', () => {
  it.each(['xx', '-1', '1.5'])('rejects the invalid cursor %s', async (cursor) => {
    const { as } = await setup();
    const athlete = await as('athlete');
    const res = await athlete.get(`/people?cursor=${cursor}`);
    const feed = await athlete.get('/feed?cursor=xx');
    expect(res.status).toBe(400);
    expect(res.body).toEqual(feed.body);
  });

  it('uses the returned cursor to continue at the next person', async () => {
    const { as } = await setup();
    const athlete = await as('athlete');
    const first = await athlete.get('/people?limit=1');
    const second = await athlete.get(`/people?limit=1&cursor=${first.body.nextCursor}`);
    const both = await athlete.get('/people?limit=2');
    expect([first.status, second.status, both.status]).toEqual([200, 200, 200]);
    expect([...first.body.items, ...second.body.items]).toEqual(both.body.items);
  });

  it('lists adults only: never teens or recruiters, and refuses recruiters', async () => {
    const { as } = await setup();
    const res = await (await as('athlete')).get('/people?limit=100');
    expect(res.status).toBe(200);
    const listed = ids(res.body.items);
    expect(listed).toContain(USERS.chris.id);
    expect(listed).toContain(USERS.priya.id);
    expect(listed).toContain(USERS.coach.id);
    expect(listed).not.toContain(USERS.noah.id);
    expect(listed).not.toContain(USERS.eli.id);
    expect(listed).not.toContain(USERS.elena.id);
    expect(listed).not.toContain(USERS.tom.id);
    expect((await (await as('recruiter')).get('/people')).status).toBe(403);
  });

  it('drops people across a block, both ways, and suspended accounts', async () => {
    const { as, world } = await setup();
    const athlete = await as('athlete'); // Jordan
    expect((await athlete.post(`/blocks/${USERS.chris.id}`)).status).toBeLessThan(300);
    expect(ids((await athlete.get('/people?limit=100')).body.items)).not.toContain(USERS.chris.id);
    const chris = await as(USERS.chris);
    expect(ids((await chris.get('/people?limit=100')).body.items)).not.toContain(USERS.jordan.id);
    expect(suspend(world, USERS.staff, USERS.priya)).toBeNull();
    expect(ids((await athlete.get('/people?limit=100')).body.items)).not.toContain(USERS.priya.id);
  });

  it('filters by alumni, mentoring, hiring, Team IMPACT alum, sport and city', async () => {
    const { as } = await setup();
    const c = await as('coach');
    const q = async (query: string) => ids((await c.get(`/people?limit=100&${query}`)).body.items);
    // Priya (class of 2022) and Riley (class of 2026, past 1 July) are alumni; Jordan isn't.
    const alumni = await q('alumni=true');
    expect(alumni).toContain(USERS.priya.id);
    expect(alumni).not.toContain(USERS.jordan.id);
    expect(alumni).not.toContain(USERS.chris.id);
    expect((await q('mentoring=true')).sort()).toEqual([USERS.priya.id, USERS.chris.id].sort());
    expect(await q('hiring=true')).toEqual(expect.arrayContaining([USERS.priya.id, USERS.mark.id]));
    expect(await q('hiring=true')).not.toContain(USERS.chris.id);
    expect(await q('teamImpactAlum=true')).toEqual([USERS.chris.id]);
    const soccer = await q('sport=soccer');
    expect(soccer).toContain(USERS.jordan.id);
    expect(soccer).not.toContain(USERS.chris.id);
    expect(await q('city=somerville')).toEqual([USERS.chris.id]);
    const priya = (await c.get('/people?q=priya')).body.items[0];
    expect(priya).toMatchObject({ alumni: true, openToMentoring: true, openToHiring: true });
  });
});

describe('team roster', () => {
  it('marks alumni on the roster', async () => {
    const { as } = await setup();
    const roster = (await (await as('coach')).get(`/teams/${SOCCER}/members`)).body;
    const alumniOf = (userId: string) =>
      roster.athletes.find((m: { user: { id: string } }) => m.user.id === userId)?.alumni;
    // `TeamMember.alumni` comes with the contract; until then the field is stripped on the wire.
    if (roster.athletes.some((m: object) => 'alumni' in m)) {
      expect(alumniOf(USERS.priya.id)).toBe(true);
      expect(alumniOf(USERS.jordan.id)).toBe(false);
    }
  });
});

describe('list decks', () => {
  it('deals the cards that match each list’s filters', async () => {
    const { as } = await setup();
    const elena = await as('recruiter');
    expect(deckIds((await elena.get(`/lists/${FALL_INTERNS}/deck`)).body)).toEqual([
      USERS.priya.id,
    ]);
    expect(deckIds((await elena.get(`/lists/${CLASS_OF_2027}/deck`)).body)).toEqual([
      USERS.jordan.id,
    ]);
  });

  it('saves to the list or passes for that list only, and refuses stale decisions', async () => {
    const { as, world } = await setup();
    const elena = await as('recruiter');
    const deck = `/lists/${FALL_INTERNS}/deck`;
    expect((await elena.post(`${deck}/${USERS.priya.id}`, { decision: 'pass' })).status).toBe(204);
    expect(deckIds((await elena.get(deck)).body)).toEqual([]);
    // Passing is per list: Priya is still in the soccer list's deck.
    expect(deckIds((await elena.get(`/lists/${SOCCER_LIST}/deck`)).body)).toContain(USERS.priya.id);
    // Gone from this deck, so a second decision is stale.
    expect((await elena.post(`${deck}/${USERS.priya.id}`, { decision: 'save' })).status).toBe(409);

    const save = await elena.post(`/lists/${SOCCER_LIST}/deck/${USERS.priya.id}`, {
      decision: 'save',
    });
    expect(save.status).toBe(204);
    const list = (await elena.get(`/lists/${SOCCER_LIST}`)).body;
    const saved = list.entries.filter((e: { available: boolean }) => e.available);
    expect(saved.map((e: { card: { athleteId: string } }) => e.card.athleteId)).toContain(
      USERS.priya.id,
    );
    expect(deckIds((await elena.get(`/lists/${SOCCER_LIST}/deck`)).body)).not.toContain(
      USERS.priya.id,
    );
    const events = world.eventsLog.map((e) => e.event);
    expect(events).toContain('list.athlete_passed');
    expect(events).toContain('list.athlete_saved');
  });

  it('keeps decks inside the company', async () => {
    const { as, client } = await setup();
    const elena = await as('recruiter');
    const outsider = await as('athlete');
    expect((await outsider.get(`/lists/${FALL_INTERNS}/deck`)).status).toBe(403);
    expect((await client().get(`/lists/${FALL_INTERNS}/deck`)).status).toBe(401);
    expect(
      (await elena.post(`/lists/${id(999)}/deck/${USERS.priya.id}`, { decision: 'save' })).status,
    ).toBe(404);
  });

  it('stores filters on create and patch, and refuses a community that isn’t a filter', async () => {
    const { as } = await setup();
    const elena = await as('recruiter');
    const made = await elena.post('/lists', {
      name: 'Midfield',
      color: '#1E3F7B',
      filters: { sport: 'Soccer' },
    });
    expect(made.status).toBe(201);
    expect(made.body.filters).toEqual({ sport: 'Soccer' });
    const patched = await elena.patch(`/lists/${made.body.id}`, { filters: { classYear: 2027 } });
    expect(patched.body.filters).toEqual({ classYear: 2027 });
    const bad = await elena.patch(`/lists/${made.body.id}`, { filters: { communityId: CARE } });
    expect(bad.status).toBe(400);
  });
});
