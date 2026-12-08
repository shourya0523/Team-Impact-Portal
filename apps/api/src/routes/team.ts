import { and, asc, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  type Actor,
  can,
  type CardFacts,
  CoachInvite,
  contactAudience,
  CreateQrCodeRequest,
  DecideJoinRequest,
  IdParams,
  InviteCoachRequest,
  JoinRequest,
  QrCodeJoin,
  RemoveMemberResult,
  type RosterChild,
  type SharedContact,
  Team,
  TeamAthleteContacts,
  type TeamMember,
  TeamMemberParams,
  TeamQrCode,
  TeamRoster,
  UpdateTeamRequest,
  isAlumni,
} from '@team-impact/contracts';
import { lockCoachMemberships } from '../account-deletion';
import type { Db } from '../db/client';
import {
  blocks,
  cards,
  children,
  coachInvites,
  communities,
  contactVisibility,
  joinCodes,
  joinRequests,
  media,
  memberships,
  teams,
  users,
} from '../db/schema';
import { sendCoachInvite } from '../emails/coach-invite';
import { track } from '../events-log';
import { notify } from '../notify';
import {
  changedTeamFields,
  decisionProblem,
  INVITE_DAYS,
  inviteSendRefusal,
  isLastActiveCoach,
  LAST_COACH_MESSAGE,
  QR_LIFETIME_HOURS,
  revokeInviteProblem,
  teamCommunityName,
  UNREADABLE_COLOR_MESSAGE,
  unreadableTeamColor,
} from '../policy';
import { hashInviteToken, inviteLink, newToken, randomShortCode } from '../team-tokens';
import { deleteWaitingChildren } from '../waiting-children';
import type { ZodApp } from '../zod';
import { actorOf, httpError, type Viewer } from './context';
import type { RealRouteDeps } from './deps';
import { toJoinRequests } from './join';
import {
  addTeamMember,
  joinedVia,
  summaryOf,
  teamCommunityId,
  teamMemberships,
  teamOf,
  teamRow,
  userSummaries,
} from './team-rows';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The ids among `others` that `userId` blocked or was blocked by, in one query. */
export const blockedAmong = async (db: Db, userId: string, others: readonly string[]) => {
  if (!others.length) return new Set<string>();
  const rows = await db
    .select({ blockerId: blocks.blockerId, blockedId: blocks.blockedId })
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, userId), inArray(blocks.blockedId, [...others])),
        and(eq(blocks.blockedId, userId), inArray(blocks.blockerId, [...others])),
      ),
    );
  return new Set(rows.map((r) => (r.blockerId === userId ? r.blockedId : r.blockerId)));
};

/**
 * A join request whose requester still has an account. A deleted account's requests go with it at
 * once (docs/account-deletion.md), a parent's waiting children included: the coach never sees or
 * approves them, even before the erase job removes the rows.
 */
const requesterLive = sql`exists (select 1 from ${users} where ${users.id} = ${joinRequests.userId} and ${users.deletedAt} is null)`;

/** Join requests waiting on the team's coaches, oldest first. */
const pendingRequestRows = (db: Db, teamId: string) =>
  db
    .select()
    .from(joinRequests)
    .where(and(eq(joinRequests.teamId, teamId), eq(joinRequests.status, 'pending'), requesterLive))
    .orderBy(asc(joinRequests.requestedAt), asc(joinRequests.id));

/** Coaches on the team who can act for it: not suspended, not deleted. */
const activeCoachIds = async (db: Db, teamId: string) => {
  const rows = await db
    .selectDistinct({ id: users.id })
    .from(memberships)
    .innerJoin(communities, eq(communities.id, memberships.communityId))
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        eq(communities.kind, 'team'),
        eq(communities.teamId, teamId),
        eq(users.userType, 'coach'),
        eq(users.status, 'active'),
        isNull(users.deletedAt),
      ),
    );
  return rows.map((r) => r.id);
};

