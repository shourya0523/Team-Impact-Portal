import { and, eq, ne } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  CalendarEvent,
  Community,
  consentFlags,
  FeedQuery,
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
} from '../community/rows';
import { cards, communities, consentRecords, memberships } from '../db/schema';
import { findableProblem, homeFeedName, inFeedScope, joinOutcome } from '../policy';
import type { ZodApp } from '../zod';
import { httpError } from './context';
import type { RealRouteDeps } from './deps';

/**
 * Real routes for communities (migration phase 4, docs/real-api-migration.md): list, open, join
 * (one tap: every interest community is open, open community §5), findable opt-in, the home feed,
 * a community's feed, and the events list. Twin of `src/mock/routes/communities.ts`: same paths, contracts, status codes and messages.
 */
export const registerCommunityRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db, flags, guards } = deps;
  const ctxOf = async (request: FastifyRequest) =>
    ctxFor(db, await guards.viewer(request), flags, deps.links.apiUrl);

  app.get(
    '/communities',
    { schema: { response: { 200: z.array(Community) } } },
    async (request) => {
      const ctx = await ctxOf(request);
      const all = await loadCommunities(ctx, ne(communities.status, 'removed'));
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
        { kind: s.row.kind, moderation: moderationOf(s.row.status) },
        ctx.viewer.role,
        !!s.mine,
      );
      if ('error' in outcome) throw httpError(403, outcome.error);
      if (outcome.action === 'join') {
        await db
          .insert(memberships)
          .values({ userId: ctx.viewer.id, communityId: s.row.id, source: 'join_request' })
          .onConflictDoNothing();
      }
      return shapeCommunity(ctx, await seenCommunity(ctx, s.row.id));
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
