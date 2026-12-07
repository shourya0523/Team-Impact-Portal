import type { MediaLink } from '@team-impact/contracts';
import { currentSessionHeaders, request } from './client';
import { API_URL } from './config';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The file id when `uri` is exactly this API's own file link (`<apiUrl>/media/:id`), else null. */
export const mediaIdOn = (uri: string, apiUrl: string): string | null => {
  const prefix = `${apiUrl}/media/`;
  if (!uri.startsWith(prefix)) return null;
  const id = uri.slice(prefix.length);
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
  /** `GET /media/:id/link`, sent with the session. */
  link: (mediaId: string) => Promise<Pick<MediaLink, 'url'>>;
}

/**
 * What an `<Image>` loads for `uri`. Our own file links need the session: on the web (and the
 * mock's cookie) the platform sends it. A native session lives in a header instead, and an image
 * request carrying it would follow `GET /media/:id`'s redirect to the bucket with the session on
 * it. So natively we ask the API for the file's short-lived bucket link (`/media/:id/link`) and
 * load that with no session at all. The session never goes on an image request. Null: no image.
 */
export const resolveImageSource = async (
  uri: string | null | undefined,
  deps: ImageSourceDeps,
): Promise<{ uri: string } | null> => {
  if (!uri) return null;
  const mediaId = mediaIdOn(uri, deps.apiUrl);
  if (!mediaId) return { uri };
  try {
    if (!(await deps.session())) return { uri };
    return { uri: (await deps.link(mediaId)).url };
  } catch {
    return null;
  }
};

/** `resolveImageSource` against this app's API. */
export const imageSource = (uri: string | null | undefined) =>
  resolveImageSource(uri, {
    apiUrl: API_URL,
    session: currentSessionHeaders,
    link: (mediaId) => request<MediaLink>(`/media/${mediaId}/link`),
  });
