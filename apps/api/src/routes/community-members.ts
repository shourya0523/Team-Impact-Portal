import { and, eq, inArray, isNull, min, or } from 'drizzle-orm';
import { z } from 'zod';
import {
  CalendarEvent,
  can,
  CommunityMember,
  IdParams,
  membersDenial,
} from '@team-impact/contracts';
import {
  ctxFor,
  eventsIn,
  factsOf,
  readsCommunity,
  seenCommunity,
  shapeEvents,
  summaryColumns,
  toSummary,
} from '../community/rows';
import { blocks, memberships, users } from '../db/schema';
import { compareMembers, MEMBERS_DENIALS } from '../policy';
import type { ZodApp } from '../zod';
import { httpError } from './context';
import type { RealRouteDeps } from './deps';

/**
 * Real routes for a community page's Events and Members tabs (migration phase 4,
 * docs/real-api-migration.md). Twin of `src/mock/routes/community-members.ts`.
 */
export const registerCommunityMemberRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db, flags, guards } = deps;

  app.get(
    '/communities/:id/events',
    { schema: { params: IdParams, response: { 200: z.array(CalendarEvent) } } },
    async (request) => {
      const ctx = await ctxFor(db, await guards.viewer(request), flags, deps.links.apiUrl);
      const s = await seenCommunity(ctx, request.params.id);
      if (!readsCommunity(ctx, s)) return [];
      return shapeEvents(ctx, await eventsIn(ctx, new Map([[s.row.id, s]])));
    },
  );

  /**
   * Lists reach members only (every interest community lists its members, care & resources ones
   * included: open community §5); the Team Impact community is everyone, so only its count shows; recruiters see members of nothing. Children are
   * never users, so never listed; a teen's name only appears in their own team's community. Blocks
   * cut both ways.
   */
  app.get(
    '/communities/:id/members',
    { schema: { params: IdParams, response: { 200: z.array(CommunityMember) } } },
    async (request) => {
      const ctx = await ctxFor(db, await guards.viewer(request), flags, deps.links.apiUrl);
      const s = await seenCommunity(ctx, request.params.id);
      const denial = membersDenial(ctx.actor, factsOf(ctx, s));
      if (denial) throw httpError(403, MEMBERS_DENIALS[denial]);
      const rows = await db
        .select({ user: summaryColumns, joinedAt: min(memberships.joinedAt) })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(and(eq(memberships.communityId, s.row.id), isNull(users.deletedAt)))
        .groupBy(users.id);
      const me = ctx.viewer.id;
      const ids = rows.map((r) => r.user.id);
      const blockRows = ids.length
        ? await db
            .select({ blockerId: blocks.blockerId, blockedId: blocks.blockedId })
            .from(blocks)
            .where(
              or(
                and(eq(blocks.blockerId, me), inArray(blocks.blockedId, ids)),
                and(eq(blocks.blockedId, me), inArray(blocks.blockerId, ids)),
              ),
            )
        : [];
      const blocked = new Set(
        blockRows.map((b) => (b.blockerId === me ? b.blockedId : b.blockerId)),
      );
      return rows
        .filter(({ user }) =>
          can(ctx.actor, 'community.listMember', {
            kind: s.row.kind,
            memberId: user.id,
            memberRole: user.role,
            blocked: blocked.has(user.id),
          }),
        )
        .sort((a, b) => compareMembers(a.user, b.user))
        .map(({ user, joinedAt }) => ({
          user: toSummary(user),
          joinedAt: (joinedAt ?? new Date(0)).toISOString(),
        }));
    },
  );
};
