import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type FeatureFlags, NOTIFICATION_KINDS, type Role } from '@team-impact/contracts';
import { buildApp } from '../app';
import type { Area } from '../routes';
import { agentFor } from '../test/agents';
import { futureEventStart } from '../test/events';
import { type Agent, describeBackends, type Harness } from '../test/backends';
import type { ZodApp } from '../zod';
import { ALLOWED } from '../moderation';
import { announce, canReceive, commentsFor, DEFAULT_PREFS, notify } from './activity';
import { id, type MockUser, USERS } from './fixtures';
import { suspend, warn } from './staff-tools';
import { removeMember } from './team';
import { MockWorld } from './world';

const TEAM = id(301);
const TEAM_IMPACT = id(302);
const CARE = id(303); // care & resources interest, Lisa made it; Lisa and Jordan are in it
const FIRST_GEN = id(304); // official interest; Jordan made it, Priya opted in to recruiter search
const FINANCE = id(305); // open interest, Priya made it
const CAPTAINS = id(307); // open interest, the coach made it; the coach and Jordan are in it
const COACH_POST = id(401); // approved, in the team community
const SAM_POST = id(403); // approved, in First Gen
const HOME_GAME = id(501); // approved, the soccer team's, the coach hosts it
const FAMILY_NIGHT = id(502); // approved, Team Impact's

let close: (() => Promise<void>) | undefined;
afterEach(() => close?.());

const AREAS = [
  'communities',
  'community-create',
  'community-members',
  'posts',
  'events',
] as const satisfies readonly Area[];

/** The backend the running block is on (set by `describeBackends` below). */
let h: Harness;

/**
 * A fresh fixture world on the running backend; `as(role)` signs a fixture user in, so several
 * people can act on the same world. `seeded` (a world built by hand) is mock-only.
 */
const world = async (flags?: FeatureFlags, seeded?: MockWorld) => {
  if (seeded) {
    const app = await buildApp({
      sessionSecret: 'x'.repeat(32),
      corsOrigins: [],
      mock: true,
      flags,
      world: seeded,
    });
    close = () => app.close();
    return {
      as: (who: Role | MockUser) => {
        if (typeof who !== 'string') throw new Error('seeded worlds sign in by role');
        return devSignIn(app, who);
      },
    };
  }
  const app = await h.start(flags ? { flags } : {});
  return { as: (who: Role | MockUser) => app.signInAs(who) };
};

/** Dev sign-in on a hand-seeded mock app. */
const devSignIn = async (app: ZodApp, role: Role) => {
  const agent = agentFor(app);
  expect((await agent.post('/auth/dev-sign-in', { role })).status).toBe(200);
  return agent;
};

type Client = Agent;

const ids = (items: { id: string }[]) => items.map((i) => i.id);

const SOCCER = id(201);

/** Basketball (live, with no community in the fixtures) gets one, with the coach and Lisa on it. */
const addBasketball = (w: MockWorld) => {
  const basketball = {
    id: id(309),
    kind: 'team' as const,
    teamId: id(210),
    name: "Tufts Women's Basketball",
    about: 'The team, its families and coaches.',
    moderation: 'approved' as const,
    createdAt: '2026-10-01T12:00:00.000Z',
    members: [],
  };
  w.communities.push(basketball);
  for (const u of [USERS.coach, USERS.lisa]) {
    w.teamMembers.push({
      teamId: basketball.teamId,
      userId: u.id,
      joinedVia: 'join_request',
      joinedAt: '2026-10-02T12:00:00.000Z',
      addedById: null,
    });
  }
  return basketball;
};

/** Staff keep (approve) whatever ticket holds `targetId`. */
const approve = async (staff: Client, targetId: string) => {
  const tickets = await staff.get('/staff/moderation/tickets');
  const ticket = tickets.body.find(
    (t: { target: { id: string }; status: string }) =>
      t.target.id === targetId && t.status === 'open',
  );
  expect(ticket, 'held for review').toBeTruthy();
  expect(ticket.reportCount).toBe(0);
  const res = await staff.post(`/staff/moderation/tickets/${ticket.id}/resolve`, {
    resolution: 'dismiss',
  });
  expect(res.status).toBe(200);
};

