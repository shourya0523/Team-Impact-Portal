import type { ApiError, TrackEventRequest } from '@team-impact/contracts';

/** Set per build; the default reaches a local API from web and the iOS simulator. */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

/**
 * Extra headers for every API call. On iOS and Android the real session isn't in a browser cookie
 * jar: Better Auth's Expo client keeps it in secure storage, and `./auth.ts` registers a provider
 * that sends it as a `cookie` header. Kept as a hook so this file (and its tests) never import
 * native modules.
 */
type SessionHeaders = () => Promise<Record<string, string> | null>;
let sessionHeaders: SessionHeaders = async () => null;
export const setSessionHeaders = (provider: SessionHeaders) => {
  sessionHeaders = provider;
};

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
export const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const session = await sessionHeaders();
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    // A stored native session goes in its own header; otherwise the browser (or the mock API's
    // cookie on a phone) carries it.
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
