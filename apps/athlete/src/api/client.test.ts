import { afterEach, describe, expect, it, vi } from 'vitest';
import { request, requestWith, setSessionHeaders } from './client';

const seen = () => {
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () => new Response('{}', { status: 200 }),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

afterEach(() => {
  vi.unstubAllGlobals();
  setSessionHeaders(async () => null);
});

describe('session on API calls', () => {
  it('lets the browser carry the cookie when no native session is stored', async () => {
    const fetch = seen();
    await request('/me');
    const init = fetch.mock.calls[0]![1]!;
    expect(init.credentials).toBe('include');
    expect(init.headers).not.toHaveProperty('cookie');
  });

  it('sends a stored native session as a cookie header, and nothing from the jar', async () => {
    const fetch = seen();
    setSessionHeaders(async () => ({ cookie: 'ti.session_token=abc' }));
    await request('/me/terms', { method: 'POST', body: '{}' });
    const init = fetch.mock.calls[0]![1]!;
    expect(init.credentials).toBe('omit');
    expect(init.headers).toMatchObject({
      cookie: 'ti.session_token=abc',
      'content-type': 'application/json',
    });
  });

  it('sends exactly the session it is given, whatever is stored by then', async () => {
    const fetch = seen();
    setSessionHeaders(async () => ({ cookie: 'ti.session_token=now' }));
    await requestWith('/media/x/link', { cookie: 'ti.session_token=then' });
    const init = fetch.mock.calls[0]![1]!;
    expect(init.credentials).toBe('omit');
    expect(init.headers).toMatchObject({ cookie: 'ti.session_token=then' });
  });
});
