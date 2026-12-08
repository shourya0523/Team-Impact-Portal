import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import {
  Block,
  can,
  hiddenAccount,
  type CreateReportRequest,
  CreateReportRequest as CreateReportRequestSchema,
  MyReport,
  UserIdParams,
} from '@team-impact/contracts';
import { blocks, comments, events, moderationTickets, posts, reports, users } from '../db/schema';
import type { ZodApp } from '../zod';
import { actorOf, httpError, type Viewer } from './context';
import type { RealRouteDeps } from './deps';
import { liveChild, personFacts, userSummary } from './profile-data';
import { loadCommunities, payloadOf, readableItems } from './staff-support';

type Target = CreateReportRequest['target'];
const DB_TYPE = {
  post: 'post',
  comment: 'comment',
  event: 'event',
  community: 'community',
  profile: 'user',
} as const;

/**
 * Real routes for this area (migration phase 8): reports and blocks, for every signed-in role.
 * Twin of `src/mock/routes/safety.ts`. `DELETE /me` is account deletion (`src/account-deletion.ts`),
 * already registered by the app, so it is not repeated here.
 */
export const registerSafetyRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db } = deps;
  const { viewer } = deps.guards;

  /**
   * What a report points at, as `u` can see it, with a one-line preview for the staff ticket. Null
   * when it doesn't exist or `u` can't see it (which reads as 404, never "it exists").
   */
  const reportTarget = async (u: Viewer, target: Target): Promise<{ preview: string } | null> => {
    const actor = await actorOf(db, u);
    const readableCommunity = async (communityId: string) => {
      const [found] = await loadCommunities(db, u, actor, [communityId]);
      return found?.readable ? found : undefined;
    };
    const place = (c: NonNullable<Awaited<ReturnType<typeof readableCommunity>>>) =>
      new Map([
        [
          c.community.id,
          {
            kind: c.community.kind,
            teamId: c.community.kind === 'team' ? c.community.teamId : null,
          },
        ],
      ]);
    // A post the viewer sees: approved, or their own while it waits for review.
    const visiblePost = async (postId: string) => {
      const [p] = await db.select().from(posts).where(eq(posts.id, postId));
      if (!p) return undefined;
      const c = await readableCommunity(p.communityId);
      if (!c) return undefined;
      if (!(p.status === 'approved' || (p.status === 'pending' && p.authorId === u.id))) {
        return undefined;
      }
      const item = {
        id: p.id,
        authorId: p.authorId,
        communityId: p.communityId,
        official: payloadOf(p).official,
      };
      return (await readableItems(db, u, actor, [item], place(c))).has(p.id) ? p : undefined;
    };

    switch (target.kind) {
      case 'post': {
        const p = await visiblePost(target.id);
        if (!p) return null;
        const payload = payloadOf(p);
        return {
          preview:
            payload.kind === 'opportunity' ? payload.opportunity!.title : (payload.text ?? ''),
        };
      }
      case 'event': {
        const [e] = await db.select().from(events).where(eq(events.id, target.id));
        if (!e || !e.hostId) return null;
        const c = await readableCommunity(e.communityId);
        if (!c) return null;
        if (!(e.status === 'approved' || (e.status === 'pending' && e.hostId === u.id)))
          return null;
        const item = { id: e.id, authorId: e.hostId, communityId: e.communityId };
        return (await readableItems(db, u, actor, [item], place(c))).has(e.id)
          ? { preview: e.title }
          : null;
      }
      case 'community': {
        const [c] = await loadCommunities(db, u, actor, [target.id]);
        return c ? { preview: c.community.name } : null;
      }
      case 'comment': {
        // Only a comment on a post the reporter can read, that they can see themselves.
        const [k] = await db.select().from(comments).where(eq(comments.id, target.id));
        if (!k) return null;
        const p = await visiblePost(k.postId);
        if (!p) return null;
        if (!(k.status === 'approved' || (k.status === 'pending' && k.authorId === u.id))) {
          return null;
        }
        const c = (await readableCommunity(p.communityId))!;
        const item = { id: k.id, authorId: k.authorId, communityId: p.communityId };
        return (await readableItems(db, u, actor, [item], place(c))).has(k.id)
          ? { preview: k.body }
          : null;
      }
      case 'profile': {
        if (target.id === u.id) return null;
        const [other] = await db
          .select({ firstName: users.firstName, lastName: users.lastName })
          .from(users)
          .where(and(eq(users.id, target.id), isNull(users.deletedAt)));
        if (other) return { preview: `${other.firstName} ${other.lastName}` };
        // A child's profile is only visible to their team, so only the team can report it.
        // Not once their parent's account is deleted: the child is gone with them.
        const child = await liveChild(db, target.id);
        if (!child) return null;
        const [parentBlock] = await db
          .select({ id: blocks.id })
          .from(blocks)
          .where(
            or(
              and(eq(blocks.blockerId, u.id), eq(blocks.blockedId, child.parentUserId)),
              and(eq(blocks.blockerId, child.parentUserId), eq(blocks.blockedId, u.id)),
            ),
          );
        const ok = can(actor, 'child.read', {
          parentId: child.parentUserId,
          teamId: child.teamId,
          parentBlocked: !!parentBlock && child.parentUserId !== u.id,
        });
        return ok ? { preview: child.firstName } : null;
      }
    }
  };

  const myReport = (
    r: typeof reports.$inferSelect,
    status: 'open' | 'resolved' | null,
  ): MyReport => ({
    id: r.id,
    target: {
      kind:
        r.targetType === 'user' ? 'profile' : (r.targetType as Exclude<Target['kind'], 'profile'>),
      id: r.targetId,
    },
    reason: r.reason as MyReport['reason'],
    note: r.note,
    status: status ?? 'open',
    createdAt: r.createdAt.toISOString(),
  });

  app.post(
    '/reports',
    { schema: { body: CreateReportRequestSchema, response: { 201: MyReport } } },
    async (request, reply) => {
      const u = await viewer(request);
      const { target } = request.body;
      // One report per person per item: a second tap can't stack up a ticket.
      const [already] = await db
        .select({ id: reports.id })
        .from(reports)
        .where(and(eq(reports.reporterId, u.id), eq(reports.targetId, target.id)));
      if (already) throw httpError(409, 'You already reported this');
      const found = await reportTarget(u, target);
      if (!found) throw httpError(404, 'Nothing to report here');

      const targetType = DB_TYPE[target.kind];
      const filed = await db.transaction(async (tx) => {
        // Reports on one item collect into its one open ticket.
        const openTicket = () =>
          tx
            .select()
            .from(moderationTickets)
            .where(
              and(
                eq(moderationTickets.targetType, targetType),
                eq(moderationTickets.targetId, target.id),
                eq(moderationTickets.status, 'open'),
              ),
            );
        let [ticket] = await openTicket();
        if (!ticket) {
          await tx
            .insert(moderationTickets)
            .values({ targetType, targetId: target.id, preview: found.preview.slice(0, 280) })
            .onConflictDoNothing();
          [ticket] = await openTicket();
        }
        const [report] = await tx
          .insert(reports)
          .values({
            reporterId: u.id,
            ticketId: ticket!.id,
            targetType,
            targetId: target.id,
            reason: request.body.reason,
            note: request.body.note ?? null,
          })
          .returning();
        return { report: report!, status: ticket!.status };
      });
      return reply.status(201).send(myReport(filed.report, filed.status));
    },
  );

  app.get('/me/reports', { schema: { response: { 200: z.array(MyReport) } } }, async (request) => {
    const u = await viewer(request);
    const rows = await db
      .select({ report: reports, status: moderationTickets.status })
      .from(reports)
      .leftJoin(moderationTickets, eq(moderationTickets.id, reports.ticketId))
      .where(eq(reports.reporterId, u.id))
      .orderBy(desc(reports.createdAt), desc(reports.id));
    return rows.map((r) => myReport(r.report, r.status));
  });

  /**
   * Whom each block names: the blocked person only if the blocker could already open their
   * profile (`person.read`, setting aside the blocker's own block), else a neutral hidden account.
   * Anyone can be blocked, so a block mustn't reveal a teen or a hidden athlete.
   */
  const blockOut = async (u: Viewer, rows: { blockedId: string; createdAt: Date }[]) => {
    const ids = rows.map((b) => b.blockedId);
    if (ids.length === 0) return [];
    const actor = await actorOf(db, u);
    const [people, blockedMe] = await Promise.all([
      // A deleted account leaves the list, as it leaves everywhere else.
      db
        .select()
        .from(users)
        .where(and(inArray(users.id, ids), isNull(users.deletedAt))),
      db
        .select({ id: blocks.blockerId })
        .from(blocks)
        .where(and(inArray(blocks.blockerId, ids), eq(blocks.blockedId, u.id))),
    ]);
    const theyBlocked = new Set(blockedMe.map((b) => b.id));
    const who = new Map(
      await Promise.all(
        people.map(async (t) => {
          const { read } = await personFacts(db, t, theyBlocked.has(t.id));
          const user = can(actor, 'person.read', read) ? userSummary(t) : hiddenAccount(t.id);
          return [t.id, user] as const;
        }),
      ),
    );
    return rows.flatMap((b) => {
      const user = who.get(b.blockedId);
      return user ? [{ user, blockedAt: b.createdAt.toISOString() }] : [];
    });
  };

  app.get('/blocks', { schema: { response: { 200: z.array(Block) } } }, async (request) => {
    const u = await viewer(request);
    return blockOut(
      u,
      await db
        .select({ blockedId: blocks.blockedId, createdAt: blocks.createdAt })
        .from(blocks)
        .where(eq(blocks.blockerId, u.id))
        .orderBy(asc(blocks.createdAt), asc(blocks.id)),
    );
  });

  app.post(
    '/blocks/:userId',
    { schema: { params: UserIdParams, response: { 201: Block } } },
    async (request, reply) => {
      const u = await viewer(request);
      const [other] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, request.params.userId), isNull(users.deletedAt)));
      if (!other) throw httpError(404, 'No such person');
      if (other.id === u.id) throw httpError(400, 'You can’t block yourself');
      // Staff can be blocked like anyone (PRD §5, v2.4). Their announcements, and what they post
      // in Team Impact's own community, stay visible anyway (`content.read`).
      await db
        .insert(blocks)
        .values({ blockerId: u.id, blockedId: other.id })
        .onConflictDoNothing();
      const [block] = await db
        .select({ blockedId: blocks.blockedId, createdAt: blocks.createdAt })
        .from(blocks)
        .where(and(eq(blocks.blockerId, u.id), eq(blocks.blockedId, other.id)));
      return reply.status(201).send((await blockOut(u, [block!]))[0]!);
    },
  );

  app.delete('/blocks/:userId', { schema: { params: UserIdParams } }, async (request, reply) => {
    const u = await viewer(request);
    const gone = await db
      .delete(blocks)
      .where(and(eq(blocks.blockerId, u.id), eq(blocks.blockedId, request.params.userId)))
      .returning({ id: blocks.id });
    if (gone.length === 0) throw httpError(404, 'You haven’t blocked this person');
    return reply.status(204).send();
  });
};
