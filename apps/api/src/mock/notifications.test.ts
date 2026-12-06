import { describe, expect, it } from 'vitest';
import { blocks } from '../db/schema';
import { notify as notifyReal } from '../notify';
import { notify as notifyMock } from './activity';
import { id, USERS } from './fixtures';
import { describeBackends, type BackendApp } from '../test/backends';

const TEAM_IMPACT = id(302);
const CARE = id(303); // care & resources; Jordan is a member
const POST = id(401);

type Kind = 'join_approved' | 'reply' | 'event' | 'announcement' | 'warning';

/** Store one notification for `userId` the way an area would: through `notify` on either backend. */
const send = async (
  app: BackendApp,
  userId: string,
  kind: Kind,
  extra: { actorId?: string | null; communityId?: string; text?: string } = {},
) => {
  const n = {
    userId,
    kind,
    actorId: extra.actorId ?? null,
    text: extra.text ?? `${kind} for you`,
    target: { kind: 'post' as const, id: POST },
    communityId: extra.communityId ?? TEAM_IMPACT,
  };
  // Distinct timestamps, so "newest first" is unambiguous.
  await new Promise((r) => setTimeout(r, 5));
  if (app.world) notifyMock(app.world, n);
  else await notifyReal(app.db!.db, n);
};

const block = async (app: BackendApp, blockerId: string, blockedId: string) => {
  if (app.world) {
    app.world.blocks.push({ blockerId, blockedId, createdAt: new Date().toISOString() });
  } else {
    await app.db!.db.insert(blocks).values({ blockerId, blockedId });
  }
};

