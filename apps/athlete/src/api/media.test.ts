import { describe, expect, it, vi } from 'vitest';
import {
  createLinkCache,
  type ImageSourceDeps,
  initialImageSource,
  type LinkCacheDeps,
  mediaIdOn,
  resolveImageSource,
} from './media';

const API = 'https://api.example.test/api';
const ID = '00000000-0000-4000-8000-000000000123';
const OURS = `${API}/media/${ID}`;
const COOKIE = { cookie: 'ti.session_token=secret' };

const deps = (session: Record<string, string> | null) => ({
  apiUrl: API,
  session: vi.fn(async () => session),
  link: vi.fn<ImageSourceDeps['link']>(async () => ({
    url: 'https://bucket.example.test/files/x?sig=1',
  })),
});

describe('mediaIdOn', () => {
  it('knows only this API’s own file links', () => {
    expect(mediaIdOn(OURS, API)).toBe(ID);
    expect(mediaIdOn(`${API}/media/${ID}?x=1`, API)).toBeNull();
    expect(mediaIdOn(`https://evil.example.test/api/media/${ID}`, API)).toBeNull();
    expect(mediaIdOn(`${API}.evil.test/media/${ID}`, API)).toBeNull();
    expect(mediaIdOn(`${API}/media/not-an-id`, API)).toBeNull();
  });

  it('matches the server’s links when either side spells the base differently', () => {
    // A trailing slash on either base, as the server would build it (`${apiUrl}/media/:id`).
    expect(mediaIdOn(OURS, `${API}/`)).toBe(ID);
    expect(mediaIdOn(`${API}/media/${ID}`, `${API}//`)).toBe(ID);
    expect(mediaIdOn(`${API}//media/${ID}`, API)).toBe(ID);
    // Scheme and host case, and the default port, don't change the origin.
    expect(mediaIdOn(`HTTPS://API.Example.test/api/media/${ID}`, API)).toBe(ID);
    expect(mediaIdOn(`https://api.example.test:443/api/media/${ID}`, API)).toBe(ID);
    expect(mediaIdOn(`http://localhost:3000/media/${ID}`, 'http://localhost:3000/')).toBe(ID);
  });

  it('still refuses another origin or path prefix', () => {
    expect(mediaIdOn(`http://api.example.test/api/media/${ID}`, API)).toBeNull();
    expect(mediaIdOn(`https://api.example.test:8443/api/media/${ID}`, API)).toBeNull();
    expect(mediaIdOn(`https://api.example.test/media/${ID}`, API)).toBeNull();
    expect(mediaIdOn(`https://api.example.test/api2/media/${ID}`, API)).toBeNull();
    expect(mediaIdOn(`https://api.example.test/api/x/media/${ID}`, API)).toBeNull();
    expect(mediaIdOn(`${API}/media/${ID}#x`, API)).toBeNull();
    expect(mediaIdOn(`${API}/media/${ID}/`, API)).toBeNull();
    expect(mediaIdOn(`/api/media/${ID}`, API)).toBeNull();
    expect(mediaIdOn(OURS, 'not a url')).toBeNull();
  });
});

describe('resolveImageSource', () => {
  it('never puts the session on an image request', async () => {
    const d = deps(COOKIE);
    const source = await resolveImageSource(OURS, d);
    // The native session fetches a bucket link through the API; the image loads with no session.
    expect(d.link).toHaveBeenCalledWith(ID, { fresh: false, session: COOKIE });
    expect(source).toEqual({ uri: 'https://bucket.example.test/files/x?sig=1' });
    expect(JSON.stringify(source)).not.toContain('secret');
  });

  it('leaves other hosts and cookie sessions alone', async () => {
    const native = deps(COOKIE);
    expect(await resolveImageSource('https://cdn.example.test/a.jpg', native)).toEqual({
      uri: 'https://cdn.example.test/a.jpg',
    });
    expect(native.session).not.toHaveBeenCalled();
    expect(native.link).not.toHaveBeenCalled();
    // On the web (or the mock's cookie) the platform carries the session to our own link.
    const web = deps(null);
    expect(await resolveImageSource(OURS, web)).toEqual({ uri: OURS });
    expect(web.link).not.toHaveBeenCalled();
  });

  it('shows nothing when the link can’t be had', async () => {
    const d = deps(COOKIE);
    d.link.mockRejectedValueOnce(new Error('404'));
    expect(await resolveImageSource(OURS, d)).toBeNull();
    expect(await resolveImageSource(null, d)).toBeNull();
  });
});

describe('initialImageSource', () => {
  it('shows other images at once (avatars, data-URL card photos) and waits only for our files', () => {
    expect(initialImageSource('https://cdn.example.test/me.jpg', API)).toEqual({
      uri: 'https://cdn.example.test/me.jpg',
    });
    expect(initialImageSource('data:image/jpeg;base64,AAAA', API)).toEqual({
      uri: 'data:image/jpeg;base64,AAAA',
    });
    expect(initialImageSource(OURS, API)).toBeNull();
    expect(initialImageSource(null, API)).toBeNull();
    expect(initialImageSource('', API)).toBeNull();
  });
});