describeBackends(AREAS, 'activity', (harness) => {
  beforeAll(() => {
    h = harness;
  });

  describe('posts: held for moderation (P5)', () => {
    harness.itNeeds(['staff'])(
      'keeps a new post out of every feed until staff approve it',
      async () => {
        const { as } = await world();
        const athlete = await as('athlete');
        const coach = await as('coach');
        const created = await athlete.post(`/communities/${TEAM}/posts`, { text: 'Lift at 6?' });
        expect(created.status).toBe(201);
        expect(created.body.moderation).toBe('in_review');

        // The author sees it, marked as waiting; nobody else does.
        expect(ids((await athlete.get('/feed')).body.items)).toContain(created.body.id);
        expect(ids((await coach.get('/feed')).body.items)).not.toContain(created.body.id);
        expect(ids((await coach.get(`/communities/${TEAM}/posts`)).body.items)).not.toContain(
          created.body.id,
        );
        expect((await coach.get(`/posts/${created.body.id}`)).status).toBe(404);

        await approve(await as('staff'), created.body.id);
        expect(ids((await coach.get('/feed')).body.items)).toContain(created.body.id);
      },
    );

    harness.itNeeds(['staff'])(
      'removes a post for its author too when staff take it down',
      async () => {
        const { as } = await world();
        const athlete = await as('athlete');
        const staff = await as('staff');
        const created = await athlete.post(`/communities/${TEAM}/posts`, { text: 'Hello' });
        const tickets = (await staff.get('/staff/moderation/tickets')).body;
        const ticket = tickets.find(
          (t: { target: { id: string } }) => t.target.id === created.body.id,
        );
        await staff.post(`/staff/moderation/tickets/${ticket.id}/resolve`, {
          resolution: 'remove',
        });
        expect(ids((await athlete.get('/feed')).body.items)).not.toContain(created.body.id);
      },
    );

    it('never lets a recruiter or a parent post', async () => {
      const { as } = await world();
      const recruiter = await as('recruiter');
      expect((await recruiter.post(`/communities/${FIRST_GEN}/posts`, { text: 'Hi' })).status).toBe(
        403,
      );
      expect(
        (await recruiter.post(`/communities/${TEAM_IMPACT}/posts`, { text: 'Hi' })).status,
      ).toBe(403);
      const parent = await as('parent');
      expect((await parent.post(`/communities/${TEAM}/posts`, { text: 'Hi' })).status).toBe(403);
    });

    it('lets a teen post only in their team community', async () => {
      const { as } = await world();
      const teen = await as('teen');
      expect((await teen.post(`/communities/${TEAM}/posts`, { text: 'Go Jumbos' })).status).toBe(
        201,
      );
      expect((await teen.post(`/communities/${FIRST_GEN}/posts`, { text: 'Hi' })).status).toBe(403);
      expect((await teen.post(`/communities/${TEAM_IMPACT}/posts`, { text: 'Hi' })).status).toBe(
        403,
      );
      // Care & resources communities are open to teens, but teens only post in their team's.
      expect((await teen.post(`/communities/${CARE}/posts`, { text: 'Hi' })).status).toBe(403);
    });

    it('needs membership: no posting into an interest community from outside', async () => {
      const { as } = await world();
      const jordan = await as('athlete'); // in Captains, not in Finance
      expect((await jordan.post(`/communities/${FINANCE}/posts`, { text: 'Hi' })).status).toBe(403);
      expect((await jordan.post(`/communities/${CAPTAINS}/posts`, { text: 'Hi' })).status).toBe(
        201,
      );
    });

    harness.itNeeds(['staff', 'notifications'])(
      'publishes a staff post in Team Impact as a plain post, and tells nobody',
      async () => {
        const { as } = await world();
        const staff = await as('staff');
        const created = await staff.post(`/communities/${TEAM_IMPACT}/posts`, {
          text: 'Applications for spring draft day are open.',
        });
        expect(created.body).toMatchObject({
          kind: 'post',
          official: false,
          moderation: 'approved',
        });
        // Staff content is exempt from screening: no ticket.
        const tickets = (await staff.get('/staff/moderation/tickets')).body;
        expect(ids(tickets.map((t: { target: { id: string } }) => t.target))).not.toContain(
          created.body.id,
        );
        for (const role of ['teen', 'recruiter'] as const) {
          const reader = await as(role);
          expect(ids((await reader.get('/feed')).body.items), role).toContain(created.body.id);
          expect((await reader.get('/notifications')).body.items, role).toEqual([]);
        }
      },
    );

    it('never makes an announcement from anyone else’s post in Team Impact', async () => {
      const { as } = await world();
      const athlete = await as('athlete');
      const created = await athlete.post(`/communities/${TEAM_IMPACT}/posts`, {
        text: 'Who’s going to the gala?',
      });
      expect(created.body).toMatchObject({
        kind: 'post',
        official: false,
        moderation: 'in_review',
      });
    });

    it('keeps an image link on the post', async () => {
      const { as } = await world();
      const coach = await as('coach');
      const url = 'https://cdn.example.org/team.jpg';
      const created = await coach.post(`/communities/${TEAM}/posts`, {
        text: 'Team',
        imageUrl: url,
      });
      expect(created.body.imageUrl).toBe(url);
      const bad = await coach.post(`/communities/${TEAM}/posts`, {
        text: 'x',
        imageUrl: 'javascript:alert(1)',
      });
      expect(bad.status).toBe(400);
    });
  });

  describe('staff: published at once, no review queue', () => {
    const READERS: Role[] = ['coach', 'athlete', 'parent', 'teen', 'recruiter', 'member'];
    const openTickets = async (staff: Client, targetId: string) =>
      (await staff.get('/staff/moderation/tickets')).body.filter(
        (t: { target: { id: string }; status: string }) =>
          t.target.id === targetId && t.status === 'open',
      );

    harness.itNeeds(['staff', 'staff-admin', 'notifications'])(
      'puts a portal announcement in every role’s feed and notifications',
      async () => {
        const { as } = await world();
        const staff = await as('staff');
        const res = await staff.post('/staff/announcements', {
          text: 'Draft day applications are open.',
          sendPush: false,
        });
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({
          kind: 'announcement',
          official: true,
          moderation: 'approved',
        });
        expect(await openTickets(staff, res.body.id)).toEqual([]);
        for (const role of READERS) {
          const reader = await as(role);
          expect(ids((await reader.get('/feed')).body.items), role).toContain(res.body.id);
          const notes = (await reader.get('/notifications')).body.items;
          expect(notes[0], role).toMatchObject({
            kind: 'announcement',
            actor: null,
            target: { kind: 'post', id: res.body.id },
          });
        }
        // The author isn't told about their own announcement.
        expect((await staff.get('/notifications')).body.items).toEqual([]);
      },
    );

    harness.itNeeds(['staff'])(
      'publishes a staff post outside Team Impact as a plain post',
      async () => {
        const { as } = await world();
        const staff = await as('staff');
        const athlete = await as('athlete');
        expect((await staff.post(`/communities/${FINANCE}/join`)).status).toBe(200);
        expect((await athlete.post(`/communities/${FINANCE}/join`)).status).toBe(200);
        const created = await staff.post(`/communities/${FINANCE}/posts`, {
          text: 'Resume clinic',
        });
        expect(created.body).toMatchObject({
          kind: 'post',
          official: false,
          moderation: 'approved',
        });
        expect(await openTickets(staff, created.body.id)).toEqual([]);
        expect(ids((await athlete.get(`/communities/${FINANCE}/posts`)).body.items)).toContain(
          created.body.id,
        );
      },
    );

    harness.itNeeds(['staff', 'notifications'])(
      'publishes a staff comment at once and tells the post’s author',
      async () => {
        const { as } = await world();
        const staff = await as('staff');
        const athlete = await as('athlete');
        const coach = await as('coach');
        const post = await athlete.post(`/communities/${TEAM_IMPACT}/posts`, {
          text: 'First game!',
        });
        await approve(staff, post.body.id);

        const created = await staff.post(`/posts/${post.body.id}/comments`, { text: 'Go Jumbos' });
        expect(created.status).toBe(201);
        expect(created.body.moderation).toBe('approved');
        expect(await openTickets(staff, created.body.id)).toEqual([]);
        expect(ids((await coach.get(`/posts/${post.body.id}/comments`)).body)).toContain(
          created.body.id,
        );
        expect((await coach.get(`/posts/${post.body.id}`)).body.commentCount).toBe(1);
        expect((await athlete.get('/notifications')).body.items[0]).toMatchObject({
          kind: 'reply',
          target: { kind: 'post', id: post.body.id },
        });

        // Everyone else's comments are still held.
        const held = await coach.post(`/posts/${post.body.id}/comments`, { text: 'Nice' });
        expect(held.body.moderation).toBe('in_review');
        expect(await openTickets(staff, held.body.id)).toHaveLength(1);
      },
    );

    harness.itNeeds(['notifications', 'team'])(
      'drops a teen’s reply notification from the list once they leave the team',
      async () => {
        const app = await h.start({ screen: async () => ALLOWED });
        const teen = await app.signInAs('teen');
        const coach = await app.signInAs('coach');
        const comment = await teen.post(`/posts/${COACH_POST}/comments`, { text: 'See you there' });
        expect(comment.status).toBe(201);
        expect(comment.body.moderation).toBe('approved');
        const before = await coach.get('/notifications');
        expect(before.status).toBe(200);
        expect(before.text).toContain(USERS.noah.id);

        expect((await coach.delete(`/teams/${SOCCER}/members/${USERS.noah.id}`)).status).toBe(200);
        const after = await coach.get('/notifications');
        expect(after.status).toBe(200);
        expect(after.text).not.toContain(USERS.noah.id);
        expect(after.text).not.toContain('Noah');
        expect(after.body.unreadCount).toBe(before.body.unreadCount - 1);
      },
    );

    harness.itNeeds(['staff', 'notifications', 'team'])(
      'never names a teen to their old team in a reply notification',
      async () => {
        const { as } = await world();
        const teen = await as('teen');
        const held = await teen.post(`/posts/${COACH_POST}/comments`, { text: 'See you there' });
        expect(held.status).toBe(201);
        expect(held.body.moderation).toBe('in_review');
        // The coach takes Noah off the team while his comment waits for review.
        const coach = await as('coach');
        expect((await coach.delete(`/teams/${SOCCER}/members/${USERS.noah.id}`)).status).toBe(200);
        await approve(await as('staff'), held.body.id);

        const notes = await coach.get('/notifications');
        expect(notes.status).toBe(200);
        expect(notes.text).not.toContain('Noah');
        expect(notes.text).not.toContain(USERS.noah.id);
      },
    );

    harness.itNeeds(['staff'])(
      'publishes a community staff create at once, with no ticket',
      async () => {
        const { as } = await world();
        const staff = await as('staff');
        const athlete = await as('athlete');
        const created = await staff.post('/communities', {
          kind: 'interest',
          name: 'Athletes in Law',
          about: 'Mentors and LSAT prep.',
        });
        expect(created.status).toBe(201);
        expect(created.body).toMatchObject({ moderation: 'approved', official: false });
        expect(await openTickets(staff, created.body.id)).toEqual([]);
        expect(ids((await athlete.get('/communities')).body)).toContain(created.body.id);
      },
    );

    it('needs membership like everyone else: no posting or events outside staff’s communities', async () => {
      const { as } = await world();
      const staff = await as('staff');
      const event = { title: 'Mixer', startsAt: futureEventStart(), location: 'Online' };
      expect((await staff.post(`/communities/${FINANCE}/posts`, { text: 'Hi' })).status).toBe(403);
      expect((await staff.post(`/communities/${TEAM}/posts`, { text: 'Hi' })).status).toBe(403);
      expect((await staff.post(`/communities/${TEAM}/events`, event)).status).toBe(403);

      expect((await staff.post(`/communities/${FINANCE}/join`)).status).toBe(200);
      const hosted = await staff.post(`/communities/${FINANCE}/events`, event);
      expect(hosted.status).toBe(201);
      expect(hosted.body.moderation).toBe('approved');
    });

    harness.itNeeds(['staff-admin'])(
      'lists staff’s posts and events for the portal, not anyone else’s',
      async () => {
        const { as } = await world();
        const staff = await as('staff');
        const athlete = await as('athlete');
        const event = { title: 'Mixer', startsAt: futureEventStart(), location: 'Online' };
        const mine = await staff.post(`/communities/${TEAM_IMPACT}/posts`, { text: 'Welcome!' });
        const hosted = await staff.post(`/communities/${TEAM_IMPACT}/events`, event);
        const theirs = await athlete.post(`/communities/${TEAM_IMPACT}/posts`, { text: 'Hi all' });
        const announced = await staff.post('/staff/announcements', {
          text: 'Not a plain post.',
          sendPush: false,
        });

        const posts = ids((await staff.get('/staff/posts')).body);
        expect(posts).toEqual([mine.body.id]);
        expect(posts).not.toContain(theirs.body.id);
        expect(posts).not.toContain(announced.body.id);
        // Newest first, including the fixture's staff event (Family night).
        expect(ids((await staff.get('/staff/events')).body)).toEqual([
          hosted.body.id,
          FAMILY_NIGHT,
        ]);
      },
    );

    harness.itNeeds(['staff-admin'])(
      'drops a staff post from the list when its community is removed',
      async () => {
        const { as } = await world();
        const staff = await as('staff');
        await staff.post(`/communities/${FINANCE}/join`);
        const created = await staff.post(`/communities/${FINANCE}/posts`, {
          text: 'Resume clinic',
        });
        expect(ids((await staff.get('/staff/posts')).body)).toContain(created.body.id);
        expect((await staff.delete(`/staff/communities/${FINANCE}`)).status).toBe(204);
        expect(ids((await staff.get('/staff/posts')).body)).not.toContain(created.body.id);
      },
    );

    /** Seeds an approved staff post and event by `author` in `communityId`, joining them to it. */
    const seedStaffItems = (w: MockWorld, author: MockUser, communityId: string) => {
      const c = w.communities.find((x) => x.id === communityId)!;
      if (c.kind === 'interest') {
        c.members.push({ userId: author.id, joinedAt: '2026-10-01T00:00:00.000Z' });
      }
      const createdAt = new Date().toISOString();
      const post = {
        id: w.newId(),
        kind: 'post' as const,
        authorId: author.id,
        communityId,
        text: 'Staff update',
        official: false,
        likeCount: 0,
        commentCount: 0,
        moderation: 'approved' as const,
        createdAt,
      };
      const event = {
        id: w.newId(),
        title: 'Staff mixer',
        details: null,
        startsAt: '2026-11-20T23:00:00.000Z',
        endsAt: null,
        location: 'Online',
        hostId: author.id,
        communityId,
        goingCount: 0,
        moderation: 'approved' as const,
        createdAt,
      };
      w.posts.push(post);
      w.events.push(event);
      return [post.id, event.id] as const;
    };

    harness.itMockOnly(
      'keeps another staff member’s posts and events in communities Maya isn’t in',
      async () => {
        const flags = { identitySearch: true };
        const w = new MockWorld(flags);
        const ava = { ...USERS.staff, id: id(199), firstName: 'Ava', email: 'ava@teamimpact.org' };
        w.users.push(ava);
        const [carePost, careEvent] = seedStaffItems(w, ava, CARE);
        const [captainsPost, captainsEvent] = seedStaffItems(w, ava, CAPTAINS);
        const [openPost, openEvent] = seedStaffItems(w, ava, TEAM_IMPACT);
        const { as } = await world(flags, w);
        const maya = await as('staff');

        const posts = ids((await maya.get('/staff/posts')).body);
        const events = ids((await maya.get('/staff/events')).body);
        // Ava's Team Impact items still reach Maya, so only the communities she isn't in are cut.
        expect(posts).toContain(openPost);
        expect(events).toContain(openEvent);
        expect(posts).not.toContain(carePost);
        expect(posts).not.toContain(captainsPost);
        expect(events).not.toContain(careEvent);
        expect(events).not.toContain(captainsEvent);
      },
    );

    harness.itNeeds(['staff', 'notifications'])(
      'publishes a staff event and notifies the community',
      async () => {
        const { as } = await world();
        const staff = await as('staff');
        const parent = await as('parent');
        const created = await staff.post(`/communities/${TEAM_IMPACT}/events`, {
          title: 'Gala',
          startsAt: futureEventStart(),
          location: 'Boston',
        });
        expect(created.status).toBe(201);
        expect(created.body.moderation).toBe('approved');
        expect(await openTickets(staff, created.body.id)).toEqual([]);
        expect(ids((await parent.get('/events')).body)).toContain(created.body.id);
        const notes = (await parent.get('/notifications')).body.items;
        expect(notes[0]).toMatchObject({ kind: 'event', target: { id: created.body.id } });
      },
    );

    /** A world where Jordan has one phone. */
    const withPhone = () => {
      const w = new MockWorld({ identitySearch: true });
      w.devices.push({
        userId: USERS.jordan.id,
        token: 'jordan-phone',
        platform: 'ios',
        createdAt: new Date().toISOString(),
      });
      return w;
    };
    const teamImpact = (w: MockWorld) => w.communities.find((c) => c.id === TEAM_IMPACT)!;
    const toJordan = (w: MockWorld) => w.notifications.filter((n) => n.userId === USERS.jordan.id);

    harness.itMockOnly('pushes an announcement only when staff leave push on', () => {
      const on = withPhone();
      announce(on, USERS.staff, teamImpact(on), { text: 'Gala tickets' }, { push: true });
      expect(on.pushOutbox.map((p) => p.token)).toEqual(['jordan-phone']);

      const off = withPhone();
      announce(off, USERS.staff, teamImpact(off), { text: 'Gala tickets' }, { push: false });
      expect(toJordan(off)).toHaveLength(1);
      expect(off.pushOutbox).toEqual([]);
    });

    harness.itMockOnly('sends neither when the reader turned announcements off', () => {
      const w = withPhone();
      w.notificationPrefs.set(USERS.jordan.id, { ...DEFAULT_PREFS, announcements: false });
      announce(w, USERS.staff, teamImpact(w), { text: 'Gala tickets' }, { push: true });
      expect(toJordan(w)).toEqual([]);
      expect(w.pushOutbox).toEqual([]);
    });
  });

  describe('feeds: what recruiters read', () => {
    harness.itNeeds(['staff'])(
      'shows official communities’ posts in both feeds, and no other interest community’s',
      async () => {
        const { as } = await world();
        const priya = await as(USERS.priya);
        const created = await priya.post(`/communities/${FINANCE}/posts`, {
          text: 'Mock interviews?',
        });
        expect(created.status).toBe(201);
        await approve(await as('staff'), created.body.id);
        // Members see it, so its absence below is the recruiter rule, not moderation.
        expect(ids((await priya.get('/feed')).body.items)).toContain(created.body.id);

        const recruiter = await as('recruiter');
        const feed = (await recruiter.get('/feed')).body.items as {
          id: string;
          community: { id: string };
        }[];
        expect(ids(feed)).toContain(SAM_POST);
        expect(ids(feed)).not.toContain(created.body.id);
        for (const p of feed) expect([TEAM_IMPACT, FIRST_GEN]).toContain(p.community.id);

        expect(ids((await recruiter.get(`/communities/${FIRST_GEN}/posts`)).body.items)).toContain(
          SAM_POST,
        );
        // Recruiters find every interest community, but read only official ones without joining.
        expect((await recruiter.get(`/communities/${FINANCE}/posts`)).body.items).toEqual([]);
      },
    );
  });

  describe('teens: only ever seen in their team community', () => {
    const TEEN_POST = id(490);
    const TEEN_COMMENT = id(1390);
    const TEEN_TEAM_COMMENT = id(1391);

    /**
     * Noah (a teen, and a First Gen member) has a post and a comment in First Gen, which the API
     * would never accept, plus a comment in his team. Built on the world directly for that reason.
     */
    const slippedIn = () => {
      const w = new MockWorld({ identitySearch: true });
      const samPost = w.posts.find((p) => p.id === SAM_POST)!;
      w.posts.push({ ...samPost, id: TEEN_POST, authorId: USERS.noah.id });
      const comment = (commentId: string, postId: string) => ({
        id: commentId,
        postId,
        authorId: USERS.noah.id,
        text: 'Me too!',
        moderation: 'approved' as const,
        createdAt: new Date().toISOString(),
      });
      w.comments.push(comment(TEEN_COMMENT, SAM_POST), comment(TEEN_TEAM_COMMENT, COACH_POST));
      return w;
    };

    harness.itMockOnly(
      'keeps a teen’s post outside their team out of every feed, for every reader',
      () => {
        const w = slippedIn();
        const firstGen = w.communities.find((c) => c.id === FIRST_GEN)!;
        for (const u of [USERS.jordan, USERS.staff, USERS.noah]) {
          expect(ids(w.feed(u)), u.firstName).not.toContain(TEEN_POST);
          expect(ids(w.communityFeed(firstGen, u)), u.firstName).not.toContain(TEEN_POST);
        }
        // His team post still reaches the team.
        expect(ids(w.feed(USERS.jordan))).toContain(id(406));
      },
    );

    harness.itMockOnly('keeps a teen’s comment outside their team hidden and uncounted', () => {
      const w = slippedIn();
      for (const u of [USERS.jordan, USERS.staff, USERS.noah]) {
        expect(ids(commentsFor(w, SAM_POST, u)), u.firstName).not.toContain(TEEN_COMMENT);
      }
      // Only Priya's comment counts.
      expect(w.feed(USERS.jordan).find((p) => p.id === SAM_POST)!.commentCount).toBe(1);
      // His comment in the team community still shows.
      expect(ids(commentsFor(w, COACH_POST, USERS.jordan))).toContain(TEEN_TEAM_COMMENT);
    });

    harness.itMockOnly('keeps a teen’s post out of another team’s community', () => {
      const w = slippedIn();
      const basketball = addBasketball(w);
      const samPost = w.posts.find((p) => p.id === SAM_POST)!;
      w.posts.push({
        ...samPost,
        id: id(493),
        authorId: USERS.noah.id,
        communityId: basketball.id,
      });
      // The coach is on both teams, so reads the basketball community.
      expect(ids(w.communityFeed(basketball, USERS.coach))).not.toContain(id(493));
      expect(ids(w.feed(USERS.coach))).not.toContain(id(493));
      expect(ids(w.communityFeed(basketball, USERS.staff))).not.toContain(id(493));
    });

    harness.itMockOnly('hides a teen’s team posts and comments once a coach removes them', () => {
      const w = slippedIn();
      expect('error' in removeMember(w, SOCCER, USERS.noah.id)).toBe(false);
      expect(ids(w.feed(USERS.jordan))).not.toContain(id(406));
      expect(ids(commentsFor(w, COACH_POST, USERS.jordan))).not.toContain(TEEN_TEAM_COMMENT);
    });
  });

  describe('feeds: pages', () => {
    type Page = { items: { id: string }[]; nextCursor: string | null } | null;

    /**
     * Every page in turn, `limit` at a time, joined back together. `expected` is the whole feed: a
     * walk never needs more pages than it has posts (plus one), so a cursor that doesn't move on
     * fails instead of looping forever.
     */
    const walk = (next: (cursor?: string) => Page, limit: number, expected: unknown[]) => {
      const items: { id: string }[] = [];
      let cursor: string | undefined;
      for (let pages = 1; ; pages++) {
        const page = next(cursor);
        expect(page, 'a cursor we issued').not.toBeNull();
        expect(page!.items.length).toBeLessThanOrEqual(limit);
        items.push(...page!.items);
        if (!page!.nextCursor) return items;
        cursor = page!.nextCursor;
        if (pages > expected.length + 1) throw new Error('paging never ended');
      }
    };

    harness.itMockOnly(
      'pages through every home and community feed to exactly the full feed',
      () => {
        const w = new MockWorld({ identitySearch: true });
        // A rally and comment on posts that land past the first page, so their counts come from
        // the page they're on.
        w.rallies.push({ postId: id(402), userId: USERS.jordan.id });
        const comment = w.comments.find((k) => k.postId === id(405))!;
        w.comments.push({ ...comment, id: id(1399) });

        for (const u of w.users) {
          const all = w.feed(u);
          const home = walk((cursor) => w.feedPage(u, { cursor, limit: 2 }), 2, all);
          expect(home, u.firstName).toEqual(all);
          for (const c of w.communities) {
            const inC = w.communityFeed(c, u);
            const own = walk((cursor) => w.communityFeedPage(c, u, { cursor, limit: 2 }), 2, inC);
            expect(own, `${u.firstName} in ${c.name}`).toEqual(inC);
          }
        }
        const jordan = walk(
          (cursor) => w.feedPage(USERS.jordan, { cursor, limit: 2 }),
          2,
          w.feed(USERS.jordan),
        );
        expect(jordan.find((p) => p.id === id(402))).toMatchObject({ likedByMe: true });
        expect(jordan.find((p) => p.id === id(405))).toMatchObject({ commentCount: 2 });
      },
    );

    harness.itMockOnly(
      'splits the home feed by chip: team, and everything else, each in feed order',
      () => {
        const w = new MockWorld({ identitySearch: true });
        const isTeam = (p: { community: { kind: string } }) => p.community.kind === 'team';
        for (const u of w.users) {
          const all = w.feed(u);
          for (const [scope, wanted] of [
            ['team', all.filter(isTeam)],
            ['communities', all.filter((p) => !isTeam(p))],
          ] as const) {
            const got = walk((cursor) => w.feedPage(u, { cursor, limit: 2, scope }), 2, wanted);
            expect(got, `${u.firstName}, ${scope}`).toEqual(wanted);
          }
        }
        const jordan = w.feedPage(USERS.jordan, { limit: 20, scope: 'communities' })!.items;
        expect(jordan.some((p) => p.community.id === TEAM_IMPACT)).toBe(true);
      },
    );

    harness.itMockOnly(
      'never widens what a chip shows past the communities the reader reads',
      () => {
        const w = new MockWorld({ identitySearch: true });
        const coach = w.feedPage(USERS.coach, { limit: 100, scope: 'communities' })!.items;
        expect(coach.length).toBeGreaterThan(0);
        // The coach isn't in the care & resources community, so its posts stay out.
        expect(coach.some((p) => p.community.id === CARE)).toBe(false);
      },
    );

    harness.itMockOnly('refuses a cursor from another chip', async () => {
      const w = new MockWorld({ identitySearch: true });
      const team = w.feedPage(USERS.jordan, { limit: 1, scope: 'team' })!;
      expect(team.nextCursor).not.toBeNull();
      const cursor = team.nextCursor!;
      expect(w.feedPage(USERS.jordan, { cursor, limit: 1, scope: 'communities' })).toBeNull();
      expect(w.feedPage(USERS.jordan, { cursor, limit: 1 })).toBeNull();
      expect(w.feedPage(USERS.jordan, { cursor, limit: 1, scope: 'team' })).not.toBeNull();

      const { as } = await world();
      const jordan = await as('athlete');
      const first = (await jordan.get('/feed?scope=team&limit=1')).body;
      const q = new URLSearchParams({ scope: 'communities', cursor: first.nextCursor });
      expect((await jordan.get(`/feed?${q}`)).status).toBe(400);
      expect((await jordan.get('/feed?scope=bogus')).status).toBe(400);
    });

    harness.itMockOnly('refuses a cursor from another feed, even one the reader can’t see', () => {
      const w = new MockWorld({ identitySearch: true });
      const home = w.feedPage(USERS.jordan, { limit: 1 })!;
      const team = w.communities.find((c) => c.id === TEAM)!;
      const care = w.communities.find((c) => c.id === CARE)!;
      expect(
        w.communityFeedPage(team, USERS.jordan, { cursor: home.nextCursor!, limit: 1 }),
      ).toBeNull();
      // The coach doesn't read the care community: an empty page, but a bad cursor is still bad.
      expect(w.communityFeedPage(care, USERS.coach, { limit: 20 })).toEqual({
        items: [],
        nextCursor: null,
      });
      expect(w.communityFeedPage(care, USERS.coach, { cursor: 'nope', limit: 20 })).toBeNull();
    });

    harness.itNeeds(['staff'])(
      'neither repeats nor skips when a post is approved between two pages',
      async () => {
        // New posts are stamped with the clock; fix it after the fixtures (Oct 8–12) so the new post
        // is the newest team post and lands at the very top.
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-20T12:00:00.000Z') });
        try {
          const { as } = await world();
          const jordan = await as('athlete');
          const first = (await jordan.get('/feed?limit=2')).body;
          expect(ids(first.items)).toEqual([406, 401].map(id));

          const coach = await as('coach');
          const created = await coach.post(`/communities/${TEAM}/posts`, {
            text: 'Lift moved to 8.',
          });
          await approve(await as('staff'), created.body.id);

          // A position-based cursor would now return 401 again (everything moved down one).
          const q = new URLSearchParams({ limit: '2', cursor: first.nextCursor });
          expect(ids((await jordan.get(`/feed?${q}`)).body.items)).toEqual([402, 408].map(id));
          // Starting over shows it first: the second page left it out on purpose.
          expect(ids((await jordan.get('/feed?limit=2')).body.items)[0]).toBe(created.body.id);
        } finally {
          vi.useRealTimers();
        }
      },
    );
  });

  describe('feeds: people on two teams', () => {
    harness.itMockOnly('weights both teams alike, and keeps each team page to its own', () => {
      const w = new MockWorld({ identitySearch: true });
      const basketball = addBasketball(w);
      const samPost = w.posts.find((p) => p.id === SAM_POST)!;
      const at = (createdAt: string, n: number) => ({
        ...samPost,
        id: id(n),
        authorId: USERS.coach.id,
        communityId: basketball.id,
        createdAt,
      });
      // Newer than soccer's two Oct 12 posts, and older than both.
      w.posts.push(at('2026-10-12T15:00:00.000Z', 491), at('2026-10-10T12:00:00.000Z', 492));

      // Lisa, a parent on both teams: both teams weigh the same. 491 is 3 hours newer than soccer's
      // 401 and 406, which outweighs their one comment each at a 12-hour half-life; Team Impact's
      // 402 (48 rallies) comes before basketball's older 492, then care & resources.
      expect(ids(w.feed(USERS.lisa))).toEqual([491, 406, 401, 402, 492, 404].map(id));
      expect(ids(w.communityFeed(basketball, USERS.lisa))).toEqual([491, 492].map(id));
      const soccer = w.communities.find((c) => c.id === TEAM)!;
      expect(ids(w.communityFeed(soccer, USERS.lisa))).toEqual([406, 401].map(id));
      // Jordan is only on soccer.
      expect(ids(w.feed(USERS.jordan))).not.toContain(id(491));
    });
  });

  describe('comments', () => {
    harness.itNeeds(['staff', 'notifications'])(
      'holds a comment until approved, then counts it and tells the post author',
      async () => {
        const { as } = await world();
        const parent = await as('parent');
        const coach = await as('coach');
        const before = (await coach.get(`/posts/${COACH_POST}`)).body.commentCount;
        const created = await parent.post(`/posts/${COACH_POST}/comments`, {
          text: 'We’ll be there',
        });
        expect(created.status).toBe(201);
        expect(created.body.moderation).toBe('in_review');

        expect(ids((await parent.get(`/posts/${COACH_POST}/comments`)).body)).toContain(
          created.body.id,
        );
        expect(ids((await coach.get(`/posts/${COACH_POST}/comments`)).body)).not.toContain(
          created.body.id,
        );
        expect((await coach.get('/notifications')).body.items).toHaveLength(0);
        // Not counted while held, not even for its author.
        expect((await coach.get(`/posts/${COACH_POST}`)).body.commentCount).toBe(before);
        expect(
          (await parent.get('/feed')).body.items.find((p: { id: string }) => p.id === COACH_POST),
        ).toMatchObject({ commentCount: before });

        await approve(await as('staff'), created.body.id);
        expect(ids((await coach.get(`/posts/${COACH_POST}/comments`)).body)).toContain(
          created.body.id,
        );
        expect((await coach.get(`/posts/${COACH_POST}`)).body.commentCount).toBe(before + 1);
        const notes = (await coach.get('/notifications')).body.items;
        expect(notes[0]).toMatchObject({ kind: 'reply', target: { kind: 'post', id: COACH_POST } });
      },
    );

    it('keeps recruiters out, and teens inside their team', async () => {
      const { as } = await world();
      const recruiter = await as('recruiter');
      const post = (await recruiter.get(`/communities/${FIRST_GEN}/posts`)).body.items[0];
      expect((await recruiter.post(`/posts/${post.id}/comments`, { text: 'Hi' })).status).toBe(403);
      const teen = await as('teen');
      expect((await teen.post(`/posts/${COACH_POST}/comments`, { text: 'Yes!' })).status).toBe(201);
      expect((await teen.post(`/posts/${post.id}/comments`, { text: 'Hi' })).status).toBe(403);
    });

    harness.itNeeds(['staff', 'notifications'])('respects notification switches', async () => {
      const { as } = await world();
      const coach = await as('coach');
      const me = await coach.put('/me/notification-prefs', { replies: false });
      expect(me.body.notificationPrefs.replies).toBe(false);
      const parent = await as('parent');
      const created = await parent.post(`/posts/${COACH_POST}/comments`, { text: 'Thanks coach' });
      await approve(await as('staff'), created.body.id);
      expect((await coach.get('/notifications')).body.items).toHaveLength(0);
    });
  });

  describe('rally', () => {
    it('counts once per person and can be taken back', async () => {
      const { as } = await world();
      const athlete = await as('athlete');
      const start = (await athlete.get(`/posts/${COACH_POST}`)).body.likeCount;
      const on = await athlete.post(`/posts/${COACH_POST}/rally`);
      expect(on.body).toMatchObject({ likeCount: start + 1, likedByMe: true });
      expect((await athlete.post(`/posts/${COACH_POST}/rally`)).body.likeCount).toBe(start + 1);
      const coach = await as('coach');
      expect((await coach.get(`/posts/${COACH_POST}`)).body.likedByMe).toBe(false);
      const off = await athlete.delete(`/posts/${COACH_POST}/rally`);
      expect(off.body).toMatchObject({ likeCount: start, likedByMe: false });
    });

    it('can’t rally a post that is still held', async () => {
      const { as } = await world();
      const athlete = await as('athlete');
      const created = await athlete.post(`/communities/${TEAM}/posts`, { text: 'Hi' });
      expect((await athlete.post(`/posts/${created.body.id}/rally`)).status).toBe(409);
    });
  });

  describe('events', () => {
    const event = {
      title: 'Team dinner',
      startsAt: futureEventStart(),
      location: 'Dewick',
    };

    it('rejects a new event whose start time has passed', async () => {
      const { as } = await world();
      const coach = await as('coach');
      const res = await coach.post(`/communities/${TEAM}/events`, {
        ...event,
        startsAt: '2000-01-01T00:00:00.000Z',
      });
      expect(res.status).toBe(400);
      expect(res.body.error.issues).toEqual([
        { path: ['body', 'startsAt'], message: "Pick a start time that hasn't passed." },
      ]);
    });

    harness.itNeeds(['staff', 'notifications'])(
      'holds a new event until approved, then notifies the community',
      async () => {
        const { as } = await world();
        const coach = await as('coach');
        const parent = await as('parent');
        const created = await coach.post(`/communities/${TEAM}/events`, event);
        expect(created.status).toBe(201);
        expect(created.body).toMatchObject({
          moderation: 'in_review',
          myRsvp: 'going',
          goingCount: 1,
        });
        expect(ids((await coach.get('/events')).body)).toContain(created.body.id);
        expect(ids((await parent.get('/events')).body)).not.toContain(created.body.id);
        expect((await parent.get(`/events/${created.body.id}`)).status).toBe(404);
        expect((await parent.get('/notifications')).body.items).toHaveLength(0);

        await approve(await as('staff'), created.body.id);
        expect(ids((await parent.get('/events')).body)).toContain(created.body.id);
        const notes = (await parent.get('/notifications')).body.items;
        expect(notes[0]).toMatchObject({ kind: 'event', target: { id: created.body.id } });
      },
    );

    it('keeps parents and teens from creating events', async () => {
      const { as } = await world();
      expect((await (await as('parent')).post(`/communities/${TEAM}/events`, event)).status).toBe(
        403,
      );
      expect((await (await as('teen')).post(`/communities/${TEAM}/events`, event)).status).toBe(
        403,
      );
    });

    harness.itMockOnly('seeds upcoming mock events when a new world starts', () => {
      const now = new Date('2040-01-15T12:00:00Z');
      vi.useFakeTimers({ toFake: ['Date'], now });
      try {
        const events = new MockWorld({ identitySearch: true }).events;
        expect(events).toHaveLength(3);
        for (const event of events) {
          expect(Date.parse(event.startsAt)).toBeGreaterThan(now.getTime());
          expect(Date.parse(event.startsAt)).toBeLessThan(now.getTime() + 30 * 86_400_000);
          if (event.endsAt)
            expect(Date.parse(event.endsAt)).toBeGreaterThan(Date.parse(event.startsAt));
        }
      } finally {
        vi.useRealTimers();
      }
    });

    for (const withEnd of [true, false]) {
      it(`closes RSVPs at ${withEnd ? 'the explicit end' : 'two hours after the start without an end'}`, async () => {
        const { as } = await world();
        const staff = await as('staff');
        const parent = await as('parent');
        const starts = Date.now() + 60_000;
        const ends = starts + 60_000;
        const created = await staff.post(`/communities/${TEAM_IMPACT}/events`, {
          ...event,
          startsAt: new Date(starts).toISOString(),
          ...(withEnd && { endsAt: new Date(ends).toISOString() }),
        });
        expect(created.status).toBe(201);
        const path = `/events/${created.body.id}`;
        const cutoff = withEnd ? ends : starts + 2 * 60 * 60_000;
        vi.useFakeTimers({ toFake: ['Date'], now: cutoff - 1 });
        try {
          const going = await parent.put(`${path}/rsvp`, { status: 'going' });
          expect(going.status).toBe(200);
          expect(going.body.myRsvp).toBe('going');

          vi.setSystemTime(cutoff);
          const change = await parent.put(`${path}/rsvp`, { status: 'not_going' });
          expect(change.status).toBe(409);
          expect(change.body.error.message).toBe('This event has already happened.');
          const detail = await parent.get(path);
          expect(detail.status).toBe(200);
          expect(detail.body).toMatchObject({ myRsvp: 'going', goingCount: going.body.goingCount });
        } finally {
          vi.useRealTimers();
        }
      });
    }

    it('takes RSVPs and shows the list only to the organizer', async () => {
      const { as } = await world();
      const staff = await as('staff');
      const parent = await as('parent');
      const maybe = await parent.put(`/events/${FAMILY_NIGHT}/rsvp`, { status: 'maybe' });
      expect(maybe.body.myRsvp).toBe('maybe');
      const going = await parent.put(`/events/${FAMILY_NIGHT}/rsvp`, { status: 'going' });
      expect(going.body.goingCount).toBe(maybe.body.goingCount + 1);
      expect((await parent.get(`/events/${FAMILY_NIGHT}/rsvps`)).status).toBe(403);
      const list = await staff.get(`/events/${FAMILY_NIGHT}/rsvps`);
      expect(list.status).toBe(200);
      expect(list.body.map((a: { user: { id: string } }) => a.user.id)).toContain(USERS.lisa.id);
    });

    it('never shows a teen’s name on an attendee list outside their team', async () => {
      const { as } = await world();
      const teen = await as('teen');
      expect((await teen.put(`/events/${FAMILY_NIGHT}/rsvp`, { status: 'going' })).status).toBe(
        200,
      );
      const list = await (await as('staff')).get(`/events/${FAMILY_NIGHT}/rsvps`);
      expect(list.text).not.toContain(USERS.noah.id);
    });

    it('stops naming a teen on their old team’s attendee list once they leave it', async () => {
      const { as } = await world();
      const teen = await as('teen');
      const rsvp = await teen.put(`/events/${HOME_GAME}/rsvp`, { status: 'going' });
      expect(rsvp.status).toBe(200);
      const coach = await as('coach');
      const before = await coach.get(`/events/${HOME_GAME}/rsvps`);
      expect(before.status).toBe(200);
      expect(before.text).toContain(USERS.noah.id);

      expect((await coach.delete(`/teams/${SOCCER}/members/${USERS.noah.id}`)).status).toBe(200);
      const after = await coach.get(`/events/${HOME_GAME}/rsvps`);
      expect(after.status).toBe(200);
      expect(after.text).not.toContain(USERS.noah.id);
      expect(after.text).not.toContain('Noah');
      // Like any unnamed attendee, the RSVP still counts.
      const detail = await coach.get(`/events/${HOME_GAME}`);
      expect(detail.status).toBe(200);
      expect(detail.body.goingCount).toBe(rsvp.body.goingCount);
    });
  });

  describe('creating and leaving communities', () => {
    harness.itNeeds(['staff'])(
      'holds a new community for review, visible only to staff and its creator',
      async () => {
        const { as } = await world();
        const athlete = await as('athlete');
        const priya = await as(USERS.priya);
        const created = await athlete.post('/communities', {
          kind: 'interest',
          name: 'Pre-med athletes',
          about: 'MCAT study groups.',
        });
        expect(created.status).toBe(201);
        expect(created.body).toMatchObject({
          moderation: 'in_review',
          category: 'general',
          official: false,
        });
        expect(created.body.myMembership).not.toBeNull();
        expect(ids((await priya.get('/communities')).body)).not.toContain(created.body.id);
        await approve(await as('staff'), created.body.id);
        expect(ids((await priya.get('/communities')).body)).toContain(created.body.id);
      },
    );

    harness.itNeeds(['staff'])(
      'takes no posts or events in a held community, its creator’s included, until approved',
      async () => {
        const { as } = await world();
        const athlete = await as('athlete');
        const created = await athlete.post('/communities', {
          kind: 'interest',
          name: 'Pre-med athletes',
          about: 'MCAT study groups.',
        });
        const at = `/communities/${created.body.id}`;
        const event = {
          title: 'Study hall',
          startsAt: futureEventStart(),
          location: 'Online',
        };
        expect((await athlete.post(`${at}/posts`, { text: 'Hi' })).status).toBe(409);
        expect((await athlete.post(`${at}/events`, event)).status).toBe(409);

        await approve(await as('staff'), created.body.id);
        expect((await athlete.post(`${at}/posts`, { text: 'Hi' })).status).toBe(201);
        expect((await athlete.post(`${at}/events`, event)).status).toBe(201);
      },
    );

    it('rejects a duplicate name in the same kind, ignoring case', async () => {
      const { as } = await world();
      const coach = await as('coach');
      const dup = await coach.post('/communities', {
        kind: 'interest',
        name: '  athletes IN finance ',
        about: 'Again.',
      });
      expect(dup.status).toBe(409);
    });

    it('makes care & resources a category of interest community, with no medical kind', async () => {
      const { as } = await world();
      const care = {
        kind: 'interest',
        category: 'care_resources',
        name: 'Hospital stays',
        about: 'Finding resources for long stays.',
      };
      const made = await (await as('athlete')).post('/communities', care);
      expect(made.status).toBe(201);
      expect(made.body).toMatchObject({ kind: 'interest', category: 'care_resources' });
      // The category changes nothing: anyone but a teen starts one, parents and recruiters included.
      for (const role of ['parent', 'recruiter'] as const) {
        const res = await (await as(role)).post('/communities', { ...care, name: `Stays ${role}` });
        expect(res.status, role).toBe(201);
      }
      expect((await (await as('teen')).post('/communities', care)).status).toBe(403);
      const medical = { kind: 'medical', name: 'X', about: 'Y.' };
      expect((await (await as('parent')).post('/communities', medical)).status).toBe(400);
    });

    harness.itNeeds(['staff'])(
      'takes a held community down when staff remove it, and frees its name',
      async () => {
        const { as } = await world();
        const athlete = await as('athlete');
        const staff = await as('staff');
        const body = { kind: 'interest', name: 'Pre-med athletes', about: 'MCAT study groups.' };
        const created = await athlete.post('/communities', body);
        const tickets = (await staff.get('/staff/moderation/tickets')).body;
        const ticket = tickets.find(
          (t: { target: { id: string } }) => t.target.id === created.body.id,
        );
        const res = await staff.post(`/staff/moderation/tickets/${ticket.id}/resolve`, {
          resolution: 'remove',
        });
        expect(res.status).toBe(200);
        // Gone for its creator too, and nothing can be posted into it.
        expect((await athlete.get(`/communities/${created.body.id}`)).status).toBe(404);
        expect(ids((await athlete.get('/communities')).body)).not.toContain(created.body.id);
        const post = await athlete.post(`/communities/${created.body.id}/posts`, { text: 'Hi' });
        expect(post.status).toBe(404);
        // Removed names don't count against the next community of that name.
        expect((await athlete.post('/communities', body)).status).toBe(201);
      },
    );

    harness.itNeeds(['recruiter'])('clears the recruiter opt-in on leaving', async () => {
      const { as } = await world();
      const priya = await as(USERS.priya);
      const recruiter = await as('recruiter');
      const found = await recruiter.get(`/search/athletes?communityId=${FIRST_GEN}`);
      expect(found.text).toContain(USERS.priya.id);
      const before = (await priya.get(`/communities/${FIRST_GEN}`)).body;
      expect(before.myMembership.recruiterSearchOptIn).toBe(true);
      const left = await priya.post(`/communities/${FIRST_GEN}/leave`);
      expect(left.status).toBe(200);
      expect(left.body.myMembership).toBeNull();
      const back = await priya.post(`/communities/${FIRST_GEN}/join`);
      expect(back.body.myMembership.recruiterSearchOptIn).toBe(false);
      // And recruiters no longer find her through it.
      const search = await recruiter.get(`/search/athletes?communityId=${FIRST_GEN}`);
      expect(search.text).not.toContain(USERS.priya.id);
    });

    it('can’t leave a team community', async () => {
      const { as } = await world();
      expect((await (await as('athlete')).post(`/communities/${TEAM}/leave`)).status).toBe(400);
    });

    it('keeps the creator in, and lets a member leave and rejoin in one tap', async () => {
      const { as } = await world();
      const lisa = await as('parent'); // made the care & resources community
      const jordan = await as('athlete'); // a member
      expect((await lisa.post(`/communities/${CARE}/leave`)).status).toBe(400);
      expect((await jordan.get('/feed')).text).toContain('sent meals');
      const left = await jordan.post(`/communities/${CARE}/leave`);
      expect(left.status).toBe(200);
      expect(left.body.myMembership).toBeNull();
      expect((await jordan.get('/feed')).text).not.toContain('sent meals');
      // Every community is open: coming back is a rejoin, not a request.
      const back = await jordan.post(`/communities/${CARE}/join`);
      expect(back.body.myMembership).not.toBeNull();
      expect((await jordan.get('/feed')).text).toContain('sent meals');
    });
  });

  describe('open communities', () => {
    harness.itNeeds(['staff'])('shows posts and events to members only', async () => {
      const { as } = await world();
      const coach = await as('coach'); // made Captains
      const jordan = await as('athlete'); // a member
      const created = await coach.post(`/communities/${CAPTAINS}/events`, {
        title: 'Captains lunch',
        startsAt: futureEventStart(),
        location: 'Carmichael',
      });
      await approve(await as('staff'), created.body.id);
      expect(ids((await jordan.get('/events')).body)).toContain(created.body.id);

      const outsider = await as(USERS.priya);
      expect(ids((await outsider.get('/events')).body)).not.toContain(created.body.id);
      expect((await outsider.get(`/communities/${CAPTAINS}/posts`)).body.items).toHaveLength(0);
      const post = (await jordan.get(`/communities/${CAPTAINS}/posts`)).body.items[0];
      expect((await outsider.get(`/posts/${post.id}`)).status).toBe(404);
      const event = { title: 'x', startsAt: futureEventStart(), location: 'y' };
      expect((await outsider.post(`/communities/${CAPTAINS}/events`, event)).status).toBe(403);

      // One tap in, and everything is there.
      expect((await outsider.post(`/communities/${CAPTAINS}/join`)).status).toBe(200);
      expect(ids((await outsider.get('/events')).body)).toContain(created.body.id);
      expect(ids((await outsider.get(`/communities/${CAPTAINS}/posts`)).body.items)).toContain(
        post.id,
      );
    });

    it('lets anyone join in one tap, teens, recruiters and members included', async () => {
      const { as } = await world();
      for (const who of ['teen', 'recruiter', 'member', 'parent'] as const) {
        const u = await as(who);
        for (const c of [CAPTAINS, CARE]) {
          const joined = await u.post(`/communities/${c}/join`);
          expect(joined.status, `${who} in ${c}`).toBe(200);
          expect(joined.body.myMembership, `${who} in ${c}`).not.toBeNull();
          expect(joined.body).not.toHaveProperty('private');
          expect(joined.body).not.toHaveProperty('myJoinRequest');
        }
      }
      // Recruiters read what they join, but still never post.
      const recruiter = await as('recruiter');
      expect((await recruiter.post(`/communities/${CAPTAINS}/posts`, { text: 'Hi' })).status).toBe(
        403,
      );
    });

    it('has no join requests to list or decide', async () => {
      const { as } = await world();
      const coach = await as('coach');
      expect((await coach.get(`/communities/${CAPTAINS}/requests`)).status).toBe(404);
      const decide = await coach.post(`/communities/${CAPTAINS}/requests/${USERS.sam.id}`, {
        decision: 'approve',
      });
      expect(decide.status).toBe(404);
    });
  });

  describe('notifications', () => {
    harness.itNeeds(['staff-admin', 'notifications'])('marks read, one or all', async () => {
      const { as } = await world();
      const staff = await as('staff');
      const athlete = await as('athlete');
      for (const text of ['First announcement here', 'Second announcement here']) {
        await staff.post('/staff/announcements', { text, sendPush: false });
      }
      const list = (await athlete.get('/notifications')).body;
      expect(list.unreadCount).toBe(2);
      const one = await athlete.post('/notifications/read', { ids: [list.items[0].id] });
      expect(one.body.unreadCount).toBe(1);
      const all = await athlete.post('/notifications/read', {});
      expect(all.body.unreadCount).toBe(0);
    });

    harness.itNeeds(['staff', 'notifications'])(
      'tells only members about an event in a care & resources community',
      async () => {
        const { as } = await world();
        const athlete = await as('athlete'); // Jordan is a member
        const hosted = await athlete.post(`/communities/${CARE}/events`, {
          title: 'Meal train',
          startsAt: futureEventStart(),
          location: 'Online',
        });
        expect(hosted.status).toBe(201);
        await approve(await as('staff'), hosted.body.id);
        expect((await (await as('parent')).get('/notifications')).body.items).toHaveLength(1);
        for (const role of ['teen', 'recruiter', 'coach'] as const) {
          expect((await (await as(role)).get('/notifications')).body.items, role).toHaveLength(0);
        }
      },
    );
  });
});

