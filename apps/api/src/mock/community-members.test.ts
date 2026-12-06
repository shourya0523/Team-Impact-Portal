import { beforeAll, describe, expect, it } from 'vitest';
import { type FeatureFlags, type Role } from '@team-impact/contracts';
import type { Area } from '../routes';
import { describeBackends, type Harness } from '../test/backends';
import { communityEvents, communityMembers } from './community-members';
import { CHILDREN, id, USERS } from './fixtures';
import { MockWorld } from './world';

const TEAM = id(301);
const TEAM_IMPACT = id(302);
const CARE = id(303); // care & resources interest community: Lisa made it, Jordan is in it
const FIRST_GEN = id(304); // official interest community; Noah (a teen) is a member
const FINANCE = id(305); // open interest community, Jordan isn't in it
const CAPTAINS = id(307); // open interest community: Coach Rivera and Jordan

const FLAGS: FeatureFlags = { identitySearch: true };

const AREAS = ['communities', 'community-members'] as const satisfies readonly Area[];

/** The backend the running block is on (set by `describeBackends` below). */
let h: Harness;

/** A fresh fixture world on the running backend, signed in as `role`'s fixture user. */
const signIn = (role: Role, flags?: FeatureFlags) => h.signInAs(role, flags ? { flags } : {});

const memberIds = (body: { user: { id: string } }[]) => body.map((m) => m.user.id);

