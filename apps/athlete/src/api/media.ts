import type { MediaLink } from '@team-impact/contracts';
import { currentSessionHeaders, requestWith } from './client';
import { API_URL } from './config';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `scheme://host[:port]` (case and default port normalised) and the path of an absolute http(s)
 * URL, with runs of slashes collapsed and trailing ones dropped; null for anything else. Plain
 * string work: React Native's `URL` has not always implemented its parts.
 */
const splitUrl = (url: string): { origin: string; path: string } | null => {
  const match = /^(https?):\/\/([^/?#]+)([^?#]*)$/i.exec(url);
  if (!match) return null;
  const scheme = match[1]!.toLowerCase();
  const host = match[2]!.toLowerCase().replace(scheme === 'https' ? /:443$/ : /:80$/, '');
  const path = match[3]!.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  return { origin: `${scheme}://${host}`, path };
};

/**
 * The file id when `uri` is this API's own file link (`<apiUrl>/media/:id`), else null. The origin
 * and path prefix must be `apiUrl`'s; a trailing slash on either side (as the server's
 * `links.apiUrl` may have) doesn't matter. Anything after the id (query, fragment, more path) is
 * not ours.
 */
export const mediaIdOn = (uri: string, apiUrl: string): string | null => {
  const base = splitUrl(apiUrl);
  if (!base || /[?#]/.test(uri) || uri.endsWith('/')) return null;
  const link = splitUrl(uri);
  if (!link || link.origin !== base.origin) return null;
  const prefix = `${base.path}/media/`;
  if (!link.path.startsWith(prefix)) return null;
  const id = link.path.slice(prefix.length);
  return UUID.test(id) ? id : null;
};

/**
 * What an `<Image>` can show before anything is fetched: any image but this API's own files
 * (avatars elsewhere, data-URL card photos), which `resolveImageSource` works out. Null: wait.
 */
export const initialImageSource = (
  uri: string | null | undefined,
  apiUrl: string,
): { uri: string } | null => (uri && !mediaIdOn(uri, apiUrl) ? { uri } : null);

export interface ImageSourceDeps {
  apiUrl: string;
  /** The native session headers, or null where the platform's cookies carry the session. */
  session: () => Promise<Record<string, string> | null>;
  /**
   * `GET /media/:id/link`, sent with the session. `session` is the one just read, so a kept link is
   * only ever reused for it; `fresh` skips any kept link.
   */
  link: (
    mediaId: string,
    options: { fresh: boolean; session: Record<string, string> },
  ) => Promise<Pick<MediaLink, 'url'>>;
}

/**
 * What an `<Image>` loads for `uri`. Our own file links need the session: on the web (and the
 * mock's cookie) the platform sends it. A native session lives in a header instead, and an image
 * request carrying it would follow `GET /media/:id`'s redirect to the bucket with the session on
 * it. So natively we ask the API for the file's short-lived bucket link (`/media/:id/link`) and
 * load that with no session at all. The session never goes on an image request. Null: no image.
 * `fresh`: the last link failed to load, so don't reuse a kept one.
 */
export const resolveImageSource = async (
  uri: string | null | undefined,
  deps: ImageSourceDeps,
  { fresh = false }: { fresh?: boolean } = {},
): Promise<{ uri: string } | null> => {
  if (!uri) return null;
  const mediaId = mediaIdOn(uri, deps.apiUrl);
  if (!mediaId) return { uri };
  try {
    const session = await deps.session();
    if (!session) return { uri };
    return { uri: (await deps.link(mediaId, { fresh, session })).url };
  } catch {
    return null;
  }
};

/** How long before a link's `expiresAt` it stops being handed out, so it can still load. */
export const LINK_EXPIRY_MARGIN_MS = 10_000;

type Session = Record<string, string> | null;

export interface LinkCacheDeps {
  /** `GET /media/:id/link` sent with exactly `session`, the one the link is kept under. */
  fetchLink: (mediaId: string, session: Session) => Promise<MediaLink>;
  now?: () => number;
  marginMs?: number;
}

/**
 * A short, stable, non-secret name for a session (cyrb53, 53 bits): the cache's keys never hold the
 * token itself. Not for security on its own; it only keeps one person's links apart from the next.
 */
const sessionKey = (session: Session) => {
  if (!session) return 'none';
  const text = JSON.stringify(Object.entries(session).sort(([a], [b]) => a.localeCompare(b)));
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
};

/**
 * Bucket links by session and file id, so the same photo on many rows (an avatar down a feed) asks
 * the API once, not once per row, and a link one person was given is never reused for whoever
 * signs in next. A link is reused until `marginMs` before it expires; images asking at the same
 * time share one request; a failed request, or a link without a readable expiry, is not kept.
 * Expired links are dropped whenever the cache is read; `clear` (sign-out) drops everything.
 * `fresh` drops the kept link first (it failed to load).
 */
export const createLinkCache = ({
  fetchLink,
  now = Date.now,
  marginMs = LINK_EXPIRY_MARGIN_MS,
}: LinkCacheDeps) => {
  const kept = new Map<string, { link: Promise<MediaLink>; usableUntil: number }>();
  const get = (
    mediaId: string,
    { fresh = false, session = null }: { fresh?: boolean; session?: Session } = {},
  ) => {
    const at = now();
    for (const [k, e] of kept) if (at >= e.usableUntil) kept.delete(k);
    const key = `${sessionKey(session)}:${mediaId}`;
    const hit = kept.get(key);
    if (hit && !fresh) return hit.link;
    const entry = { link: fetchLink(mediaId, session), usableUntil: Infinity };
    kept.set(key, entry);
    entry.link.then(
      (link) => {
        const expires = Date.parse(link.expiresAt);
        if (Number.isFinite(expires)) entry.usableUntil = expires - marginMs;
        else if (kept.get(key) === entry) kept.delete(key);
      },
      () => {
        if (kept.get(key) === entry) kept.delete(key);
      },
    );
    return entry.link;
  };
  return { get, clear: () => kept.clear(), keys: () => [...kept.keys()] };
};

const links = createLinkCache({
  fetchLink: (mediaId, session) => requestWith<MediaLink>(`/media/${mediaId}/link`, session),
});

/** Forgets every kept file link (on sign-out). */
export const forgetImageLinks = () => links.clear();

/** `resolveImageSource` against this app's API, with links kept across images. */
export const imageSource = (uri: string | null | undefined, options?: { fresh?: boolean }) =>
  resolveImageSource(
    uri,
    {
      apiUrl: API_URL,
      session: currentSessionHeaders,
      link: (mediaId, { fresh, session }) => links.get(mediaId, { fresh, session }),
    },
    options,
  );