describe('push text', () => {
  /** A world where Jordan has one phone. */
  const withPhone = () => {
    const w = new MockWorld({ identitySearch: true });
    w.devices.push({
      userId: USERS.jordan.id,
      token: 'jordan-phone',
      platform: 'ios',
      createdAt: new Date().toISOString(),
    });
    return w;
  };
  const community = (w: MockWorld, communityId: string) =>
    w.communities.find((c) => c.id === communityId)!;
  const eventIn = (w: MockWorld, communityId: string) =>
    notify(w, {
      userId: USERS.jordan.id,
      kind: 'event',
      actorId: USERS.lisa.id,
      text: `Lisa Nguyen added Meal train in ${community(w, communityId).name}`,
      target: { kind: 'event', id: id(9999) },
      communityId,
    });

  it('names a care & resources community like any other', () => {
    const w = withPhone();
    eventIn(w, CARE);
    expect(w.pushOutbox[0]!.text).toBe(w.notifications[0]!.text);
  });

  it('sends the full text for an open community', () => {
    const w = withPhone();
    eventIn(w, FINANCE);
    expect(w.pushOutbox[0]!.text).toBe(w.notifications[0]!.text);
  });

  it('pushes every kind, not just join approvals', () => {
    const w = withPhone();
    for (const kind of NOTIFICATION_KINDS) {
      notify(w, {
        userId: USERS.jordan.id,
        kind,
        actorId: null,
        text: `A ${kind}`,
        target: { kind: 'community', id: TEAM_IMPACT },
        communityId: TEAM_IMPACT,
      });
    }
    expect(w.pushOutbox.map((p) => p.text)).toEqual(NOTIFICATION_KINDS.map((k) => `A ${k}`));
  });
});