/**
 * Takes someone off the team. A parent's under-13 children leave with them: a child's profile is
 * visible only to its team and family, so it can't stay on a team its parent has left. A team
 * always keeps at least one coach (`isLastActiveCoach`, shared with the mock). Runs inside a
 * transaction, with the locks account deletion takes, in its order: the person's users row, then
 * the coach memberships of their live teams. Two coaches leaving at once (taken off, or deleting
 * their account) take turns, and the second sees the first gone.
 */
const removeMember = async (
  db: Db,
  teamId: string,
  userId: string,
): Promise<{ error: string; status: number } | { removedChildren: RosterChild[] }> => {
  // FOR NO KEY UPDATE, not FOR UPDATE: it still waits on (and holds off) a deletion's update of
  // `deleted_at`, but not the key-share lock a foreign-key check takes. Two coaches taking each
  // other off at once each hold the other's row, then log with an FK to their own (`track`):
  // under FOR UPDATE that deadlocked.
  await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('no key update');
  await lockCoachMemberships(db, userId);
  const communityId = await teamCommunityId(db, teamId);
  const [member] = communityId
    ? await db
        .select({ role: users.userType })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(
          and(
            eq(memberships.communityId, communityId),
            eq(memberships.userId, userId),
            // A deleted account is off every team at once, and so are their children.
            isNull(users.deletedAt),
          ),
        )
        .limit(1)
    : [];
  if (!communityId || !member) return { error: 'Not on this team', status: 404 };
  const team = await teamRow(db, teamId);
  const last = isLastActiveCoach({
    teamLive: team?.status === 'live',
    activeCoachIds: await activeCoachIds(db, teamId),
    userId,
    isCoachHere: member.role === 'coach',
  });
  if (last) return { error: LAST_COACH_MESSAGE, status: 409 };
  await db
    .delete(memberships)
    .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, userId)));
  const removed = await db
    .update(children)
    .set({ teamId: null })
    .where(and(eq(children.parentUserId, userId), eq(children.teamId, teamId)))
    .returning({ id: children.id, firstName: children.firstName });
  return { removedChildren: removed };
};

/**
 * Real routes for coach team management (migration phase 2): join approvals, the roster, removing
 * members, QR codes, coach invites and team edits. Twin of `src/mock/routes/team.ts`: same paths,
 * contracts, status codes and messages. Every write is for the team's coaches (and staff); the
 * roster is for the team itself.
 */
