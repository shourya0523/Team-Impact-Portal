// The hard product rules (CLAUDE.md) over HTTP, on both backends (./backends.ts, ./README.md).
// Each block runs on the mock always and on the database once its areas are ported.
import { describe, expect, it } from 'vitest';
import type { Role } from '@team-impact/contracts';
import { buildApp } from '../app';
import { id, USERS } from '../mock/fixtures';
import { type Agent, describeBackends } from './backends';

const CARE = id(303); // care & resources interest community (once medical); Jordan and Lisa
const FIRST_GEN = id(304); // official interest community
const FINANCE = id(305); // interest, not official
const TEAM = id(301);
const CAPTAINS = id(307); // open interest community (once private)

const ids = (items: { id: string }[]) => items.map((i) => i.id);

describeBackends('session', 'session', (h) => {
  it('signs every role in as its fixture user', async () => {
    for (const role of [
      'staff',
      'coach',
      'athlete',
      'parent',
      'teen',
      'recruiter',
      'member',
    ] as const) {
      const me = await (await h.signInAs(role)).get('/me');
      expect(me.status, role).toBe(200);
      expect(me.body.role, role).toBe(role);
    }
  });

  it('refuses requests without a session', async () => {
    const res = await (await h.start()).anonymous().get('/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('unauthenticated');
  });
});

describe('mock API switch', () => {
  it('serves no mock routes unless asked', async () => {
    const app = await buildApp({ sessionSecret: 'x'.repeat(32), corsOrigins: [] });
    try {
      const res = await app.inject({ method: 'POST', url: '/auth/dev-sign-in', payload: {} });
      expect(res.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('tells the clients to show dev sign-in only on the mock API, whatever the flags say', async () => {
    const flags = { identitySearch: true, devSignIn: true };
    for (const mock of [true, false]) {
      const app = await buildApp({ sessionSecret: 'x'.repeat(32), corsOrigins: [], mock, flags });
      try {
        const res = await app.inject({ method: 'GET', url: '/config/flags' });
        expect(res.json().devSignIn, `mock: ${mock}`).toBe(mock);
      } finally {
        await app.close();
      }
    }
  });
});

describeBackends('recruiter', 'recruiter search', (h) => {
  it('returns only published, open-to-recruiting athletes', async () => {
    const res = await (await h.signInAs('recruiter')).get('/search/athletes');
    expect(res.status).toBe(200);
    const athletes = res.body.items.map((c: { athleteId: string }) => c.athleteId);
    // Jordan, Sam (current) and Priya (alumni). Riley isn't open, Ava isn't published.
    expect(athletes.sort()).toEqual([USERS.jordan.id, USERS.sam.id, USERS.priya.id].sort());
  });

  it('never returns a child or teen, and never a contact detail', async () => {
    const res = await (await h.signInAs('recruiter')).get('/search/athletes');
    expect(res.text).not.toContain(USERS.noah.id);
    expect(res.text).not.toContain('Mateo');
    expect(res.text).not.toContain('@');
  });

  it('filters by an official community, only for members who opted in, and logs it', async () => {
    const res = await (
      await h.signInAs('recruiter')
    ).get(`/search/athletes?communityId=${FIRST_GEN}`);
    expect(res.status).toBe(200);
    const athletes = res.body.items.map((c: { athleteId: string }) => c.athleteId);
    // Sam is a member but didn't opt in.
    expect(athletes.sort()).toEqual([USERS.jordan.id, USERS.priya.id].sort());
  });

  h.itNeeds(['staff'])('logs every identity search with recruiter, company and time', async () => {
    const recruiter = await h.signInAs('recruiter');
    await recruiter.get(`/search/athletes?communityId=${FIRST_GEN}`);
    await recruiter.get('/search/athletes?major=economics');
    const staff = await recruiter.app.signInAs('staff');
    const log = await staff.get('/staff/identity-searches');
    expect(log.body).toHaveLength(1);
    expect(log.body[0]).toMatchObject({
      recruiter: { id: USERS.elena.id },
      company: { name: 'Northbeam Capital' },
      community: { id: FIRST_GEN },
    });
  });

  it('never filters by a team or unofficial community, care & resources or not', async () => {
    const recruiter = await h.signInAs('recruiter');
    for (const communityId of [CARE, TEAM, FINANCE]) {
      expect((await recruiter.get(`/search/athletes?communityId=${communityId}`)).status).toBe(400);
    }
  });

  it('turns the community filter off with the flag, and nothing else', async () => {
    const flags = { identitySearch: false };
    const recruiter = await h.signInAs('recruiter', { flags });
    expect((await recruiter.get(`/search/athletes?communityId=${FIRST_GEN}`)).status).toBe(400);
    // Jordan, Sam and Priya (an alum, still on the soccer team).
    expect((await recruiter.get('/search/athletes?sport=soccer')).body.items).toHaveLength(3);
  });

  it('is for recruiters only', async () => {
    expect((await (await h.signInAs('athlete')).get('/search/athletes')).status).toBe(403);
  });
});

// GET /cards/:id is served by the recruiter area (mock/routes/recruiter.ts).
describeBackends('recruiter', 'cards and contacts', (h) => {
  it('shows recruiters only the contacts shared with recruiters', async () => {
    const recruiter = await h.signInAs('recruiter');
    const card = await recruiter.get(`/cards/${USERS.jordan.id}`);
    expect(card.body.contact).toEqual({
      email: USERS.jordan.email,
      linkedinUrl: 'https://www.linkedin.com/in/jordan-lee',
    });
    expect((await recruiter.get(`/cards/${USERS.riley.id}`)).status).toBe(404);
  });

  it('shows parents the family set, and teens no contact details at all', async () => {
    const parent = await h.signInAs('parent');
    expect((await parent.get(`/cards/${USERS.jordan.id}`)).body.contact).toEqual({
      email: USERS.jordan.email,
    });
    const teen = await h.signInAs('teen');
    expect((await teen.get(`/cards/${USERS.jordan.id}`)).body.contact).toEqual({});
  });

  it('hides unpublished cards from everyone but the athlete', async () => {
    expect((await (await h.signInAs('coach')).get(`/cards/${USERS.ava.id}`)).status).toBe(404);
  });
});

describeBackends('communities', 'communities', (h) => {
  it('shows everyone, teens and recruiters included, a care & resources community', async () => {
    for (const role of ['teen', 'recruiter', 'coach'] as const) {
      const u = await h.signInAs(role);
      expect(ids((await u.get('/communities')).body), role).toContain(CARE);
      const care = await u.get(`/communities/${CARE}`);
      expect(care.status, role).toBe(200);
      expect(care.body).toMatchObject({ kind: 'interest', category: 'care_resources' });
    }
  });

  it('lets anyone join a care & resources community in one tap, teens and recruiters too', async () => {
    for (const role of ['teen', 'recruiter'] as const) {
      const u = await h.signInAs(role);
      const joined = await u.post(`/communities/${CARE}/join`, {});
      expect(joined.status, role).toBe(200);
      expect(joined.body.myMembership, role).not.toBeNull();
      expect(joined.body).not.toHaveProperty('myJoinRequest');
      expect(joined.body).not.toHaveProperty('private');
    }
  });

  h.itNeeds(['community-members'])('lists the members of every interest community', async () => {
    // Lists are for members; every interest community has them, care & resources included.
    const jordan = await h.signInAs('athlete');
    for (const c of [CARE, CAPTAINS]) {
      const res = await jordan.get(`/communities/${c}/members`);
      expect(res.status).toBe(200);
      expect(res.body.map((m: { user: { id: string } }) => m.user.id)).toContain(USERS.jordan.id);
    }
  });

  it('shows recruiters every visible interest community, but never a team’s', async () => {
    const recruiter = await h.signInAs('recruiter');
    const listed = ids((await recruiter.get('/communities')).body);
    expect(listed).toEqual(expect.arrayContaining([id(302), FIRST_GEN, FINANCE, CARE, CAPTAINS]));
    expect(listed).not.toContain(TEAM);
  });

  it('never lets a recruiter post, comment or rally, even in a community they joined', async () => {
    const recruiter = await h.signInAs('recruiter');
    expect((await recruiter.post(`/communities/${FIRST_GEN}/join`, {})).status).toBe(200);
    expect(
      (await recruiter.post(`/communities/${FIRST_GEN}/posts`, { text: 'Hiring!' })).status,
    ).toBe(403);
    expect((await recruiter.post(`/posts/${id(403)}/comments`, { text: 'Hi' })).status).toBe(403);
    expect((await recruiter.post(`/posts/${id(403)}/rally`, {})).status).toBe(403);
  });

  it('keeps the team community to its members and families', async () => {
    const member = await h.signInAs('member');
    expect(ids((await member.get('/communities')).body)).not.toContain(TEAM);
    const parent = await h.signInAs('parent');
    expect(ids((await parent.get('/communities')).body)).toContain(TEAM);
  });

  it('shows members their care & resources community’s posts in the home feed', async () => {
    // Lisa started the community and posted in it.
    const member = await h.signInAs('parent');
    expect((await member.get('/feed')).text).toContain('sent meals');
    // The coach isn't a member, so it isn't in their home feed.
    const coach = await h.signInAs('coach');
    expect((await coach.get('/feed')).text).not.toContain('sent meals');
  });

  it('lets anyone find an interest community and join it in one tap to read it', async () => {
    const outsider = await h.signInAs('teen');
    expect(ids((await outsider.get('/communities')).body)).toContain(CAPTAINS);
    expect((await outsider.get(`/communities/${CAPTAINS}/posts`)).body.items).toEqual([]);
    const joined = await outsider.post(`/communities/${CAPTAINS}/join`, {});
    expect(joined.status).toBe(200);
    expect(joined.body.myMembership).not.toBeNull();
    expect((await outsider.get('/feed')).text).toContain('leadership meeting');
  });

  it('has no join requests for communities', async () => {
    const coach = await h.signInAs('coach');
    expect((await coach.get(`/communities/${CAPTAINS}/requests`)).status).toBe(404);
  });

  it('puts the team first and shows only approved posts', async () => {
    const athlete = await h.signInAs('athlete');
    const feed = (await athlete.get('/feed')).body.items as { community: { kind: string } }[];
    expect(feed[0]?.community.kind).toBe('team');
    expect(JSON.stringify(feed)).not.toContain('$5,000');
  });

  it('orders every home feed by the pilot ranking (team weighted highest)', async () => {
    // Fixture posts by number (fixtures.ts), ranked by PILOT_RANKING (mock/feed.ts). The team posts
    // (401, 406: newest, team weight 4) lead; 401 and 406 tie, so the higher id goes first.
    // Team Impact's 402 is a day older and weighted 1, but its 48 rallies lift it above the
    // other communities' 3-rally posts (weight 1.5), which then follow newest first.
    const expected: Record<string, number[]> = {
      athlete: [406, 401, 402, 408, 403, 404, 405], // care & resources ranks like any other
      parent: [406, 401, 402, 404],
      teen: [406, 401, 402, 403, 405],
      coach: [406, 401, 402, 408, 403, 405],
      recruiter: [402, 403, 405], // Team Impact and official First Gen
      member: [402, 407], // their own held post shows, but has no rallies yet
      staff: [402],
    };
    for (const [role, posts] of Object.entries(expected)) {
      const u = await h.signInAs(role as Role);
      expect(ids((await u.get('/feed')).body.items), role).toEqual(posts.map(id));
    }
  });

  it('orders a community feed by the same ranking', async () => {
    const athlete = await h.signInAs('athlete');
    expect(ids((await athlete.get(`/communities/${FIRST_GEN}/posts`)).body.items)).toEqual(
      [403, 405].map(id),
    );
  });

  it('shows a care & resources community’s posts in its own feed, like any other', async () => {
    const member = await h.signInAs('parent');
    expect((await member.get(`/communities/${CARE}/posts`)).text).toContain('sent meals');
    const coach = await h.signInAs('coach'); // not a member yet
    expect((await coach.get(`/communities/${CARE}/posts`)).body.items).toEqual([]);
    expect((await coach.post(`/communities/${CARE}/join`, {})).status).toBe(200);
    expect((await coach.get(`/communities/${CARE}/posts`)).text).toContain('sent meals');
  });

  it('lets people join interest communities, but never a team they aren’t on', async () => {
    const coach = await h.signInAs('coach');
    const joined = await coach.post(`/communities/${FINANCE}/join`, {});
    expect(joined.status).toBe(200);
    expect(joined.body.myMembership).toMatchObject({ recruiterSearchOptIn: false });
    expect((await coach.post(`/communities/${TEAM}/join`, {})).status).toBe(403);
    const member = await h.signInAs('member');
    expect((await member.post(`/communities/${TEAM}/join`, {})).status).not.toBe(200);
  });

  h.itNeeds(['recruiter'])(
    'makes an athlete findable only in official communities they belong to',
    async () => {
      const athlete = await h.signInAs('athlete');
      const off = await athlete.put(`/communities/${FIRST_GEN}/membership`, {
        recruiterSearchOptIn: false,
      });
      expect(off.status).toBe(200);
      expect(off.body.myMembership.recruiterSearchOptIn).toBe(false);
      const unofficial = await athlete.put(`/communities/${FINANCE}/membership`, {
        recruiterSearchOptIn: true,
      });
      expect(unofficial.status).toBe(400);
      // Turning it off drops Jordan from the identity search straight away.
      const recruiter = await athlete.app.signInAs('recruiter');
      const res = await recruiter.get(`/search/athletes?communityId=${FIRST_GEN}`);
      expect(res.text).not.toContain(USERS.jordan.id);
    },
  );

  h.itNeeds(['staff'])(
    'lets staff mark interest communities official, and nothing else',
    async () => {
      const staff = await h.signInAs('staff');
      const ok = await staff.put(`/staff/communities/${FINANCE}/official`, { official: true });
      expect(ok.status).toBe(200);
      expect(ok.body.community.official).toBe(true);
      // Care & resources is a category like any other: it can be official too.
      const care = await staff.put(`/staff/communities/${CARE}/official`, { official: true });
      expect(care.status).toBe(200);
      expect(care.body.community).toMatchObject({ category: 'care_resources', official: true });
      // Held for review: can't become a recruiter filter yet.
      const held = await staff.put(`/staff/communities/${id(306)}/official`, { official: true });
      expect(held.status).toBe(400);
      for (const target of [TEAM, id(302)]) {
        const res = await staff.put(`/staff/communities/${target}/official`, { official: true });
        expect(res.status).toBe(400);
      }
    },
  );
});

describeBackends('communities', 'feed pages', (h) => {
  /** Every page of `url`, two at a time over HTTP, joined back together. */
  const walk = async (u: Agent, url: string, max: number) => {
    const items: string[] = [];
    let cursor: string | null = null;
    for (let pages = 1; ; pages++) {
      const q = new URLSearchParams({ limit: '2', ...(cursor ? { cursor } : {}) });
      const { body } = await u.get(`${url}?${q}`);
      items.push(...ids(body.items));
      cursor = body.nextCursor;
      if (!cursor) return items;
      if (pages > max + 1) throw new Error('paging never ended');
    }
  };

  it('walks both feeds page by page to the same posts as one big page', async () => {
    const athlete = await h.signInAs('athlete');
    for (const url of ['/feed', `/communities/${FIRST_GEN}/posts`]) {
      const all = ids((await athlete.get(`${url}?limit=100`)).body.items);
      expect(await walk(athlete, url, all.length), url).toEqual(all);
    }
  });

  it('answers 400 for a cursor it didn’t issue, or one from another feed', async () => {
    const athlete = await h.signInAs('athlete');
    for (const url of ['/feed?cursor=nope', `/communities/${TEAM}/posts?cursor=nope`]) {
      const res = await athlete.get(url);
      expect(res.status, url).toBe(400);
      expect(res.body.error.code).toBe('bad_request');
    }
    const home = (await athlete.get('/feed?limit=1')).body.nextCursor;
    const q = new URLSearchParams({ cursor: home });
    expect((await athlete.get(`/communities/${TEAM}/posts?${q}`)).status).toBe(400);
  });

  h.itNeeds(['posts'])('pages 20 by default, allows up to 100, and refuses 0 or 101', async () => {
    const coach = await h.signInAs('coach');
    // Twenty held posts: the coach sees their own, so the coach's feeds grow past 20.
    for (let n = 1; n <= 20; n++) {
      expect((await coach.post(`/communities/${TEAM}/posts`, { text: `Drill ${n}` })).status).toBe(
        201,
      );
    }
    const home = (await coach.get('/feed?limit=100')).body.items.length;
    const team = (await coach.get(`/communities/${TEAM}/posts?limit=100`)).body.items.length;
    expect([home, team]).toEqual([26, 22]);

    for (const url of ['/feed', `/communities/${TEAM}/posts`]) {
      const first = (await coach.get(url)).body;
      expect(first.items, url).toHaveLength(20);
      expect(first.nextCursor, url).not.toBeNull();
      expect((await coach.get(`${url}?limit=100`)).body.nextCursor, url).toBeNull();
      for (const limit of [0, 101]) {
        expect((await coach.get(`${url}?limit=${limit}`)).status, `${url} limit ${limit}`).toBe(
          400,
        );
      }
    }
  });

  it('answers 404, not 400, when the reader can’t see the community at all', async () => {
    const teen = await h.signInAs('teen');
    expect((await teen.get(`/communities/${id(306)}/posts?cursor=nope`)).status).toBe(404);
    const recruiter = await h.signInAs('recruiter');
    expect((await recruiter.get(`/communities/${TEAM}/posts?cursor=nope`)).status).toBe(404);
  });
});

describeBackends('staff', 'staff pages', (h) => {
  it('gives staff the teams, companies and moderation pages, and no one else', async () => {
    const staff = await h.signInAs('staff');
    for (const url of ['/staff/teams', '/staff/companies', '/staff/moderation/tickets']) {
      expect((await staff.get(url)).status, url).toBe(200);
    }
    const coach = await h.signInAs('coach');
    expect((await coach.get('/staff/teams')).status).toBe(403);
  });
});

describeBackends('join', 'join flow', (h) => {
  h.itNeeds(['session'])('walks a newcomer through the join flow once', async () => {
    const newcomer = await h.signInAs('athlete', { newcomer: true });
    expect((await newcomer.get('/me')).body.teamIds).toEqual([]);
    const payload = { role: 'athlete', teamId: id(201), classYear: 2029 };
    const first = await newcomer.post('/join-requests', payload);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ status: 'pending', requester: { id: USERS.leo.id } });
    expect((await newcomer.post('/join-requests', payload)).status).toBe(409);
  });

  it('takes a join request for a live team, as the account’s own role', async () => {
    const teen = await h.signInAs('teen');
    const colleges = (await teen.get('/colleges')).body as { id: string; name: string }[];
    const tufts = colleges.find((c) => c.name === 'Tufts University')!;
    const teams = (await teen.get(`/teams?collegeId=${tufts.id}`)).body as { id: string }[];
    // Live teams only: lacrosse is still waiting on its first coach.
    expect(teams.map((t) => t.id)).toEqual([id(201), id(210)]);
    // Already on it.
    expect((await teen.post('/join-requests', { role: 'teen', teamId: teams[0]!.id })).status).toBe(
      409,
    );
    const asAthlete = { role: 'athlete', teamId: teams[0]!.id, classYear: 2029 };
    expect((await teen.post('/join-requests', asAthlete)).status).toBe(400);
  });
});

// Profiles and Impact Cards (profiles, cards areas; the recruiter-side card reads are above).
describeBackends(['profiles', 'cards'], 'profiles and cards', (h) => {
  const MATEO = id(150); // Lisa's child, on the team

  it('shows child profiles to their team and family only, and gives them no card or export', async () => {
    for (const role of ['parent', 'coach', 'athlete', 'teen'] as const) {
      const res = await (await h.signInAs(role)).get(`/profiles/${MATEO}`);
      expect(res.status, role).toBe(200);
      expect(res.body.kind).toBe('child');
    }
    for (const role of ['recruiter', 'staff', 'member'] as const) {
      const res = await (await h.signInAs(role)).get(`/profiles/${MATEO}`);
      expect(res.status, role).toBe(404);
      expect(res.text).not.toContain('Mateo');
    }
    // A parent's card is their own (open community §3): nothing on it is the child's.
    const lisa = await h.signInAs('parent');
    const card = await lisa.get('/cards/me');
    expect(card.status).toBe(200);
    expect(card.text).not.toContain('Mateo');
    // Staff hold no card at all.
    const staff = await h.signInAs('staff');
    expect((await staff.get('/cards/me')).status).toBe(403);
    expect((await staff.post('/cards/me/export')).status).toBe(403);
  });

  it('never shows teens an athlete’s contact details, and shows teens only to their team', async () => {
    const noah = await h.signInAs('teen');
    for (const athlete of [USERS.jordan, USERS.sam]) {
      const res = await noah.get(`/profiles/${athlete.id}`);
      expect(res.status).toBe(200);
      expect(res.body.contact).toEqual({});
      expect(res.text).not.toContain(athlete.email);
    }
    const jordan = await noah.app.signInAs('athlete');
    const teen = await jordan.get(`/profiles/${USERS.noah.id}`);
    expect(teen.status).toBe(200);
    expect(teen.body).not.toHaveProperty('contact');
    for (const who of ['recruiter', 'member'] as const) {
      expect((await (await noah.app.signInAs(who)).get(`/profiles/${USERS.noah.id}`)).status).toBe(
        404,
      );
    }
    expect((await noah.put('/me/settings', { openToRecruiting: true })).status).toBe(403);
  });

  it('shows a teen’s card to their own team only, and never exports it', async () => {
    const noah = await h.signInAs('teen');
    expect((await noah.put('/cards/me', { lookingFor: 'Game-day buddies' })).status).toBe(200);
    expect((await noah.post('/cards/me/publish')).status).toBe(200);
    expect((await noah.post('/cards/me/export')).status).toBe(403);
    // Sam is on Noah's team; Chris (a member) and Elena (a recruiter) aren't.
    const sam = await noah.app.signInAs(USERS.sam);
    expect((await sam.get(`/cards/${USERS.noah.id}`)).status).toBe(200);
    for (const who of ['recruiter', 'member'] as const) {
      const viewer = await noah.app.signInAs(who);
      expect((await viewer.get(`/cards/${USERS.noah.id}`)).status, who).toBe(404);
      expect((await viewer.get(`/profiles/${USERS.noah.id}`)).text, who).not.toContain('Game-day');
    }
  });

  it('keeps health details out of the card, and a resume reading until it is confirmed', async () => {
    const jordan = await h.signInAs('athlete');
    const lookingFor = 'Finance internship. I manage type 1 diabetes.';
    const refused = await jordan.put('/cards/me', { lookingFor });
    expect(refused.status).toBe(400);
    expect(refused.text).toContain('Please leave out health details');
    const read = await jordan.post('/cards/me/resume', {
      fileName: 'resume.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 20_000,
      text: `Major: Underwater Basketry\nLooking for: ${lookingFor}`,
    });
    expect(read.status).toBe(200);
    expect(read.text).not.toContain('diabetes');
    const sam = await jordan.app.signInAs(USERS.sam);
    expect((await sam.get(`/profiles/${USERS.jordan.id}`)).text).not.toContain('Basketry');
    const confirm = await jordan.post('/cards/me/resume/confirm', {
      draftId: read.body.id,
      fields: { lookingFor },
    });
    expect(confirm.status).toBe(400);
  });

  it('holds a card to three experience entries', async () => {
    const jordan = await h.signInAs('athlete');
    const entry = (role: string) => ({ role, organization: 'Lowell', period: '2025' });
    const four = [entry('A'), entry('B'), entry('C'), entry('D')];
    expect((await jordan.put('/cards/me', { experience: four })).status).toBe(400);
    expect((await jordan.put('/cards/me', { experience: four.slice(0, 3) })).status).toBe(200);
  });
});
