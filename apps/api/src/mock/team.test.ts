import { afterEach, expect, it } from 'vitest';
import type { Role } from '@team-impact/contracts';
import { buildApp } from '../app';
import { DEFAULT_PREFS } from './activity';
import { CHILDREN, id, USERS } from './fixtures';
import {
  acceptCoachInvite,
  createCoachInvite,
  createQrCode,
  decideJoinRequest,
  findCoachInvite,
  hashInviteToken,
  INVITE_TOKENS,
  liveQrCode,
  memberView,
  redeemQrCode,
  revokeQrCode,
  usableInvite,
} from './team';
import { describeBackends, type Harness, sentMail, tokenOf } from '../test/backends';
import { MockWorld } from './world';

const TEAM = id(201); // Tufts women's soccer: one coach, four athletes, two parents, a teen
const OTHER_TEAM = id(202); // invited, no coach yet
const KAI_REQUEST = id(1101);
const LIVE_CODE = id(1201);
const REVOKED_CODE = id(1202);
const COACH_POST = id(401); // approved, in the soccer team's community
const MATEO = CHILDREN[0]!; // Lisa's son

let close: (() => Promise<void>) | undefined;
afterEach(() => close?.());

/** A fresh mock API, signed in as `role`'s fixture user: for the mock-only dev outbox tests. */
const signIn = async (role: Role, { devOutbox = false } = {}) => {
  const app = await buildApp({
    sessionSecret: 'x'.repeat(32),
    corsOrigins: [],
    mock: true,
    devOutbox,
  });
  close = () => app.close();
  const res = await app.inject({ method: 'POST', url: '/auth/dev-sign-in', payload: { role } });
  expect(res.statusCode).toBe(200);
  const cookie = res.cookies[0]!;
  const call = async (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    payload?: object,
  ) => {
    const r = await app.inject({ method, url, payload, cookies: { [cookie.name]: cookie.value } });
    // A 204 has no body to parse.
    return { status: r.statusCode, body: r.body ? r.json() : undefined, text: r.body };
  };
  return { call };
};

/**
 * One app (on the block's backend), several people: each `as(role)` signs in on the same world
 * and returns a `(method, url, body?)` caller.
 */
const people = async (h: Harness) => {
  const app = await h.start();
  return async (role: Role, newcomer = false) => {
    const agent = await app.signInAs(role, { newcomer });
    return (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) =>
      agent.call(method, url, payload);
  };
};

const userIds = (members: { user: { id: string } }[]) => members.map((m) => m.user.id);

