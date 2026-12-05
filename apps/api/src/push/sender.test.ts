import { describe, expect, it } from 'vitest';
import { createExpoPushSender, EXPO_PUSH_URL, type PushMessage } from './sender';

const message = (i: number): PushMessage => ({
  to: `ExponentPushToken[${i}]`,
  title: 'Team Impact',
  body: 'hello',
  data: { notificationId: `n${i}`, target: { kind: 'post', id: 'p' } },
});

/** A fetch that answers one ok ticket per message and records each request. */
const recordingFetch = () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const sent = JSON.parse(String(init.body)) as unknown[];
    return new Response(JSON.stringify({ data: sent.map(() => ({ status: 'ok', id: 't' })) }));
  }) as unknown as typeof globalThis.fetch;
  return { calls, fetch };
};

describe('Expo push sender', () => {
  it('sends at most 100 messages per request, to Expo, with the access token', async () => {
    const { calls, fetch } = recordingFetch();
    const sender = createExpoPushSender({ accessToken: 'secret', fetch });
    const tickets = await sender.send(Array.from({ length: 230 }, (_, i) => message(i)));
    expect(tickets).toHaveLength(230);
    expect(tickets.every((t) => t.status === 'ok')).toBe(true);
    expect(calls.map((c) => (JSON.parse(String(c.init.body)) as unknown[]).length)).toEqual([
      100, 100, 30,
    ]);
    expect(calls[0]!.url).toBe(EXPO_PUSH_URL);
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer secret');
    expect(calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('sends no authorization header without a token', async () => {
    const { calls, fetch } = recordingFetch();
    await createExpoPushSender({ fetch }).send([message(1)]);
    expect(calls[0]!.init.headers).not.toHaveProperty('authorization');
  });

  it('passes Expo’s per-message errors through', async () => {
    const fetch = (async () =>
      new Response(
        JSON.stringify({
          data: [{ status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }],
        }),
      )) as unknown as typeof globalThis.fetch;
    const [ticket] = await createExpoPushSender({ fetch }).send([message(1)]);
    expect(ticket).toMatchObject({ status: 'error', details: { error: 'DeviceNotRegistered' } });
  });

  it('marks every message transient when the request fails, times out or gets a 5xx', async () => {
    const down = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof globalThis.fetch;
    const slow = ((_: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
      })) as unknown as typeof globalThis.fetch;
    const busy = (async () =>
      new Response('busy', { status: 503 })) as unknown as typeof globalThis.fetch;
    for (const [fetch, timeoutMs] of [
      [down, 1000],
      [slow, 10],
      [busy, 1000],
    ] as const) {
      const tickets = await createExpoPushSender({ fetch, timeoutMs }).send([
        message(1),
        message(2),
      ]);
      expect(tickets).toHaveLength(2);
      expect(tickets.every((t) => t.status === 'error' && t.transient)).toBe(true);
    }
  });
});
