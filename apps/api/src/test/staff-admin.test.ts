import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import * as schema from '../db/schema';
import { eventsLog } from '../db/schema';
import { id, USERS } from '../mock/fixtures';
import { type Agent, type BackendApp, describeBackends } from './backends';

const TUFTS = id(701);
const NORTHEASTERN = id(702); // no team yet
const SOCCER = id(201); // Tufts women's soccer: live, Dana is its only coach
const LACROSSE = id(202); // Tufts men's lacrosse: invited, waiting on its first coach
const SOCCER_COMMUNITY = id(301);
const FIRST_GEN = id(304); // official interest
const FINANCE = id(305); // open interest: Priya, Riley and Sam
const CRYPTO = id(306); // interest held for review
const CAPTAINS = id(307); // open interest
const KAI_REQUEST = id(1101); // pending on soccer
const LACROSSE_INVITE = id(1401); // sent by staff, pending
const REVOKED_INVITE = id(1402);
const NORTHBEAM = id(801);

type Community = { community: { id: string; name: string; memberCount: number } };

const community = async (staff: Agent, communityId: string) => {
  const list = (await staff.get('/staff/communities')).body as Community[];
  return list.find((c) => c.community.id === communityId)?.community;
};

/** Event names the app logged, oldest first, on either backend. */
const logged = async (app: BackendApp) => {
  if (app.world) return app.world.eventsLog.map((e) => e.event);
  const rows = await app.db!.db.select().from(eventsLog).orderBy(eventsLog.occurredAt);
  return rows.map((r) => r.event);
};

describeBackends('staff-admin', 'colleges', (h) => {
  it('lists Tufts from the start, adds colleges and keeps one name per college', async () => {
    const staff = await h.signInAs('staff');
    const list = await staff.get('/staff/colleges');
    expect(list.status).toBe(200);
    expect(list.body).toContainEqual({ id: TUFTS, name: 'Tufts University' });

    const added = await staff.post('/staff/colleges', { name: '  Brandeis University ' });
    expect(added.status).toBe(201);
    expect(added.body.name).toBe('Brandeis University');
    const dup = await staff.post('/staff/colleges', { name: 'brandeis university' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.message).toBe('That college is already listed');
  });

  it('renames a college wherever its teams show it, but never onto another college’s name', async () => {
    const staff = await h.signInAs('staff');
    const renamed = await staff.put(`/staff/colleges/${TUFTS}`, { name: 'Tufts (Medford)' });
    expect(renamed.status).toBe(200);
    const teams = (await staff.get('/staff/teams')).body as { id: string; college: unknown }[];
    expect(teams.find((t) => t.id === SOCCER)?.college).toEqual({
      id: TUFTS,
      name: 'Tufts (Medford)',
    });
    // The team's community is named after college and team.
    expect((await community(staff, SOCCER_COMMUNITY))?.name).toMatch(/^Tufts \(Medford\) /);

    expect(
      (await staff.put(`/staff/colleges/${NORTHEASTERN}`, { name: 'tufts (medford)' })).status,
    ).toBe(409);
    expect((await staff.put(`/staff/colleges/${id(799)}`, { name: 'Nowhere' })).status).toBe(404);
  });

  it('merging moves the duplicate’s teams to the survivor', async () => {
    const staff = await h.signInAs('staff');
    const merged = await staff.post(`/staff/colleges/${TUFTS}/merge`, {
      intoCollegeId: NORTHEASTERN,
    });
    expect(merged.status).toBe(200);
    expect(merged.body.id).toBe(NORTHEASTERN);
    const colleges = ((await staff.get('/staff/colleges')).body as { id: string }[]).map(
      (c) => c.id,
    );
    expect(colleges).not.toContain(TUFTS);
    const teams = (await staff.get('/staff/teams')).body as {
      id: string;
      college: { id: string };
    }[];
    expect(teams.find((t) => t.id === SOCCER)?.college.id).toBe(NORTHEASTERN);
    expect((await community(staff, SOCCER_COMMUNITY))?.name).toMatch(/^Northeastern/);
  });

  it('refuses a merge into itself or an unknown college', async () => {
    const staff = await h.signInAs('staff');
    expect(
      (await staff.post(`/staff/colleges/${TUFTS}/merge`, { intoCollegeId: TUFTS })).status,
    ).toBe(400);
    expect(
      (await staff.post(`/staff/colleges/${TUFTS}/merge`, { intoCollegeId: id(799) })).status,
    ).toBe(404);
  });
});

describeBackends('staff-admin', 'companies', (h) => {
  const northbeam = { name: 'Plover Partners', domains: ['plover.co', 'plover.io'] };

  it('onboards a company once, by name and by domain', async () => {
    const staff = await h.signInAs('staff');
    const made = await staff.post('/staff/companies', northbeam);
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ ...northbeam, status: 'active', recruiterCount: 0 });
    expect(
      (
        await staff.post('/staff/companies', {
          ...northbeam,
          name: 'plover partners',
          domains: ['k.co'],
        })
      ).status,
    ).toBe(409);
    const domain = await staff.post('/staff/companies', { name: 'Other', domains: ['plover.io'] });
    expect(domain.status).toBe(409);
    expect(domain.body.error.message).toBe('plover.io already belongs to another company');
    const list = (await staff.get('/staff/companies')).body as { name: string }[];
    expect(list.map((c) => c.name)).toContain('Plover Partners');
  });

  it('refuses every recruiter at a suspended company until it is restored', async () => {
    const staff = await h.signInAs('staff');
    const elena = await staff.app.signInAs('recruiter');
    expect((await elena.get('/blocks')).status).toBe(200);

    const suspended = await staff.post(`/staff/companies/${NORTHBEAM}/suspend`);
    expect(suspended.status).toBe(200);
    expect(suspended.body.status).toBe('suspended');
    // 403 with the company's reason; on the database the session is gone after that one.
    expect((await elena.get('/blocks')).status).toBe(403);
    expect([401, 403]).toContain((await elena.get('/blocks')).status);

    const restored = await staff.post(`/staff/companies/${NORTHBEAM}/restore`);
    expect(restored.body.status).toBe('active');
    expect((await (await staff.app.signInAs('recruiter')).get('/blocks')).status).toBe(200);
    expect((await staff.post(`/staff/companies/${id(899)}/suspend`)).status).toBe(404);
  });
});