describe('resolveImageSource with fresh', () => {
  it('asks for a fresh link when the last one failed to load', async () => {
    const d = deps(COOKIE);
    await resolveImageSource(OURS, d, { fresh: true });
    expect(d.link).toHaveBeenCalledWith(ID, { fresh: true, session: COOKIE });
  });
});

describe('createLinkCache', () => {
  const T0 = Date.parse('2026-12-07T12:00:00Z');
  const setup = () => {
    let now = T0;
    let n = 0;
    const fetchLink = vi.fn<LinkCacheDeps['fetchLink']>(async () => {
      n += 1;
      // Links last 60 seconds, like the API's.
      return {
        url: `https://bucket.example.test/x?sig=${n}`,
        expiresAt: new Date(now + 60_000).toISOString(),
      };
    });
    const cache = createLinkCache({ fetchLink, now: () => now, marginMs: 10_000 });
    return { cache, fetchLink, advance: (ms: number) => (now += ms) };
  };

  it('reuses a link until shortly before it expires', async () => {
    const { cache, fetchLink, advance } = setup();
    expect((await cache.get(ID)).url).toMatch(/sig=1$/);
    advance(49_000);
    expect((await cache.get(ID)).url).toMatch(/sig=1$/);
    expect(fetchLink).toHaveBeenCalledTimes(1);
    // Within 10 seconds of expiry: a new link.
    advance(1_000);
    expect((await cache.get(ID)).url).toMatch(/sig=2$/);
    expect(fetchLink).toHaveBeenCalledTimes(2);
  });

  it('shares one request between images asking at once, and keeps files apart', async () => {
    const { cache, fetchLink } = setup();
    const OTHER = '00000000-0000-4000-8000-000000000456';
    const [a, b, c] = await Promise.all([cache.get(ID), cache.get(ID), cache.get(OTHER)]);
    expect(a).toBe(b);
    expect(c.url).not.toBe(a.url);
    expect(fetchLink).toHaveBeenCalledTimes(2);
  });

  it('fetches again when asked for a fresh link', async () => {
    const { cache, fetchLink } = setup();
    await cache.get(ID);
    expect((await cache.get(ID, { fresh: true })).url).toMatch(/sig=2$/);
    expect((await cache.get(ID)).url).toMatch(/sig=2$/);
    expect(fetchLink).toHaveBeenCalledTimes(2);
  });

  it('forgets a failed request, so the next image asks again', async () => {
    const { cache, fetchLink } = setup();
    fetchLink.mockRejectedValueOnce(new Error('404'));
    await expect(cache.get(ID)).rejects.toThrow('404');
    expect((await cache.get(ID)).url).toMatch(/sig=1$/);
    expect(fetchLink).toHaveBeenCalledTimes(2);
  });

  const A = { cookie: 'ti.session_token=secret-a' };
  const B = { cookie: 'ti.session_token=secret-b' };

  it('never hands one session’s link to another', async () => {
    const { cache, fetchLink } = setup();
    const mine = await cache.get(ID, { session: A });
    const theirs = await cache.get(ID, { session: B });
    expect(theirs.url).not.toBe(mine.url);
    expect((await cache.get(ID, { session: A })).url).toBe(mine.url);
    expect(fetchLink).toHaveBeenCalledTimes(2);
  });

  it('asks with exactly the session it keeps the link under', async () => {
    const { cache, fetchLink } = setup();
    await cache.get(ID, { session: A });
    await cache.get(ID, { session: B, fresh: true });
    expect(fetchLink.mock.calls).toEqual([
      [ID, A],
      [ID, B],
    ]);
  });

  it('keeps no session token in its keys', async () => {
    const { cache } = setup();
    await cache.get(ID, { session: A });
    expect(cache.keys()).toHaveLength(1);
    expect(cache.keys().join()).not.toContain('secret');
  });

  it('drops expired links when it is next read, and everything on sign-out', async () => {
    const { cache, advance } = setup();
    const OTHER = '00000000-0000-4000-8000-000000000456';
    await cache.get(ID, { session: A });
    await cache.get(OTHER, { session: A });
    expect(cache.keys()).toHaveLength(2);
    advance(60_000);
    await cache.get(ID, { session: A });
    // OTHER's link expired and was swept; ID has a new one.
    expect(cache.keys()).toHaveLength(1);
    cache.clear();
    expect(cache.keys()).toHaveLength(0);
  });

  it('does not keep a link without a usable expiry', async () => {
    const { cache, fetchLink } = setup();
    fetchLink.mockResolvedValueOnce({
      url: 'https://bucket.example.test/x?sig=odd',
      expiresAt: 'soon',
    });
    await cache.get(ID);
    await cache.get(ID);
    expect(fetchLink).toHaveBeenCalledTimes(2);
  });
});
