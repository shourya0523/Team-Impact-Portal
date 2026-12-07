import type { ApiError, TrackEventRequest } from '@team-impact/contracts';
import { API_URL } from './config';

/**
 * Extra headers for every API call. On iOS and Android the real session isn't in a browser cookie
 * jar: Better Auth's Expo client keeps it in secure storage, and `./auth.ts` registers a provider
 * that sends it as a `cookie` header. Kept as a hook so this file (and its tests) never import
 * native modules. With nothing stored (signed out, or the mock API's own cookie), the platform's
 * cookie handling carries the session as before.
 */
type SessionHeaders = () => Promise<Record<string, string> | null>;
let sessionHeaders: SessionHeaders = async () => null;
export const setSessionHeaders = (provider: SessionHeaders) => {
  sessionHeaders = provider;
};

/** The native session headers right now, or null (see `setSessionHeaders`). */
export const currentSessionHeaders = () => sessionHeaders();

/** Any non-2xx response. `body` is the API's shared error shape, so forms can show `issues` inline. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiError,
  ) {
    super(body.error.message);
  }
}

/** Responses are typed by the shared contracts, not re-validated: the API already parses them. */
export const request = async <T>(path: string, init: RequestInit = {}): Promise<T> =>
  requestWith<T>(path, await sessionHeaders(), init);

/**
 * `request` with exactly `session` (already read by the caller, or null for the platform's cookie
 * jar), so whatever the caller keys on that session is what the API saw.
 */
export const requestWith = async <T>(
  path: string,
  session: Record<string, string> | null,
  init: RequestInit = {},
): Promise<T> => {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    // A stored native session goes in its own header, with the platform's cookie jar left out;
    // otherwise the browser (or the mock API's cookie on a phone) carries it.
    credentials: session ? 'omit' : 'include',
    headers: {
      // Fastify rejects an empty body sent as JSON, so only label requests that have one.
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...session,
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  const body: unknown = res.status === 204 ? undefined : await res.json();
  if (!res.ok) throw new ApiRequestError(res.status, body as ApiError);
  return body as T;
};

export const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

export const put = <T>(path: string, body: unknown) =>
  request<T>(path, { method: 'PUT', body: JSON.stringify(body) });

export type Page<T> = { items: T[]; nextCursor: string | null };

/**
 * Logs a client-side event from `TRACKED_EVENTS` in contracts; the API logs the rest itself.
 * Fire and forget: a failed log never gets in the way of the screen.
 */
export const track = (event: TrackEventRequest): void => {
  post<void>('/events', event).catch(() => undefined);
};
