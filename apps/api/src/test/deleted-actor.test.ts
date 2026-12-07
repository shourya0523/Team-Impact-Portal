// A deleted account vanishes from other people's notifications at once: no name, no picture, no
// link to them. The mock drops those notifications with the account; the real API keeps the row
// (for 30 days, then the actor goes null with the erase) and shows it from "Someone".
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import * as schema from '../db/schema';
import { id, USERS } from '../mock/fixtures';
import { type BackendApp, describeBackends } from './backends';

const SOCCER_COMMUNITY = id(301); // Dana coaches it; Lisa is a parent on the team
const TEXT = 'Lisa Gomez replied to your post';

/** A reply from Lisa in Dana's notifications. */
const seedReply = async (app: BackendApp) => {
  const row = {
    userId: USERS.coach.id,
    kind: 'reply' as const,
    actorId: USERS.lisa.id,
    text: TEXT,
    communityId: SOCCER_COMMUNITY,
  };
  const target = { kind: 'post' as const, id: randomUUID() };
  if (app.world) {
    app.world.notifications.push({
      ...row,
      id: randomUUID(),
      target,
      read: false,
      createdAt: new Date().toISOString(),
    });
    return;
  }
  await app.db!.db.insert(schema.notifications).values({
    ...row,
    targetKind: target.kind,
    targetId: target.id,
  });
};

describeBackends(['notifications', 'safety'], 'notifications from a deleted account', (h) => {
  it('show nothing of the person once they delete their account', async () => {
    const app = await h.start();
    await seedReply(app);
    const coach = await app.signInAs('coach');
    const lisa = await app.signInAs('parent');
    const before = await coach.get('/notifications');
    expect(before.status).toBe(200);
    expect(before.text).toContain('Lisa');

    expect((await lisa.delete('/me')).status).toBe(204);
    const after = await coach.get('/notifications');
    expect(after.status).toBe(200);
    expect(after.text).not.toContain('Lisa');
    expect(after.text).not.toContain('Gomez');
    expect(after.text).not.toContain(USERS.lisa.id);
  });

  (h.backend === 'real' ? it : it.skip)(
    'keep the notification, from “Someone” with no actor',
    async () => {
      const app = await h.start();
      await seedReply(app);
      const coach = await app.signInAs('coach');
      expect((await (await app.signInAs('parent')).delete('/me')).status).toBe(204);
      const [item] = (await coach.get('/notifications')).body.items;
      expect(item).toMatchObject({ actor: null, text: 'Someone replied to your post' });
    },
  );
});
