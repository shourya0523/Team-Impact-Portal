import { expect, it } from 'vitest';
import { blocks } from '../db/schema';
import { notify as notifyReal } from '../notify';
import { notify as notifyMock } from './activity';
import { id, USERS } from './fixtures';
import { describeBackends, type BackendApp } from '../test/backends';

const TEAM_IMPACT = id(302);
const MEDICAL = id(303);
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
    expect(res.body).toEqual({ items: [], unreadCount: 0 });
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

  it('drops notifications about a medical community while the medical switch is off', async () => {
    const off = { identitySearch: true, medicalCommunities: false };
    const jordan = await h.signInAs(USERS.jordan, { flags: off });
    await send(jordan.app, USERS.jordan.id, 'join_approved', { communityId: MEDICAL });
    await send(jordan.app, USERS.jordan.id, 'announcement');
    const list = await jordan.get('/notifications');
    expect(list.status).toBe(200);
    expect(list.body.items.map((n: { kind: string }) => n.kind)).toEqual(['announcement']);
    expect(list.body.unreadCount).toBe(1);
  });
});