describe('who gets a push', () => {
  /** A world where Jordan has one phone. */
  const withPhone = (flags: FeatureFlags = { identitySearch: true }) => {
    const w = new MockWorld(flags);
    w.devices.push({
      userId: USERS.jordan.id,
      token: 'jordan-phone',
      platform: 'ios',
      createdAt: new Date().toISOString(),
    });
    return w;
  };
  const tellJordan = (w: MockWorld, communityId: string) =>
    notify(w, {
      userId: USERS.jordan.id,
      kind: 'event',
      actorId: null,
      text: 'Something happened',
      target: { kind: 'community', id: communityId },
      communityId,
    });

  it('sends nothing to a suspended account', () => {
    const w = withPhone();
    expect(suspend(w, w.user(USERS.staff.id)!, w.user(USERS.jordan.id)!)).toBeNull();
    tellJordan(w, TEAM_IMPACT);
    expect(w.pushOutbox).toEqual([]);
  });

  it('sends nothing to a recruiter whose company is suspended', () => {
    const w = new MockWorld({ identitySearch: true });
    w.devices.push({
      userId: USERS.elena.id,
      token: 'elena-phone',
      platform: 'ios',
      createdAt: new Date().toISOString(),
    });
    const tellElena = () =>
      notify(w, {
        userId: USERS.elena.id,
        kind: 'announcement',
        actorId: null,
        text: 'Team Impact: Gala tickets',
        target: { kind: 'community', id: TEAM_IMPACT },
        communityId: TEAM_IMPACT,
      });
    tellElena();
    expect(w.pushOutbox.map((p) => p.token)).toEqual(['elena-phone']);
    w.companies.find((c) => c.id === USERS.elena.companyId)!.status = 'suspended';
    tellElena();
    expect(w.pushOutbox).toHaveLength(1);
    expect(canReceive(w, USERS.elena.id, TEAM_IMPACT)).toBe(false);
  });

  it('sends nothing about a community the reader can’t see', () => {
    const removed = withPhone();
    removed.communities.find((c) => c.id === FINANCE)!.moderation = 'removed';
    tellJordan(removed, FINANCE);
    expect(removed.pushOutbox).toEqual([]);
  });

  it('pushes a staff warning even with every switch off, as the in-app one arrives', () => {
    const w = withPhone();
    const allOff = Object.fromEntries(Object.keys(DEFAULT_PREFS).map((k) => [k, false]));
    w.notificationPrefs.set(USERS.jordan.id, allOff as typeof DEFAULT_PREFS);
    const ticket = { id: id(9998), target: { kind: 'post' as const, id: id(9999) }, preview: '…' };
    warn(w, w.user(USERS.staff.id)!, w.user(USERS.jordan.id)!, ticket, null);
    expect(w.notifications.map((n) => n.kind)).toEqual(['warning']);
    expect(w.pushOutbox).toHaveLength(1);
    expect(w.pushOutbox[0]!.text).toBe(w.notifications[0]!.text);
  });

  it('agrees with the in-app list, which uses the same check', () => {
    const w = withPhone();
    w.communities.find((c) => c.id === CARE)!.moderation = 'removed';
    tellJordan(w, CARE);
    tellJordan(w, TEAM_IMPACT);
    const jordan = w.user(USERS.jordan.id)!;
    const listed = w.notifications.filter((n) => canReceive(w, jordan.id, n.communityId));
    expect(w.pushOutbox.map((p) => p.notificationId)).toEqual(listed.map((n) => n.id));
    expect(listed.map((n) => n.communityId)).toEqual([TEAM_IMPACT]);
  });
});
