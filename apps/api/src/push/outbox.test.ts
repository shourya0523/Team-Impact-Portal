// The push outbox on the real API (PGlite, real migrations, real sessions), with a fake sender.
// The mock's push log has its own tests in mock/activity.test.ts and mock/team.test.ts.
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { blocks, deviceTokens, notifications, orgs, users } from '../db/schema';
import { USERS, id } from '../mock/fixtures';
import { deleteAccount } from '../account-deletion';
import { notify } from '../notify';
import { type Agent, backendHarness, type BackendApp } from '../test/backends';
import { DB_TIMEOUT_MS } from '../test/db';
import { drainPushes, MAX_PUSH_ATTEMPTS, PUSH_TITLE } from './outbox';
import type { PushMessage, PushSender, PushTicket } from './sender';

const JORDAN_PHONE = 'ExponentPushToken[jordan-phone]';
const ELENA_PHONE = 'ExponentPushToken[elena-phone]';
const COACH_PHONE = 'ExponentPushToken[coach-phone]';
const TEAM_IMPACT = id(302);
const CARE = id(303); // care & resources; Jordan is a member
const POST = id(401); // the coach's post in the soccer team's community
const SOCCER = id(201);
const ALL_ON = { identitySearch: true };
const quiet = { warn: () => {}, error: () => {} };

/** Records every message; answers with `answer` (ok by default) or throws when told to. */
const fakeSender = () => {
  const sent: PushMessage[] = [];
  let answer: (m: PushMessage) => PushTicket = () => ({ status: 'ok', id: 'ticket' });
  let fail = false;
  const sender: PushSender = {
    send: async (messages) => {
      if (fail) throw new Error('Expo is down');
      sent.push(...messages);
      return messages.map(answer);
    },
  };
  return {
    sender,
    sent,
    answerWith: (fn: typeof answer) => void (answer = fn),
    failWith: (on: boolean) => void (fail = on),
  };
};

const h = backendHarness('real', ['notifications']);
afterEach(h.closeAll);
afterAll(h.dispose, DB_TIMEOUT_MS);