describeBackends(['team'], 'team: join approvals', (h) => {
  it('shows the coach their team’s pending requests', async () => {
    const { call } = await h.signInAs('coach');
    const res = await call('GET', `/teams/${TEAM}/join-requests`);
    expect(res.status).toBe(200);
    expect(res.body.map((r: { id: string }) => r.id)).toEqual([KAI_REQUEST]);
  });

  it('approving adds the requester to the roster, once', async () => {
    const { call } = await h.signInAs('coach');
    const res = await call('POST', `/join-requests/${KAI_REQUEST}/decision`, {
      decision: 'approve',
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('approved');
    const roster = await call('GET', `/teams/${TEAM}/members`);
    expect(userIds(roster.body.athletes)).toContain(USERS.kai.id);
    expect(roster.body.pendingRequestCount).toBe(0);
    const again = await call('POST', `/join-requests/${KAI_REQUEST}/decision`, {
      decision: 'decline',
    });
    expect(again.status).toBe(409);
  });

  it('declining leaves the requester off the team', async () => {
    const { call } = await h.signInAs('coach');
    await call('POST', `/join-requests/${KAI_REQUEST}/decision`, { decision: 'decline' });
    const roster = await call('GET', `/teams/${TEAM}/members`);
    expect(userIds(roster.body.athletes)).not.toContain(USERS.kai.id);
  });

  it('only the team’s coaches and staff can see or decide requests', async () => {
    for (const role of ['athlete', 'parent', 'teen'] as const) {
      const { call } = await signIn(role);
      expect((await call('GET', `/teams/${TEAM}/join-requests`)).status, role).toBe(403);
      const res = await call('POST', `/join-requests/${KAI_REQUEST}/decision`, {
        decision: 'approve',
      });
      expect(res.status, role).toBe(403);
    }
    const { call } = await h.signInAs('recruiter');
    expect((await call('GET', `/teams/${TEAM}/join-requests`)).status).toBe(404);
    const res = await call('POST', `/join-requests/${KAI_REQUEST}/decision`, {
      decision: 'approve',
    });
    expect(res.status).toBe(403);
  });

  h.itMockOnly('approval notifies the requester, unless they turned approvals off', () => {
    const world = new MockWorld({ identitySearch: true });
    const coach = world.user(USERS.coach.id)!;
    decideJoinRequest(world, coach, KAI_REQUEST, 'approve');
    const sent = world.notifications.filter((n) => n.userId === USERS.kai.id);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: 'join_approved', actorId: coach.id });

    const quiet = new MockWorld({ identitySearch: true });
    quiet.notificationPrefs.set(USERS.kai.id, {
      approvals: false,
      replies: true,
      events: true,
      announcements: true,
      emailDigest: false,
    });
    decideJoinRequest(quiet, quiet.user(USERS.coach.id)!, KAI_REQUEST, 'approve');
    expect(quiet.notifications.filter((n) => n.userId === USERS.kai.id)).toEqual([]);
  });

  h.itMockOnly('declining sends no notification', () => {
    const world = new MockWorld({ identitySearch: true });
    decideJoinRequest(world, world.user(USERS.coach.id)!, KAI_REQUEST, 'decline');
    expect(world.notifications.filter((n) => n.userId === USERS.kai.id)).toEqual([]);
  });

  /** A world where Kai has two phones and someone else has one. */
  const withPhones = () => {
    const world = new MockWorld({ identitySearch: true });
    const at = new Date().toISOString();
    world.devices.push(
      { userId: USERS.kai.id, token: 'kai-phone', platform: 'ios', createdAt: at },
      { userId: USERS.kai.id, token: 'kai-tablet', platform: 'android', createdAt: at },
      { userId: USERS.jordan.id, token: 'jordan-phone', platform: 'ios', createdAt: at },
    );
    return world;
  };

  h.itMockOnly('approval pushes to each of the requester’s phones, and no one else’s', () => {
    const world = withPhones();
    decideJoinRequest(world, world.user(USERS.coach.id)!, KAI_REQUEST, 'approve');
    const notification = world.notifications.find((n) => n.userId === USERS.kai.id)!;
    expect(world.pushOutbox.map((p) => p.token).sort()).toEqual(['kai-phone', 'kai-tablet']);
    for (const push of world.pushOutbox) {
      expect(push).toMatchObject({
        notificationId: notification.id,
        userId: USERS.kai.id,
        text: notification.text,
        target: notification.target,
      });
    }
  });

  h.itMockOnly('approval pushes nothing when the requester turned approvals off', () => {
    const world = withPhones();
    world.notificationPrefs.set(USERS.kai.id, { ...DEFAULT_PREFS, approvals: false });
    decideJoinRequest(world, world.user(USERS.coach.id)!, KAI_REQUEST, 'approve');
    expect(world.pushOutbox).toEqual([]);
  });

  h.itMockOnly('declining pushes nothing', () => {
    const world = withPhones();
    decideJoinRequest(world, world.user(USERS.coach.id)!, KAI_REQUEST, 'decline');
    expect(world.pushOutbox).toEqual([]);
  });

  it('staff can decide', async () => {
    const { call } = await h.signInAs('staff');
    const res = await call('POST', `/join-requests/${KAI_REQUEST}/decision`, {
      decision: 'approve',
    });
    expect(res.status).toBe(200);
  });

  h.itMockOnly('a coach can’t decide for a team they don’t coach', () => {
    const world = new MockWorld({ identitySearch: true });
    world.joinRequests.push({
      ...world.joinRequests[0]!,
      id: id(1199),
      teamId: OTHER_TEAM,
    });
    const coach = world.user(USERS.coach.id)!;
    // What the route calls; Dana coaches soccer, not lacrosse.
    const result = decideJoinRequest(world, coach, id(1199), 'approve');
    expect(result).toEqual({ error: 'Only this team’s coaches can decide', status: 403 });
    expect(world.teamIdsOf(USERS.kai.id)).not.toContain(OTHER_TEAM);
  });
});

