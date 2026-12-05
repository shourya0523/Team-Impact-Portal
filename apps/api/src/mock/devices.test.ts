import { expect, it } from 'vitest';
import { MAX_DEVICES_PER_USER } from '@team-impact/contracts';
import { describeBackends, type Agent } from '../test/backends';

/** Expo's tokens look like this. */
const PHONE = 'ExponentPushToken[phone-0001]';
const TABLET = 'ExponentPushToken[tablet-0002]';

/**
 * Whether a phone is still registered is read back through `unregister`: 204 if it was yours,
 * 404 if not.
 */
const register = async (a: Agent, token: string) =>
  (await a.post('/me/devices', { token, platform: 'ios' })).status;
const unregister = async (a: Agent, token: string) =>
  (await a.delete('/me/devices', { token })).status;

describeBackends(['notifications'], 'push devices', (h) => {
  it('registers a phone, and registering it again keeps one entry', async () => {
    const athlete = await h.signInAs('athlete');
    expect(await register(athlete, PHONE)).toBe(204);
    expect(await register(athlete, PHONE)).toBe(204);
    expect(await unregister(athlete, PHONE)).toBe(204);
    expect(await unregister(athlete, PHONE)).toBe(404);
  });

  it('a phone belongs to whoever signed in on it last', async () => {
    const athlete = await h.signInAs('athlete');
    const parent = await athlete.app.signInAs('parent');
    await register(athlete, PHONE);
    await register(parent, PHONE);
    expect(await unregister(athlete, PHONE)).toBe(404);
    expect(await unregister(parent, PHONE)).toBe(204);
  });

  it('refuses anything but an Expo token, a web platform, or no sign-in', async () => {
    const athlete = await h.signInAs('athlete');
    for (const token of [
      '',
      'not-a-token',
      'ExponentPushToken[]',
      'ExponentPushToken[has space]',
      `ExponentPushToken[${'x'.repeat(200)}]`,
    ]) {
      expect((await athlete.post('/me/devices', { token, platform: 'ios' })).status, token).toBe(
        400,
      );
    }
    expect(await register(athlete, 'ExpoPushToken[newer-format]')).toBe(204);
    expect((await athlete.post('/me/devices', { token: PHONE, platform: 'web' })).status).toBe(400);
    const anon = athlete.app.anonymous();
    expect((await anon.post('/me/devices', { token: PHONE, platform: 'ios' })).status).toBe(401);
  });

  it(`keeps at most ${MAX_DEVICES_PER_USER} phones per account, dropping the oldest`, async () => {
    const athlete = await h.signInAs('athlete');
    const parent = await athlete.app.signInAs('parent');
    await register(parent, TABLET);
    const tokens = Array.from(
      { length: MAX_DEVICES_PER_USER + 2 },
      (_, n) => `ExponentPushToken[phone-${n}]`,
    );
    for (const token of tokens) expect(await register(athlete, token)).toBe(204);
    expect(await unregister(athlete, tokens[0]!)).toBe(404);
    expect(await unregister(athlete, tokens[1]!)).toBe(404);
    for (const token of tokens.slice(2)) expect(await unregister(athlete, token)).toBe(204);
    // Someone else's phones don't count toward the athlete's cap.
    expect(await unregister(parent, TABLET)).toBe(204);
  });

  it('re-registering a phone makes it the newest, so the cap drops another', async () => {
    const athlete = await h.signInAs('athlete');
    const tokens = Array.from(
      { length: MAX_DEVICES_PER_USER },
      (_, n) => `ExponentPushToken[phone-${n}]`,
    );
    for (const token of tokens) await register(athlete, token);
    await register(athlete, tokens[0]!);
    await register(athlete, 'ExponentPushToken[one-more]');
    expect(await unregister(athlete, tokens[0]!)).toBe(204);
    expect(await unregister(athlete, tokens[1]!)).toBe(404);
  });

  it('takes the token to unregister in the body, never the path', async () => {
    const athlete = await h.signInAs('athlete');
    await register(athlete, PHONE);
    expect((await athlete.delete(`/me/devices/${encodeURIComponent(PHONE)}`)).status).toBe(404);
    expect((await athlete.delete('/me/devices')).status).toBe(400);
    expect(await unregister(athlete, PHONE)).toBe(204);
  });

  h.itNeeds(['session'])('signing out with a token removes only that phone', async () => {
    const athlete = await h.signInAs('athlete');
    await register(athlete, PHONE);
    await register(athlete, TABLET);
    expect((await athlete.post('/auth/sign-out', { token: PHONE })).status).toBe(204);
    // The session is gone too, so check the survivors through a fresh sign-in on the same world.
    const again = await athlete.app.signInAs('athlete');
    expect(await unregister(again, PHONE)).toBe(404);
    expect(await unregister(again, TABLET)).toBe(204);
  });

  h.itNeeds(['session'])('signing out works with no body and with no session', async () => {
    const athlete = await h.signInAs('athlete');
    await register(athlete, PHONE);
    expect((await athlete.post('/auth/sign-out')).status).toBe(204);
    expect((await athlete.app.anonymous().post('/auth/sign-out', { token: PHONE })).status).toBe(
      204,
    );
    const again = await athlete.app.signInAs('athlete');
    expect(await unregister(again, PHONE)).toBe(404);
  });
});
