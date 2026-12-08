import { and, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import {
  MarkNotificationsReadRequest,
  MAX_DEVICES_PER_USER,
  Me,
  NotificationList,
  NotificationPrefs,
  RegisterDeviceRequest,
  UnregisterDeviceRequest,
  NotificationQuery,
} from '@team-impact/contracts';
import { alias } from 'drizzle-orm/pg-core';
import { teamIdsFor } from '../community/rows';
import { blocks, communities, deviceTokens, notifications, users } from '../db/schema';
import { visibleCommunities } from '../notify';
import { formerTeenReply, SILENCED_BY_BLOCKS } from '../policy';
import type { ZodApp } from '../zod';
import { avatarUrlOf } from './avatar-url';
import { actorOf, httpError, paginate, type Viewer } from './context';
import type { RealRouteDeps } from './deps';
import { meOf } from './session';

/**
 * A notification's text with its actor's name (the start of every text that has one: "Lisa Gomez
 * replied to your post") as "Someone", for an account that has been deleted.
 */
export const withoutName = (text: string, actor: { firstName: string; lastName: string }) => {
  const name = `${actor.firstName} ${actor.lastName}`;
  return text.startsWith(name) ? `Someone${text.slice(name.length)}` : text;
};

/**
 * Real routes for this area (migration phase 6, docs/real-api-migration.md): notifications,
 * preferences, devices. Twin of `src/mock/routes/notifications.ts`: same paths, contracts, status
 * codes and messages. Rows are written by `notify` (src/notify.ts) and pushed to the phones
 * registered here by the push outbox (src/push/outbox.ts).
 */
export const registerNotificationRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db, guards, flags } = deps;
  const { viewer } = guards;

  /** Rows the reader may be told about: community still visible, no block silencing it. */
  const listFor = async (u: Viewer, query: NotificationQuery = {}): Promise<NotificationList> => {
    const actor = await actorOf(db, u);
    const communityIds = (
      await db
        .selectDistinct({ id: notifications.communityId })
        .from(notifications)
        .where(eq(notifications.userId, u.id))
    ).flatMap((r) => (r.id ? [r.id] : []));
    const visible = await visibleCommunities(db, flags, actor, communityIds);
    const hidden = communityIds.filter((c) => !visible.includes(c));

    const silenced = sql`(${inArray(notifications.kind, [...SILENCED_BY_BLOCKS])} and exists (
      select 1 from ${blocks} b where
        (b.blocker_id = ${u.id} and b.blocked_id = ${notifications.actorId}) or
        (b.blocked_id = ${u.id} and b.blocker_id = ${notifications.actorId})))`;
    // A teen's name only shows in a team they're on now: a reply they sent while on the team goes
    // once they leave it (`formerTeenReply`, also used by the push worker).
    const teenReplies = await db
      .selectDistinct({
        actorId: notifications.actorId,
        communityId: notifications.communityId,
        kind: communities.kind,
        teamId: communities.teamId,
      })
      .from(notifications)
      .innerJoin(users, eq(users.id, notifications.actorId))
      .innerJoin(communities, eq(communities.id, notifications.communityId))
      .where(
        and(
          eq(notifications.userId, u.id),
          eq(notifications.kind, 'reply'),
          eq(users.userType, 'teen'),
        ),
      );
    const teenTeams = await teamIdsFor(db, [...new Set(teenReplies.map((r) => r.actorId!))]);
    const formerTeen = teenReplies
      .filter((r) =>
        formerTeenReply('reply', { role: 'teen', teamIds: teenTeams.get(r.actorId!) ?? [] }, r),
      )
      .map(
        (r) =>
          sql`(${notifications.kind} = 'reply' and ${notifications.actorId} = ${r.actorId} and ${notifications.communityId} = ${r.communityId})`,
      );

    const mine = and(
      eq(notifications.userId, u.id),
      hidden.length ? notInArray(notifications.communityId, hidden) : undefined,
      sql`not ${silenced}`,
      formerTeen.length ? sql`not (${sql.join(formerTeen, sql` or `)})` : undefined,
    );

    const actorUser = alias(users, 'actor_user');
    const page = await paginate({
      createdAt: notifications.createdAt,
      id: notifications.id,
      ...query,
      fetch: ({ where, orderBy, limit, cursorKey }) =>
        db
          .select({
            n: notifications,
            actor: {
              id: actorUser.id,
              firstName: actorUser.firstName,
              lastName: actorUser.lastName,
              role: actorUser.userType,
              image: actorUser.image,
              deletedAt: actorUser.deletedAt,
            },
            cursorKey,
          })
          .from(notifications)
          .leftJoin(actorUser, eq(actorUser.id, notifications.actorId))
          .where(and(mine, where))
          .orderBy(...orderBy)
          .limit(limit),
      map: ({ n, actor: a }) => ({
        id: n.id,
        kind: n.kind,
        // A deleted account shows as nobody: no summary, and "Someone" in place of their name.
        actor:
          a && !a.deletedAt
            ? {
                id: a.id,
                firstName: a.firstName,
                lastName: a.lastName,
                role: a.role,
                avatarUrl: avatarUrlOf(a.image),
              }
            : null,
        text: a?.deletedAt ? withoutName(n.text, a) : n.text,
        target: { kind: n.targetKind, id: n.targetId },
        read: n.read,
        createdAt: n.createdAt.toISOString(),
      }),
    });
    const [{ unread } = { unread: 0 }] = await db
      .select({ unread: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(mine, eq(notifications.read, false)));
    return { ...page, unreadCount: unread };
  };

  app.get(
    '/notifications',
    { schema: { querystring: NotificationQuery, response: { 200: NotificationList } } },
    async (request) => listFor(await viewer(request), request.query),
  );

  app.post(
    '/notifications/read',
    { schema: { body: MarkNotificationsReadRequest, response: { 200: NotificationList } } },
    async (request) => {
      const u = await viewer(request);
      const ids = request.body.ids;
      await db
        .update(notifications)
        .set({ read: true })
        .where(
          and(eq(notifications.userId, u.id), ids ? inArray(notifications.id, ids) : undefined),
        );
      return listFor(u);
    },
  );

  app.put(
    '/me/notification-prefs',
    { schema: { body: NotificationPrefs.partial(), response: { 200: Me } } },
    async (request) => {
      const u = await viewer(request);
      const changes = Object.fromEntries(
        Object.entries(request.body).filter(([, v]) => typeof v === 'boolean'),
      );
      await db
        .update(users)
        .set({
          notificationPrefs: sql`${users.notificationPrefs} || ${JSON.stringify(changes)}::jsonb`,
        })
        .where(eq(users.id, u.id));
      // The same `Me` as GET /me (session.ts), which the clients keep as the signed-in user.
      const me = await meOf(db, u.id);
      if (!me) throw httpError(401, 'Sign in first.');
      return me;
    },
  );

  /**
   * Register this phone for push. A phone belongs to whoever signed in on it last, so a token
   * already held by anyone (including the same user) moves to this user rather than duplicating.
   * Past the cap the user's oldest phones are dropped.
   */
  app.post('/me/devices', { schema: { body: RegisterDeviceRequest } }, async (request, reply) => {
    const u = await viewer(request);
    const { token, platform } = request.body;
    await db.transaction(async (tx) => {
      const now = sql`clock_timestamp()`;
      await tx
        .insert(deviceTokens)
        .values({ userId: u.id, token, platform, createdAt: now as unknown as Date })
        .onConflictDoUpdate({
          target: deviceTokens.token,
          set: { userId: u.id, platform, createdAt: now as unknown as Date },
        });
      const keep = tx
        .select({ id: deviceTokens.id })
        .from(deviceTokens)
        .where(eq(deviceTokens.userId, u.id))
        .orderBy(desc(deviceTokens.createdAt), desc(deviceTokens.id))
        .limit(MAX_DEVICES_PER_USER);
      await tx
        .delete(deviceTokens)
        .where(and(eq(deviceTokens.userId, u.id), notInArray(deviceTokens.id, keep)));
    });
    return reply.status(204).send();
  });

  /** Stop pushing to one of your own phones. */
  app.delete(
    '/me/devices',
    { schema: { body: UnregisterDeviceRequest } },
    async (request, reply) => {
      const u = await viewer(request);
      const gone = await db
        .delete(deviceTokens)
        .where(and(eq(deviceTokens.userId, u.id), eq(deviceTokens.token, request.body.token)))
        .returning({ id: deviceTokens.id });
      if (gone.length === 0) throw httpError(404, 'This phone isn’t registered to you');
      return reply.status(204).send();
    },
  );
};