describeBackends(['team'], 'team: the team community follows the team', (h) => {
  const teamCommunity = (world: MockWorld) =>
    world.communities.find((c) => c.kind === 'team' && c.teamId === TEAM)!;

  h.itMockOnly('coach approval brings the team community and its posts with it', () => {
    const world = new MockWorld({ identitySearch: true });
    const kai = world.user(USERS.kai.id)!;
    expect(world.canSeeCommunity(teamCommunity(world), kai)).toBe(false);
    decideJoinRequest(world, world.user(USERS.coach.id)!, KAI_REQUEST, 'approve');
    expect(world.community(teamCommunity(world), kai).myMembership).not.toBeNull();
    expect(world.feed(kai).map((p) => p.id)).toContain(COACH_POST);
  });

  h.itMockOnly('a QR join does the same, with no approval', () => {
    const world = new MockWorld({ identitySearch: true });
    const leo = world.user(USERS.leo.id)!;
    expect(world.canSeeCommunity(teamCommunity(world), leo)).toBe(false);
    const live = world.qrCodes.find((c) => c.id === LIVE_CODE)!;
    expect(redeemQrCode(world, leo, live.shortCode)).toMatchObject({ joined: true });
    expect(world.community(teamCommunity(world), leo).myMembership).not.toBeNull();
    expect(world.feed(leo).map((p) => p.id)).toContain(COACH_POST);
  });
});

describeBackends(['team'], 'team: roster', (h) => {
  it('groups the team, with each parent’s children', async () => {
    const { call } = await h.signInAs('coach');
    const res = await call('GET', `/teams/${TEAM}/members`);
    expect(res.status).toBe(200);
    expect(userIds(res.body.coaches)).toEqual([USERS.coach.id]);
    expect(userIds(res.body.athletes).sort()).toEqual(
      [USERS.jordan.id, USERS.sam.id, USERS.riley.id, USERS.ava.id, USERS.priya.id].sort(),
    );
    expect(userIds(res.body.teens)).toEqual([USERS.noah.id]);
    const lisa = res.body.parents.find(
      (p: { user: { id: string } }) => p.user.id === USERS.lisa.id,
    );
    expect(lisa.children).toEqual([{ id: MATEO.id, firstName: 'Mateo' }]);
    expect(res.body.canManage).toBe(true);
    expect(res.body.pendingRequestCount).toBe(1);
  });

  it('gives the team’s coaches families’ contact details', async () => {
    const { call } = await h.signInAs('coach');
    const res = await call('GET', `/teams/${TEAM}/members`);
    const lisa = res.body.parents.find(
      (p: { user: { id: string } }) => p.user.id === USERS.lisa.id,
    );
    expect(lisa.contact.email).toBe(USERS.lisa.email);
    expect(lisa.contact.phone).toBeTruthy();
  });

  it('never gives a teen any contact details', async () => {
    const { call } = await h.signInAs('teen');
    const res = await call('GET', `/teams/${TEAM}/members`);
    expect(res.status).toBe(200);
    expect(res.body.canManage).toBe(false);
    expect(res.body.pendingRequestCount).toBeNull();
    for (const p of res.body.parents) expect(p.contact).toBeNull();
    expect(res.text).not.toContain('@');
    expect(res.text).not.toContain('555');
  });

  it('gives athletes, parents and staff no family contacts either', async () => {
    for (const role of ['athlete', 'parent', 'staff'] as const) {
      const { call } = await signIn(role);
      const res = await call('GET', `/teams/${TEAM}/members`);
      expect(res.status, role).toBe(200);
      expect(res.text, role).not.toContain('@');
    }
  });

  it('hides the roster from anyone off the team', async () => {
    for (const role of ['recruiter', 'member'] as const) {
      const { call } = await signIn(role);
      expect((await call('GET', `/teams/${TEAM}/members`)).status, role).toBe(404);
    }
  });
});