describe('push outbox [real]', { timeout: DB_TIMEOUT_MS }, () => {
  /** Staff and Jordan in one fresh world, Jordan's phone registered through the route. */
  const setUp = async () => {
    const fake = fakeSender();
    const staff = await h.signInAs('staff', { push: fake.sender });
    const app: BackendApp = staff.app;
    const jordan = await app.signInAs(USERS.jordan);
    expect(
      (await jordan.post('/me/devices', { token: JORDAN_PHONE, platform: 'ios' })).status,
    ).toBe(204);
    const db = app.db!.db;
    const drain = () => drainPushes(db, { sender: fake.sender, flags: ALL_ON, log: quiet });
    return { fake, staff, jordan, db, drain };
  };

  const announce = (staff: Agent) =>
    staff.post('/staff/announcements', { text: 'Gala tickets are on sale', sendPush: true });

  const forJordan = (fake: ReturnType<typeof fakeSender>) =>
    fake.sent.filter((m) => m.to === JORDAN_PHONE);

  it('pushes an enabled kind to the reader’s phone once the row is stored, and only once', async () => {
    const { fake, staff, db, drain } = await setUp();
    expect((await announce(staff)).status).toBe(201);
    // Nothing goes out from the request itself.
    expect(fake.sent).toEqual([]);

    await drain();
    const mine = forJordan(fake);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      title: PUSH_TITLE,
      body: 'Team Impact: Gala tickets are on sale',
      data: { target: { kind: 'post' } },
    });
    const [row] = await db
      .select({ state: notifications.pushState })
      .from(notifications)
      .where(eq(notifications.id, mine[0]!.data.notificationId));
    expect(row!.state).toBe('sent');

    await drain();
    expect(forJordan(fake)).toHaveLength(1);
  });

  it('does not push a kind the reader switched off', async () => {
    const { fake, staff, jordan, drain } = await setUp();
    expect((await jordan.put('/me/notification-prefs', { announcements: false })).status).toBe(200);
    expect((await announce(staff)).status).toBe(201);
    await drain();
    expect(forJordan(fake)).toEqual([]);
  });

  it('does not push staff’s announcement when they untick push, though it is listed', async () => {
    const { fake, staff, jordan, drain } = await setUp();
    const res = await staff.post('/staff/announcements', {
      text: 'A quiet announcement',
      sendPush: false,
    });
    expect(res.status).toBe(201);
    await drain();
    expect(forJordan(fake)).toEqual([]);
    const list = await jordan.get('/notifications');
    expect(list.body.items.map((n: { text: string }) => n.text)).toContain(
      'Team Impact: A quiet announcement',
    );
  });

  it('does not push across a block', async () => {
    const { fake, db, drain } = await setUp();
    await db.insert(blocks).values({ blockerId: USERS.jordan.id, blockedId: USERS.lisa.id });
    await notify(db, {
      userId: USERS.jordan.id,
      kind: 'reply',
      actorId: USERS.lisa.id,
      text: 'Lisa replied to your post',
      target: { kind: 'post', id: POST },
      communityId: TEAM_IMPACT,
    });
    await drain();
    expect(forJordan(fake)).toEqual([]);
  });

  it('does not push across a block made after the push was queued, either way', async () => {
    for (const [blockerId, blockedId] of [
      [USERS.jordan.id, USERS.lisa.id],
      [USERS.lisa.id, USERS.jordan.id],
    ] as const) {
      const { fake, db, drain } = await setUp();
      await notify(db, {
        userId: USERS.jordan.id,
        kind: 'reply',
        actorId: USERS.lisa.id,
        text: 'Lisa replied to your post',
        target: { kind: 'post', id: POST },
        communityId: TEAM_IMPACT,
      });
      await db.insert(blocks).values({ blockerId, blockedId });
      await drain();
      expect(forJordan(fake), `${blockerId} blocked ${blockedId}`).toEqual([]);
    }
  });

  it('does not push a teen’s reply once they have left the team, as the in-app list', async () => {
    const fake = fakeSender();
    const allow = async () => ({ outcome: 'allow' as const, flags: [] });
    const coach = await h.signInAs('coach', { push: fake.sender, screen: allow });
    expect((await coach.post('/me/devices', { token: COACH_PHONE, platform: 'ios' })).status).toBe(
      204,
    );
    const teen = await coach.app.signInAs('teen');
    const comment = await teen.post(`/posts/${POST}/comments`, { text: 'See you there' });
    expect(comment.status).toBe(201);
    expect(comment.body.moderation).toBe('approved');
    // The coach takes Noah off the team before the worker gets to the push.
    expect((await coach.delete(`/teams/${SOCCER}/members/${USERS.noah.id}`)).status).toBe(200);
    const db = coach.app.db!.db;
    await drainPushes(db, { sender: fake.sender, flags: ALL_ON, log: quiet });
    const toCoach = fake.sent.filter((m) => m.to === COACH_PHONE);
    expect(toCoach.map((m) => m.body).join('\n')).not.toContain('Noah');
    expect(toCoach).toEqual([]);
  });

  it('never names an account deleted since the push was queued, as the in-app list', async () => {
    const { fake, db, drain } = await setUp();
    await notify(db, {
      userId: USERS.jordan.id,
      kind: 'reply',
      actorId: USERS.lisa.id,
      text: 'Lisa Gomez replied to your post',
      target: { kind: 'post', id: POST },
      communityId: TEAM_IMPACT,
    });
    expect(await deleteAccount(db, USERS.lisa.id)).toBeNull();
    await drain();
    const mine = forJordan(fake);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.body).toBe('Someone replied to your post');
  });

  it('does not push to a recruiter whose company was suspended after it was queued', async () => {
    const { fake, staff, db, drain } = await setUp();
    const elena = await staff.app.signInAs('recruiter');
    expect((await elena.post('/me/devices', { token: ELENA_PHONE, platform: 'ios' })).status).toBe(
      204,
    );
    expect((await announce(staff)).status).toBe(201);
    await db.update(orgs).set({ status: 'suspended' }).where(eq(orgs.id, USERS.elena.companyId));
    await drain();
    expect(fake.sent.filter((m) => m.to === ELENA_PHONE)).toEqual([]);
    // Everyone else still gets theirs.
    expect(forJordan(fake)).toHaveLength(1);
  });

  it('does not push to someone who chose email', async () => {
    const { fake, staff, db, drain } = await setUp();
    await db.update(users).set({ channelPreference: 'email' }).where(eq(users.id, USERS.jordan.id));
    expect((await announce(staff)).status).toBe(201);
    const result = await drain();
    expect(forJordan(fake)).toEqual([]);
    expect(result.skipped).toBeGreaterThan(0);
  });

  it('names a care & resources community on the lock screen like any other', async () => {
    const { fake, db, drain } = await setUp();
    await notify(db, {
      userId: USERS.jordan.id,
      kind: 'event',
      actorId: USERS.lisa.id,
      text: 'Lisa added Meal train in Heart warriors families',
      target: { kind: 'event', id: id(9999) },
      communityId: CARE,
    });
    await drain();
    const mine = forJordan(fake);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.body).toBe('Lisa added Meal train in Heart warriors families');
  });

  it('forgets a phone Expo says is gone', async () => {
    const { fake, staff, db, drain } = await setUp();
    fake.answerWith(() => ({
      status: 'error',
      message: 'not registered',
      details: { error: 'DeviceNotRegistered' },
    }));
    expect((await announce(staff)).status).toBe(201);
    const result = await drain();
    expect(result.removedTokens).toBe(1);
    expect(
      await db.select().from(deviceTokens).where(eq(deviceTokens.token, JORDAN_PHONE)),
    ).toEqual([]);
  });

  it('never fails the request when the sender fails, and tries again later', async () => {
    const { fake, staff, db, drain } = await setUp();
    fake.failWith(true);
    expect((await announce(staff)).status).toBe(201);
    const result = await drain();
    expect(result.retrying).toBeGreaterThan(0);

    const pending = () =>
      db
        .select({ state: notifications.pushState, attempts: notifications.pushAttempts })
        .from(notifications)
        .where(
          and(eq(notifications.userId, USERS.jordan.id), eq(notifications.kind, 'announcement')),
        );
    expect(await pending()).toEqual([{ state: 'pending', attempts: 1 }]);

    // Due again (as after the back-off): it goes out once Expo is back.
    fake.failWith(false);
    await db
      .update(notifications)
      .set({ pushNextAt: new Date(Date.now() - 1000) })
      .where(eq(notifications.userId, USERS.jordan.id));
    await drain();
    expect(forJordan(fake)).toHaveLength(1);
    expect((await pending())[0]!.state).toBe('sent');
  });

  it('gives up after repeated failures', async () => {
    const { fake, staff, db, drain } = await setUp();
    fake.failWith(true);
    expect((await announce(staff)).status).toBe(201);
    for (let i = 0; i < MAX_PUSH_ATTEMPTS; i++) {
      await db
        .update(notifications)
        .set({ pushNextAt: new Date(Date.now() - 1000) })
        .where(eq(notifications.userId, USERS.jordan.id));
      await drain();
    }
    const [row] = await db
      .select({ state: notifications.pushState })
      .from(notifications)
      .where(eq(notifications.userId, USERS.jordan.id));
    expect(row!.state).toBe('failed');
  });
});
