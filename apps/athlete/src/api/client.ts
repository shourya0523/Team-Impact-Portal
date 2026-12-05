import type { ApiError, TrackEventRequest } from '@team-impact/contracts';
import { API_URL, REAL_AUTH } from './config';

/**
 * How a request carries the session. Mock mode and web use the browser's cookie. Real auth on iOS
 * and Android keeps the session in the secure store, so it goes out as a `cookie` header (see
 * `nativeSession` in auth.ts). That module is loaded on demand so the mock build and unit tests
 * never pull in the auth client.
 */
const sessionInit = async (): Promise<
  Pick<RequestInit, 'credentials'> & { headers: Record<string, string> }
> => {
  if (!REAL_AUTH) return { credentials: 'include', headers: {} };
  const { nativeSession } = await import('./auth');
  return nativeSession();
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
  const { credentials, headers: sessionHeaders } = await sessionInit();
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials,
    headers: {
      // Fastify rejects an empty body sent as JSON, so only label requests that have one.
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...sessionHeaders,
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