describeBackends(AREAS, 'community members', (harness) => {
  beforeAll(() => {
    h = harness;
  });

  describe('community members: who is listed', () => {
    it('lists a team community’s members, coaches first, with roles', async () => {
      const { get } = await signIn('athlete');
      const res = await get(`/communities/${TEAM}/members`);
      expect(res.status).toBe(200);
      expect(res.body[0].user).toMatchObject({ id: USERS.coach.id, role: 'coach' });
      expect(memberIds(res.body)).toEqual(
        expect.arrayContaining([USERS.jordan.id, USERS.sam.id, USERS.lisa.id, USERS.noah.id]),
      );
    });

    it('never lists children, who are profiles run by a parent, not members', async () => {
      const { get } = await signIn('parent');
      const res = await get(`/communities/${TEAM}/members`);
      expect(res.status).toBe(200);
      const listed = memberIds(res.body);
      for (const child of CHILDREN) expect(listed).not.toContain(child.id);
      expect(JSON.stringify(res.body)).not.toContain(CHILDREN[0]!.firstName);
    });

    it('lists teens only in their own team’s community', async () => {
      const athlete = await signIn('athlete');
      expect(memberIds((await athlete.get(`/communities/${TEAM}/members`)).body)).toContain(
        USERS.noah.id,
      );
      const firstGen = await athlete.get(`/communities/${FIRST_GEN}/members`);
      expect(firstGen.status).toBe(200);
      expect(memberIds(firstGen.body)).toContain(USERS.priya.id);
      expect(memberIds(firstGen.body)).not.toContain(USERS.noah.id);

      const teen = await signIn('teen');
      const own = await teen.get(`/communities/${TEAM}/members`);
      expect(own.status).toBe(200);
      expect(memberIds(own.body)).toContain(USERS.noah.id);
    });

    harness.itMockOnly('never shows a team’s members to anyone outside it', () => {
      const world = new MockWorld(FLAGS);
      const team = world.communities.find((c) => c.id === TEAM)!;
      expect(communityMembers(world, team, world.user(USERS.chris.id)!)).toMatchObject({
        status: 403,
      });
    });

    it('lists a care & resources community’s members to its members, like any other', async () => {
      const jordan = await signIn('athlete');
      const res = await jordan.get(`/communities/${CARE}/members`);
      expect(res.status).toBe(200);
      expect(memberIds(res.body).sort()).toEqual([USERS.jordan.id, USERS.lisa.id].sort());
      // Non-members (teens included: they can see it and join) are asked to join first.
      for (const role of ['coach', 'teen'] as const) {
        const { get } = await signIn(role);
        expect((await get(`/communities/${CARE}/members`)).status, role).toBe(403);
      }
    });

    it('names a care & resources community’s creator like any other', async () => {
      for (const role of ['athlete', 'member', 'coach', 'staff', 'teen'] as const) {
        const { get } = await signIn(role);
        const one = await get(`/communities/${CARE}`);
        expect(one.status, role).toBe(200);
        expect(one.body).toMatchObject({ kind: 'interest', category: 'care_resources' });
        expect(one.body.createdBy.id, role).toBe(USERS.lisa.id);
      }
    });

    it('shows only a count for the Team Impact community', async () => {
      const { get } = await signIn('athlete');
      expect((await get(`/communities/${TEAM_IMPACT}/members`)).status).toBe(403);
      const community = await get(`/communities/${TEAM_IMPACT}`);
      expect(community.body.memberCount).toBeGreaterThan(0);
    });

    it('shows recruiters the members of nothing', async () => {
      const { get } = await signIn('recruiter');
      for (const c of [TEAM_IMPACT, FIRST_GEN]) {
        expect((await get(`/communities/${c}/members`)).status, c).toBe(403);
      }
      // Team communities don't exist for them at all.
      expect((await get(`/communities/${TEAM}/members`)).status).toBe(404);
    });

    it('keeps an interest community’s members to its members, until they join', async () => {
      const { get } = await signIn('athlete');
      const mine = await get(`/communities/${CAPTAINS}/members`);
      expect(mine.status).toBe(200);
      expect(memberIds(mine.body).sort()).toEqual([USERS.coach.id, USERS.jordan.id].sort());

      const world = new MockWorld(FLAGS);
      const captains = world.communities.find((c) => c.id === CAPTAINS)!;
      const sam = world.user(USERS.sam.id)!; // not in it
      expect(communityMembers(world, captains, sam)).toMatchObject({ status: 403 });
      expect(communityEvents(world, captains, sam)).toEqual([]);
      expect(world.join(captains, sam)).toBeNull();
      const seen = communityMembers(world, captains, sam);
      expect('members' in seen && memberIds(seen.members)).toContain(USERS.sam.id);
    });

    it('shows open communities’ members to members only', async () => {
      const { get } = await signIn('athlete');
      expect((await get(`/communities/${FINANCE}/members`)).status).toBe(403);
    });

    harness.itNeeds(['safety'])(
      'leaves out people the viewer blocked, and people who blocked them',
      async () => {
        const { get, post } = await signIn('athlete');
        expect((await post(`/blocks/${USERS.sam.id}`)).status).toBe(201);
        expect(memberIds((await get(`/communities/${TEAM}/members`)).body)).not.toContain(
          USERS.sam.id,
        );

        const world = new MockWorld(FLAGS);
        world.blocks.push({
          blockerId: USERS.sam.id,
          blockedId: USERS.jordan.id,
          createdAt: new Date().toISOString(),
        });
        const team = world.communities.find((c) => c.id === TEAM)!;
        const seen = communityMembers(world, team, world.user(USERS.jordan.id)!);
        expect('members' in seen && memberIds(seen.members)).not.toContain(USERS.sam.id);
      },
    );
  });

  describe('community events', () => {
    it('lists the community’s approved events', async () => {
      const { get } = await signIn('athlete');
      const team = await get(`/communities/${TEAM}/events`);
      expect(team.status).toBe(200);
      expect(team.body.map((e: { id: string }) => e.id)).toContain(id(501));
      for (const e of team.body) expect(e.community.id).toBe(TEAM);
    });

    harness.itNeeds(['safety'])('leaves out events from people the viewer blocked', async () => {
      const { get, post } = await signIn('athlete');
      expect((await get(`/communities/${FIRST_GEN}/events`)).body.length).toBeGreaterThan(0);
      await post(`/blocks/${USERS.priya.id}`);
      const after = await get(`/communities/${FIRST_GEN}/events`);
      expect(after.body.map((e: { id: string }) => e.id)).not.toContain(id(503));
    });

    it('shows nothing from a community the viewer doesn’t read', async () => {
      const { get } = await signIn('athlete');
      expect((await get(`/communities/${FINANCE}/events`)).body).toEqual([]);
    });

    it('shows a teen a care & resources community, with its events once they join', async () => {
      const teen = await signIn('teen');
      expect((await teen.get(`/communities/${CARE}/events`)).status).toBe(200);
      expect((await teen.get(`/communities/${CARE}`)).body.myMembership).toBeNull();
    });
  });
});
