// A profile picture is served only as an http(s) link, and a bad stored value never breaks a
// response. Only the database stores `users.image` (a provider's picture at social sign-up); the
// mock has no way to set one, so these run on the real API only.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import * as schema from '../db/schema';
import { id, USERS } from '../mock/fixtures';
import { type BackendApp, describeBackends } from './backends';

const SOCCER = id(201); // the coach's team; Lisa is a parent on it

const setImage = async (app: BackendApp, userId: string, image: string) =>
  app.db!.db.update(schema.users).set({ image }).where(eq(schema.users.id, userId));

describeBackends(
  ['session', 'team', 'profiles', 'notifications'],
  'a stored profile picture that isn’t a web link',
  (h) => {
    const itReal = h.backend === 'real' ? it : it.skip;

    itReal(
      'never breaks the roster, a profile, /me or notifications, and is not served',
      async () => {
        for (const image of ['not a url', 'javascript:alert(1)', 'data:image/png;base64,AAAA']) {
          const app = await h.start();
          await setImage(app, USERS.lisa.id, image);
          const coach = await app.signInAs('coach');
          const lisa = await app.signInAs('parent');
          await app.db!.db.insert(schema.notifications).values({
            userId: USERS.coach.id,
            kind: 'reply',
            actorId: USERS.lisa.id,
            text: 'Lisa replied to your post',
            targetKind: 'post',
            targetId: randomUUID(),
          });

          const roster = await coach.get(`/teams/${SOCCER}/members`);
          expect(roster.status, image).toBe(200);
          const me = await lisa.get('/me');
          expect(me.status, image).toBe(200);
          expect(me.body.avatarUrl).toBeNull();
          const profile = await coach.get(`/profiles/${USERS.lisa.id}`);
          expect(profile.status, image).toBe(200);
          const notes = await coach.get('/notifications');
          expect(notes.status, image).toBe(200);
          expect(notes.body.items[0].actor.avatarUrl).toBeNull();
          for (const res of [roster, me, profile, notes]) expect(res.text).not.toContain(image);
        }
      },
    );

    itReal('serves no picture from an old email sign-up, even a working https link', async () => {
      const app = await h.start();
      const tracker = 'https://tracker.example/x.png';
      await setImage(app, USERS.lisa.id, tracker);
      const coach = await app.signInAs('coach');
      const roster = await coach.get(`/teams/${SOCCER}/members`);
      expect(roster.status).toBe(200);
      const profile = await coach.get(`/profiles/${USERS.lisa.id}`);
      expect(profile.status).toBe(200);
      for (const res of [roster, profile]) expect(res.text).not.toContain(tracker);
    });

    itReal('serves a provider’s https picture as it is', async () => {
      const app = await h.start();
      const picture = 'https://lh3.googleusercontent.com/a/lisa';
      await setImage(app, USERS.lisa.id, picture);
      const lisa = await app.signInAs('parent');
      expect((await lisa.get('/me')).body.avatarUrl).toBe(picture);
    });
  },
);
