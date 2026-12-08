import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  College,
  CreateJoinRequest,
  FindTeamsQuery,
  IdParams,
  JoinRequest,
  type ParentRelationship,
  searchFilters,
  TeamSummary,
} from '@team-impact/contracts';
import type { Db } from '../db/client';
import { children, colleges, joinRequests, teams, users } from '../db/schema';
import { track } from '../events-log';
import { joinRequestProblem, pendingChildren, withdrawProblem } from '../policy';
import { deleteWaitingChildren } from '../waiting-children';
import type { ZodApp } from '../zod';
import { GUARD_MESSAGES, httpError } from './context';
import type { RealRouteDeps } from './deps';
import { isUniqueViolation } from './lists';
import { onTeam, summaryOf, teamRow, teamRows, teamSummaryOf } from './team-rows';

type JoinRequestRow = typeof joinRequests.$inferSelect;

/**
 * Join request rows as the contract shows them: the requester (their role is the account's own),
 * their answers, and a parent's waiting children (first name, last initial, age). Two queries for
 * any number of requests.
 */
export const toJoinRequests = async (db: Db, rows: JoinRequestRow[]): Promise<JoinRequest[]> => {
  if (!rows.length) return [];
  const [requesters, kids] = await Promise.all([
    db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        userType: users.userType,
        image: users.image,
      })
      .from(users)
      .where(inArray(users.id, [...new Set(rows.map((r) => r.userId))])),
    db
      .select({
        joinRequestId: children.joinRequestId,
        firstName: children.firstName,
        lastInitial: children.lastInitial,
        age: children.age,
      })
      .from(children)
      .where(
        inArray(
          children.joinRequestId,
          rows.map((r) => r.id),
        ),
      )
      .orderBy(asc(children.createdAt), asc(children.id)),
  ]);
  const requester = new Map(requesters.map((u) => [u.id, u]));
  return rows.flatMap((r): JoinRequest[] => {
    const u = requester.get(r.userId);
    if (!u) return [];
    const base = {
      id: r.id,
      teamId: r.teamId,
      requester: summaryOf(u),
      status: r.status,
      createdAt: r.requestedAt.toISOString(),
      decidedAt: r.decidedAt?.toISOString() ?? null,
      ...(r.decisionNote ? { decisionNote: r.decisionNote } : {}),
    };
    if (u.userType === 'parent') {
      const theirs = kids.filter((k) => k.joinRequestId === r.id);
      return [
        {
          ...base,
          role: 'parent',
          relationship: (r.relationship ?? 'parent') as ParentRelationship,
          ...(theirs.length
            ? {
                children: theirs.map((k) => ({
                  firstName: k.firstName,
                  lastInitial: k.lastInitial ?? '',
                  age: k.age,
                })),
              }
            : {}),
        },
      ];
    }
    if (u.userType === 'athlete') return [{ ...base, role: 'athlete', classYear: r.classYear! }];
    if (u.userType === 'teen') return [{ ...base, role: 'teen' }];
    return [];
  });
};

/**
 * Real routes for joining a team (migration phase 2): colleges, the team search, join requests and
 * withdrawing one. Twin of `src/mock/routes/join.ts`: same paths, contracts, status codes and
 * messages. Coaches decide in `routes/team.ts`.
 */
