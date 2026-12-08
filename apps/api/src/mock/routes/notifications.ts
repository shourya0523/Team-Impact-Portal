import {
  MarkNotificationsReadRequest,
  MAX_DEVICES_PER_USER,
  Me,
  NotificationList,
  NotificationQuery,
  NotificationPrefs,
  RegisterDeviceRequest,
  UnregisterDeviceRequest,
} from '@team-impact/contracts';
import { formerTeenReply } from '../../policy';
import type { ZodApp } from '../../zod';
import { canReceive, prefsOf, silencedByBlock } from '../activity';
import { summaryOf } from '../fixtures';
import type { MockUser } from '../fixtures';
import type { MockWorld } from '../world';
import { httpError, type Guards } from './context';

/** The notification list, marking read, and the switches that govern what gets generated. */
export const registerNotificationRoutes = (app: ZodApp, world: MockWorld, { viewer }: Guards) => {
  /**
   * Newest first, a page at a time; anything the reader may no longer be told about
   * (`canReceive`) is left out before paging, and so is anything about someone they've since
   * blocked. The cursor names the last item sent (`createdAt|id`), not an offset, so a notification
   * arriving between pages can't repeat or skip one (the real API's keyset cursor behaves the same).
   * `unreadCount` covers every page.
   */
  /** A teen's reply sent while on the team goes once they leave it (`formerTeenReply`). */
  const formerTeenReplyOf = (n: { kind: string; actorId: string | null; communityId: string }) => {
    const c = world.communities.find((x) => x.id === n.communityId);
    const actor = n.actorId ? world.user(n.actorId) : undefined;
    return (
      !!c &&
      formerTeenReply(
        n.kind,
        actor ? { role: actor.role, teamIds: world.teamIdsOf(actor.id) } : null,
        { kind: c.kind, teamId: c.kind === 'team' ? c.teamId : null },
      )
    );
  };

  const listFor = (
    u: MockUser,
    { cursor, limit = 20 }: NotificationQuery = {},
  ): NotificationList => {
    const mine = world.notifications
      .filter(
        (n) =>
          n.userId === u.id &&
          canReceive(world, u.id, n.communityId) &&
          !silencedByBlock(world, n) &&
          !formerTeenReplyOf(n),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    let rest = mine;
    if (cursor) {
      const [at, nid, ...extra] = cursor.split('|');
      if (!at || !nid || extra.length || Number.isNaN(Date.parse(at))) {
        throw httpError(400, 'Invalid cursor. Start again from the first page.');
      }
      rest = mine.filter((n) => n.createdAt < at || (n.createdAt === at && n.id < nid));
    }
    const items = rest.slice(0, limit);
    const last = items.at(-1);
    return {
      items: items.map((n) => ({
        id: n.id,
        kind: n.kind,
        actor: n.actorId ? summaryOf(world.user(n.actorId)!) : null,
        text: n.text,
        target: n.target,
        read: n.read,
        createdAt: n.createdAt,
      })),
      nextCursor: last && rest.length > limit ? `${last.createdAt}|${last.id}` : null,
      unreadCount: mine.filter((n) => !n.read).length,
    };
  };

  app.get(
    '/notifications',
    { schema: { querystring: NotificationQuery, response: { 200: NotificationList } } },
    async (request) => listFor(viewer(request), request.query),
  );

  app.post(
    '/notifications/read',
    { schema: { body: MarkNotificationsReadRequest, response: { 200: NotificationList } } },
    async (request) => {
      const u = viewer(request);
      const ids = request.body.ids;
      for (const n of world.notifications) {
        if (n.userId === u.id && (!ids || ids.includes(n.id))) n.read = true;
      }
      return listFor(u);
    },
  );

  app.put(
    '/me/notification-prefs',
    { schema: { body: NotificationPrefs.partial(), response: { 200: Me } } },
    async (request) => {
      const u = viewer(request);
      world.notificationPrefs.set(u.id, { ...prefsOf(world, u.id), ...request.body });
      return world.me(u);
    },
  );

  /**
   * Register this phone for push. A phone belongs to whoever signed in on it last, so a token
   * already held by anyone (including the same user) is replaced rather than duplicated. New
   * entries go on the end, so a user's first entry is their oldest and goes first past the cap.
   */
  app.post('/me/devices', { schema: { body: RegisterDeviceRequest } }, async (request, reply) => {
    const u = viewer(request);
    const { token, platform } = request.body;
    const i = world.devices.findIndex((d) => d.token === token);
    if (i !== -1) world.devices.splice(i, 1);
    world.devices.push({ userId: u.id, token, platform, createdAt: new Date().toISOString() });
    const mine = world.devices.filter((d) => d.userId === u.id);
    for (const old of mine.slice(0, Math.max(0, mine.length - MAX_DEVICES_PER_USER))) {
      world.devices.splice(world.devices.indexOf(old), 1);
    }
    return reply.status(204).send();
  });

  /** Stop pushing to one of your own phones. */
  app.delete(
    '/me/devices',
    { schema: { body: UnregisterDeviceRequest } },
    async (request, reply) => {
      const u = viewer(request);
      const i = world.devices.findIndex((d) => d.userId === u.id && d.token === request.body.token);
      if (i === -1) throw httpError(404, 'This phone isn’t registered to you');
      world.devices.splice(i, 1);
      return reply.status(204).send();
    },
  );
};
