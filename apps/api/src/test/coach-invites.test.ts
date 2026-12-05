import { expect, it } from 'vitest';
import { coachInvites } from '../db/schema';
import { findCoachInvite as findCoachInviteInDb } from '../coach-invites';
import { hashInviteToken } from '../team-tokens';
import { id, USERS } from '../mock/fixtures';
import { findCoachInvite as findCoachInviteInWorld } from '../mock/team';
import { INVITE_TOKENS } from '../mock/team';
import { type Agent, type BackendApp, describeBackends, sentMail, tokenOf } from './backends';

const NORTHEASTERN = id(702);
const SOCCER = id(201); // live; Dana (dana.rivera@tufts.edu) is its coach
const LACROSSE = id(202); // invited: Pat's invite is pending
const LACROSSE_INVITE = id(1401);
const REVOKED_INVITE = id(1402);
const EXPIRED_INVITE = id(1403);

const DANA = 'dana.rivera@tufts.edu';
const PAT = 'pat.nguyen@tufts.edu';

const usable = (found: { state: string; problem: unknown } | null) =>
  found?.state === 'valid' && !found.problem;

/** Whether this raw token opens a pending invite, on either backend. */
const resolves = async (app: BackendApp, token: string) =>
  app.world
    ? findCoachInviteInWorld(app.world, token) !== null
    : usable(await findCoachInviteInDb(app.db!.db, token));

/** The stored row of an invite, as JSON, on either backend. */
const stored = async (app: BackendApp, inviteId: string) => {
  if (app.world) return app.world.coachInvites.find((i) => i.id === inviteId)!;
  const rows = await app.db!.db.select().from(coachInvites);
  return rows.find((i) => i.id === inviteId)!;
};

const invitesOf = async (staff: Agent, teamId: string) =>
  (
    (await staff.get(`/staff/teams/${teamId}/coaches`)).body as {
      invites: { id: string; email: string; revokedAt: string | null }[];
    }
  ).invites;

