import { describe, expect, it, vi } from 'vitest';
import { initialImageSource, mediaIdOn, resolveImageSource } from './media';

const API = 'https://api.example.test/api';
const ID = '00000000-0000-4000-8000-000000000123';
const OURS = `${API}/media/${ID}`;
const COOKIE = { cookie: 'ti.session_token=secret' };

const deps = (session: Record<string, string> | null) => ({
  apiUrl: API,
  session: vi.fn(async () => session),
  link: vi.fn(async () => ({ url: 'https://bucket.example.test/files/x?sig=1' })),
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
    expect(d.link).toHaveBeenCalledWith(ID);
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