describeBackends(['team', 'safety'], 'team: approving a deleted requester', (h) => {
  it('answers 404 when the requester deleted their account first', async () => {
    const app = await h.start();
    const kai = await app.signInAs(USERS.kai);
    expect((await kai.delete('/me')).status).toBe(204);
    const coach = await app.signInAs('coach');
    const res = await coach.post(`/join-requests/${KAI_REQUEST}/decision`, {
      decision: 'approve',
    });
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe('No such request');
    const roster = await coach.get(`/teams/${TEAM}/members`);
    expect(roster.status).toBe(200);
    expect(roster.text).not.toContain(USERS.kai.id);
  });
});

describeBackends(['team'], 'team: removing members', (h) => {
  it('removing a parent also takes their under-13 child off the team', async () => {
    const { call } = await h.signInAs('coach');
    const res = await call('DELETE', `/teams/${TEAM}/members/${USERS.lisa.id}`);
    expect(res.status).toBe(200);
    expect(res.body.removedChildren).toEqual([{ id: MATEO.id, firstName: 'Mateo' }]);
    expect(userIds(res.body.roster.parents)).not.toContain(USERS.lisa.id);
    // Mark's child stays with Mark.
    const mark = res.body.roster.parents.find(
      (p: { user: { id: string } }) => p.user.id === USERS.mark.id,
    );
    expect(mark.children.map((c: { firstName: string }) => c.firstName)).toEqual(['Ella']);
  });

  it('a team always keeps one coach', async () => {
    const { call } = await h.signInAs('coach');
    const res = await call('DELETE', `/teams/${TEAM}/members/${USERS.coach.id}`);
    expect(res.status).toBe(409);
  });

  it('only coaches and staff remove members', async () => {
    const { call } = await h.signInAs('athlete');
    const res = await call('DELETE', `/teams/${TEAM}/members/${USERS.sam.id}`);
    expect(res.status).toBe(403);
  });
});

describeBackends(
  ['team', 'join'],
  'team: withdrawing a join request (athlete smoke test B5 follow-up)',
  (h) => {
    /** One app with a newcomer athlete (Leo) and the soccer coach signed in. */
    const twoUsers = async () => {
      const as = await people(h);
      return { leo: await as('athlete', true), coach: await as('coach') };
    };
    const ask = { role: 'athlete', teamId: TEAM, classYear: 2029 };
    const waiting = async (coach: Awaited<ReturnType<typeof twoUsers>>['coach']) =>
      ((await coach('GET', `/teams/${TEAM}/join-requests`)).body as { requester: { id: string } }[])
        .map((r) => r.requester.id)
        .filter((u) => u === USERS.leo.id);

    it('deletes the request, so the coach can no longer let them in', async () => {
      const { leo, coach } = await twoUsers();
      const request = await leo('POST', '/join-requests', ask);
      expect(request.status).toBe(201);
      expect(await waiting(coach)).toEqual([USERS.leo.id]);

      expect((await leo('DELETE', `/teams/${TEAM}/join-request`)).status).toBe(204);
      expect(await waiting(coach)).toEqual([]);
      const decide = { decision: 'approve' };
      expect(
        (await coach('POST', `/join-requests/${request.body.id}/decision`, decide)).status,
      ).toBe(404);
      expect((await leo('GET', '/me')).body.teamIds).toEqual([]);
      // Nothing left to withdraw, and they can ask again.
      expect((await leo('DELETE', `/teams/${TEAM}/join-request`)).status).toBe(404);
      expect((await leo('POST', '/join-requests', ask)).status).toBe(201);
    });

    it('says so once the coach has already let them in', async () => {
      const { leo, coach } = await twoUsers();
      const request = await leo('POST', '/join-requests', ask);
      await coach('POST', `/join-requests/${request.body.id}/decision`, { decision: 'approve' });
      expect((await leo('DELETE', `/teams/${TEAM}/join-request`)).status).toBe(409);
      expect((await leo('GET', '/me')).body.teamIds).toContain(TEAM);
    });

    it('only withdraws the requester’s own request', async () => {
      const { leo, coach } = await twoUsers();
      await leo('POST', '/join-requests', ask);
      // The coach has no request of their own to this team; Leo's stays.
      expect((await coach('DELETE', `/teams/${TEAM}/join-request`)).status).toBe(403);
      expect(await waiting(coach)).toEqual([USERS.leo.id]);
    });
  },
);

