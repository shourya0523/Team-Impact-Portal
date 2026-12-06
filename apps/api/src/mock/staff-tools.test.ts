import { describe, expect, it } from 'vitest';
import { CURRENT_TERMS_VERSION, type Role } from '@team-impact/contracts';
import { type Agent, describeBackends } from '../test/backends';
import { id, USERS } from './fixtures';
import { authorOf, isSuspended, suspend } from './staff-tools';
import { MockWorld } from './world';

const TEAM = id(301);
const COACH_POST = id(401);
const ANNOUNCEMENT = id(402); // staff's, in Team Impact's community
const SPAM_TICKET = id(1001); // on Chris's held spam post
const SPAM_POST = id(407);
const JORDAN_COMMENT = id(1302); // approved, on the announcement
const CHILD = id(150); // Lisa's son: a profile, never an account

const ids = (items: { id: string }[]) => items.map((i) => i.id);

/** Any signed-in route, to see whether an account is let in. `/blocks` is safety's. */
const PROBE = '/blocks';

/** The open ticket on `targetId`. */
const ticketOn = async (staff: Agent, targetId: string) => {
  const tickets = (await staff.get('/staff/moderation/tickets')).body as {
    id: string;
    status: string;
    target: { id: string };
  }[];
  const t = tickets.find((x) => x.target.id === targetId && x.status === 'open');
  expect(t, 'an open ticket').toBeTruthy();
  return t!;
};

describeBackends('staff-tools', 'staff tools: recruiters', (h) => {
  h.itMockOnly('declines a pending sign-up, which drops it without making an account', async () => {
    const staff = await h.signInAs('staff');
    const signup = await staff.app.anonymous().post('/auth/recruiter-sign-up', {
      email: 'casey.new@northbeam.com',
      password: 'correct horse battery',
      firstName: 'Casey',
      lastName: 'New',
      acceptTerms: true,
      termsVersion: CURRENT_TERMS_VERSION,
    });
    expect(signup.status).toBe(202);
    const pending = (await staff.get('/staff/recruiter-sign-ups')).body;
    expect(pending).toHaveLength(1);

    expect((await staff.post(`/staff/recruiter-sign-ups/${pending[0].id}/decline`)).status).toBe(
      204,
    );
    expect((await staff.get('/staff/recruiter-sign-ups')).body).toHaveLength(0);
    const recruiters = (await staff.get('/staff/recruiters')).body;
    expect(recruiters.map((r: { email: string }) => r.email)).not.toContain(
      'casey.new@northbeam.com',
    );
    expect((await staff.post(`/staff/recruiter-sign-ups/${pending[0].id}/decline`)).status).toBe(
      404,
    );
  });

  it('lists recruiters with their company and suspension', async () => {
    const staff = await h.signInAs('staff');
    const res = await staff.get('/staff/recruiters');
    expect(res.status).toBe(200);
    const list = res.body as { user: { id: string }; companyId: string; suspended: boolean }[];
    expect(list.map((r) => r.user.id).sort()).toEqual([USERS.elena.id, USERS.tom.id].sort());
    expect(list.every((r) => !r.suspended && r.companyId)).toBe(true);
  });

  it('locks a suspended recruiter out of every route until restored', async () => {
    const staff = await h.signInAs('staff');
    const recruiter = await staff.app.signInAs('recruiter'); // Elena
    expect((await recruiter.get(PROBE)).status).toBe(200);

    const suspended = await staff.post(`/staff/recruiters/${USERS.elena.id}/suspend`);
    expect(suspended.status).toBe(200);
    expect(suspended.body.suspended).toBe(true);
    // Refused at once: 403 with the reason on the first request. On the database the session is
    // gone after that one, so later requests are 401; on the mock every one is 403.
    expect((await recruiter.get(PROBE)).status).toBe(403);
    for (const url of [PROBE, '/me/reports']) {
      expect([401, 403], url).toContain((await recruiter.get(url)).status);
    }
    // Her colleague at the same company keeps access: this isn't a company suspension.
    const tom = await staff.app.signInAs(USERS.tom);
    expect((await tom.get(PROBE)).status).toBe(200);
    const list = (await staff.get('/staff/recruiters')).body as {
      user: { id: string };
      suspended: boolean;
    }[];
    expect(list.find((r) => r.user.id === USERS.elena.id)?.suspended).toBe(true);
    expect(list.find((r) => r.user.id === USERS.tom.id)?.suspended).toBe(false);

    expect((await staff.post(`/staff/recruiters/${USERS.elena.id}/restore`)).body.suspended).toBe(
      false,
    );
    // Back in, with a fresh sign-in.
    const again = await staff.app.signInAs('recruiter');
    expect((await again.get(PROBE)).status).toBe(200);
  });

  it('only suspends recruiters from the recruiters page', async () => {
    const staff = await h.signInAs('staff');
    expect((await staff.post(`/staff/recruiters/${USERS.jordan.id}/suspend`)).status).toBe(404);
    expect((await staff.post(`/staff/recruiters/${USERS.staff.id}/suspend`)).status).toBe(404);
  });
});

