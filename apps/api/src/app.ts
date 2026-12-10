import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import Fastify, { type FastifyRequest } from 'fastify';
import {
  type FeatureFlags as Flags,
  FeatureFlags,
  HealthResponse,
  TrackEventRequest,
} from '@team-impact/contracts';
import { deleteAccount } from './account-deletion';
import type { DemoAccounts } from './demo/accounts';
import { addPersonaGuard, dropDemoMail, registerDemoRoutes } from './demo/routes';
import type { Db } from './db/client';
import { isActiveUser, track } from './events-log';
import { type AuthConfig, createAuth } from './identity/auth';
import { createLogMailer, type Mailer } from './identity/mailer';
import { registerAuthRoutes } from './identity/routes';
import { type Authenticate, sessionAuth } from './identity/session';
import { type LogStream, loggerOptions } from './logging';
import { registerMockRoutes } from './mock/routes';
import { holdEverything, type Screen } from './moderation';
import type { ResumeReaderConfig } from './resume';
import { MockWorld } from './mock/world';
import { realGuards } from './routes/context';
import type { RealRouteDeps } from './routes/deps';
import { registerRealRoutes } from './routes';
import { mediaRoutes } from './routes/media';
import { startPushWorker } from './push/outbox';
import { createLogPushSender, type PushSender } from './push/sender';
import type { Storage } from './storage';
import { httpError, useZodContracts } from './zod';

export interface AppOptions {
  sessionSecret: string;
  corsOrigins: string[];
  /** Absent when `mock` is on, and in tests that don't need a database. */
  db?: Db;
  /**
   * The signed-in user's id, or null. Defaults to the Better Auth session when `identity` is set,
   * and to nobody otherwise, so database routes that need a user answer 401.
   */
  currentUserId?: (request: FastifyRequest) => Promise<string | null>;
  /** Request logging, with secrets in URLs redacted (logging.ts). A stream lets tests read it. */
  logger?: boolean | { stream: LogStream };
  /** Proxy hops to trust for the caller's IP (TRUST_PROXY). 0 when the API is reached directly. */
  trustProxy?: number;
  flags?: Flags;
  /** Serve fixture data instead of the database (MOCK_API=1). */
  mock?: boolean;
  /** How uploaded resumes are read: OCR sidecar and the optional LLM pass (TI-113). */
  resume?: ResumeReaderConfig;
  /**
   * Real sign-in (Better Auth, TI-101), when the API runs on the database. Off on the mock API,
   * which keeps its dev sign-in. Without a mailer, emails go to the log.
   */
  identity?: Omit<AuthConfig, 'mailer' | 'onMailError' | 'trustedOrigins'> &
    Partial<Pick<AuthConfig, 'mailer'>>;
  /**
   * The private uploads bucket (TI-111). With `identity` and off the mock API, it serves the upload,
   * read and takedown routes, signed in through the real session.
   */
  storage?: Storage;
  /**
   * The mock data to serve, for tests that seed it; a fresh fixture world by default. Its own flags
   * win over `flags` in the mock routes, so pass the same ones or `/config/flags` disagrees. Its
   * own screen and dev outbox setting win over `screen` and `devOutbox` too.
   */
  world?: MockWorld;
  /**
   * With `mock`: serve `/dev/outbox` and print sent email (DEV_OUTBOX=1). Off by default, since
   * the outbox hands out invite links without sign-in.
   */
  devOutbox?: boolean;
  /** Screens new content (`./moderation.ts`). Without one, everything waits for staff. */
  screen?: Screen;
  /**
   * Push sending on the real API (src/push): the sender (default: log only, nothing leaves the
   * machine) and how often the outbox worker drains (default 0: never on its own, so tests drain
   * by hand with `drainPushes`; server.ts sets it).
   */
  push?: { sender?: PushSender; intervalMs?: number };
  /**
   * Demo logins and personas on staging (DEMO_MODE=1, src/demo), beside normal sign-in. Needs
   * `identity`; never with `mock`.
   */
  demo?: { accounts: DemoAccounts };
}

declare module 'fastify' {
  interface FastifyInstance {
    /** Who a request is from: a signed-in, allowed account, or null (answer 401). */
    authenticate: Authenticate;
  }
}

/** Identity search ships on for the pilot (PRD §7). */
const DEFAULT_FLAGS: Flags = { identitySearch: true };