describeBackends('staff-admin', 'coach invites: sending', (h) => {
  const itReal = h.backend === 'real' ? it : it.skip;

  it('emails one link, and stores only the token’s hash', async () => {
    const staff = await h.signInAs('staff');
    const before = sentMail(staff.app).length;
    const res = await staff.post(`/staff/teams/${SOCCER}/coach-invites`, {
      email: 'Robin@Tufts.edu',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ teamId: SOCCER, email: 'robin@tufts.edu', acceptedAt: null });
    // The response and the list never carry the token.
    expect(JSON.stringify(res.body)).not.toMatch(/token/i);

    const mail = sentMail(staff.app).slice(before);
    expect(mail).toHaveLength(1);
    expect(mail[0]!.to).toBe('robin@tufts.edu');
    const token = tokenOf(mail[0]!.link);
    expect(token.length).toBeGreaterThanOrEqual(32);

    const row = await stored(staff.app, res.body.id);
    expect(row.tokenHash).toBe(hashInviteToken(token));
    expect(row.tokenHash).not.toBe(token);
    expect(JSON.stringify(row)).not.toContain(token);
    expect(await resolves(staff.app, token)).toBe(true);
  });

  it('sends nothing, and keeps nothing, when the rules refuse', async () => {
    const staff = await h.signInAs('staff');
    const before = sentMail(staff.app).length;
    const dana = await staff.post(`/staff/teams/${SOCCER}/coach-invites`, { email: DANA });
    expect(dana.status).toBe(409);
    expect(dana.body.error.message).toBe('Already a coach on this team');
    const waiting = await staff.post(`/staff/teams/${LACROSSE}/coach-invites`, { email: PAT });
    expect(waiting.status).toBe(409);
    expect(waiting.body.error.message).toBe('An invite to this email is already waiting');
    const nowhere = await staff.post(`/staff/teams/${id(799)}/coach-invites`, { email: 'a@b.edu' });
    expect(nowhere.status).toBe(404);

    expect((await staff.post(`/staff/teams/${SOCCER}/archive`)).status).toBe(200);
    const archived = await staff.post(`/staff/teams/${SOCCER}/coach-invites`, {
      email: 'x@tufts.edu',
    });
    expect(archived.status).toBe(400);
    expect(archived.body.error.message).toBe('Restore the team first');

    expect(sentMail(staff.app)).toHaveLength(before);
    expect(await invitesOf(staff, SOCCER)).toHaveLength(2); // the fixture's revoked and expired ones
  });

  it('only staff can send or resend', async () => {
    const coach = await h.signInAs('coach');
    for (const [path, body] of [
      [`/staff/teams/${SOCCER}/coach-invites`, { email: 'robin@tufts.edu' }],
      [`/staff/coach-invites/${LACROSSE_INVITE}/resend`, undefined],
    ] as const) {
      const res = await coach.post(path, body);
      expect(res.status).toBe(403);
    }
    const athlete = await h.signInAs('athlete');
    expect((await athlete.post(`/staff/coach-invites/${LACROSSE_INVITE}/resend`)).status).toBe(403);
    const anon = (await h.start()).anonymous();
    const res = await anon.post(`/staff/coach-invites/${LACROSSE_INVITE}/resend`);
    expect(res.status).toBe(401);
    expect(sentMail(coach.app)).toHaveLength(0);
  });

  it('creates a team with its community and emails the first coach once', async () => {
    const staff = await h.signInAs('staff');
    const team = await staff.post('/staff/teams', {
      collegeId: NORTHEASTERN,
      sport: 'Ice Hockey',
      gender: 'men',
      name: "Men's Ice Hockey",
      division: 'III',
      firstCoachEmail: 'Pat.Lee@Northeastern.edu',
    });
    expect(team.status).toBe(201);
    expect(team.body).toMatchObject({ name: "Men's Ice Hockey", status: 'invited' });

    const mail = sentMail(staff.app);
    expect(mail).toHaveLength(1);
    expect(mail[0]!.to).toBe('pat.lee@northeastern.edu');
    expect(await resolves(staff.app, tokenOf(mail[0]!.link))).toBe(true);
    const [invite] = await invitesOf(staff, team.body.id);
    expect(invite?.email).toBe('pat.lee@northeastern.edu');
    const communities = (await staff.get('/staff/communities')).body as {
      community: { name: string };
    }[];
    expect(communities.map((c) => c.community.name)).toContain(
      "Northeastern University Men's Ice Hockey",
    );

    const dup = await staff.post('/staff/teams', {
      collegeId: NORTHEASTERN,
      sport: 'Ice Hockey',
      gender: 'men',
      name: 'Hockey again',
      division: 'III',
      firstCoachEmail: 'someone@northeastern.edu',
    });
    expect(dup.status).toBe(409);
    expect(sentMail(staff.app)).toHaveLength(1);
  });

  it('only staff can create a team', async () => {
    const coach = await h.signInAs('coach');
    const res = await coach.post('/staff/teams', {
      collegeId: NORTHEASTERN,
      sport: 'Rowing',
      gender: 'women',
      name: 'Rowing',
      division: 'III',
      firstCoachEmail: 'a@b.edu',
    });
    expect(res.status).toBe(403);
    expect(sentMail(coach.app)).toHaveLength(0);
  });

  itReal('still answers 201 when the mail server is down, without leaking why', async () => {
    const staff = await h.signInAs('staff');
    staff.app.mailer!.send = async () => {
      throw new Error('smtp down: connect ECONNREFUSED relay.internal:587');
    };
    const res = await staff.post(`/staff/teams/${SOCCER}/coach-invites`, {
      email: 'robin@tufts.edu',
    });
    expect(res.status).toBe(201);
    expect(JSON.stringify(res.body)).not.toMatch(/smtp|ECONNREFUSED|relay/);
  });
});

