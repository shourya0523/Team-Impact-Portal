import { and, asc, eq, ne, type SQL } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  CalendarEvent,
  Community,
  CommunityJoinRequest,
  consentFlags,
  DecideJoinRequest,
  FeedQuery,
  Id,
  IdParams,
  page,
  PageQuery,
  Post,
  UpdateCommunityMembershipRequest,
} from '@team-impact/contracts';
import { feedPage } from '../community/feed';
import {
  type Ctx,
  ctxFor,
  eventsIn,
  homeCommunities,
  loadCommunities,
  moderationOf,
  readsCommunity,
  seenCommunity,
  type Seen,
  seesCommunity,
  shapeCommunities,
  shapeCommunity,
  shapeEvents,
  summaryColumns,
  toSummary,
} from '../community/rows';
import type { Db } from '../db/client';
import {
  cards,
  communities,
  communityJoinRequests,
  consentRecords,
  memberships,
  users,
} from '../db/schema';
import { notify } from '../notify';
import {
  decidesJoins,
  DECIDE_REFUSED,
  findableProblem,
  homeFeedName,
  inFeedScope,
  joinApprovedNotice,
  joinOutcome,
  NO_SUCH_REQUEST,
} from '../policy';
import type { ZodApp } from '../zod';
import { httpError } from './context';
import type { RealRouteDeps } from './deps';

/** Requests waiting on a private community's creator, oldest first. */
const pendingRequests = async (db: Db, communityId: string) => {
  const rows = await db
    .select({ user: summaryColumns, requestedAt: communityJoinRequests.requestedAt })
    .from(communityJoinRequests)
    .innerJoin(users, eq(users.id, communityJoinRequests.userId))
    .where(
      and(
        eq(communityJoinRequests.communityId, communityId),
        eq(communityJoinRequests.status, 'pending'),
      ),
    )
    .orderBy(asc(communityJoinRequests.requestedAt), asc(communityJoinRequests.id));
  return rows.map((r) => ({ user: toSummary(r.user), requestedAt: r.requestedAt.toISOString() }));
};

/**
 * Real routes for communities (migration phase 4, docs/real-api-migration.md): list, open, join,
 * private-community requests, findable opt-in, the home feed, a community's feed, and the events
 * list. Twin of `src/mock/routes/communities.ts`: same paths, contracts, status codes and messages.
 */
