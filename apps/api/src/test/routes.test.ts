// The real API boots with every area registered, and serves every path the mock does. Fastify
// refuses to start when two areas register the same method and path, so a duplicate (say
// `/staff/recruiter-sign-ups` in both signup.ts and staff-tools.ts) fails here first.
import Fastify, { type HTTPMethods } from 'fastify';
import { afterAll, describe, expect, it } from 'vitest';
import { registerMockRoutes } from '../mock/routes';
import { MockWorld } from '../mock/world';
import { REAL_AREAS } from '../routes';
import type { RealRouteDeps } from '../routes/deps';
import { useZodContracts } from '../zod';
import { backendHarness } from './backends';
import { DB_TIMEOUT_MS } from './db';

type Route = `${HTTPMethods} ${string}`;

/** Every method and path `register` adds, in order. HEAD routes Fastify adds for GET are left out. */
const routesOf = async (register: (app: ReturnType<typeof Fastify>) => unknown) => {
  const app = Fastify();
  useZodContracts(app);
  const seen: Route[] = [];
  app.addHook('onRoute', (route) => {
    for (const method of [route.method].flat()) {
      if (method !== 'HEAD') seen.push(`${method} ${route.url}`);
    }
  });
  await register(app);
  await app.ready();
  await app.close();
  return seen;
};

/**
 * Mock-only paths: dev sign-in and tools, the mock's in-memory upload target, and the mock's own
 * sign-up. On the real API sign-up is Better Auth's (`POST /api/auth/sign-up/email`, with the age
 * gate, teen agreement and recruiter domain check in its hooks), which both clients call.
 */
const MOCK_ONLY = new Set<Route>([
  'POST /auth/dev-sign-in',
  'POST /auth/sign-up',
  'POST /auth/recruiter-sign-up',
  'GET /dev/outbox',
  'GET /dev/push',
  'PUT /mock-storage/:id',
]);

/** Not ported on purpose (docs/real-api-migration.md, "Status after integration"). */
const NOT_PORTED = new Set<Route>([
  // Recruiter sign-ups have no staff queue on the real API: a partner-domain recruiter is let in
  // once their email is verified (open product question).
  'POST /staff/recruiter-sign-ups/:id/decline',
]);

describe('the real API’s routes', () => {
  const h = backendHarness('real');
  afterAll(async () => {
    await h.closeAll();
    await h.dispose();
  }, DB_TIMEOUT_MS);

  it('registers no method and path twice across the areas', async () => {
    // Stub deps: registering only reads them when a request comes in.
    const deps = { guards: {} } as unknown as RealRouteDeps;
    const routes = await routesOf(async (app) => {
      for (const register of Object.values(REAL_AREAS)) await register(app, deps);
    });
    const twice = routes.filter((r, i) => routes.indexOf(r) !== i);
    expect(twice).toEqual([]);
  });

  it(
    'boots with every area registered and serves every path the mock does',
    async () => {
      const real = await h.start();
      await real.app.ready();
      const mock = await routesOf((app) =>
        registerMockRoutes(app, new MockWorld({ identitySearch: true, medicalCommunities: true })),
      );
      const missing = mock.filter((r) => {
        if (MOCK_ONLY.has(r) || NOT_PORTED.has(r)) return false;
        const [method, url] = r.split(' ') as [HTTPMethods, string];
        return !real.app.hasRoute({ method, url });
      });
      expect(missing).toEqual([]);
    },
    DB_TIMEOUT_MS,
  );
});
