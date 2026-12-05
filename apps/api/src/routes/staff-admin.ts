import { and, asc, count, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  CalendarEvent,
  CoachInvite,
  College,
  Company,
  consentFlags,
  CreateAnnouncementRequest,
  CreateCompanyRequest,
  IdParams,
  MergeCollegeRequest,
  MergeCommunityRequest,
  Post,
  SaveCollegeRequest,
  StaffCommunity,
  StaffUpdateTeamRequest,
  Team,
  TeamCoaches,
  type TrackedEvent,
} from '@team-impact/contracts';
import { isReadableTeamColor } from '@team-impact/ui-tokens';
import {
  coachInvites,
  colleges,
  communities,
  communityJoinRequests,
  consentRecords,
  events,
  joinCodes,
  joinRequests,
  memberships,
  notifications,
  orgDomains,
  orgs,
  posts,
  teams,
  users,
} from '../db/schema';
import { track } from '../events-log';
import { ARCHIVED_DECLINE_NOTE } from '../mock/team';
import { notify } from '../notify';
import { mergeRefusal, removalRefusal } from '../policy';
import type { ZodApp } from '../zod';
import { actorOf, httpError } from './context';
import type { RealRouteDeps } from './deps';
import {
  loadCommunities,
  loadTeams,
  readableItems,
  staffCommunityOr404,
  summaries,
  toEvents,
  toPosts,
  uniq,
} from './staff-support';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const UNREADABLE_COLOR_MESSAGE =
  'Names can’t be read on that colour in white or dark text. Pick a darker or lighter one.';
const unreadableTeamColor = (color: string | null | undefined) =>
  !!color && !isReadableTeamColor(color);

/**
 * Real routes for this area (migration phase 8): colleges, teams, coaches and invites, companies,
 * merging and removing communities, and Team Impact announcements. Twin of
 * `src/mock/routes/staff-admin.ts`; every route is staff only.
 *
 * Not ported (still 404 on the real API), because they email a coach an invite whose token exists
 * only in that email, and `RealRouteDeps` carries no mailer yet:
 *   POST /staff/teams, POST /staff/teams/:id/coach-invites, POST /staff/coach-invites/:id/resend.
 */