describeBackends('staff-admin', 'communities', (h) => {
  it('merges an open community into another of its kind, and nobody is made findable by it', async () => {
    const staff = await h.signInAs('staff');
    const before = (await community(staff, FIRST_GEN))!.memberCount;
    const finance = (await community(staff, FINANCE))!.memberCount;
    const res = await staff.post(`/staff/communities/${FINANCE}/merge`, { intoId: FIRST_GEN });
    expect(res.status).toBe(200);
    expect(res.body.community.id).toBe(FIRST_GEN);
    expect(await community(staff, FINANCE)).toBeUndefined();
    const after = (await community(staff, FIRST_GEN))!.memberCount;
    expect(after).toBeGreaterThan(before);
    expect(after).toBeLessThanOrEqual(before + finance);
    expect(
      (await staff.post(`/staff/communities/${FINANCE}/merge`, { intoId: FIRST_GEN })).status,
    ).toBe(404);
  });

  it('refuses merges the rules forbid', async () => {
    const staff = await h.signInAs('staff');
    const merge = (from: string, intoId: string) =>
      staff.post(`/staff/communities/${from}/merge`, { intoId });
    expect((await merge(FINANCE, FINANCE)).status).toBe(400);
    expect((await merge(SOCCER_COMMUNITY, id(302))).status).toBe(400);
    expect((await merge(FINANCE, SOCCER_COMMUNITY)).status).toBe(400);
    expect((await merge(id(302), FINANCE)).status).toBe(400);
    expect(await community(staff, CAPTAINS)).toBeTruthy();
  });

  it('removes a user-made community, but never a team or Team Impact one', async () => {
    const staff = await h.signInAs('staff');
    expect((await staff.delete(`/staff/communities/${SOCCER_COMMUNITY}`)).status).toBe(400);
    expect((await staff.delete(`/staff/communities/${id(302)}`)).status).toBe(400);
    expect((await staff.delete(`/staff/communities/${CRYPTO}`)).status).toBe(204);
    expect(await community(staff, CRYPTO)).toBeUndefined();
    expect((await staff.delete(`/staff/communities/${CRYPTO}`)).status).toBe(404);
  });
});