export const buildApp = async ({
  sessionSecret,
  corsOrigins,
  db,
  currentUserId,
  logger = false,
  trustProxy = 0,
  flags = DEFAULT_FLAGS,
  mock = false,
  resume = {},
  devOutbox = false,
  identity,
  storage,
  world,
  screen,
  push,
  demo,
}: AppOptions) => {
  if (demo && (mock || !identity))
    throw new Error('Demo mode needs the real API (identity, no mock)');
  const app = useZodContracts(
    Fastify({
      logger: loggerOptions(logger),
      // Trust the nearest `trustProxy` hops' X-Forwarded-For entries, and no further.
      trustProxy: (_address: string, hop: number) => hop < trustProxy,
    }),
  );

  // @fastify/cors only allows GET, HEAD and POST by default; the app also sends PUT, PATCH and DELETE.
  await app.register(cors, {
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
  });
  await app.register(cookie, { secret: sessionSecret });

  app.get('/health', { schema: { response: { 200: HealthResponse } } }, async () => ({
    status: 'ok' as const,
    version: process.env.APP_VERSION ?? 'dev',
  }));

  // `devSignIn` comes from how the API runs, never from the flags passed in: only the mock API has
  // passwordless sign-in, so only it tells the clients to show their dev sign-in.
  const clientFlags: Flags = { ...flags, devSignIn: mock, ...(demo ? { demo: true } : {}) };
  app.get(
    '/config/flags',
    { schema: { response: { 200: FeatureFlags } } },
    async () => clientFlags,
  );

  let authenticate: Authenticate | undefined;
  let mailer: Mailer | undefined;
  let links: RealRouteDeps['links'] | undefined;
  if (identity) {
    const base = (url: string) => url.replace(/\/+$/, '');
    links = {
      apiUrl: base(identity.baseURL),
      portalUrl: base(identity.links.portalUrl),
      athleteAppUrl: base(identity.links.athleteAppUrl),
    };
    const baseMailer = identity.mailer ?? createLogMailer(app.log);
    // Sample people (@demo.invalid) never get email.
    mailer = demo ? dropDemoMail(baseMailer, app.log) : baseMailer;
    const auth = createAuth({
      ...identity,
      demo: Boolean(demo),
      trustedOrigins: corsOrigins,
      mailer,
      onMailError: (error, message) =>
        app.log.error({ err: error, subject: message.subject }, 'Auth email failed'),
    });
    authenticate = sessionAuth(auth, identity.db);
    app.decorate('authenticate', authenticate);
    // Before the auth routes, so it covers Better Auth's as well as ours.
    if (demo) addPersonaGuard(app, authenticate);
    registerAuthRoutes(app, auth, {
      authenticate,
      apiUrl: identity.baseURL,
      ownOrigins: [
        identity.baseURL,
        identity.links.portalUrl,
        identity.links.athleteAppUrl,
        ...corsOrigins,
      ],
    });

    if (!mock) {
      /**
       * Deletes the signed-in account (PRD §9): hidden and signed out everywhere at once, erased
       * after 30 days (account-deletion.ts). Same route and answers as the mock API, so the app's
       * Delete account button works unchanged on both.
       */
      app.delete('/me', async (request, reply) => {
        const user = await authenticate!(request);
        if (!user) throw httpError(401, 'Sign in first.');
        const refusal = await deleteAccount(identity.db, user.id);
        if (refusal) throw httpError(...refusal);
        return reply.status(204).send();
      });

      if (storage) await app.register(mediaRoutes, { db: identity.db, storage, authenticate });

      if (demo) {
        registerDemoRoutes(app, {
          db: identity.db,
          auth,
          accounts: demo.accounts,
          secure: identity.production,
        });
      }
    }
  }

  const userIdOf =
    currentUserId ??
    (authenticate
      ? async (request: FastifyRequest) => (await authenticate(request))?.id ?? null
      : async () => null);

  if (mock) {
    registerMockRoutes(app, world ?? new MockWorld(flags, { devOutbox, screen }), { resume });
  } else if (db) {
    /** Client-side events. Everything else is tracked by the route that does the action. */
    app.post('/events', { schema: { body: TrackEventRequest } }, async (request, reply) => {
      const userId = await userIdOf(request);
      if (!userId) throw httpError(401, 'Sign in first.');
      if (!(await isActiveUser(db, request.body.subjectId))) throw httpError(404, 'No such user.');
      await track(db, userId, request.body);
      return reply.status(204).send();
    });

    // Every area's database routes (routes/index.ts), signed in through the real session. Areas
    // fill in their own module; nothing here changes as they are ported.
    if (authenticate && mailer && links) {
      const sender = mailer;
      // Sends stored notifications to phones, after their transactions commit (src/push/outbox.ts).
      const pushWorker = startPushWorker(db, {
        sender: push?.sender ?? createLogPushSender(app.log),
        flags,
        log: app.log,
        intervalMs: push?.intervalMs ?? 0,
      });
      app.addHook('onClose', () => pushWorker.stop());
      await registerRealRoutes(app, {
        // Like the auth emails: a failed send is logged (subject only) and never thrown.
        mailer: {
          send: (message) =>
            sender
              .send(message)
              .catch((error: unknown) =>
                app.log.error({ err: error, subject: message.subject }, 'Email failed'),
              ),
        },
        links,
        db,
        authenticate,
        guards: realGuards({ db, authenticate }),
        flags,
        screen: screen ?? holdEverything,
        resume,
        storage,
        push: pushWorker,
      });
    }
  }

  return app;
};
