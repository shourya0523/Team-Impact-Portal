// =============================================================================================
// One test suite, two backends (docs/real-api-migration.md, step 3). See ./README.md.
//
//   describeBackends(['communities'], 'communities', (b) => {
//     it('never shows teens a medical community', async () => {
//       const teen = await b.signInAs('teen');
//       expect((await teen.get(`/communities/${MEDICAL}`)).status).toBe(404);
//     });
//   });
//
// runs the block twice: on the mock (`MockWorld`) always, and on the database (PGlite with the
// real migrations, seeded from the mock's fixtures by `db/seed/fixtures.ts`) once every listed
// area is ported (./ported.ts). Both worlds start identical, with the same ids.
// =============================================================================================
import { getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { type FeatureFlags, type Role } from '@team-impact/contracts';
import { buildApp } from '../app';
import * as schema from '../db/schema';
import { fixtureRows } from '../db/seed/fixtures';
import { createMemoryMailer } from '../identity/mailer';
import { type MockUser, NEWCOMERS, SIGN_IN_AS } from '../mock/fixtures';
import { SESSION_COOKIE } from '../mock/routes/context';
import { MockWorld } from '../mock/world';
import type { Screen } from '../moderation';
import type { PushSender } from '../push/sender';
import type { Area } from '../routes';
import { createMemoryStorage } from '../storage/memory';
import type { ZodApp } from '../zod';
import { type Agent, agentFor, type Res } from './agents';
import { createTestDb, DB_TIMEOUT_MS, type TestDb } from './db';
import { isPorted } from './ported';
import { totpCode, totpKeyOf } from './totp';

export type { Agent, Res };
export type BackendName = 'mock' | 'real';

/** The seed's shared password (its hash is `DEV_PASSWORD_HASH` in db/seed/fixtures.ts). */
export const DEV_PASSWORD = 'team-impact-dev';
const PORTAL = 'http://localhost:5173';
const SECRET = 'x'.repeat(32);
const ALL_ON: FeatureFlags = { identitySearch: true };

/** Who to sign in as: a role's fixture user (`SIGN_IN_AS`), or any fixture user. */
export type Who = Role | MockUser;

export interface StartOptions {
  flags?: FeatureFlags;
  screen?: Screen;
  /** Real backend: the push sender (a fake). The worker never runs on a timer in tests. */
  push?: PushSender;
  /** Real backend: replaces the bucket's download-link signer, to make it fail. */
  presignGet?: (key: string, expiresInSeconds: number) => Promise<string>;
}

export interface SignInOptions {
  /** With a role: the fixture newcomer on no team yet (`NEWCOMERS`). */
  newcomer?: boolean;
}

/** A fresh app on one backend, starting from the fixture world. */
export interface BackendApp {
  backend: BackendName;
  app: ZodApp;
  /** Signs in on this app; the agent keeps its own cookies. */
  signInAs: (who: Who, options?: SignInOptions) => Promise<Agent>;
  /** Someone with no session. */
  anonymous: () => Agent;
  /** The mock's world (mock backend only), for tests that inspect or seed it. */
  world?: MockWorld;
  /** The database (real backend only). */
  db?: TestDb;
  /** Real backend: the in-memory bucket's objects, where a test PUTs what a client would upload. */
  bucket?: ReturnType<typeof createMemoryStorage>['objects'];
  /** Every email the real API sent, newest last (real backend only). Use `sentMail` for both. */
  mailer?: ReturnType<typeof createMemoryMailer>;
  /**
   * Real backend: authenticator keys by email. `signInAs` answers a recruiter's second step with
   * the app's code when their key is here (`setUpTwoFactor` returns it), else with the emailed code.
   */
  totpKeys?: Map<string, Buffer>;
}

/** An email either backend "sent": the mock's outbox entry or the real mailer's message. */
export interface SentMail {
  to: string;
  subject: string;
  /** The first link in the email, or null. */
  link: string | null;
}

/** Everything the app has emailed so far, oldest first, on either backend. */
export const sentMail = (app: BackendApp): SentMail[] =>
  app.world
    ? app.world.outbox.map((m) => ({ to: m.to, subject: m.subject, link: m.link }))
    : (app.mailer?.sent ?? []).map((m) => ({
        to: m.to,
        subject: m.subject,
        link: /https?:\/\/\S+|[a-z][a-z0-9+.-]*:\/\/\S+/i.exec(m.text)?.[0] ?? null,
      }));

/** The token in an invite link (`<athleteAppUrl>/invite/<token>`): its last path segment. */
export const tokenOf = (link: string | null) => link?.split('/').pop() ?? '';

/** `it`, or `it.skip`: a test's name and body. */
export type It = (name: string, fn: () => Promise<void> | void, timeout?: number) => void;

export interface Harness {
  backend: BackendName;
  /**
   * A fresh app on a fresh fixture world (the mock's world, or a reseeded database). `screen`
   * replaces the moderation screen (by default everything non-staff is held for review).
   */
  start: (options?: StartOptions) => Promise<BackendApp>;
  /** `start()` then `signInAs(who)`: the usual first line of a test. */
  signInAs: (
    who: Who,
    options?: SignInOptions & StartOptions,
  ) => Promise<Agent & { app: BackendApp }>;
  /**
   * `it` for a test that needs more areas than its block: skipped on the database until those are
   * ported too. On the mock it is plain `it`.
   */
  itNeeds: (areas: readonly Area[]) => It;
  /** `it` on the mock, skipped on the database: for mock-only behaviour (dev sign-in, …). */
  itMockOnly: It;
}

const userFor = (who: Who, newcomer: boolean): MockUser => {
  if (typeof who !== 'string') return who;
  const u = newcomer ? NEWCOMERS[who] : SIGN_IN_AS[who];
  if (!u) throw new Error(`No fixture ${newcomer ? 'newcomer' : 'user'} for ${who}`);
  return u;
};

// Mock -------------------------------------------------------------------------------------------

const mockHarness = (closeLater: (close: () => Promise<void>) => void) => ({
  start: async ({ flags = ALL_ON, screen }: StartOptions = {}): Promise<BackendApp> => {
    const world = new MockWorld(flags, { screen });
    const app = await buildApp({
      sessionSecret: SECRET,
      corsOrigins: [],
      mock: true,
      flags,
      world,
    });
    closeLater(() => app.close());
    return {
      backend: 'mock',
      app,
      world,
      anonymous: () => agentFor(app),
      signInAs: async (who, { newcomer = false } = {}) => {
        const agent = agentFor(app);
        if (typeof who === 'string') {
          // The mock's dev sign-in, as the clients use it.
          const res = await agent.post('/auth/dev-sign-in', { role: who, newcomer });
          expect(res.status, `dev sign-in as ${who}`).toBe(200);
          return agent;
        }
        // Any fixture user: the same signed cookie dev sign-in sets.
        const cookie = `${SESSION_COOKIE}=${encodeURIComponent(app.signCookie(who.id))}`;
        return agentFor(app, { cookie });
      },
    };
  },
});

// Real (database) ----------------------------------------------------------------------------------

const ALL_TABLES = (Object.values(schema) as unknown[]).filter((v): v is PgTable => is(v, PgTable));

/**
 * Sets up an authenticator app for the agent's signed-in recruiter, as the portal's settings do:
 * enable with the password, then confirm the first code. Returns the authenticator key.
 */
export const setUpTwoFactor = async (agent: Agent, password: string) => {
  const enabled = await agent.post('/api/auth/two-factor/enable', { password });
  expect(enabled.status, 'two-factor enable').toBe(200);
  const key = totpKeyOf(enabled.body.totpURI as string);
  const confirmed = await agent.post('/api/auth/two-factor/verify-totp', { code: totpCode(key) });
  expect(confirmed.status, 'two-factor confirm').toBe(200);
  return key;
};

/** Wipes every table and loads the fixture rows, as `pnpm db:seed` does. */
export const reseed = async (testDb: TestDb) => {
  const names = ALL_TABLES.map((t) => `"${getTableName(t)}"`).join(', ');
  await testDb.db.execute(sql.raw(`truncate table ${names} restart identity cascade`));
  await testDb.seed(fixtureRows());
};

const realHarness = (closeLater: (close: () => Promise<void>) => void) => {
  // One database per block, made on first use and reseeded for every app.
  let testDb: Promise<TestDb> | undefined;
  const database = () => (testDb ??= createTestDb());

  return {
    dispose: async () => {
      if (testDb) await (await testDb).close();
    },
    start: async ({
      flags = ALL_ON,
      screen,
      push,
      presignGet,
    }: StartOptions = {}): Promise<BackendApp> => {
      const db = await database();
      await reseed(db);
      const mailer = createMemoryMailer();
      const memoryStorage = createMemoryStorage();
      const app = await buildApp({
        sessionSecret: SECRET,
        corsOrigins: [PORTAL],
        db: db.db,
        flags,
        ...(screen ? { screen } : {}),
        push: { sender: push, intervalMs: 0 },
        identity: {
          db: db.db,
          secret: SECRET,
          // API_URL as on App Platform: the proxy serves this API under /api and strips it.
          baseURL: 'http://api.test/api',
          links: { portalUrl: 'http://portal.test', athleteAppUrl: 'http://app.test' },
          mailer,
          production: false,
        },
        storage: presignGet ? { ...memoryStorage.storage, presignGet } : memoryStorage.storage,
      });
      closeLater(() => app.close());
      const totpKeys = new Map<string, Buffer>();
      /** The newest sign-in code emailed to `email`. */
      const emailedCode = (email: string) => {
        const mail = mailer.sent.findLast((m) => m.to === email && /sign-in code/.test(m.subject));
        return /\b(\d{6})\b/.exec(mail?.text ?? '')?.[1];
      };
      return {
        backend: 'real',
        app,
        db,
        bucket: memoryStorage.objects,
        mailer,
        totpKeys,
        anonymous: () => agentFor(app, { origin: PORTAL }),
        // A real Better Auth session: the seeded user signs in with the seed's password, then a
        // recruiter gives the second step as the portal does: the emailed code (or their app's).
        signInAs: async (who, { newcomer = false } = {}) => {
          const u = userFor(who, newcomer);
          const agent = agentFor(app, { origin: PORTAL });
          const res = await agent.post('/api/auth/sign-in/email', {
            email: u.email,
            password: DEV_PASSWORD,
          });
          expect(res.status, `sign in as ${u.email}`).toBe(200);
          if (res.body?.twoFactorRedirect) {
            const key = totpKeys.get(u.email);
            if (key) {
              const code = await agent.post('/api/auth/two-factor/verify-totp', {
                code: totpCode(key),
              });
              expect(code.status, `authenticator code for ${u.email}`).toBe(200);
            } else {
              const sent = await agent.post('/api/auth/two-factor/send-otp', {});
              expect(sent.status, `email a code to ${u.email}`).toBe(200);
              const code = await agent.post('/api/auth/two-factor/verify-otp', {
                code: emailedCode(u.email),
              });
              expect(code.status, `emailed code for ${u.email}`).toBe(200);
            }
          }
          return agent;
        },
      };
    },
  };
};

// Blocks -----------------------------------------------------------------------------------------

/**
 * One backend's harness, for tests that only make sense on one side (the real guards, say). Call
 * `closeAll` after each test and `dispose` after the file; `describeBackends` does both.
 */
export const backendHarness = (
  backend: BackendName,
  areas: readonly Area[] = [],
): Harness & {
  closeAll: () => Promise<void>;
  dispose: () => Promise<void>;
} => {
  let open: (() => Promise<void>)[] = [];
  const closeLater = (close: () => Promise<void>) => void open.push(close);
  const impl =
    backend === 'mock'
      ? { ...mockHarness(closeLater), dispose: async () => {} }
      : realHarness(closeLater);
  return {
    backend,
    start: impl.start,
    signInAs: async (who, { flags, screen, push, ...options } = {}) => {
      const app = await impl.start({ flags, screen, push });
      return { ...(await app.signInAs(who, options)), app };
    },
    itNeeds: (more) => (backend === 'mock' || isPorted([...areas, ...more]) ? it : it.skip),
    itMockOnly: backend === 'mock' ? it : it.skip,
    closeAll: async () => {
      const closing = open;
      open = [];
      await Promise.all(closing.map((close) => close()));
    },
    dispose: impl.dispose,
  };
};

/**
 * A describe block that runs on both backends: `<title> [mock]` always, `<title> [real]` once every
 * area in `areas` is ported (./ported.ts). Each `start()` / `signInAs()` gets a fresh fixture world;
 * apps close after each test.
 */
export const describeBackends = (
  areas: Area | readonly Area[],
  title: string,
  body: (h: Harness) => void,
) => {
  const list = typeof areas === 'string' ? [areas] : areas;
  for (const backend of ['mock', 'real'] as const) {
    const runs = backend === 'mock' || isPorted(list);
    // Booting PGlite and migrating can take a while on a busy CI runner.
    const options = backend === 'real' ? { timeout: DB_TIMEOUT_MS } : {};
    (runs ? describe : describe.skip)(`${title} [${backend}]`, options, () => {
      const h = backendHarness(backend, list);
      afterEach(h.closeAll);
      afterAll(h.dispose, DB_TIMEOUT_MS);
      body(h);
    });
  }
};