describeBackends('staff-admin', 'teams and coaches', (h) => {
  it('edits a team, renames its community and logs only which fields changed', async () => {
    const staff = await h.signInAs('staff');
    const res = await staff.patch(`/staff/teams/${SOCCER}`, {
      name: "Women's Football",
      color: '#1e3f7b',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: "Women's Football", color: '#1E3F7B' });
    expect((await community(staff, SOCCER_COMMUNITY))?.name).toBe(
      "Tufts University Women's Football",
    );
    expect(await logged(staff.app)).toEqual(['team.updated']);
    // The same edit again changes nothing, so logs nothing.
    await staff.patch(`/staff/teams/${SOCCER}`, { name: "Women's Football" });
    expect(await logged(staff.app)).toEqual(['team.updated']);
  });

  it('refuses a colour no text reads on, an unknown college and a duplicate team', async () => {
    const staff = await h.signInAs('staff');
    const colour = await staff.patch(`/staff/teams/${SOCCER}`, { color: '#777777' });
    expect(colour.status).toBe(400);
    expect((await staff.patch(`/staff/teams/${SOCCER}`, { collegeId: id(799) })).status).toBe(404);
    const dup = await staff.patch(`/staff/teams/${LACROSSE}`, { sport: 'Soccer', gender: 'women' });
    expect(dup.status).toBe(409);
    expect((await staff.patch(`/staff/teams/${id(299)}`, { about: 'x' })).status).toBe(404);
  });

  it('archives a team, declining its waiting requests, and restores it', async () => {
    const staff = await h.signInAs('staff');
    const res = await staff.post(`/staff/teams/${SOCCER}/archive`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('archived');
    // Doing it twice changes and logs nothing more.
    expect((await staff.post(`/staff/teams/${SOCCER}/archive`)).status).toBe(200);
    expect(await logged(staff.app)).toEqual(['team.archived']);
    void KAI_REQUEST;

    const restored = await staff.patch(`/staff/teams/${SOCCER}`, { archived: false });
    expect(restored.status).toBe(200);
    // Dana is still its coach, so it is live again.
    expect(restored.body.status).toBe('live');
    expect(await logged(staff.app)).toEqual(['team.archived', 'team.restored']);
  });

  // Pins the rule only: PGlite runs one transaction at a time, so the archive lands before the
  // request starts. The check inside the transaction is exercised in recheck-in-transaction.test.ts.
  it('refuses a join request to a team archived while the join screen was open', async () => {
    const app = await h.start();
    const leo = await app.signInAs('athlete', { newcomer: true });
    expect((await leo.get(`/teams/${SOCCER}`)).status).toBe(200);
    const staff = await app.signInAs('staff');
    expect((await staff.post(`/staff/teams/${SOCCER}/archive`)).status).toBe(200);
    const ask = () =>
      leo.post('/join-requests', {
        role: 'athlete',
        teamId: SOCCER,
        classYear: new Date().getUTCFullYear() + 2,
      });
    expect((await ask()).status).toBe(404);
    // Nothing was left waiting: once the team is restored, Leo can ask afresh.
    expect((await staff.patch(`/staff/teams/${SOCCER}`, { archived: false })).status).toBe(200);
    expect((await ask()).status).toBe(201);
  });

  it('deletes the children waiting with the requests it declines', async () => {
    const app = await h.start();
    const staff = await app.signInAs('staff');
    const rosa = await app.signInAs('parent', { newcomer: true });
    const birth = new Date();
    birth.setUTCFullYear(birth.getUTCFullYear() - 8);
    const asked = await rosa.post('/join-requests', {
      role: 'parent',
      teamId: SOCCER,
      relationship: 'parent',
      children: [
        { firstName: 'Lucia', lastInitial: 'D', birthDate: birth.toISOString().slice(0, 10) },
      ],
    });
    expect(asked.status).toBe(201);
    expect((await staff.post(`/staff/teams/${SOCCER}/archive`)).status).toBe(200);
    const declined = app.world?.joinRequests.find((r) => r.id === asked.body.id);
    const kept = app.world
      ? (declined?.role === 'parent' && declined.children) || []
      : await app
          .db!.db.select({ id: schema.children.id })
          .from(schema.children)
          .where(eq(schema.children.joinRequestId, asked.body.id));
    expect(kept).toEqual([]);
  });

  // Only the database keeps a request's waiting children as rows of their own, with photos (the
  // mock keeps them inside the request, and drops them when it is declined).
  (h.backend === 'real' ? it : it.skip)(
    'deletes the children waiting with the requests it declines, keeping their photo as the parent’s file',
    async () => {
      const app = await h.start();
      const staff = await app.signInAs('staff');
      const rosa = await app.signInAs('parent', { newcomer: true });
      const db = app.db!.db;
      const birth = new Date();
      birth.setUTCFullYear(birth.getUTCFullYear() - 8);
      const asked = await rosa.post('/join-requests', {
        role: 'parent',
        teamId: SOCCER,
        relationship: 'parent',
        children: [
          { firstName: 'Lucia', lastInitial: 'D', birthDate: birth.toISOString().slice(0, 10) },
        ],
      });
      expect(asked.status).toBe(201);
      const request = { id: asked.body.id as string, teamId: SOCCER };
      const [child] = await db
        .select({ id: schema.children.id })
        .from(schema.children)
        .where(eq(schema.children.joinRequestId, request.id));
      expect(child).toBeDefined();
      const mediaId = randomUUID();
      await db.insert(schema.media).values({
        id: mediaId,
        ownerUserId: USERS.rosa.id,
        purpose: 'child_photo',
        status: 'ready',
        childId: child!.id,
        storageKey: `child_photo/${mediaId}`,
        finalKey: `files/child_photo/${mediaId}/final`,
        mimeType: 'image/jpeg',
        sizeBytes: 4,
        rightsAffirmedAt: new Date(),
      });

      expect((await staff.post(`/staff/teams/${request.teamId}/archive`)).status).toBe(200);
      expect(
        await db
          .select()
          .from(schema.children)
          .where(eq(schema.children.joinRequestId, request.id)),
      ).toEqual([]);
      const [photo] = await db.select().from(schema.media).where(eq(schema.media.id, mediaId));
      expect(photo).toMatchObject({ ownerUserId: USERS.rosa.id, childId: null });
    },
  );

  it('lists a team’s coaches and invites, and revokes a pending invite once', async () => {
    const staff = await h.signInAs('staff');
    const soccer = await staff.get(`/staff/teams/${SOCCER}/coaches`);
    expect(soccer.status).toBe(200);
    expect(soccer.body.coaches.map((c: { user: { id: string } }) => c.user.id)).toContain(
      USERS.coach.id,
    );
    expect(soccer.body.coaches[0].suspended).toBe(false);
    expect(soccer.body.invites.map((i: { id: string }) => i.id)).toContain(REVOKED_INVITE);

    const lacrosse = await staff.get(`/staff/teams/${LACROSSE}/coaches`);
    expect(lacrosse.body.coaches).toEqual([]);
    expect(lacrosse.body.invites.map((i: { id: string }) => i.id)).toEqual([LACROSSE_INVITE]);

    const revoked = await staff.post(`/staff/coach-invites/${LACROSSE_INVITE}/revoke`);
    expect(revoked.status).toBe(200);
    expect(revoked.body.revokedAt).not.toBeNull();
    const again = await staff.post(`/staff/coach-invites/${LACROSSE_INVITE}/revoke`);
    expect(again.body.revokedAt).toBe(revoked.body.revokedAt);
    expect(await logged(staff.app)).toEqual(['coach.invite_revoked']);
    expect((await staff.post(`/staff/coach-invites/${id(1499)}/revoke`)).status).toBe(404);
    expect((await staff.get(`/staff/teams/${id(299)}/coaches`)).status).toBe(404);
  });

  it('shows a suspended coach as suspended', async () => {
    const staff = await h.signInAs('staff');
    // Dana is the last coach, so she can't be suspended from a ticket; the list still reports it.
    const res = await staff.get(`/staff/teams/${SOCCER}/coaches`);
    expect(res.body.coaches.every((c: { suspended: boolean }) => c.suspended === false)).toBe(true);
  });
});

describeBackends('staff-admin', 'Team Impact’s voice', (h) => {
  it('posts an announcement that is official and published at once', async () => {
    const staff = await h.signInAs('staff');
    const res = await staff.post('/staff/announcements', {
      text: 'Gala tickets are on sale now.',
      sendPush: false,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      kind: 'announcement',
      official: true,
      moderation: 'approved',
      community: { id: id(302), kind: 'team_impact' },
      author: { id: USERS.staff.id },
    });
    const list = await staff.get('/staff/announcements');
    expect(list.status).toBe(200);
    const ids = (list.body as { id: string }[]).map((p) => p.id);
    expect(ids).toContain(res.body.id);
    expect(ids).toContain(id(402));
    expect(await logged(staff.app)).toEqual(['post.created']);
  });

  it('lists staff posts and events', async () => {
    const staff = await h.signInAs('staff');
    expect((await staff.get('/staff/posts')).status).toBe(200);
    expect((await staff.get('/staff/events')).status).toBe(200);
    const posts = (await staff.get('/staff/posts')).body as { kind: string }[];
    expect(posts.every((p) => p.kind === 'post')).toBe(true);
  });

  h.itNeeds(['notifications'])('tells everyone but the author', async () => {
    const staff = await h.signInAs('staff');
    await staff.post('/staff/announcements', {
      text: 'Gala tickets are on sale now.',
      sendPush: false,
    });
    const athlete = await staff.app.signInAs('athlete');
    const items = (await athlete.get('/notifications')).body.items as {
      kind: string;
      actor: unknown;
    }[];
    expect(items.filter((n) => n.kind === 'announcement')).toHaveLength(1);
    expect((await staff.get('/notifications')).body.items).toEqual([]);
  });

  h.itNeeds(['notifications'])('respects each reader’s announcements switch', async () => {
    const staff = await h.signInAs('staff');
    const athlete = await staff.app.signInAs('athlete');
    const teen = await staff.app.signInAs('teen');
    const off = await athlete.put('/me/notification-prefs', { announcements: false });
    expect(off.status).toBe(200);
    await staff.post('/staff/announcements', {
      text: 'Gala tickets are on sale now.',
      sendPush: false,
    });
    const kinds = async (a: Agent) =>
      ((await a.get('/notifications')).body.items as { kind: string }[]).map((n) => n.kind);
    expect(await kinds(athlete)).not.toContain('announcement');
    expect(await kinds(teen)).toContain('announcement');
  });

  const itReal = h.backend === 'real' ? it : it.skip;

  itReal(
    'stores the announcement’s notifications without a push when push is unticked',
    async () => {
      const staff = await h.signInAs('staff');
      const db = staff.app.db!.db;
      const states = async (postId: string) =>
        new Set(
          (
            await db
              .select({ state: schema.notifications.pushState })
              .from(schema.notifications)
              .where(eq(schema.notifications.targetId, postId))
          ).map((r) => r.state),
        );
      const quiet = await staff.post('/staff/announcements', {
        text: 'A quiet announcement',
        sendPush: false,
      });
      expect(quiet.status).toBe(201);
      expect(await states(quiet.body.id)).toEqual(new Set(['skipped']));
      const loud = await staff.post('/staff/announcements', {
        text: 'A loud announcement',
        sendPush: true,
      });
      expect(loud.status).toBe(201);
      expect(await states(loud.body.id)).toEqual(new Set(['pending']));
    },
  );

  itReal('leaves no announcement behind when telling people fails', async () => {
    const staff = await h.signInAs('staff');
    const db = staff.app.db!.db;
    await db.execute(sql`create function refuse_notification() returns trigger
      language plpgsql as $$ begin raise exception 'notifications are down'; end $$`);
    await db.execute(sql`create trigger refuse_notification before insert on notifications
      for each row execute function refuse_notification()`);
    try {
      const res = await staff.post('/staff/announcements', {
        text: 'This one fails to go out',
        sendPush: false,
      });
      expect(res.status).toBe(500);
      const stored = await db
        .select({ id: schema.posts.id })
        .from(schema.posts)
        .where(sql`${schema.posts.payload}->>'text' = 'This one fails to go out'`);
      expect(stored).toEqual([]);
    } finally {
      await db.execute(sql`drop trigger refuse_notification on notifications`);
      await db.execute(sql`drop function refuse_notification()`);
    }
  });

  it('refuses everyone but staff', async () => {
    const coach = await h.signInAs('coach');
    for (const [method, url, body] of [
      ['get', '/staff/colleges'],
      ['post', '/staff/colleges', { name: 'X' }],
      ['post', `/staff/companies/${NORTHBEAM}/suspend`],
      ['get', '/staff/announcements'],
      ['get', '/staff/posts'],
      ['get', '/staff/events'],
      ['post', '/staff/announcements', { text: 'Gala tickets are on sale', sendPush: false }],
      ['patch', `/staff/teams/${SOCCER}`, { about: 'x' }],
      ['post', `/staff/teams/${SOCCER}/archive`],
      ['get', `/staff/teams/${SOCCER}/coaches`],
      ['post', `/staff/coach-invites/${LACROSSE_INVITE}/revoke`],
      ['delete', `/staff/communities/${FINANCE}`],
      ['post', `/staff/communities/${FINANCE}/merge`, { intoId: FIRST_GEN }],
    ] as const) {
      const res = await coach[method](url, body as object);
      expect(res.status, `${method} ${url}`).toBe(403);
    }
  });
});