describeBackends(['team'], 'team: a parent leaving', (h) => {
  h.itNeeds(['profiles'])('takes the parent and their child off the team', async () => {
    const { call } = await h.signInAs('parent');
    expect((await call('POST', `/teams/${TEAM}/leave`)).status).toBe(204);
    expect((await call('GET', '/me')).body.teamIds).not.toContain(TEAM);
    expect((await call('GET', `/teams/${TEAM}/members`)).status).toBe(404);
    // Mateo is still Lisa's to see, but no longer on a team.
    const mateo = await call('GET', `/profiles/${MATEO.id}`);
    expect(mateo.status).toBe(200);
    expect(mateo.body.team).toBeNull();
    // Leaving again finds no team to leave.
    expect((await call('POST', `/teams/${TEAM}/leave`)).status).toBe(404);
  });

  it('only parents leave on their own; the coach takes others off', async () => {
    for (const role of ['athlete', 'teen', 'coach'] as const) {
      const { call } = await signIn(role);
      expect((await call('POST', `/teams/${TEAM}/leave`)).status, role).toBe(403);
      expect((await call('GET', `/teams/${TEAM}/members`)).status, role).toBe(200);
    }
  });

  it('is not found for anyone off the team', async () => {
    const { call } = await h.signInAs('recruiter');
    expect((await call('POST', `/teams/${TEAM}/leave`)).status).toBe(404);
  });
});

describeBackends(['team'], 'team: QR codes', (h) => {
  it('lists, creates with a label and short code, and revokes', async () => {
    const { call } = await h.signInAs('coach');
    const list = await call('GET', `/teams/${TEAM}/qr-codes`);
    expect(list.status).toBe(200);
    expect(list.body.map((c: { id: string }) => c.id).sort()).toEqual([
      LIVE_CODE,
      REVOKED_CODE,
      id(1203),
    ]);

    const created = await call('POST', `/teams/${TEAM}/qr-codes`, {
      lifetime: 'tonight',
      label: 'Parents’ night',
    });
    expect(created.status).toBe(201);
    expect(created.body.label).toBe('Parents’ night');
    expect(created.body.shortCode).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect(created.body.revokedAt).toBeNull();

    const revoked = await call('POST', `/qr-codes/${created.body.id}/revoke`);
    expect(revoked.status).toBe(200);
    expect(revoked.body.revokedAt).not.toBeNull();
  });

  it('lists who joined through a code', async () => {
    const { call } = await h.signInAs('coach');
    const res = await call('GET', `/qr-codes/${LIVE_CODE}/joins`);
    expect(res.status).toBe(200);
    expect(res.body.map((j: { user: { id: string } }) => j.user.id)).toContain(USERS.jordan.id);
  });

  it('keeps codes and tokens from everyone but the team’s coaches', async () => {
    for (const role of ['athlete', 'parent', 'teen', 'staff'] as const) {
      const { call } = await signIn(role);
      expect((await call('GET', `/teams/${TEAM}/qr-codes`)).status, role).toBe(403);
      expect((await call('GET', `/qr-codes/${LIVE_CODE}/joins`)).status, role).toBe(403);
    }
  });

  h.itMockOnly('a revoked or expired code can’t be used to join', () => {
    const world = new MockWorld({ identitySearch: true });
    const coach = world.user(USERS.coach.id)!;
    const leo = world.user(USERS.leo.id)!;
    const revoked = world.qrCodes.find((c) => c.id === REVOKED_CODE)!;
    expect(liveQrCode(world, revoked.token)).toBeNull();
    expect(redeemQrCode(world, leo, revoked.shortCode)).toMatchObject({ status: 410 });
    expect(world.teamIdsOf(leo.id)).not.toContain(TEAM);

    const code = createQrCode(world, coach, TEAM, 'tonight', undefined);
    const later = Date.now() + 7 * 3_600_000;
    expect(redeemQrCode(world, leo, code.token, later)).toMatchObject({
      status: 410,
      message: expect.stringMatching(/expired/),
    });

    revokeQrCode(code);
    expect(redeemQrCode(world, leo, code.token)).toMatchObject({
      status: 410,
      message: expect.stringMatching(/turned this code off/),
    });
    expect(world.teamIdsOf(leo.id)).not.toContain(TEAM);
  });

  h.itMockOnly('a live code joins the team and lands on the code’s join list', () => {
    const world = new MockWorld({ identitySearch: true });
    const leo = world.user(USERS.leo.id)!;
    const live = world.qrCodes.find((c) => c.id === LIVE_CODE)!;
    // Typed by hand, in lower case with a dash.
    const typed = `${live.shortCode.slice(0, 4)}-${live.shortCode.slice(4)}`.toLowerCase();
    expect(redeemQrCode(world, leo, typed)).toMatchObject({ joined: true });
    expect(world.teamIdsOf(leo.id)).toContain(TEAM);
    expect(live.joins.map((j) => j.userId)).toContain(leo.id);
  });

  h.itMockOnly('recruiters and members can’t join with a code', () => {
    const world = new MockWorld({ identitySearch: true });
    const live = world.qrCodes.find((c) => c.id === LIVE_CODE)!;
    for (const u of [USERS.elena, USERS.chris]) {
      expect(redeemQrCode(world, world.user(u.id)!, live.token)).toMatchObject({ status: 403 });
      expect(world.teamIdsOf(u.id)).not.toContain(TEAM);
    }
  });
});

