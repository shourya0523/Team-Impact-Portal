import { and, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import {
  can,
  MarkNotificationsReadRequest,
  MAX_DEVICES_PER_USER,
  Me,
  NotificationList,
  NotificationPrefs,
  RegisterDeviceRequest,
  UnregisterDeviceRequest,
  type Actor,
} from '@team-impact/contracts';
import { alias } from 'drizzle-orm/pg-core';
import { blocks, communities, deviceTokens, memberships, notifications, users } from '../db/schema';
import { SILENCED_BY_BLOCKS, withDefaults } from '../notify';
import type { ZodApp } from '../zod';
import { actorOf, httpError, paginate, teamIdsOf, type Viewer } from './context';
import type { RealRouteDeps } from './deps';

/** The mock returns every notification; the contract has no cursor, so the list is capped. */
const LIST_LIMIT = 100;

/**
 * Real routes for this area (migration phase 6, docs/real-api-migration.md): notifications,
 * preferences, devices. Twin of `src/mock/routes/notifications.ts`: same paths, contracts, status
 * codes and messages. Rows are written by `notify` (src/notify.ts). Real push sending is not here:
 * devices are only registered and unregistered.
 */
export const registerNotificationRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db, guards, flags } = deps;
  const { viewer } = guards;

  /** The community ids, among `ids`, that `actor` may still see (the mock's `canReceive`). */
  const visibleCommunities = async (actor: Actor, ids: string[]): Promise<string[]> => {
    if (ids.length === 0) return [];
    const rows = await db
      .select({
        id: communities.id,
        kind: communities.kind,
        status: communities.status,
        private: communities.private,
        official: communities.official,
        createdBy: communities.createdBy,
        teamId: communities.teamId,
        member: sql<boolean>`exists (select 1 from ${memberships} m where m.community_id = ${communities.id} and m.user_id = ${actor.id})`,
      })
      .from(communities)
      .where(inArray(communities.id, ids));
    return rows
      .filter((c) =>
        can(actor, 'community.see', {
          kind: c.kind,
          // The table says pending / rejected where the contract says in_review / removed.
          moderation:
            c.status === 'pending' ? 'in_review' : c.status === 'rejected' ? 'removed' : c.status,
          medicalEnabled: flags.medicalCommunities,
          isMember:
            c.kind === 'team'
              ? !!c.teamId && actor.teamIds.includes(c.teamId)
              : c.kind === 'team_impact'
                ? actor.role !== 'recruiter'
                : c.member,
          ...(c.kind === 'interest' ? { official: c.official } : {}),
          ...(c.kind === 'interest' || c.kind === 'medical'
            ? { private: c.private, createdById: c.createdBy ?? undefined }
            : {}),
        }),
      )
      .map((c) => c.id);
  };

  /** Rows the reader may be told about: community still visible, no block silencing it. */
  const listFor = async (u: Viewer): Promise<NotificationList> => {
    const actor = await actorOf(db, u);
    const communityIds = (
      await db
        .selectDistinct({ id: notifications.communityId })
        .from(notifications)
        .where(eq(notifications.userId, u.id))
    ).flatMap((r) => (r.id ? [r.id] : []));
    const visible = await visibleCommunities(actor, communityIds);
    const hidden = communityIds.filter((c) => !visible.includes(c));

    const silenced = sql`(${inArray(notifications.kind, [...SILENCED_BY_BLOCKS])} and exists (
      select 1 from ${blocks} b where
        (b.blocker_id = ${u.id} and b.blocked_id = ${notifications.actorId}) or
        (b.blocked_id = ${u.id} and b.blocker_id = ${notifications.actorId})))`;
    const mine = and(
      eq(notifications.userId, u.id),
      hidden.length ? notInArray(notifications.communityId, hidden) : undefined,
      sql`not ${silenced}`,
    );

    const actorUser = alias(users, 'actor_user');
    const page = await paginate({
      createdAt: notifications.createdAt,
      id: notifications.id,
      limit: LIST_LIMIT,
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
        actor: a
          ? {
              id: a.id,
              firstName: a.firstName,
              lastName: a.lastName,
              role: a.role,
              avatarUrl: a.image,
            }
          : null,
        text: n.text,
        target: { kind: n.targetKind, id: n.targetId },
        read: n.read,
        createdAt: n.createdAt.toISOString(),
      }),
    });
    const [{ unread } = { unread: 0 }] = await db
      .select({ unread: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(mine, eq(notifications.read, false)));
    return { items: page.items, unreadCount: unread };
  };

  const meOf = async (u: Viewer): Promise<Me> => {
    const [row] = await db
      .select({ prefs: users.notificationPrefs, image: users.image })
      .from(users)
      .where(eq(users.id, u.id));
    return {
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
      role: u.role,
      avatarUrl: row?.image ?? null,
      email: u.email,
      teamIds: await teamIdsOf(db, u.id),
      notificationPrefs: withDefaults(row?.prefs),
      createdAt: u.createdAt,
    };
  };

  app.get('/notifications', { schema: { response: { 200: NotificationList } } }, async (request) =>
    listFor(await viewer(request)),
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
      return meOf(u);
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