describeBackends(['staff', 'staff-tools', 'safety'], 'staff tools: moderation actions', (h) => {
  const decide = (staff: Agent, authorAction: 'warn' | 'suspend') =>
    staff.post(`/staff/moderation/tickets/${SPAM_TICKET}/resolve`, {
      resolution: 'remove',
      authorAction,
      note: 'Spam',
    });
  const actions = async (staff: Agent) =>
    ((await staff.get('/staff/moderation/log')).body as { action: string }[])
      .map((e) => e.action)
      .reverse();

  h.itNeeds(['notifications', 'session'])(
    'warns the author with a notification that no switch can turn off',
    async () => {
      const staff = await h.signInAs('staff');
      const chris = await staff.app.signInAs('alumni_mentor');
      await chris.put('/me/notification-prefs', {
        approvals: false,
        replies: false,
        events: false,
        announcements: false,
      });

      const res = await decide(staff, 'warn');
      expect(res.status).toBe(200);
      const items = (await chris.get('/notifications')).body.items;
      expect(items).toHaveLength(1);
      expect(items[0].kind).toBe('warning');
      // Shows as from Team Impact, never naming the staff member, and never links to the item.
      expect(items[0].actor).toBeNull();
      expect(items[0].target.kind).toBe('community');
      expect(JSON.stringify(items[0])).not.toContain(SPAM_POST);
    },
  );

  it('removes the item and logs the decision', async () => {
    const staff = await h.signInAs('staff');
    const res = await staff.post(`/staff/moderation/tickets/${SPAM_TICKET}/resolve`, {
      resolution: 'remove',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: SPAM_TICKET, status: 'resolved', resolution: 'remove' });
    // Deciding it the other way afterwards is a conflict; the same way again is fine.
    const other = await staff.post(`/staff/moderation/tickets/${SPAM_TICKET}/resolve`, {
      resolution: 'dismiss',
    });
    expect(other.status).toBe(409);
    const same = await staff.post(`/staff/moderation/tickets/${SPAM_TICKET}/resolve`, {
      resolution: 'remove',
    });
    expect(same.status).toBe(200);
    expect(await actions(staff)).toEqual(['remove']);
    const missing = await staff.post(`/staff/moderation/tickets/${id(9999)}/resolve`, {
      resolution: 'remove',
    });
    expect(missing.status).toBe(404);
  });

  it('acts on the author once when the same decision is sent again', async () => {
    const staff = await h.signInAs('staff');
    const chris = await staff.app.signInAs('alumni_mentor');
    expect((await decide(staff, 'warn')).status).toBe(200);
    // A retry (double click, network retry) is answered but warns nobody again.
    expect((await decide(staff, 'warn')).status).toBe(200);
    expect(await actions(staff)).toEqual(['remove', 'warn']);

    // A different action on the same ticket still goes through, once.
    expect((await decide(staff, 'suspend')).status).toBe(200);
    expect((await chris.get(PROBE)).status).toBe(403);
    expect((await staff.post(`/staff/users/${USERS.chris.id}/unsuspend`)).status).toBe(200);
    expect((await decide(staff, 'suspend')).status).toBe(200);
    expect(await actions(staff)).toEqual(['remove', 'warn', 'suspend', 'unsuspend']);
  });

  it('suspends the author: refused at once, listed, and let back in once unsuspended', async () => {
    const staff = await h.signInAs('staff');
    const chris = await staff.app.signInAs('alumni_mentor');
    expect((await chris.get(PROBE)).status).toBe(200);

    expect((await decide(staff, 'suspend')).status).toBe(200);
    expect((await chris.get(PROBE)).status).toBe(403);
    // The next request after that is refused too, whichever way (401 once the session is gone).
    expect([401, 403]).toContain((await chris.get('/me/reports')).status);

    const suspended = (await staff.get('/staff/suspended-users')).body;
    expect(suspended).toHaveLength(1);
    expect(suspended[0].user.id).toBe(USERS.chris.id);
    expect(suspended[0].reason).toBe('Spam');
    expect(suspended[0].ticketId).toBe(SPAM_TICKET);
    expect(suspended[0].suspendedBy.id).toBe(USERS.staff.id);

    const after = await staff.post(`/staff/users/${USERS.chris.id}/unsuspend`);
    expect(after.status).toBe(200);
    expect(after.body).toHaveLength(0);
    expect((await (await staff.app.signInAs('alumni_mentor')).get(PROBE)).status).toBe(200);
    expect((await staff.post(`/staff/users/${USERS.chris.id}/unsuspend`)).status).toBe(404);
  });

  h.itNeeds(['posts', 'communities', 'events', 'notifications', 'session'])(
    'drops a suspended author’s content from feeds and comments, until unsuspended',
    async () => {
      const staff = await h.signInAs('staff');
      const jordan = await staff.app.signInAs('athlete');
      const coach = await staff.app.signInAs('coach');
      const created = await jordan.post(`/communities/${TEAM}/posts`, { text: 'Lift at 6?' });
      await staff.post(
        `/staff/moderation/tickets/${(await ticketOn(staff, created.body.id)).id}/resolve`,
        { resolution: 'dismiss' },
      );
      expect(ids((await coach.get('/feed')).body.items)).toContain(created.body.id);
      const comments = () => coach.get(`/posts/${ANNOUNCEMENT}/comments`);
      expect(ids((await comments()).body)).toContain(JORDAN_COMMENT);

      const teen = await staff.app.signInAs('teen');
      await teen.post('/reports', {
        target: { kind: 'post', id: created.body.id },
        reason: 'bullying',
      });
      const ticket = await ticketOn(staff, created.body.id);
      const res = await staff.post(`/staff/moderation/tickets/${ticket.id}/resolve`, {
        resolution: 'dismiss',
        authorAction: 'suspend',
        note: 'Repeated bullying',
      });
      expect(res.status).toBe(200);
      // Refused everywhere. On the database Better Auth drops a suspended account's sessions at the
      // first refusal (403), so later requests are signed out (401).
      const refused = h.backend === 'mock' ? [403] : [401, 403];
      expect((await jordan.get('/me')).status).toBe(403);
      for (const url of ['/feed', '/events', '/notifications']) {
        expect(refused, url).toContain((await jordan.get(url)).status);
      }
      expect(ids((await coach.get('/feed')).body.items)).not.toContain(created.body.id);
      expect(ids((await comments()).body)).not.toContain(JORDAN_COMMENT);
      await staff.post(`/staff/users/${USERS.jordan.id}/unsuspend`);
      expect(ids((await coach.get('/feed')).body.items)).toContain(created.body.id);
    },
  );

  it('never suspends staff, and leaves the ticket open when refused', async () => {
    const staff = await h.signInAs('staff');
    const athlete = await staff.app.signInAs('athlete');
    const reported = await athlete.post('/reports', {
      target: { kind: 'post', id: ANNOUNCEMENT },
      reason: 'other',
    });
    expect(reported.status).toBe(201);
    const ticket = await ticketOn(staff, ANNOUNCEMENT);
    const res = await staff.post(`/staff/moderation/tickets/${ticket.id}/resolve`, {
      resolution: 'dismiss',
      authorAction: 'suspend',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/Staff accounts can’t be suspended/);
    expect((await ticketOn(staff, ANNOUNCEMENT)).id).toBe(ticket.id);
    expect((await staff.get('/staff/moderation/log')).body).toHaveLength(0);
    expect((await staff.get('/staff/suspended-users')).body).toHaveLength(0);
  });

  it('never suspends a team’s last coach', async () => {
    const staff = await h.signInAs('staff');
    const athlete = await staff.app.signInAs('athlete');
    const reported = await athlete.post('/reports', {
      target: { kind: 'post', id: COACH_POST },
      reason: 'other',
    });
    expect(reported.status).toBe(201);
    const ticket = await ticketOn(staff, COACH_POST);
    const res = await staff.post(`/staff/moderation/tickets/${ticket.id}/resolve`, {
      resolution: 'dismiss',
      authorAction: 'suspend',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/last coach/);
    expect((await (await staff.app.signInAs('coach')).get(PROBE)).status).toBe(200);
  });

  it('logs every staff moderation action: who, what, target, when', async () => {
    const staff = await h.signInAs('staff');
    expect((await decide(staff, 'suspend')).status).toBe(200);
    await staff.post(`/staff/users/${USERS.chris.id}/unsuspend`);
    await staff.post(`/staff/recruiters/${USERS.tom.id}/suspend`);

    const log = (await staff.get('/staff/moderation/log')).body as {
      action: string;
      actor: { id: string };
      target: { kind: string; id: string; label: string };
      ticketId: string | null;
      note: string | null;
      createdAt: string;
    }[];
    // Newest first.
    expect(log.map((e) => [e.action, e.target.id])).toEqual([
      ['suspend', USERS.tom.id],
      ['unsuspend', USERS.chris.id],
      ['suspend', USERS.chris.id],
      ['remove', SPAM_POST],
    ]);
    for (const e of log) {
      expect(e.actor.id).toBe(USERS.staff.id);
      expect(Date.parse(e.createdAt)).not.toBeNaN();
    }
    expect(log[3]!.ticketId).toBe(SPAM_TICKET);
    expect(log[3]!.target.kind).toBe('post');
    expect(log[2]!.note).toBe('Spam');
    expect(log[2]!.target).toEqual({ kind: 'user', id: USERS.chris.id, label: 'Chris Doyle' });
  });

  it('refuses every staff route to everyone but staff', async () => {
    const first = await h.signInAs('coach');
    const roles: Role[] = [
      'coach',
      'athlete',
      'parent',
      'teen',
      'recruiter',
      'alumni_athlete',
      'alumni_mentor',
    ];
    for (const role of roles) {
      const u = role === 'coach' ? first : await first.app.signInAs(role);
      const calls = [
        u.get('/staff/recruiters'),
        u.get('/staff/suspended-users'),
        u.get('/staff/moderation/log'),
        u.get('/staff/moderation/tickets'),
        u.get('/staff/teams'),
        u.get('/staff/companies'),
        u.get('/staff/communities'),
        u.get('/staff/identity-searches'),
        u.post(`/staff/recruiters/${USERS.tom.id}/suspend`),
        u.post(`/staff/recruiters/${USERS.tom.id}/restore`),
        u.post(`/staff/users/${USERS.sam.id}/unsuspend`),
        u.post(`/staff/moderation/tickets/${SPAM_TICKET}/resolve`, {
          resolution: 'remove',
          authorAction: 'suspend',
        }),
        u.put(`/staff/communities/${id(304)}/official`, { official: false }),
      ];
      for (const r of await Promise.all(calls)) expect(r.status, role).toBe(403);
    }
    // And signed out.
    expect((await first.app.anonymous().get('/staff/teams')).status).toBe(401);
  });
});

describe('suspension rules on the world', () => {
  const fresh = () => new MockWorld({ identitySearch: true, medicalCommunities: true });

  it('keeps a suspended parent’s children', () => {
    const w = fresh();
    const lisa = w.user(USERS.lisa.id)!;
    expect(suspend(w, w.user(USERS.staff.id)!, lisa)).toBeNull();
    expect(isSuspended(w, lisa.id)).toBe(true);
    expect(w.children.some((c) => c.id === CHILD && c.parentId === lisa.id)).toBe(true);
  });

  it('finds no account behind a child’s profile, so a child can’t be warned or suspended', () => {
    const w = fresh();
    const result = authorOf(w, { kind: 'profile', id: CHILD });
    expect('status' in result && result.status).toBe(400);
  });

  it('drops a suspended athlete from the employer portal', () => {
    const w = fresh();
    const card = w.cards.find((c) => c.face.athleteId === USERS.jordan.id)!;
    expect(w.recruiterCanSee(card)).toBe(true);
    suspend(w, w.user(USERS.staff.id)!, w.user(USERS.jordan.id)!);
    expect(w.recruiterCanSee(card)).toBe(false);
  });
});