describeBackends(
  ['team', 'signup'],
  'team: codes and invites made by a coach work in the sign-up routes',
  (h) => {
    const world = async () => ({ as: await people(h) });

    it('a new code’s short code joins the team and lands on its join list', async () => {
      const { as } = await world();
      const coach = await as('coach');
      const code = (await coach('POST', `/teams/${TEAM}/qr-codes`, { lifetime: 'day' })).body;
      const leo = await as('athlete', true);
      const typed = `${code.shortCode.slice(0, 4)}-${code.shortCode.slice(4)}`.toLowerCase();
      expect((await leo('GET', `/qr/${typed}`)).status).toBe(200);
      expect((await leo('POST', `/qr/${typed}/join`)).status).toBe(201);
      const joins = await coach('GET', `/qr-codes/${code.id}/joins`);
      expect(joins.body.map((j: { user: { id: string } }) => j.user.id)).toEqual([USERS.leo.id]);

      await coach('POST', `/qr-codes/${code.id}/revoke`);
      const eli = await as('teen', true);
      expect((await eli('POST', `/qr/${code.token}/join`)).status).toBe(410);
    });

    h.itMockOnly('an invite a coach sends is the one `/invites/:token` accepts', () => {
      // The token is only ever emailed, so this goes through the shared helpers directly.
      const w = new MockWorld({ identitySearch: true });
      const coach = w.user(USERS.coach.id)!;
      const made = createCoachInvite(w, coach, TEAM, 'assistant@tufts.edu');
      if ('error' in made) throw new Error(made.error);
      // The link carries the raw token; the lookup hashes it to find the stored invite.
      const found = usableInvite(w, made.token);
      expect(found).toBe(made.invite);
      const assistant = { ...coach, id: id(5999), email: 'assistant@tufts.edu' };
      w.users.push(assistant);
      acceptCoachInvite(w, made.invite, assistant);
      expect(w.teamIdsOf(assistant.id)).toContain(TEAM);
      expect(usableInvite(w, made.token)).toMatchObject({ status: 410 });
    });

    h.itMockOnly('stores only a hash of each invite token', () => {
      const w = new MockWorld({ identitySearch: true });
      const made = createCoachInvite(w, w.user(USERS.coach.id)!, TEAM, 'assistant@tufts.edu');
      if ('error' in made) throw new Error(made.error);

      // Every stored field at once, so a raw token under any name would show up here.
      const stored = JSON.stringify(w.coachInvites);
      expect(stored).not.toContain(made.token);
      for (const token of Object.values(INVITE_TOKENS)) expect(stored).not.toContain(token);
      expect(made.invite.tokenHash).toBe(hashInviteToken(made.token));
      // The stored hash is not itself a key: looking it up as a token finds nothing.
      expect(usableInvite(w, made.invite.tokenHash)).toMatchObject({ status: 404 });
    });

    h.itMockOnly('records who added each coach, and nobody for QR and request joins', () => {
      const w = new MockWorld({ identitySearch: true });
      const coach = w.user(USERS.coach.id)!;
      const made = createCoachInvite(w, coach, TEAM, 'assistant@tufts.edu');
      if ('error' in made) throw new Error(made.error);
      const assistant = { ...coach, id: id(5998), email: 'assistant@tufts.edu' };
      w.users.push(assistant);
      acceptCoachInvite(w, made.invite, assistant);

      const added = w.teamMembers.find((m) => m.teamId === TEAM && m.userId === assistant.id)!;
      expect(memberView(w, added)?.addedBy?.id).toBe(coach.id);
      expect(added.joinedAt).toBe(made.invite.acceptedAt);
      const jordan = w.teamMembers.find((m) => m.userId === USERS.jordan.id)!;
      expect(memberView(w, jordan)?.addedBy).toBeNull();
    });

    it('the roster shows who added each coach', async () => {
      const { call } = await h.signInAs('coach');
      const roster = (await call('GET', `/teams/${TEAM}/members`)).body;
      expect(roster.coaches[0].addedBy).toMatchObject({ id: USERS.staff.id });
      expect(roster.athletes.every((a: { addedBy: unknown }) => a.addedBy === null)).toBe(true);
    });

    h.itMockOnly('accepting the first coach’s invite makes the team live', () => {
      const w = new MockWorld({ identitySearch: true });
      const invite = w.coachInvites.find((i) => i.teamId === OTHER_TEAM)!;
      const pat = { ...w.user(USERS.coach.id)!, id: id(5998), email: invite.email };
      w.users.push(pat);
      acceptCoachInvite(w, invite, pat);
      expect(w.teams.find((t) => t.id === OTHER_TEAM)?.status).toBe('live');
    });
  },
);

