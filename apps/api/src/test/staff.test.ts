import { expect, it } from 'vitest';
import { eventsLog } from '../db/schema';
import { id, USERS } from '../mock/fixtures';
import { type BackendApp, describeBackends } from './backends';

const MEDICAL = id(303);
const FIRST_GEN = id(304); // official interest
const FINANCE = id(305); // open interest
const CAPTAINS = id(307); // private interest
const SPAM_TICKET = id(1001); // open, on Chris's held post
const SPAM_POST = id(407);
const NORTHBEAM = id(801);

describeBackends('staff', 'staff overview', (h) => {
  it('lists teams with member counts and companies with recruiter counts', async () => {
    const staff = await h.signInAs('staff');
    const teams = await staff.get('/staff/teams');
    expect(teams.status).toBe(200);
    expect(teams.body.length).toBeGreaterThan(0);
    const soccer = teams.body.find((t: { id: string }) => t.id === id(201));
    expect(soccer).toMatchObject({ status: 'live', college: { id: id(701) } });
    expect(soccer.memberCount).toBeGreaterThan(0);

    const companies = await staff.get('/staff/companies');
    expect(companies.status).toBe(200);
    const northbeam = companies.body.find((c: { id: string }) => c.id === NORTHBEAM);
    expect(northbeam).toMatchObject({
      name: 'Northbeam Capital',
      domains: ['northbeam.com'],
      status: 'active',
      recruiterCount: 2,
    });
  });

  it('shows open tickets first, then newest first', async () => {
    const staff = await h.signInAs('staff');
    const res = await staff.get('/staff/moderation/tickets');
    expect(res.status).toBe(200);
    const tickets = res.body as { status: string; createdAt: string }[];
    const firstResolved = tickets.findIndex((t) => t.status === 'resolved');
    expect(firstResolved).toBeGreaterThan(0);
    expect(tickets.slice(firstResolved).every((t) => t.status === 'resolved')).toBe(true);
    for (const group of [tickets.slice(0, firstResolved), tickets.slice(firstResolved)]) {
      const times = group.map((t) => Date.parse(t.createdAt));
      expect(times).toEqual([...times].sort((a, b) => b - a));
    }
  });

  it('keeping a held post resolves its ticket; a different decision after that is refused', async () => {
    const staff = await h.signInAs('staff');
    const res = await staff.post(`/staff/moderation/tickets/${SPAM_TICKET}/resolve`, {
      resolution: 'dismiss',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'resolved', resolution: 'dismiss' });
    const again = await staff.post(`/staff/moderation/tickets/${SPAM_TICKET}/resolve`, {
      resolution: 'remove',
    });
    expect(again.status).toBe(409);
    const log = await staff.get('/staff/moderation/log');
    expect(log.status).toBe(200);
    expect(log.body).toHaveLength(1);
    expect(log.body[0]).toMatchObject({
      action: 'keep',
      ticketId: SPAM_TICKET,
      target: { kind: 'post', id: SPAM_POST },
    });
  });

  it('lists the communities staff can see, and none that were removed', async () => {
    const staff = await h.signInAs('staff');
    const res = await staff.get('/staff/communities');
    expect(res.status).toBe(200);
    const byId = new Map(
      res.body.map((c: { community: { id: string } }) => [c.community.id, c] as const),
    );
    expect(byId.has(FIRST_GEN)).toBe(true);
    expect(byId.get(FIRST_GEN)).toMatchObject({
      community: { kind: 'interest', official: true },
      recruiterSearchOptInCount: expect.any(Number),
    });
    // Medical communities show to staff without naming their creator.
    expect(byId.get(MEDICAL)).toMatchObject({
      community: { kind: 'medical', createdBy: null },
      recruiterSearchOptInCount: null,
    });
  });

  it('hides medical communities from staff too while the switch is off', async () => {
    const staff = await h.signInAs('staff', {
      flags: { identitySearch: true, medicalCommunities: false },
    });
    const res = await staff.get('/staff/communities');
    expect(res.status).toBe(200);
    expect(res.body.map((c: { community: { id: string } }) => c.community.id)).not.toContain(
      MEDICAL,
    );
  });

  it('marks an open interest community official, and back', async () => {
    const staff = await h.signInAs('staff');
    const on = await staff.put(`/staff/communities/${FINANCE}/official`, { official: true });
    expect(on.status).toBe(200);
    expect(on.body.community).toMatchObject({ id: FINANCE, official: true });
    const off = await staff.put(`/staff/communities/${FINANCE}/official`, { official: false });
    expect(off.status).toBe(200);
    expect(off.body.community.official).toBe(false);
  });

  it('never marks a private, medical or team community official', async () => {
    const staff = await h.signInAs('staff');
    const priv = await staff.put(`/staff/communities/${CAPTAINS}/official`, { official: true });
    expect(priv.status).toBe(400);
    expect(priv.body.error.message).toMatch(/Private communities/);
    const medical = await staff.put(`/staff/communities/${MEDICAL}/official`, { official: true });
    expect(medical.status).toBe(400);
    const team = await staff.put(`/staff/communities/${id(301)}/official`, { official: true });
    expect(team.status).toBe(400);
    const missing = await staff.put(`/staff/communities/${id(9999)}/official`, { official: true });
    expect(missing.status).toBe(404);
    // And it stayed that way.
    const list = (await staff.get('/staff/communities')).body as {
      community: { id: string; official?: boolean };
    }[];
    expect(list.find((c) => c.community.id === CAPTAINS)!.community.official).toBe(false);
  });

  const logIdentitySearch = async (app: BackendApp) => {
    if (app.world) {
      app.world.identitySearches.push({
        id: app.world.newId(),
        recruiter: {
          id: USERS.elena.id,
          firstName: USERS.elena.firstName,
          lastName: USERS.elena.lastName,
          role: 'recruiter',
          avatarUrl: null,
        },
        company: { id: NORTHBEAM, name: 'Northbeam Capital' },
        community: { id: FIRST_GEN, name: 'First-gen' },
        searchedAt: new Date().toISOString(),
      });
    } else {
      await app.db!.db.insert(eventsLog).values({
        userId: USERS.elena.id,
        event: 'search.identity_filter',
        properties: {
          searchId: id(5001),
          communityId: FIRST_GEN,
          companyId: NORTHBEAM,
          filters: [],
          resultCount: 0,
        },
      });
    }
  };

  it('shows staff the identity-search log, newest first', async () => {
    const staff = await h.signInAs('staff');
    expect((await staff.get('/staff/identity-searches')).body).toEqual([]);
    await logIdentitySearch(staff.app);
    await logIdentitySearch(staff.app);
    const res = await staff.get('/staff/identity-searches');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0]).toMatchObject({
      recruiter: { id: USERS.elena.id },
      company: { id: NORTHBEAM, name: 'Northbeam Capital' },
      community: { id: FIRST_GEN },
    });
    expect(Date.parse(res.body[0].searchedAt)).toBeGreaterThanOrEqual(
      Date.parse(res.body[1].searchedAt),
    );
  });

  h.itNeeds(['recruiter'])('logs a recruiter’s identity-filtered search for staff', async () => {
    const recruiter = await h.signInAs('recruiter');
    expect((await recruiter.get(`/search/athletes?communityId=${FIRST_GEN}`)).status).toBe(200);
    const staff = await recruiter.app.signInAs('staff');
    const res = await staff.get('/staff/identity-searches');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].community.id).toBe(FIRST_GEN);
  });
});