describeBackends(['notifications'], 'notifications', (h) => {
  it('needs sign-in, and starts empty', async () => {
    const jordan = await h.signInAs(USERS.jordan);
    expect((await jordan.app.anonymous().get('/notifications')).status).toBe(401);
    const res = await jordan.get('/notifications');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null, unreadCount: 0 });
  });

  it('lists newest first with the actor, counts unread and marks read', async () => {
    const jordan = await h.signInAs(USERS.jordan);
    await send(jordan.app, USERS.jordan.id, 'reply', {
      actorId: USERS.lisa.id,
      text: 'Lisa Park replied to your post',
    });
    await send(jordan.app, USERS.jordan.id, 'announcement', { text: 'Team Impact: hello' });
    await send(jordan.app, USERS.lisa.id, 'announcement', { text: 'not for Jordan' });

    const list = await jordan.get('/notifications');
    expect(list.status).toBe(200);
    expect(list.body.unreadCount).toBe(2);
    expect(list.body.items.map((n: { text: string }) => n.text)).toEqual([
      'Team Impact: hello',
      'Lisa Park replied to your post',
    ]);
    expect(list.body.items[0].actor).toBeNull();
    expect(list.body.items[1].actor).toMatchObject({ id: USERS.lisa.id, firstName: 'Lisa' });
    expect(list.body.items[1].target).toEqual({ kind: 'post', id: POST });

    const first = list.body.items[0].id;
    const some = await jordan.post('/notifications/read', { ids: [first] });
    expect(some.status).toBe(200);
    expect(some.body.unreadCount).toBe(1);
    expect(some.body.items.find((n: { id: string }) => n.id === first).read).toBe(true);

    const all = await jordan.post('/notifications/read', {});
    expect(all.status).toBe(200);
    expect(all.body.unreadCount).toBe(0);
    expect((await jordan.post('/notifications/read', { ids: [] })).status).toBe(400);
  });

  it('never marks someone else’s notifications read', async () => {
    const jordan = await h.signInAs(USERS.jordan);
    const lisa = await jordan.app.signInAs(USERS.lisa);
    await send(jordan.app, USERS.lisa.id, 'announcement');
    const id0 = (await lisa.get('/notifications')).body.items[0].id;
    const res = await jordan.post('/notifications/read', { ids: [id0] });
    expect(res.status).toBe(200);
    expect((await lisa.get('/notifications')).body.unreadCount).toBe(1);
  });

  it('keeps preference switches, returns Me, and skips what is switched off', async () => {
    const jordan = await h.signInAs(USERS.jordan);
    const res = await jordan.put('/me/notification-prefs', { replies: false });
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(USERS.jordan.id);
    expect(res.body.notificationPrefs).toEqual({
      approvals: true,
      replies: false,
      events: true,
      announcements: true,
      emailDigest: false,
    });
    const again = await jordan.put('/me/notification-prefs', { emailDigest: true });
    expect(again.body.notificationPrefs).toMatchObject({ replies: false, emailDigest: true });
    expect((await jordan.put('/me/notification-prefs', { replies: 'no' })).status).toBe(400);

    await send(jordan.app, USERS.jordan.id, 'reply', { actorId: USERS.lisa.id });
    await send(jordan.app, USERS.jordan.id, 'warning');
    const list = await jordan.get('/notifications');
    expect(list.body.items.map((n: { kind: string }) => n.kind)).toEqual(['warning']);
  });

  it('a block silences replies and events, but not announcements', async () => {
    const jordan = await h.signInAs(USERS.jordan);
    await send(jordan.app, USERS.jordan.id, 'reply', { actorId: USERS.lisa.id });
    await send(jordan.app, USERS.jordan.id, 'announcement');
    expect((await jordan.get('/notifications')).body.items).toHaveLength(2);
    await block(jordan.app, USERS.lisa.id, USERS.jordan.id);
    const list = await jordan.get('/notifications');
    expect(list.body.items.map((n: { kind: string }) => n.kind)).toEqual(['announcement']);
    expect(list.body.unreadCount).toBe(1);
    // Nothing new is stored about her either.
    await send(jordan.app, USERS.jordan.id, 'event', { actorId: USERS.lisa.id });
    expect((await jordan.get('/notifications')).body.items).toHaveLength(1);
  });

  h.itMockOnly('drops notifications about a community that has since been removed', async () => {
    const jordan = await h.signInAs(USERS.jordan);
    await send(jordan.app, USERS.jordan.id, 'event', { communityId: CARE });
    await send(jordan.app, USERS.jordan.id, 'announcement');
    jordan.app.world!.communities.find((c) => c.id === CARE)!.moderation = 'removed';
    const list = await jordan.get('/notifications');
    expect(list.status).toBe(200);
    expect(list.body.items.map((n: { kind: string }) => n.kind)).toEqual(['announcement']);
    expect(list.body.unreadCount).toBe(1);
  });

  describe('paging', () => {
    type Item = { id: string; text: string };
    const texts = (body: { items: Item[] }) => body.items.map((n) => n.text);

    it('pages newest first, with unreadCount over every page', async () => {
      const jordan = await h.signInAs(USERS.jordan);
      for (let n = 1; n <= 5; n++) {
        await send(jordan.app, USERS.jordan.id, 'announcement', { text: `n${n}` });
      }
      const one = await jordan.get('/notifications?limit=2');
      expect(one.status).toBe(200);
      expect(texts(one.body)).toEqual(['n5', 'n4']);
      expect(one.body.nextCursor).toEqual(expect.any(String));
      const two = await jordan.get(`/notifications?limit=2&cursor=${one.body.nextCursor}`);
      expect(texts(two.body)).toEqual(['n3', 'n2']);
      const three = await jordan.get(`/notifications?limit=2&cursor=${two.body.nextCursor}`);
      expect(texts(three.body)).toEqual(['n1']);
      expect(three.body.nextCursor).toBeNull();
      for (const page of [one, two, three]) expect(page.body.unreadCount).toBe(5);
    });

    it('has no next page when the list ends exactly on a boundary', async () => {
      const jordan = await h.signInAs(USERS.jordan);
      await send(jordan.app, USERS.jordan.id, 'announcement', { text: 'a' });
      await send(jordan.app, USERS.jordan.id, 'announcement', { text: 'b' });
      const res = await jordan.get('/notifications?limit=2');
      expect(res.body.items).toHaveLength(2);
      expect(res.body.nextCursor).toBeNull();
    });

    it('defaults to 20 a page, and refuses a limit outside 1 to 100', async () => {
      const jordan = await h.signInAs(USERS.jordan);
      for (let n = 0; n < 21; n++) await send(jordan.app, USERS.jordan.id, 'announcement');
      const res = await jordan.get('/notifications');
      expect(res.body.items).toHaveLength(20);
      expect(res.body.nextCursor).not.toBeNull();
      expect(res.body.unreadCount).toBe(21);
      expect((await jordan.get('/notifications?limit=0')).status).toBe(400);
      expect((await jordan.get('/notifications?limit=101')).status).toBe(400);
    });

    it('keeps its place when new notifications arrive between pages', async () => {
      const jordan = await h.signInAs(USERS.jordan);
      for (let n = 1; n <= 4; n++) {
        await send(jordan.app, USERS.jordan.id, 'announcement', { text: `n${n}` });
      }
      const one = await jordan.get('/notifications?limit=2');
      expect(texts(one.body)).toEqual(['n4', 'n3']);
      await send(jordan.app, USERS.jordan.id, 'announcement', { text: 'n5' });
      await send(jordan.app, USERS.jordan.id, 'announcement', { text: 'n6' });
      const two = await jordan.get(`/notifications?limit=2&cursor=${one.body.nextCursor}`);
      expect(texts(two.body)).toEqual(['n2', 'n1']);
      expect(two.body.nextCursor).toBeNull();
      // The new ones are on a fresh first page, and the badge counts them.
      const fresh = await jordan.get('/notifications?limit=2');
      expect(texts(fresh.body)).toEqual(['n6', 'n5']);
      expect(fresh.body.unreadCount).toBe(6);
    });

    it('refuses a cursor it did not issue', async () => {
      const jordan = await h.signInAs(USERS.jordan);
      await send(jordan.app, USERS.jordan.id, 'announcement');
      for (const cursor of ['garbage', '5', 'a|b|c', 'x|y']) {
        const res = await jordan.get(`/notifications?cursor=${encodeURIComponent(cursor)}`);
        expect(res.status, cursor).toBe(400);
      }
    });

    it('filters before paging, so a page is never short', async () => {
      const jordan = await h.signInAs(USERS.jordan);
      // Oldest to newest: a1, r1, a2, r2, a3, r3. The replies are from someone about to be blocked.
      for (const n of [1, 2, 3]) {
        await send(jordan.app, USERS.jordan.id, 'announcement', { text: `a${n}` });
        await send(jordan.app, USERS.jordan.id, 'reply', {
          actorId: USERS.lisa.id,
          text: `r${n}`,
        });
      }
      await block(jordan.app, USERS.lisa.id, USERS.jordan.id);
      const one = await jordan.get('/notifications?limit=2');
      expect(texts(one.body)).toEqual(['a3', 'a2']);
      expect(one.body.unreadCount).toBe(3);
      const two = await jordan.get(`/notifications?limit=2&cursor=${one.body.nextCursor}`);
      expect(texts(two.body)).toEqual(['a1']);
      expect(two.body.nextCursor).toBeNull();
    });

    it('marking read returns the first page, with the count over all pages', async () => {
      const jordan = await h.signInAs(USERS.jordan);
      for (let n = 0; n < 22; n++) await send(jordan.app, USERS.jordan.id, 'announcement');
      const res = await jordan.post('/notifications/read', {});
      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(20);
      expect(res.body.nextCursor).not.toBeNull();
      expect(res.body.unreadCount).toBe(0);
      const some = await (await h.signInAs(USERS.lisa)).post('/notifications/read', {});
      expect(some.body).toEqual({ items: [], nextCursor: null, unreadCount: 0 });
    });
  });
});