describeBackends(['team'], 'team: coach invites and edits', (h) => {
  it('a coach can’t invite coaches to, or withdraw invites from, another team', async () => {
    // Dana coaches soccer, not lacrosse. A team she isn't on answers like one that doesn't exist.
    const { call } = await h.signInAs('coach');
    const invite = await call('POST', `/teams/${OTHER_TEAM}/coach-invites`, {
      email: 'someone@tufts.edu',
    });
    expect(invite.status).toBe(404);
    expect((await call('POST', `/coach-invites/${id(1401)}/revoke`)).status).toBe(404);
    expect((await call('GET', `/teams/${OTHER_TEAM}/coach-invites`)).status).toBe(404);
  });

  it('a coach invites another coach and sees the invite waiting', async () => {
    const { call } = await h.signInAs('coach');
    const res = await call('POST', `/teams/${TEAM}/coach-invites`, {
      email: 'Assistant.Coach@Tufts.edu',
    });
    expect(res.status).toBe(201);
    expect(res.body.email).toBe('assistant.coach@tufts.edu');
    expect(res.text).not.toContain('token');
    const list = await call('GET', `/teams/${TEAM}/coach-invites`);
    expect(list.body.map((i: { id: string }) => i.id)).toEqual([res.body.id]);
    const dupe = await call('POST', `/teams/${TEAM}/coach-invites`, {
      email: 'assistant.coach@tufts.edu',
    });
    expect(dupe.status).toBe(409);
    const revoked = await call('POST', `/coach-invites/${res.body.id}/revoke`);
    expect(revoked.body.revokedAt).not.toBeNull();
    expect((await call('GET', `/teams/${TEAM}/coach-invites`)).body).toEqual([]);
  });

  it('emails the coach’s invite as an https app link that opens the invite', async () => {
    const coach = await h.signInAs('coach');
    const before = sentMail(coach.app).length;
    const made = await coach.post(`/teams/${TEAM}/coach-invites`, {
      email: 'new.assistant@tufts.edu',
    });
    expect(made.status).toBe(201);
    expect(made.text).not.toContain('invite/'); // the response never carries the token
    const mail = sentMail(coach.app).slice(before);
    expect(mail).toHaveLength(1);
    expect(mail[0]!.to).toBe('new.assistant@tufts.edu');
    // `${ATHLETE_APP_URL}/invite/<token>`, never the app scheme: it has to open from any mail app.
    expect(mail[0]!.link).toMatch(/^https?:\/\/[^/]+\/invite\/[A-Za-z0-9_-]{32}$/);
    const opened = await coach.app.anonymous().get(`/invites/${tokenOf(mail[0]!.link)}`);
    expect(opened.status).toBe(200);
    expect(opened.body.email).toBe('new.assistant@tufts.edu');
  });

  it('only coaches and staff invite coaches', async () => {
    const { call } = await h.signInAs('athlete');
    const res = await call('POST', `/teams/${TEAM}/coach-invites`, { email: 'x@tufts.edu' });
    expect(res.status).toBe(403);
  });

  h.itMockOnly('an invite token is findable until it is revoked', () => {
    const world = new MockWorld({ identitySearch: true });
    world.coachInvites.push({
      id: id(1301),
      teamId: TEAM,
      email: 'a@tufts.edu',
      tokenHash: hashInviteToken('invite-token-0000000001'),
      invitedById: USERS.coach.id,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      acceptedAt: null,
      revokedAt: null,
      createdAt: new Date().toISOString(),
    });
    expect(findCoachInvite(world, 'invite-token-0000000001')?.id).toBe(id(1301));
    world.coachInvites.find((i) => i.id === id(1301))!.revokedAt = new Date().toISOString();
    expect(findCoachInvite(world, 'invite-token-0000000001')).toBeNull();
  });

  it('a coach edits the team’s name, colour and about', async () => {
    const { call } = await h.signInAs('coach');
    const res = await call('PATCH', `/teams/${TEAM}`, {
      name: 'Jumbos Soccer',
      color: '#5A2D82',
      about: null,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Jumbos Soccer', color: '#5A2D82', about: null });
    const roster = await call('GET', `/teams/${TEAM}/members`);
    expect(roster.body.team.name).toBe('Jumbos Soccer');
  });

  it('only coaches and staff edit the team', async () => {
    const { call } = await h.signInAs('parent');
    expect((await call('PATCH', `/teams/${TEAM}`, { name: 'Ours' })).status).toBe(403);
  });
  // The dev outbox is the mock's: the real API emails through the identity mailer.
  h.itMockOnly('emails the invite link, and that link is the one that opens it', async () => {
    const { call } = await signIn('coach', { devOutbox: true });
    const made = await call('POST', `/teams/${TEAM}/coach-invites`, {
      email: 'new.assistant@tufts.edu',
    });
    expect(made.status).toBe(201);
    expect(made.text).not.toContain('invite/'); // the response never carries the token

    const [email] = (await call('GET', '/dev/outbox?to=new.assistant@tufts.edu')).body;
    expect(email).toMatchObject({ to: 'new.assistant@tufts.edu' });
    const token = email.link.split('/invite/')[1];
    expect((await call('GET', `/invites/${token}`)).status).toBe(200);
  });

  h.itMockOnly('has no dev outbox unless asked for, since it hands out invite links', async () => {
    const { call } = await signIn('coach');
    await call('POST', `/teams/${TEAM}/coach-invites`, { email: 'new.assistant@tufts.edu' });
    expect((await call('GET', '/dev/outbox')).status).toBe(404);
  });
});

describeBackends(['team', 'profiles'], 'team: athletes’ family contacts', (h) => {
  /** Jordan's contact as Lisa (a parent on the team) sees it, after Jordan saves `contact`. */
  const jordanContactAfter = async (contact: object) => {
    const app = await h.start();
    const jordan = await app.signInAs('athlete');
    expect((await jordan.put('/me/settings', { contact })).status).toBe(200);
    const lisa = await app.signInAs('parent');
    const res = await lisa.get(`/teams/${TEAM}/athlete-contacts`);
    expect(res.status).toBe(200);
    return res.body.find((a: { athlete: { id: string } }) => a.athlete.id === USERS.jordan.id)
      .contact;
  };

  it('shares the athlete’s contact email, never their sign-in email', async () => {
    expect(await jordanContactAfter({ email: 'jordan.public@example.org' })).toEqual({
      email: 'jordan.public@example.org',
    });
  });

  it('shares no email when the athlete has cleared it', async () => {
    const contact = await jordanContactAfter({ email: null });
    expect(contact).not.toHaveProperty('email');
    expect(JSON.stringify(contact)).not.toContain(USERS.jordan.email);
  });
});