export const registerTeamRoutes = (
  app: ZodApp,
  { db, guards, mailer, links, storage }: RealRouteDeps,
): void => {
  const { viewer } = guards;

  /** The team must exist and the viewer may see it; 404 otherwise so outsiders learn nothing. */
  const visibleTeam = async (request: FastifyRequest, teamId: string) => {
    const u = await viewer(request);
    const actor = await actorOf(db, u);
    const team = await teamRow(db, teamId);
    if (!team || !can(actor, 'team.roster', { teamId })) throw httpError(404, 'No such team');
    return { u, actor, team };
  };

  /** Coaches of the team and staff; other members get a 403. */
  const managedTeam = async (request: FastifyRequest, teamId: string) => {
    const seen = await visibleTeam(request, teamId);
    if (!can(seen.actor, 'team.manage', { teamId })) {
      throw httpError(403, 'Only this team’s coaches can do that');
    }
    return seen;
  };

  /** QR tokens let anyone join, so only the team's own coaches get them (not staff). */
  const coachedTeam = async (request: FastifyRequest, teamId: string) => {
    const seen = await visibleTeam(request, teamId);
    if (!can(seen.actor, 'team.familyContacts', { teamId })) {
      throw httpError(403, 'Only this team’s coaches can see its codes');
    }
    return seen;
  };

  // Roster ----------------------------------------------------------------------------------------

  const roster = async (teamId: string, v: Viewer, actor: Actor): Promise<TeamRoster> => {
    const team = (await teamOf(db, teamId, links.apiUrl))!;
    const manage = can(actor, 'team.manage', { teamId });
    // Family contact details go to the team's own coaches only. Staff manage the team but don't
    // need a family's phone; teens, athletes and other parents never get them.
    const contacts = can(actor, 'team.familyContacts', { teamId });
    const rows = await teamMemberships(db, teamId);
    const ids = rows.map((m) => m.userId);
    const [people, blocked, adders, kids, pending] = await Promise.all([
      ids.length
        ? db
            .select({
              id: users.id,
              firstName: users.firstName,
              lastName: users.lastName,
              userType: users.userType,
              gradYear: users.gradYear,
              image: users.image,
              email: users.email,
              phone: users.phone,
            })
            .from(users)
            .where(and(inArray(users.id, ids), isNull(users.deletedAt)))
        : [],
      blockedAmong(db, v.id, ids),
      userSummaries(
        db,
        rows.map((m) => m.addedBy),
      ),
      db
        .select({ id: children.id, firstName: children.firstName, parentId: children.parentUserId })
        .from(children)
        .where(eq(children.teamId, teamId))
        .orderBy(asc(children.createdAt), asc(children.id)),
      manage
        ? db
            .select({ n: sql<number>`count(*)::int` })
            .from(joinRequests)
            .where(
              and(
                eq(joinRequests.teamId, teamId),
                eq(joinRequests.status, 'pending'),
                requesterLive,
              ),
            )
        : [],
    ]);
    const person = new Map(people.map((p) => [p.id, p]));
    const members = rows
      .flatMap((m) => {
        const u = person.get(m.userId);
        // A block hides the member (and a parent's children with them) from the viewer, unless
        // the viewer runs the team (PRD §9; `team.listMember`).
        const listed = can(actor, 'team.listMember', {
          teamId,
          memberId: m.userId,
          blocked: blocked.has(m.userId),
        });
        if (!u || !listed) return [];
        const member: TeamMember = {
          user: summaryOf(u),
          joinedVia: joinedVia(m.source),
          joinedAt: m.joinedAt.toISOString(),
          addedBy: (m.addedBy && adders.get(m.addedBy)) || null,
          // Graduates keep their team membership and show as alumni (open community §4).
          alumni: u.userType === 'athlete' && u.gradYear !== null && isAlumni(u.gradYear),
        };
        return [{ u, member }];
      })
      .sort((a, b) => a.u.firstName.localeCompare(b.u.firstName));
    const byRole = (role: string) =>
      members.filter((x) => x.u.userType === role).map((x) => x.member);
    return {
      team,
      coaches: byRole('coach'),
      athletes: byRole('athlete'),
      teens: byRole('teen'),
      parents: members
        .filter((x) => x.u.userType === 'parent')
        .map(({ u, member }) => ({
          ...member,
          children: kids
            .filter((k) => k.parentId === u.id)
            .map((k) => ({ id: k.id, firstName: k.firstName })),
          contact: contacts ? { email: u.email, ...(u.phone ? { phone: u.phone } : {}) } : null,
        })),
      canManage: manage,
      pendingRequestCount: manage ? (pending[0]?.n ?? 0) : null,
    };
  };

  /**
   * The team's athletes with what each shares with families (PRD §6, F4), for an approved parent
   * on the team; null for anyone else. Through the same rules as an athlete's card (`card.read`,
   * `contactAudience`): only family channels, nothing while the card is unpublished, and nobody
   * across a block with the parent.
   */
  const athleteContacts = async (
    teamId: string,
    v: Viewer,
    actor: Actor,
  ): Promise<TeamAthleteContacts | null> => {
    if (!can(actor, 'team.athleteContacts', { teamId, blocked: false })) return null;
    const ids = (await teamMemberships(db, teamId)).map((m) => m.userId);
    const athletes = ids.length
      ? await db
          .select({
            id: users.id,
            firstName: users.firstName,
            lastName: users.lastName,
            userType: users.userType,
            image: users.image,
            // The athlete's own contact email, never their sign-in one: null shares none.
            email: users.contactEmail,
            phone: users.phone,
            linkedinUrl: users.linkedinUrl,
            status: users.status,
          })
          .from(users)
          .where(
            and(inArray(users.id, ids), eq(users.userType, 'athlete'), isNull(users.deletedAt)),
          )
      : [];
    const athleteIds = athletes.map((a) => a.id);
    const [blocked, published, shared] = await Promise.all([
      blockedAmong(db, v.id, athleteIds),
      athleteIds.length
        ? db
            .select({
              athleteId: cards.athleteId,
              teamId: sql<string | null>`${cards.payload}->>'teamId'`,
            })
            .from(cards)
            .where(and(inArray(cards.athleteId, athleteIds), eq(cards.status, 'published')))
        : [],
      athleteIds.length
        ? db
            .select({ userId: contactVisibility.userId, channel: contactVisibility.channel })
            .from(contactVisibility)
            .where(
              and(
                inArray(contactVisibility.userId, athleteIds),
                eq(contactVisibility.scope, 'family'),
                eq(contactVisibility.visible, true),
              ),
            )
        : [],
    ]);
    const cardOf = new Map(published.map((c) => [c.athleteId, c]));
    return athletes
      .flatMap((a) => {
        const isBlocked = blocked.has(a.id);
        if (!can(actor, 'team.athleteContacts', { teamId, blocked: isBlocked })) return [];
        const card = cardOf.get(a.id);
        const facts: CardFacts = {
          athleteId: a.id,
          ownerRole: 'athlete',
          teamId: card?.teamId ?? null,
          published: !!card,
          openToRecruiting: false,
          ownerSuspended: a.status !== 'active',
          blocked: isBlocked,
          ownerTeamIds: [teamId],
        };
        const channels = new Set(
          contactAudience(actor, facts) === 'families'
            ? shared.filter((s) => s.userId === a.id).map((s) => s.channel)
            : [],
        );
        const contact: SharedContact = {
          ...(channels.has('email') && a.email ? { email: a.email } : {}),
          ...(channels.has('phone') && a.phone ? { phone: a.phone } : {}),
          ...(channels.has('linkedin') && a.linkedinUrl ? { linkedinUrl: a.linkedinUrl } : {}),
        };
        return [{ athlete: summaryOf(a), contact }];
      })
      .sort((a, b) => a.athlete.firstName.localeCompare(b.athlete.firstName));
  };

  // Team ------------------------------------------------------------------------------------------

  app.patch(
    '/teams/:id',
    { schema: { params: IdParams, body: UpdateTeamRequest, response: { 200: Team } } },
    async (request) => {
      const { u, team } = await managedTeam(request, request.params.id);
      const edit = request.body;
      if (unreadableTeamColor(edit.color)) throw httpError(400, UNREADABLE_COLOR_MESSAGE);
      const fields = changedTeamFields({ ...team, collegeId: team.collegeId }, edit);
      await db.transaction(async (tx) => {
        if (edit.name !== undefined || edit.color !== undefined || edit.about !== undefined) {
          await tx
            .update(teams)
            .set({
              ...(edit.name !== undefined ? { displayName: edit.name } : {}),
              ...(edit.color !== undefined ? { color: edit.color?.toUpperCase() ?? null } : {}),
              ...(edit.about !== undefined ? { about: edit.about } : {}),
            })
            .where(eq(teams.id, team.id));
        }
        // The team's private community is named after it, so it follows a rename.
        if (fields.includes('name') && edit.name !== undefined) {
          await tx
            .update(communities)
            .set({ name: teamCommunityName(team.collegeName, edit.name) })
            .where(and(eq(communities.kind, 'team'), eq(communities.teamId, team.id)));
        }
        if (fields.length) {
          await track(tx, u.id, { name: 'team.updated', properties: { teamId: team.id, fields } });
        }
      });
      return (await teamOf(db, team.id, links.apiUrl))!;
    },
  );

  /**
   * Removes the team's logo: clears it, then deletes the media row and its files. The avatar falls
   * back to the team colour and initials. Staff and the team's coaches, like the rest of the edit.
   */
  app.delete('/teams/:id/logo', { schema: { params: IdParams } }, async (request, reply) => {
    const { team } = await managedTeam(request, request.params.id);
    if (!team.logoMediaId) return reply.code(204).send();
    const [old] = await db.select().from(media).where(eq(media.id, team.logoMediaId));
    await db.transaction(async (tx) => {
      await tx.update(teams).set({ logoMediaId: null }).where(eq(teams.id, team.id));
      await tx.delete(media).where(eq(media.id, team.logoMediaId!));
    });
    if (old && storage) {
      try {
        await Promise.all([
          storage.delete(old.storageKey),
          ...(old.finalKey ? [storage.delete(old.finalKey)] : []),
        ]);
      } catch (error) {
        request.log.warn({ err: error, mediaId: old.id }, 'Could not delete the old logo files');
      }
    }
    return reply.code(204).send();
  });

  // Join requests ---------------------------------------------------------------------------------

  app.get(
    '/teams/:id/join-requests',
    { schema: { params: IdParams, response: { 200: z.array(JoinRequest) } } },
    async (request) => {
      await managedTeam(request, request.params.id);
      return toJoinRequests(db, await pendingRequestRows(db, request.params.id));
    },
  );

  /**
   * A coach of the request's team (or staff) approves or declines it, once. Approving puts the
   * requester on the team and gives the parent's waiting children the team: rows a parent runs,
   * never accounts. Declining deletes those children.
   */
  app.post(
    '/join-requests/:id/decision',
    { schema: { params: IdParams, body: DecideJoinRequest, response: { 200: JoinRequest } } },
    async (request) => {
      const u = await viewer(request);
      const [row] = await db
        .select()
        .from(joinRequests)
        .where(and(eq(joinRequests.id, request.params.id), requesterLive));
      if (!row) throw httpError(404, 'No such request');
      const actor = await actorOf(db, u);
      const refused = decisionProblem({
        canManage: can(actor, 'team.manage', { teamId: row.teamId }),
        pending: row.status === 'pending',
      });
      if (refused) throw httpError(refused.status, refused.message);
      const { decision } = request.body;
      const decided = await db.transaction(async (tx) => {
        const now = new Date();
        if (decision === 'approve') {
          // Lock order, as in deleteAccount (account-deletion.ts) and join.ts: the requester's
          // users row first, then the request, then children and media. A share lock on a live
          // account: deleting it updates `deleted_at`, which this blocks, so a deletion running
          // now either commits first (the row no longer matches: 404, as if the request never
          // existed) or waits until this approval is in, and the person leaves the team with
          // their account. Without it, the approval reads the account as live while a deletion
          // is still uncommitted, takes the request first, and the deletion then waits for it and
          // finds nothing pending to withdraw: a deleted account on the team. FOR SHARE, not FOR
          // UPDATE: it doesn't conflict with the foreign-key checks' key-share locks on the row.
          const [live] = await tx
            .select({ id: users.id })
            .from(users)
            .where(and(eq(users.id, row.userId), isNull(users.deletedAt)))
            .for('share');
          if (!live) throw httpError(404, 'No such request');
        }
        const [updated] = await tx
          .update(joinRequests)
          .set({
            status: decision === 'approve' ? 'approved' : 'declined',
            decidedBy: u.id,
            decidedAt: now,
          })
          .where(
            and(eq(joinRequests.id, row.id), eq(joinRequests.status, 'pending'), requesterLive),
          )
          .returning();
        if (!updated) {
          // Withdrawn, or gone with the requester's deleted account, since it was read: as if it
          // never existed. Otherwise someone else decided it first.
          const [still] = await tx
            .select({ id: joinRequests.id })
            .from(joinRequests)
            .where(and(eq(joinRequests.id, row.id), requesterLive));
          if (!still) throw httpError(404, 'No such request');
          throw httpError(409, 'This request was already decided');
        }
        if (decision === 'decline') {
          await deleteWaitingChildren(tx, [row.id]);
          return updated;
        }
        const [requester] = await tx
          .select({ role: users.userType })
          .from(users)
          .where(eq(users.id, row.userId));
        await addTeamMember(tx, {
          teamId: row.teamId,
          userId: row.userId,
          role: requester!.role,
          source: 'join_request',
          joinedAt: now,
        });
        await tx
          .update(children)
          .set({ teamId: row.teamId })
          .where(eq(children.joinRequestId, row.id));
        // Tells the requester they're in, pointing at the team's community (if their prefs allow).
        const communityId = await teamCommunityId(tx, row.teamId);
        const team = await teamRow(tx, row.teamId);
        if (communityId && team) {
          await notify(tx, {
            userId: row.userId,
            kind: 'join_approved',
            actorId: u.id,
            text: `${u.firstName} ${u.lastName} approved your request to join ${team.name}`,
            target: { kind: 'community', id: communityId },
            communityId,
          });
        }
        return updated;
      });
      const [shaped] = await toJoinRequests(db, [decided]);
      return shaped!;
    },
  );

  // Roster ----------------------------------------------------------------------------------------

  app.get(
    '/teams/:id/members',
    { schema: { params: IdParams, response: { 200: TeamRoster } } },
    async (request) => {
      const { u, actor } = await visibleTeam(request, request.params.id);
      return roster(request.params.id, u, actor);
    },
  );

  app.get(
    '/teams/:id/athlete-contacts',
    { schema: { params: IdParams, response: { 200: TeamAthleteContacts } } },
    async (request) => {
      const { u, actor } = await visibleTeam(request, request.params.id);
      const contacts = await athleteContacts(request.params.id, u, actor);
      if (!contacts) {
        throw httpError(403, 'Only families on the team see athletes’ contact details');
      }
      return contacts;
    },
  );

  app.delete(
    '/teams/:id/members/:userId',
    { schema: { params: TeamMemberParams, response: { 200: RemoveMemberResult } } },
    async (request) => {
      const { id, userId } = request.params;
      const { u } = await managedTeam(request, id);
      const result = await db.transaction(async (tx) => {
        const [who] = await tx
          .select({ role: users.userType })
          .from(users)
          .where(eq(users.id, userId));
        const removed = await removeMember(tx, id, userId);
        if (!('error' in removed) && who?.role === 'coach') {
          await track(tx, u.id, {
            name: 'coach.removed',
            subjectId: userId,
            properties: { teamId: id },
          });
        }
        return removed;
      });
      if ('error' in result) throw httpError(result.status, result.error);
      // Read again: the remover may have taken themselves off.
      const roster_ = await roster(id, u, await actorOf(db, u));
      return { roster: roster_, removedChildren: result.removedChildren };
    },
  );

  // A parent leaves on their own, and their children leave with them (see `removeMember`).
  app.post('/teams/:id/leave', { schema: { params: IdParams } }, async (request, reply) => {
    const { u, actor } = await visibleTeam(request, request.params.id);
    if (!can(actor, 'team.leave', { teamId: request.params.id })) {
      throw httpError(403, 'Ask one of the team’s coaches to take you off the team');
    }
    const result = await db.transaction((tx) => removeMember(tx, request.params.id, u.id));
    if ('error' in result) throw httpError(result.status, result.error);
    return reply.status(204).send();
  });

  // QR codes --------------------------------------------------------------------------------------

  type CodeRow = typeof joinCodes.$inferSelect;

  /** Codes as their coaches see them, with who made them and how many joined: three queries. */
  const qrCodeViews = async (rows: CodeRow[]): Promise<TeamQrCode[]> => {
    if (!rows.length) return [];
    const [creators, counts] = await Promise.all([
      userSummaries(
        db,
        rows.map((c) => c.createdBy),
      ),
      db
        .select({
          codeId: memberships.joinCodeId,
          n: sql<number>`count(distinct ${memberships.userId})::int`,
        })
        .from(memberships)
        .where(
          inArray(
            memberships.joinCodeId,
            rows.map((c) => c.id),
          ),
        )
        .groupBy(memberships.joinCodeId),
    ]);
    const joins = new Map(counts.map((c) => [c.codeId, c.n]));
    return rows.flatMap((c) => {
      const createdBy = c.createdBy ? creators.get(c.createdBy) : undefined;
      // A code whose maker's account is gone can't be shown with its maker; it still works.
      if (!createdBy) return [];
      return [
        {
          id: c.id,
          teamId: c.teamId,
          token: c.code,
          shortCode: c.shortCode,
          label: c.label,
          createdBy,
          lifetime: c.lifetime,
          expiresAt: c.expiresAt.toISOString(),
          revokedAt: c.revokedAt?.toISOString() ?? null,
          joinCount: joins.get(c.id) ?? 0,
          createdAt: c.createdAt.toISOString(),
        },
      ];
    });
  };

  const qrCode = async (request: FastifyRequest, codeId: string) => {
    const [code] = await db.select().from(joinCodes).where(eq(joinCodes.id, codeId));
    if (!code) throw httpError(404, 'No such code');
    await coachedTeam(request, code.teamId);
    return code;
  };

  app.get(
    '/teams/:id/qr-codes',
    { schema: { params: IdParams, response: { 200: z.array(TeamQrCode) } } },
    async (request) => {
      await coachedTeam(request, request.params.id);
      const rows = await db
        .select()
        .from(joinCodes)
        .where(eq(joinCodes.teamId, request.params.id))
        .orderBy(desc(joinCodes.createdAt), desc(joinCodes.id));
      return qrCodeViews(rows);
    },
  );

  app.post(
    '/teams/:id/qr-codes',
    { schema: { params: IdParams, body: CreateQrCodeRequest, response: { 201: TeamQrCode } } },
    async (request, reply) => {
      const { u, team } = await coachedTeam(request, request.params.id);
      if (team.status !== 'live') throw httpError(409, 'Only live teams can make codes');
      const { lifetime, label } = request.body;
      const now = Date.now();
      // Short codes are unique; a clash (one in a billion) just tries another.
      for (let attempt = 0; ; attempt++) {
        const shortCode = randomShortCode();
        const [clash] = await db
          .select({ id: joinCodes.id })
          .from(joinCodes)
          .where(eq(joinCodes.shortCode, shortCode));
        if (clash && attempt < 5) continue;
        const [row] = await db
          .insert(joinCodes)
          .values({
            teamId: team.id,
            code: newToken(),
            shortCode,
            label: label ?? null,
            lifetime,
            createdBy: u.id,
            expiresAt: new Date(now + QR_LIFETIME_HOURS[lifetime] * HOUR),
            createdAt: new Date(now),
          })
          .returning();
        const [view] = await qrCodeViews([row!]);
        return reply.status(201).send(view!);
      }
    },
  );

  app.post(
    '/qr-codes/:id/revoke',
    { schema: { params: IdParams, response: { 200: TeamQrCode } } },
    async (request) => {
      const code = await qrCode(request, request.params.id);
      const [row] = await db
        .update(joinCodes)
        .set({ revokedAt: sql`coalesce(${joinCodes.revokedAt}, now())` })
        .where(eq(joinCodes.id, code.id))
        .returning();
      return (await qrCodeViews([row!]))[0]!;
    },
  );

  app.get(
    '/qr-codes/:id/joins',
    { schema: { params: IdParams, response: { 200: z.array(QrCodeJoin) } } },
    async (request) => {
      const code = await qrCode(request, request.params.id);
      const rows = await db
        .select({ userId: memberships.userId, joinedAt: memberships.joinedAt })
        .from(memberships)
        .where(eq(memberships.joinCodeId, code.id))
        .orderBy(asc(memberships.joinedAt));
      const people = await userSummaries(
        db,
        rows.map((r) => r.userId),
      );
      return rows.flatMap((r) => {
        const user = people.get(r.userId);
        return user ? [{ user, joinedAt: r.joinedAt.toISOString() }] : [];
      });
    },
  );

  // Coach invites ---------------------------------------------------------------------------------

  type InviteRow = typeof coachInvites.$inferSelect;

  const inviteViews = async (rows: InviteRow[]): Promise<CoachInvite[]> => {
    const inviters = await userSummaries(
      db,
      rows.map((i) => i.invitedBy),
    );
    return rows.flatMap((i) => {
      const invitedBy = i.invitedBy ? inviters.get(i.invitedBy) : undefined;
      if (!invitedBy) return [];
      return [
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
      ];
    });
  };

  /** Invites to the team still waiting: not accepted, not withdrawn, not expired. */
  const pendingInvites = (teamId: string) =>
    db
      .select()
      .from(coachInvites)
      .where(
        and(
          eq(coachInvites.teamId, teamId),
          isNull(coachInvites.acceptedAt),
          isNull(coachInvites.revokedAt),
          gt(coachInvites.expiresAt, new Date()),
        ),
      )
      .orderBy(asc(coachInvites.createdAt), asc(coachInvites.id));

  app.get(
    '/teams/:id/coach-invites',
    { schema: { params: IdParams, response: { 200: z.array(CoachInvite) } } },
    async (request) => {
      await managedTeam(request, request.params.id);
      return inviteViews(await pendingInvites(request.params.id));
    },
  );

  /**
   * Invites a coach by email: single use, 7 days, only for that email. Only the token's hash is
   * stored; the raw token goes out once, in the emailed link (`sendCoachInvite`, as staff send it).
   */
  app.post(
    '/teams/:id/coach-invites',
    { schema: { params: IdParams, body: InviteCoachRequest, response: { 201: CoachInvite } } },
    async (request, reply) => {
      const { u, team } = await managedTeam(request, request.params.id);
      const email = request.body.email;
      const [alreadyCoach] = await db
        .select({ id: users.id })
        .from(memberships)
        .innerJoin(communities, eq(communities.id, memberships.communityId))
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(
          and(
            eq(communities.kind, 'team'),
            eq(communities.teamId, team.id),
            eq(users.userType, 'coach'),
            eq(users.email, email),
          ),
        )
        .limit(1);
      const refused = inviteSendRefusal({
        teamStatus: team.status,
        alreadyCoach: !!alreadyCoach,
        pendingToSameEmail: (await pendingInvites(team.id)).some((i) => i.email === email),
      });
      if (refused) throw httpError(refused.status, refused.message);
      const now = Date.now();
      const token = newToken();
      const invite = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(coachInvites)
          .values({
            teamId: team.id,
            email,
            tokenHash: hashInviteToken(token),
            invitedBy: u.id,
            expiresAt: new Date(now + INVITE_DAYS * DAY),
            createdAt: new Date(now),
          })
          .returning();
        await track(tx, u.id, {
          name: 'coach.invited',
          properties: { teamId: team.id, inviteId: row!.id },
        });
        return row!;
      });
      // `mailer` logs a failed send and never throws; the coach can withdraw and send again.
      await sendCoachInvite(mailer, {
        to: invite.email,
        team: team.name,
        invitedBy: `${u.firstName} ${u.lastName}`,
        link: inviteLink(links.athleteAppUrl, token),
      });
      return reply.status(201).send((await inviteViews([invite]))[0]!);
    },
  );

  app.post(
    '/coach-invites/:id/revoke',
    { schema: { params: IdParams, response: { 200: CoachInvite } } },
    async (request) => {
      const [invite] = await db
        .select()
        .from(coachInvites)
        .where(eq(coachInvites.id, request.params.id));
      if (!invite) throw httpError(404, 'No such invite');
      const { u } = await managedTeam(request, invite.teamId);
      const refused = revokeInviteProblem(invite);
      if (refused) throw httpError(refused.status, refused.message);
      const updated = await db.transaction(async (tx) => {
        const [changed] = await tx
          .update(coachInvites)
          .set({ revokedAt: new Date() })
          .where(and(eq(coachInvites.id, invite.id), isNull(coachInvites.revokedAt)))
          .returning();
        if (changed) {
          await track(tx, u.id, {
            name: 'coach.invite_revoked',
            properties: { teamId: invite.teamId, inviteId: invite.id },
          });
        }
        return changed ?? invite;
      });
      return (await inviteViews([updated]))[0]!;
    },
  );
};