describeBackends('staff-admin', 'coach invites: resending and using links', (h) => {
  const itReal = h.backend === 'real' ? it : it.skip;

  it('resend emails a new link, and the old token stops resolving', async () => {
    const staff = await h.signInAs('staff');
    expect(await resolves(staff.app, INVITE_TOKENS.lacrosse)).toBe(true);
    const res = await staff.post(`/staff/coach-invites/${LACROSSE_INVITE}/resend`);
    expect(res.status).toBe(201);
    expect(res.body.id).not.toBe(LACROSSE_INVITE);
    expect(res.body).toMatchObject({ teamId: LACROSSE, email: PAT, revokedAt: null });
    expect(Math.abs(Date.parse(res.body.expiresAt) - Date.now() - 7 * 86_400_000)).toBeLessThan(
      60_000,
    );

    const mail = sentMail(staff.app);
    expect(mail).toHaveLength(1);
    expect(mail[0]!.to).toBe(PAT);
    const token = tokenOf(mail[0]!.link);
    expect(token).not.toBe(INVITE_TOKENS.lacrosse);
    expect(await resolves(staff.app, token)).toBe(true);
    expect(await resolves(staff.app, INVITE_TOKENS.lacrosse)).toBe(false);
    expect((await stored(staff.app, LACROSSE_INVITE)).revokedAt).not.toBeNull();
    expect((await stored(staff.app, res.body.id)).tokenHash).toBe(hashInviteToken(token));
  });

  it('revoked and expired invites do not resolve, and a revoke ends a fresh one', async () => {
    const staff = await h.signInAs('staff');
    expect(await resolves(staff.app, INVITE_TOKENS.revoked)).toBe(false);
    expect(await resolves(staff.app, INVITE_TOKENS.expired)).toBe(false);
    expect(await resolves(staff.app, 'a-token-nobody-was-ever-sent-0000')).toBe(false);

    const sent = await staff.post(`/staff/teams/${SOCCER}/coach-invites`, {
      email: 'robin@tufts.edu',
    });
    const token = tokenOf(sentMail(staff.app).at(-1)!.link);
    expect(await resolves(staff.app, token)).toBe(true);
    expect((await staff.post(`/staff/coach-invites/${sent.body.id}/revoke`)).status).toBe(200);
    expect(await resolves(staff.app, token)).toBe(false);
  });

  it('an invite on an archived team does not resolve until the team is restored', async () => {
    const staff = await h.signInAs('staff');
    expect((await staff.post(`/staff/teams/${LACROSSE}/archive`)).status).toBe(200);
    expect(await resolves(staff.app, INVITE_TOKENS.lacrosse)).toBe(false);
    const resend = await staff.post(`/staff/coach-invites/${LACROSSE_INVITE}/resend`);
    expect(resend.status).toBe(400);
    expect(resend.body.error.message).toBe('Restore the team first');
    // Nothing went out, and the old link was left alone.
    expect(sentMail(staff.app)).toHaveLength(0);
    expect((await staff.patch(`/staff/teams/${LACROSSE}`, { archived: false })).status).toBe(200);
    expect(await resolves(staff.app, INVITE_TOKENS.lacrosse)).toBe(true);
  });

  it('resends an expired invite, leaving the old one expired, and only the newest', async () => {
    const staff = await h.signInAs('staff');
    const first = await staff.post(`/staff/coach-invites/${EXPIRED_INVITE}/resend`);
    expect(first.status).toBe(201);
    const token = tokenOf(sentMail(staff.app).at(-1)!.link);
    expect(await resolves(staff.app, token)).toBe(true);
    // The expired one is history now: a second resend of it is refused.
    const again = await staff.post(`/staff/coach-invites/${EXPIRED_INVITE}/resend`);
    expect(again.status).toBe(409);
    expect(again.body.error.message).toBe('A newer invite already went to this email');
    expect(sentMail(staff.app)).toHaveLength(1);
  });

  it('won’t resend a withdrawn invite or an unknown one', async () => {
    const staff = await h.signInAs('staff');
    const withdrawn = await staff.post(`/staff/coach-invites/${REVOKED_INVITE}/resend`);
    expect(withdrawn.status).toBe(409);
    expect(withdrawn.body.error.message).toBe('This invite was withdrawn. Send a new one instead');
    expect((await staff.post(`/staff/coach-invites/${id(9999)}/resend`)).status).toBe(404);
    expect(sentMail(staff.app)).toHaveLength(0);
  });

  itReal('asks staff to wait a minute before resending an invite that was just sent', async () => {
    const staff = await h.signInAs('staff');
    const sent = await staff.post(`/staff/teams/${SOCCER}/coach-invites`, {
      email: 'robin@tufts.edu',
    });
    const again = await staff.post(`/staff/coach-invites/${sent.body.id}/resend`);
    expect(again.status).toBe(429);
    // The first link still works and no second email went out.
    expect(sentMail(staff.app)).toHaveLength(1);
    expect(await resolves(staff.app, tokenOf(sentMail(staff.app)[0]!.link))).toBe(true);
  });

  it('keeps the fixture’s staff as the sender of a resent invite', async () => {
    const staff = await h.signInAs('staff');
    const res = await staff.post(`/staff/coach-invites/${LACROSSE_INVITE}/resend`);
    expect(res.status).toBe(201);
    expect(res.body.invitedBy.id).toBe(USERS.staff.id);
  });
});