export const registerJoinRoutes = (app: ZodApp, { db, guards, links }: RealRouteDeps): void => {
  const { viewer, requireRole } = guards;

  app.get('/colleges', { schema: { response: { 200: z.array(College) } } }, async (request) => {
    await viewer(request);
    return db
      .select({ id: colleges.id, name: colleges.name })
      .from(colleges)
      .orderBy(asc(colleges.name));
  });

  /** The join search: a college's live teams, optionally one sport (any case). */
  app.get(
    '/teams',
    { schema: { querystring: FindTeamsQuery, response: { 200: z.array(TeamSummary) } } },
    async (request) => {
      const u = await viewer(request);
      const { collegeId, sport } = request.query;
      const ids = await db
        .select({ id: teams.id })
        .from(teams)
        .where(
          and(
            eq(teams.collegeId, collegeId),
            eq(teams.status, 'live'),
            sport ? sql`lower(${teams.sport}) = lower(${sport})` : undefined,
          ),
        )
        .orderBy(asc(teams.createdAt), asc(teams.id));
      const rows = new Map(
        (
          await teamRows(
            db,
            ids.map((t) => t.id),
          )
        ).map((t) => [t.id, t]),
      );
      const found = ids.flatMap(({ id }) => {
        const t = rows.get(id);
        return t ? [teamSummaryOf(t, links.apiUrl)] : [];
      });
      await track(db, u.id, {
        name: 'search.run',
        properties: {
          searchId: randomUUID(),
          surface: 'teams',
          filters: searchFilters(request.query),
          resultCount: found.length,
        },
      });
      return found;
    },
  );

  /**
   * One live team as the join screen shows it: its own name, colour and logo, so a link never has
   * to carry them. Anyone signed in; teams still waiting on their first coach are not found.
   */
  app.get(
    '/teams/:id',
    { schema: { params: IdParams, response: { 200: TeamSummary } } },
    async (request) => {
      await viewer(request);
      const t = await teamRow(db, request.params.id);
      if (!t || t.status !== 'live') throw httpError(404, 'We couldn’t find that team');
      return teamSummaryOf(t, links.apiUrl);
    },
  );

  app.post(
    '/join-requests',
    { schema: { body: CreateJoinRequest, response: { 201: JoinRequest } } },
    async (request, reply) => {
      const u = await requireRole(request, 'athlete', 'parent', 'teen');
      const body = request.body;
      const kids = body.role === 'parent' ? pendingChildren(body.children) : [];
      /** The rules (shared with the mock, `src/policy/team-join.ts`) against what `q` reads. */
      const problem = async (q: Db, teamStatus: string | undefined) => {
        const [pending] = await q
          .select({ id: joinRequests.id })
          .from(joinRequests)
          .where(
            and(
              eq(joinRequests.userId, u.id),
              eq(joinRequests.teamId, body.teamId),
              eq(joinRequests.status, 'pending'),
            ),
          )
          .limit(1);
        return joinRequestProblem({
          accountRole: u.role,
          requestRole: body.role,
          teamLive: teamStatus === 'live',
          onTeam: await onTeam(q, body.teamId, u.id),
          // A parent already on the team can still ask the coach to add their children.
          addingChildren: kids.length > 0,
          pendingForTeam: !!pending,
          ...(body.role === 'athlete' ? { classYear: body.classYear } : {}),
        });
      };
      // Checked here to refuse without taking locks; checked again, locked, in the transaction.
      const refused = await problem(db, (await teamRow(db, body.teamId))?.status);
      if (refused) throw httpError(refused.status, refused.message);

      const created = await db
        .transaction(async (tx) => {
          // A lock on the account. Deleting it updates `deleted_at`, which needs a lock this one
          // blocks, so a deletion running now either finishes first (the row no longer matches and
          // this is refused) or waits until this request is in, then withdraws it with the rest
          // (account-deletion.ts). FOR NO KEY UPDATE, as a QR join takes it (signup.ts): the two
          // take turns, so a scan and a request at once can't leave a request waiting for someone
          // already on the team. It doesn't conflict with the key-share locks that foreign-key
          // checks take on the row (a coach approving another of this person's requests inserts a
          // membership), so those can't deadlock.
          const [live] = await tx
            .select({ id: users.id })
            .from(users)
            .where(and(eq(users.id, u.id), isNull(users.deletedAt)))
            .for('no key update');
          if (!live) throw httpError(401, GUARD_MESSAGES.signIn);
          // Then the team row, read again under a share lock: archiving updates it before it
          // declines the team's waiting requests (staff-admin.ts `archiveTeam`), so an archive
          // running now either commits first (refused here) or waits, then declines this request.
          const [still] = await tx
            .select({ status: teams.status })
            .from(teams)
            .where(eq(teams.id, body.teamId))
            .for('share');
          // Every rule again, with the account and team locked: a team archived, a membership
          // added or another request made since the check above is honoured here.
          const late = await problem(tx, still?.status);
          if (late) throw httpError(late.status, late.message);
          const [row] = await tx
            .insert(joinRequests)
            .values({
              userId: u.id,
              teamId: body.teamId,
              classYear: body.role === 'athlete' ? body.classYear : null,
              relationship: body.role === 'parent' ? body.relationship : null,
            })
            .returning();
          // Children wait with the request: first name, last initial and age, never a birth date
          // or an account. Approving sets their team; declining or withdrawing deletes them.
          if (kids.length) {
            await tx.insert(children).values(
              kids.map((k) => ({
                parentUserId: u.id,
                teamId: null,
                joinRequestId: row!.id,
                firstName: k.firstName,
                lastInitial: k.lastInitial,
                age: k.age,
              })),
            );
          }
          await track(tx, u.id, {
            name: 'join_request.created',
            properties: { joinRequestId: row!.id, teamId: body.teamId, role: body.role },
          });
          return row!;
        })
        .catch((error: unknown) => {
          // Two requests at once both found none waiting: the unique index refuses the second.
          if (isUniqueViolation(error, 'join_requests_pending_key')) {
            throw httpError(409, 'You already asked to join this team');
          }
          throw error;
        });
      const [shaped] = await toJoinRequests(db, [created]);
      return reply.status(201).send(shaped!);
    },
  );

  /**
   * The requester withdraws their own request to team :id while it still waits on the coach, e.g.
   * to ask a different team instead (smoke test B5). It is deleted, children and all, so the coach
   * can't approve it later.
   */
  app.delete(
    '/teams/:id/join-request',
    { schema: { params: IdParams } },
    async (request, reply) => {
      const u = await requireRole(request, 'athlete', 'parent', 'teen');
      const teamId = request.params.id;
      const mine = await db
        .select({ id: joinRequests.id, status: joinRequests.status })
        .from(joinRequests)
        .where(and(eq(joinRequests.userId, u.id), eq(joinRequests.teamId, teamId)));
      const pending = mine.find((r) => r.status === 'pending');
      const refused = withdrawProblem({
        hasPending: !!pending,
        approvedAndOnTeam:
          mine.some((r) => r.status === 'approved') && (await onTeam(db, teamId, u.id)),
      });
      if (refused || !pending) throw httpError(refused!.status, refused!.message);
      await db.transaction(async (tx) => {
        // The request first, then its children and their photos: the order account deletion and
        // a coach's decision use too, so none of them can deadlock with another.
        const [still] = await tx
          .select({ id: joinRequests.id })
          .from(joinRequests)
          .where(and(eq(joinRequests.id, pending.id), eq(joinRequests.status, 'pending')))
          .for('update');
        // Decided (or withdrawn) a moment ago.
        if (!still) throw httpError(409, 'This request was already decided');
        // Deleted first: the request's foreign key would otherwise leave them teamless orphans.
        await deleteWaitingChildren(tx, [pending.id]);
        await tx
          .delete(joinRequests)
          .where(and(eq(joinRequests.id, pending.id), eq(joinRequests.status, 'pending')));
        await track(tx, u.id, {
          name: 'join_request.withdrawn',
          properties: { joinRequestId: pending.id, teamId },
        });
      });
      return reply.status(204).send();
    },
  );
  // Coaches decide in routes/team.ts (`POST /join-requests/:id/decision`).
};
