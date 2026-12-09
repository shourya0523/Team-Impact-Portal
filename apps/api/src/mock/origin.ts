import { AsyncLocalStorage } from 'node:async_hooks';
import type { FastifyRequest } from 'fastify';

/**
 * The mock API's own origin as the current request reached it (`http://192.168.x.y:3000` from a
 * phone, `http://localhost:3000` from the browser), so links to stored files are built when a
 * response is made, never stored. The real API uses its configured `API_URL` instead.
 */
const current = new AsyncLocalStorage<string>();

export const originOf = (request: FastifyRequest) => `${request.protocol}://${request.host}`;

/** Runs the rest of `request` with its origin known (an `onRequest` hook). */
export const withOrigin = (request: FastifyRequest, done: () => void) =>
  current.run(originOf(request), done);

/** The mock's link to a stored file (`GET /media/:id`), for the current request. */
export const mockMediaUrl = (mediaId: string) =>
  `${current.getStore() ?? 'http://localhost'}/media/${mediaId}`;