export const registerStaffAdminRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db, flags } = deps;
  const { requireRole } = deps.guards;
  const staffOnly = (request: Parameters<typeof requireRole>[0]) => requireRole(request, 'staff');

  // Colleges (S6) --------------------------------------------------------------------------------

  const findCollege = async (id: string) => {
    const [c] = await db.select().from(colleges).where(eq(colleges.id, id));
    if (!c) throw httpError(404, 'No such college');
    return c;
  };
  const nameTaken = async (name: string, except?: string) => {
    const rows = await db
      .select({ id: colleges.id })
      .from(colleges)
      .where(sql`lower(${colleges.name}) = lower(${name.trim()})`);
    return rows.some((r) => r.id !== except);
  };
  /** The team's private community is named after it, so it follows a rename or a college move. */
  const renameTeamCommunities = async (tx: typeof db, teamIds: string[]) => {
    if (teamIds.length === 0) return;
    await tx
      .update(communities)
      .set({
        name: sql`(select ${colleges.name} || ' ' || ${teams.displayName} from ${teams} inner join ${colleges} on ${colleges.id} = ${teams.collegeId} where ${teams.id} = ${communities.teamId})`,
      })
      .where(and(eq(communities.kind, 'team'), inArray(communities.teamId, teamIds)));
  };

  app.get('/staff/colleges', { schema: { response: { 200: z.array(College) } } }, async (req) => {
    await staffOnly(req);
    const rows = await db.select({ id: colleges.id, name: colleges.name }).from(colleges);
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  });

  app.post(
    '/staff/colleges',
    { schema: { body: SaveCollegeRequest, response: { 201: College } } },
    async (request, reply) => {
      await staffOnly(request);
      if (await nameTaken(request.body.name))
        throw httpError(409, 'That college is already listed');
      const [college] = await db
        .insert(colleges)
        .values({ name: request.body.name })
        .returning({ id: colleges.id, name: colleges.name });
      return reply.status(201).send(college!);
    },
  );

  app.put(
    '/staff/colleges/:id',
    { schema: { params: IdParams, body: SaveCollegeRequest, response: { 200: College } } },
    async (request) => {
      await staffOnly(request);
      const college = await findCollege(request.params.id);
      if (await nameTaken(request.body.name, college.id)) {
        throw httpError(409, 'That college is already listed');
      }
      await db.transaction(async (tx) => {
        await tx
          .update(colleges)
          .set({ name: request.body.name })
          .where(eq(colleges.id, college.id));
        const mine = await tx
          .select({ id: teams.id })
          .from(teams)
          .where(eq(teams.collegeId, college.id));
        await renameTeamCommunities(
          tx as unknown as typeof db,
          mine.map((t) => t.id),
        );
      });
      return { id: college.id, name: request.body.name };
    },
  );

  app.post(
    '/staff/colleges/:id/merge',
    { schema: { params: IdParams, body: MergeCollegeRequest, response: { 200: College } } },
    async (request) => {
      await staffOnly(request);
      const from = await findCollege(request.params.id);
      const into = await findCollege(request.body.intoCollegeId);
      if (from.id === into.id) throw httpError(400, 'Pick a different college to merge into');
      const [moving, existing] = await Promise.all([
        db.select().from(teams).where(eq(teams.collegeId, from.id)),
        db.select().from(teams).where(eq(teams.collegeId, into.id)),
      ]);
      const clash = moving.find((t) =>
        existing.some((o) => same(o.sport, t.sport) && o.gender === t.gender),
      );
      if (clash) throw httpError(409, `${into.name} already has a ${clash.displayName} team`);
      await db.transaction(async (tx) => {
        await tx.update(teams).set({ collegeId: into.id }).where(eq(teams.collegeId, from.id));
        await renameTeamCommunities(
          tx as unknown as typeof db,
          moving.map((t) => t.id),
        );
        await tx.delete(colleges).where(eq(colleges.id, from.id));
      });
      return { id: into.id, name: into.name };
    },
  );

  // Teams (S2, S7) -------------------------------------------------------------------------------

  const findTeam = async (id: string) => {
    const [t] = await db.select().from(teams).where(eq(teams.id, id));
    if (!t) throw httpError(404, 'No such team');
    return t;
  };
  const teamOut = async (id: string) => (await loadTeams(db, [id]))[0]!;

  /** Coaches who can act for the team: coach accounts on it that are active and not deleted. */
  const activeCoachCount = async (teamId: string) => {
    const [row] = await db
      .select({ n: count() })
      .from(memberships)
      .innerJoin(communities, eq(communities.id, memberships.communityId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(communities.teamId, teamId),
          eq(users.userType, 'coach'),
          eq(users.status, 'active'),
          isNull(users.deletedAt),
        ),
      );
    return row?.n ?? 0;
  };

  /**
   * Archives a team (S7): it leaves the join search, its pending join requests are declined with a
   * note, and every QR code still on is revoked, so restoring the team doesn't turn them back on.
   * Members keep the team, its community and roster. Returns what it closed, for `team.archived`.
   */
  const archiveTeam = async (teamId: string) =>
    db.transaction(async (tx) => {
      const now = new Date();
      await tx.update(teams).set({ status: 'archived' }).where(eq(teams.id, teamId));
      const declined = await tx
        .update(joinRequests)
        .set({ status: 'declined', decidedAt: now, decisionNote: ARCHIVED_DECLINE_NOTE })
        .where(and(eq(joinRequests.teamId, teamId), eq(joinRequests.status, 'pending')))
        .returning({ id: joinRequests.id });
      // Expired codes are revoked too, but only the ones still working count as closed.
      const revoked = await tx
        .update(joinCodes)
        .set({ revokedAt: now })
        .where(and(eq(joinCodes.teamId, teamId), isNull(joinCodes.revokedAt)))
        .returning({ expiresAt: joinCodes.expiresAt });
      return {
        declinedRequestCount: declined.length,
        revokedCodeCount: revoked.filter((c) => c.expiresAt > now).length,
      };
    });

  /** Live again if it still has a coach, otherwise back to waiting on one. Its codes stay revoked. */
  const restoreTeam = async (teamId: string) =>
    db
      .update(teams)
      .set({ status: (await activeCoachCount(teamId)) ? 'live' : 'invited' })
      .where(eq(teams.id, teamId));

  app.patch(
    '/staff/teams/:id',
    { schema: { params: IdParams, body: StaffUpdateTeamRequest, response: { 200: Team } } },
    async (request) => {
      const u = await staffOnly(request);
      const team = await findTeam(request.params.id);
      const { archived, collegeId, ...b } = request.body;
      const college = await findCollege(collegeId ?? team.collegeId);
      const sport = b.sport ?? team.sport;
      const gender = b.gender ?? team.gender;
      const others = await db
        .select({ id: teams.id, sport: teams.sport })
        .from(teams)
        .where(
          and(eq(teams.collegeId, college.id), eq(teams.gender, gender), ne(teams.id, team.id)),
        );
      if (others.some((o) => same(o.sport, sport))) {
        throw httpError(409, `${college.name} already has a ${gender}'s ${sport} team`);
      }
      if (unreadableTeamColor(b.color)) throw httpError(400, UNREADABLE_COLOR_MESSAGE);

      // Which of the edit's fields would change the team: `team.updated` logs their names only.
      const current: Record<string, unknown> = {
        name: team.displayName,
        color: team.color?.toUpperCase() ?? null,
        about: team.about,
        division: team.division,
        collegeId: team.collegeId,
        sport: team.sport,
        gender: team.gender,
      };
      const fields = (Object.keys(request.body) as (keyof StaffUpdateTeamRequest)[]).filter((k) => {
        if (k === 'archived' || request.body[k] === undefined) return false;
        const wanted = k === 'color' ? (b.color?.toUpperCase() ?? null) : request.body[k];
        return wanted !== current[k];
      });

      await db.transaction(async (tx) => {
        await tx
          .update(teams)
          .set({
            ...(b.name !== undefined && { displayName: b.name }),
            ...(b.color !== undefined && { color: b.color?.toUpperCase() ?? null }),
            ...(b.about !== undefined && { about: b.about }),
            ...(b.division !== undefined && { division: b.division }),
            collegeId: college.id,
            sport,
            gender,
          })
          .where(eq(teams.id, team.id));
        if (fields.includes('name') || fields.includes('collegeId')) {
          await renameTeamCommunities(tx as unknown as typeof db, [team.id]);
        }
      });
      const logged: TrackedEvent[] = [];
      if (fields.length) {
        logged.push({ name: 'team.updated', properties: { teamId: team.id, fields } });
      }
      if (archived === true && team.status !== 'archived') {
        logged.push({
          name: 'team.archived',
          properties: { teamId: team.id, ...(await archiveTeam(team.id)) },
        });
      }
      if (archived === false && team.status === 'archived') {
        await restoreTeam(team.id);
        logged.push({ name: 'team.restored', properties: { teamId: team.id } });
      }
      await track(db, u.id, logged);
      return teamOut(team.id);
    },
  );

  app.post(
    '/staff/teams/:id/archive',
    { schema: { params: IdParams, response: { 200: Team } } },
    async (request) => {
      const u = await staffOnly(request);
      const team = await findTeam(request.params.id);
      if (team.status !== 'archived') {
        const closed = await archiveTeam(team.id);
        await track(db, u.id, {
          name: 'team.archived',
          properties: { teamId: team.id, ...closed },
        });
      }
      return teamOut(team.id);
    },
  );

  // Coaches and invites (S8) ---------------------------------------------------------------------

  const inviteViews = async (
    rows: (typeof coachInvites.$inferSelect)[],
  ): Promise<CoachInvite[]> => {
    const who = await summaries(
      db,
      rows.map((i) => i.invitedBy),
    );
    return rows.flatMap((i) => {
      const invitedBy = i.invitedBy ? who.get(i.invitedBy) : undefined;
      // An invite whose sender's account is gone has nobody to name, so it isn't listed.
      return invitedBy
        ? [
            {
              id: i.id,
              teamId: i.teamId,
              email: i.email,
              invitedBy,
              expiresAt: i.expiresAt.toISOString(),
              acceptedAt: i.acceptedAt?.toISOString() ?? null,
              revokedAt: i.revokedAt?.toISOString() ?? null,
              createdAt: i.createdAt.toISOString(),
            },
          ]
        : [];
    });
  };

  const JOINED_VIA = {
    coach_invite: 'coach_invite',
    coach_added: 'coach_invite',
    join_request: 'join_request',
    join_code: 'qr_code',
    signup: 'join_request',
    roster_import: 'join_request',
  } as const;

  app.get(
    '/staff/teams/:id/coaches',
    { schema: { params: IdParams, response: { 200: TeamCoaches } } },
    async (request) => {
      await staffOnly(request);
      const team = await findTeam(request.params.id);
      const [members, invites] = await Promise.all([
        db
          .select({
            userId: memberships.userId,
            joinedAt: memberships.joinedAt,
            source: memberships.source,
            addedBy: memberships.addedBy,
            status: users.status,
          })
          .from(memberships)
          .innerJoin(communities, eq(communities.id, memberships.communityId))
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(
            and(
              eq(communities.teamId, team.id),
              eq(users.userType, 'coach'),
              isNull(users.deletedAt),
            ),
          )
          .orderBy(asc(memberships.joinedAt)),
        db
          .select()
          .from(coachInvites)
          .where(eq(coachInvites.teamId, team.id))
          .orderBy(desc(coachInvites.createdAt), desc(coachInvites.id)),
      ]);
      const who = await summaries(db, [
        ...members.map((m) => m.userId),
        ...members.map((m) => m.addedBy),
      ]);
      return {
        coaches: members.flatMap((m) => {
          const user = who.get(m.userId);
          return user
            ? [
                {
                  user,
                  joinedVia: JOINED_VIA[m.source],
                  joinedAt: m.joinedAt.toISOString(),
                  addedBy: m.addedBy ? (who.get(m.addedBy) ?? null) : null,
                  suspended: m.status === 'suspended',
                },
              ]
            : [];
        }),
        invites: await inviteViews(invites),
      };
    },
  );

  app.post(
    '/staff/coach-invites/:id/revoke',
    { schema: { params: IdParams, response: { 200: CoachInvite } } },
    async (request) => {
      const u = await staffOnly(request);
      const [i] = await db
        .select()
        .from(coachInvites)
        .where(eq(coachInvites.id, request.params.id));
      if (!i) throw httpError(404, 'No such invite');
      if (i.acceptedAt) throw httpError(400, 'Already accepted');
      let row = i;
      if (!i.revokedAt) {
        [row] = (await db
          .update(coachInvites)
          .set({ revokedAt: new Date() })
          .where(eq(coachInvites.id, i.id))
          .returning()) as [typeof i];
        await track(db, u.id, {
          name: 'coach.invite_revoked',
          properties: { teamId: i.teamId, inviteId: i.id },
        });
      }
      const [view] = await inviteViews([row]);
      if (!view) throw httpError(404, 'No such invite');
      return view;
    },
  );

  // Companies (S3, R13) --------------------------------------------------------------------------

  const companyOut = async (id: string) => {
    const [org] = await db.select().from(orgs).where(eq(orgs.id, id));
    if (!org) throw httpError(404, 'No such company');
    const [domains, [recruiters]] = await Promise.all([
      db
        .select({ domain: orgDomains.domain })
        .from(orgDomains)
        .where(eq(orgDomains.orgId, id))
        .orderBy(asc(orgDomains.domain)),
      db
        .select({ n: count() })
        .from(users)
        .where(and(eq(users.orgId, id), isNull(users.deletedAt))),
    ]);
    return {
      id: org.id,
      name: org.name,
      domains: domains.map((d) => d.domain),
      status: org.status,
      recruiterCount: recruiters?.n ?? 0,
      createdAt: org.createdAt.toISOString(),
    };
  };

  app.post(
    '/staff/companies',
    { schema: { body: CreateCompanyRequest, response: { 201: Company } } },
    async (request, reply) => {
      await staffOnly(request);
      const { name, domains } = request.body;
      const [existing] = await db
        .select({ id: orgs.id })
        .from(orgs)
        .where(sql`lower(${orgs.name}) = lower(${name.trim()})`);
      if (existing) throw httpError(409, 'That company is already onboarded');
      const owned = await db
        .select({ domain: orgDomains.domain })
        .from(orgDomains)
        .where(inArray(orgDomains.domain, domains));
      const taken = domains.find((d) => owned.some((o) => o.domain === d));
      if (taken) throw httpError(409, `${taken} already belongs to another company`);
      const id = await db.transaction(async (tx) => {
        const [org] = await tx.insert(orgs).values({ name }).returning({ id: orgs.id });
        await tx.insert(orgDomains).values(domains.map((domain) => ({ orgId: org!.id, domain })));
        return org!.id;
      });
      return reply.status(201).send(await companyOut(id));
    },
  );

  for (const [path, status] of [
    ['suspend', 'suspended'],
    ['restore', 'active'],
  ] as const) {
    app.post(
      `/staff/companies/:id/${path}`,
      { schema: { params: IdParams, response: { 200: Company } } },
      async (request) => {
        await staffOnly(request);
        await companyOut(request.params.id);
        // Suspended: every recruiter at the company is refused on their next request until it's
        // restored (`authenticate` ends their sessions). Lists and notes survive.
        await db.update(orgs).set({ status }).where(eq(orgs.id, request.params.id));
        return companyOut(request.params.id);
      },
    );
  }

  // Communities (S10) ----------------------------------------------------------------------------

  app.post(
    '/staff/communities/:id/merge',
    {
      schema: { params: IdParams, body: MergeCommunityRequest, response: { 200: StaffCommunity } },
    },
    async (request) => {
      const u = await staffOnly(request);
      const actor = await actorOf(db, u);
      const find = (id: string) => staffCommunityOr404(db, u, actor, flags.medicalCommunities, id);
      const from = (await find(request.params.id)).community;
      const into = (await find(request.body.intoId)).community;
      const refused = mergeRefusal(
        { kind: from.kind, private: 'private' in from && from.private },
        { kind: into.kind, private: 'private' in into && into.private },
        from.id === into.id,
      );
      if (refused) throw httpError(400, refused);

      await db.transaction(async (tx) => {
        const fromMembers = await tx
          .select()
          .from(memberships)
          .where(eq(memberships.communityId, from.id));
        const intoMembers = new Set(
          (
            await tx
              .select({ u: memberships.userId })
              .from(memberships)
              .where(eq(memberships.communityId, into.id))
          ).map((m) => m.u),
        );
        // The old community goes away, and with it any opt-in to being findable through it.
        const optedIn = uniq(
          fromMembers.filter((m) => m.recruiterSearchOptIn).map((m) => m.userId),
        );
        if (optedIn.length) {
          await tx.insert(consentRecords).values(
            optedIn.map((userId) => ({
              userId,
              flag: consentFlags.findableIn(from.id),
              value: false,
            })),
          );
        }
        const moving = fromMembers.filter((m) => !intoMembers.has(m.userId));
        for (const userId of uniq(moving.map((m) => m.userId))) {
          const m = moving.find((x) => x.userId === userId)!;
          // Being findable through a community is its own opt-in; it never carries over.
          await tx.insert(memberships).values({
            userId,
            communityId: into.id,
            joinedAt: m.joinedAt,
            source: m.source,
            recruiterSearchOptIn: false,
          });
        }
        const asked = await tx
          .select()
          .from(communityJoinRequests)
          .where(eq(communityJoinRequests.communityId, from.id));
        const pendingInto = new Set(
          (
            await tx
              .select({ u: communityJoinRequests.userId })
              .from(communityJoinRequests)
              .where(
                and(
                  eq(communityJoinRequests.communityId, into.id),
                  eq(communityJoinRequests.status, 'pending'),
                ),
              )
          ).map((r) => r.u),
        );
        for (const r of asked) {
          if (r.status !== 'pending') continue;
          const known = intoMembers.has(r.userId) || pendingInto.has(r.userId);
          if (!known) {
            await tx.insert(communityJoinRequests).values({
              userId: r.userId,
              communityId: into.id,
              requestedAt: r.requestedAt,
            });
          }
        }
        await tx.update(posts).set({ communityId: into.id }).where(eq(posts.communityId, from.id));
        await tx
          .update(events)
          .set({ communityId: into.id })
          .where(eq(events.communityId, from.id));
        await tx
          .update(notifications)
          .set({ communityId: into.id })
          .where(eq(notifications.communityId, from.id));
        await tx
          .update(notifications)
          .set({ targetId: into.id })
          .where(
            and(eq(notifications.targetKind, 'community'), eq(notifications.targetId, from.id)),
          );
        await tx.delete(communities).where(eq(communities.id, from.id));
      });
      const after = await find(into.id);
      return {
        community: after.community,
        recruiterSearchOptInCount: after.recruiterSearchOptInCount,
      };
    },
  );

  app.delete('/staff/communities/:id', { schema: { params: IdParams } }, async (request, reply) => {
    const u = await staffOnly(request);
    const actor = await actorOf(db, u);
    const { community: c } = await staffCommunityOr404(
      db,
      u,
      actor,
      flags.medicalCommunities,
      request.params.id,
    );
    const refused = removalRefusal(c.kind);
    if (refused) throw httpError(400, refused);
    await db.update(communities).set({ status: 'removed' }).where(eq(communities.id, c.id));
    return reply.status(204).send();
  });

  // Team Impact's voice (S1): announcements, posts and events -----------------------------------

  /** Where each post's community is, for `toPosts` and the readable check. */
  const placesOf = async (communityIds: string[]) => {
    const rows = communityIds.length
      ? await db
          .select({
            id: communities.id,
            name: communities.name,
            kind: communities.kind,
            teamId: communities.teamId,
          })
          .from(communities)
          .where(inArray(communities.id, uniq(communityIds)))
      : [];
    return new Map(rows.map((c) => [c.id, c]));
  };

  /** The posts `u` reads from `rows`: their community is readable and `content.read` allows them. */
  const readablePosts = async (
    u: Awaited<ReturnType<typeof staffOnly>>,
    rows: (typeof posts.$inferSelect)[],
    { approvedOnly }: { approvedOnly: boolean },
  ) => {
    const actor = await actorOf(db, u);
    const places = await placesOf(rows.map((p) => p.communityId));
    const kept = rows.filter((p) =>
      approvedOnly
        ? p.status === 'approved'
        : p.status === 'approved' || (p.status === 'pending' && p.authorId === u.id),
    );
    // Approved, in a community `u` reads: being staff isn't enough, or private and medical content
    // would reach staff who aren't members.
    const inReadable = approvedOnly
      ? new Set(
          (await loadCommunities(db, u, actor, flags.medicalCommunities, [...places.keys()]))
            .filter((c) => c.readable)
            .map((c) => c.id),
        )
      : new Set(places.keys());
    const candidates = kept.filter((p) => inReadable.has(p.communityId));
    const ok = await readableItems(
      db,
      u,
      actor,
      candidates.map((p) => ({
        id: p.id,
        authorId: p.authorId,
        communityId: p.communityId,
        official: (p.payload as { official?: boolean } | null)?.official,
      })),
      new Map([...places].map(([id, c]) => [id, { kind: c.kind, teamId: c.teamId }])),
    );
    const final = candidates.filter((p) => ok.has(p.id));
    return toPosts(db, u, final, places);
  };

  app.get(
    '/staff/announcements',
    { schema: { response: { 200: z.array(Post) } } },
    async (request) => {
      const u = await staffOnly(request);
      const rows = await db
        .select()
        .from(posts)
        .where(eq(posts.type, 'announcement'))
        .orderBy(desc(posts.createdAt), desc(posts.id));
      return readablePosts(u, rows, { approvedOnly: false });
    },
  );

  // Every staff member's plain posts and events in communities the viewer is in, newest first, so
  // staff see what the team has put out, not just their own.
  app.get('/staff/posts', { schema: { response: { 200: z.array(Post) } } }, async (request) => {
    const u = await staffOnly(request);
    const rows = await db
      .select({ post: posts })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.authorId))
      .where(and(ne(posts.type, 'announcement'), eq(users.userType, 'staff')))
      .orderBy(desc(posts.createdAt), desc(posts.id));
    const plain = rows
      .map((r) => r.post)
      .filter(
        (p) =>
          (p.payload as { kind?: string } | null)?.kind !== 'opportunity' &&
          (p.payload as { kind?: string } | null)?.kind !== 'announcement',
      );
    return readablePosts(u, plain, { approvedOnly: true });
  });

  app.get(
    '/staff/events',
    { schema: { response: { 200: z.array(CalendarEvent) } } },
    async (request) => {
      const u = await staffOnly(request);
      const actor = await actorOf(db, u);
      const rows = await db
        .select({ event: events })
        .from(events)
        .innerJoin(users, eq(users.id, events.hostId))
        .where(and(eq(users.userType, 'staff'), eq(events.status, 'approved')))
        .orderBy(desc(events.createdAt), desc(events.id));
      const mine = rows.map((r) => r.event);
      const places = await placesOf(mine.map((e) => e.communityId));
      const readable = new Set(
        (await loadCommunities(db, u, actor, flags.medicalCommunities, [...places.keys()]))
          .filter((c) => c.readable)
          .map((c) => c.id),
      );
      return toEvents(
        db,
        u,
        mine.filter((e) => readable.has(e.communityId)),
        places,
      );
    },
  );

  app.post(
    '/staff/announcements',
    { schema: { body: CreateAnnouncementRequest, response: { 201: Post } } },
    async (request, reply) => {
      const u = await staffOnly(request);
      const [home] = await db
        .select({ id: communities.id })
        .from(communities)
        .where(eq(communities.kind, 'team_impact'));
      if (!home) throw httpError(404, 'No such community');
      // Official, and past review: staff content is never screened (PRD §5, v2.4).
      const [post] = await db
        .insert(posts)
        .values({
          authorId: u.id,
          communityId: home.id,
          type: 'announcement',
          payload: {
            kind: 'announcement',
            text: request.body.text,
            imageUrl: null,
            official: true,
          },
          status: 'approved',
        })
        .returning();
      await track(db, u.id, {
        name: 'post.created',
        properties: { postId: post!.id, kind: 'announcement' },
      });
      // Announcements reach every role, recruiters included (TI-146). `notify` honours each
      // reader's switch. Push (`sendPush`) goes through the push sender once there is one.
      const readers = await db
        .select({ id: users.id })
        .from(users)
        .where(and(ne(users.id, u.id), isNull(users.deletedAt)));
      for (let i = 0; i < readers.length; i += 25) {
        await Promise.all(
          readers.slice(i, i + 25).map((r) =>
            notify(db, {
              userId: r.id,
              kind: 'announcement',
              actorId: null,
              text: `Team Impact: ${request.body.text.slice(0, 120)}`,
              target: { kind: 'post', id: post!.id },
              communityId: home.id,
            }),
          ),
        );
      }
      const [view] = await toPosts(
        db,
        u,
        [post!],
        new Map([
          [home.id, { name: (await placesOf([home.id])).get(home.id)!.name, kind: 'team_impact' }],
        ]),
      );
      return reply.status(201).send(view!);
    },
  );
};