export const registerCommunityRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db, flags, guards } = deps;
  const ctxOf = async (request: FastifyRequest) => ctxFor(db, await guards.viewer(request), flags);

  /** Kept as tight as the rule: removed ones never, and medical ones not at all while switched off. */
  const listable = (): SQL =>
    and(
      ne(communities.status, 'removed'),
      flags.medicalCommunities ? undefined : ne(communities.kind, 'medical'),
    )!;

  app.get(
    '/communities',
    { schema: { response: { 200: z.array(Community) } } },
    async (request) => {
      const ctx = await ctxOf(request);
      const all = await loadCommunities(ctx, listable());
      const seen = all
        .filter((s) => seesCommunity(ctx, s))
        .sort(
          (a, b) =>
            a.row.createdAt.getTime() - b.row.createdAt.getTime() ||
            a.row.id.localeCompare(b.row.id),
        );
      return shapeCommunities(ctx, seen);
    },
  );

  app.get(
    '/communities/:id',
    { schema: { params: IdParams, response: { 200: Community } } },
    async (request) => {
      const ctx = await ctxOf(request);
      return shapeCommunity(ctx, await seenCommunity(ctx, request.params.id));
    },
  );

  app.get(
    '/communities/:id/posts',
    { schema: { params: IdParams, querystring: PageQuery, response: { 200: page(Post) } } },
    async (request) => {
      // Can't see the community: 404 before the cursor is looked at, so a cursor can't probe it.
      const ctx = await ctxOf(request);
      const s = await seenCommunity(ctx, request.params.id);
      const inFeed = new Map<string, Seen>(readsCommunity(ctx, s) ? [[s.row.id, s]] : []);
      return feedPage(ctx, inFeed, {
        feed: s.row.id,
        cursor: request.query.cursor,
        limit: request.query.limit ?? 20,
      });
    },
  );

  app.post(
    '/communities/:id/join',
    { schema: { params: IdParams, response: { 200: Community } } },
    async (request) => {
      const ctx = await ctxOf(request);
      const s = await seenCommunity(ctx, request.params.id);
      const outcome = joinOutcome(
        { kind: s.row.kind, moderation: moderationOf(s.row.status), private: s.row.private },
        ctx.viewer.role,
        !!s.mine,
      );
      if ('error' in outcome) throw httpError(403, outcome.error);
      if (outcome.action === 'request') {
        await db
          .insert(communityJoinRequests)
          .values({ userId: ctx.viewer.id, communityId: s.row.id })
          .onConflictDoNothing();
      } else if (outcome.action === 'join') {
        await db
          .insert(memberships)
          .values({ userId: ctx.viewer.id, communityId: s.row.id, source: 'join_request' })
          .onConflictDoNothing();
      }
      return shapeCommunity(ctx, await seenCommunity(ctx, s.row.id));
    },
  );

  app.get(
    '/communities/:id/requests',
    { schema: { params: IdParams, response: { 200: z.array(CommunityJoinRequest) } } },
    async (request) => {
      const ctx = await ctxOf(request);
      const s = await seenCommunity(ctx, request.params.id);
      if (!decidesJoins({ kind: s.row.kind, createdById: s.row.createdBy }, ctx.viewer.id)) {
        throw httpError(403, 'Only the creator sees join requests');
      }
      return pendingRequests(db, s.row.id);
    },
  );

  app.post(
    '/communities/:id/requests/:userId',
    {
      schema: {
        params: z.object({ id: Id, userId: Id }),
        body: DecideJoinRequest,
        response: { 200: z.array(CommunityJoinRequest) },
      },
    },
    async (request) => {
      const ctx = await ctxOf(request);
      const s = await seenCommunity(ctx, request.params.id);
      if (!decidesJoins({ kind: s.row.kind, createdById: s.row.createdBy }, ctx.viewer.id)) {
        throw httpError(403, DECIDE_REFUSED);
      }
      const { userId } = request.params;
      const { decision } = request.body;
      await db.transaction(async (tx) => {
        const [decided] = await tx
          .update(communityJoinRequests)
          .set({
            status: decision === 'approve' ? 'approved' : 'declined',
            decidedBy: ctx.viewer.id,
            decidedAt: new Date(),
          })
          .where(
            and(
              eq(communityJoinRequests.communityId, s.row.id),
              eq(communityJoinRequests.userId, userId),
              eq(communityJoinRequests.status, 'pending'),
            ),
          )
          .returning({ id: communityJoinRequests.id });
        if (!decided) throw httpError(404, NO_SUCH_REQUEST);
        if (decision !== 'approve') return;
        await tx
          .insert(memberships)
          .values({ userId, communityId: s.row.id, source: 'join_request' })
          .onConflictDoNothing();
        // A medical community's creator stays unnamed, even to the member they let in (PRD §5).
        await notify(tx, {
          userId,
          kind: 'join_approved',
          ...joinApprovedNotice(s.row, ctx.viewer),
          target: { kind: 'community', id: s.row.id },
          communityId: s.row.id,
        });
      });
      return pendingRequests(db, s.row.id);
    },
  );

  app.put(
    '/communities/:id/membership',
    {
      schema: {
        params: IdParams,
        body: UpdateCommunityMembershipRequest,
        response: { 200: Community },
      },
    },
    async (request) => {
      const ctx = await ctxOf(request);
      const s = await seenCommunity(ctx, request.params.id);
      const findable = request.body.recruiterSearchOptIn;
      const [card] = await db
        .select({ id: cards.id })
        .from(cards)
        .where(and(eq(cards.athleteId, ctx.viewer.id), eq(cards.status, 'published')))
        .limit(1);
      const problem = findableProblem(
        { kind: s.row.kind, official: s.row.official },
        { isMember: !!s.mine, cardPublished: !!card },
        findable,
      );
      if (problem) throw httpError(400, problem);
      const was = s.mine?.recruiterSearchOptIn ?? false;
      if (was !== findable) {
        // Append-only consent history: every change gets a row.
        await db.transaction(async (tx) => {
          await tx
            .update(memberships)
            .set({ recruiterSearchOptIn: findable })
            .where(
              and(eq(memberships.userId, ctx.viewer.id), eq(memberships.communityId, s.row.id)),
            );
          await tx.insert(consentRecords).values({
            userId: ctx.viewer.id,
            flag: consentFlags.findableIn(s.row.id),
            value: findable,
          });
        });
      }
      return shapeCommunity(ctx, await seenCommunity(ctx, s.row.id));
    },
  );

  app.get(
    '/feed',
    { schema: { querystring: FeedQuery, response: { 200: page(Post) } } },
    async (request) => {
      const ctx = await ctxOf(request);
      const { scope = 'all', cursor, limit = 20 } = request.query;
      const home = await homeCommunities(ctx);
      const inScope = new Map([...home].filter(([, s]) => inFeedScope(scope, s.row.kind)));
      return feedPage(ctx, inScope, { feed: homeFeedName(scope), cursor, limit });
    },
  );

  app.get('/events', { schema: { response: { 200: z.array(CalendarEvent) } } }, async (request) => {
    const ctx: Ctx = await ctxOf(request);
    return shapeEvents(ctx, await eventsIn(ctx, await homeCommunities(ctx)));
  });
};

