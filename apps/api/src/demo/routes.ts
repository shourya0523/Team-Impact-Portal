// =============================================================================================
// Demo logins and personas on staging (DEMO_MODE=1, docs/deploy-demo.md).
//
// Staging keeps normal sign-up and sign-in for the team. Beside it:
//   1. A demo login (DEMO_ACCOUNTS) sets the signed `ti_demo` cookie: POST /demo/sign-in.
//   2. With it, the persona picker signs in as one of the sample people loaded by
//      `dist/reseed.js` (./staging-rows.ts): POST /demo/personas/:id, through ./plugin.ts.
//   3. A persona's session can't delete the account, change its password, set up two-factor or
//      use any other Better Auth route but "who am I" and sign-out, so one visitor can't break a
//      sample person for everyone (`addPersonaGuard`).
//   4. Mail to a sample person (@demo.invalid) is dropped, never sent (`dropDemoMail`).
//
// The sample people have no password, and their emails can't receive mail, so the picker is the
// only way to become one. Nothing here changes how anyone else signs in.
// =============================================================================================
import { DemoPersonasResponse, DemoSignInRequest, isDemoAccount } from '@team-impact/contracts';
import { eq } from 'drizzle-orm';
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Db } from '../db/client';
import { users } from '../db/schema';
import type { Auth } from '../identity/auth';
import type { Mailer } from '../identity/mailer';
import type { Authenticate } from '../identity/session';
import { apiError, httpError, type ZodApp } from '../zod';
import { checkDemoLogin, type DemoAccounts } from './accounts';
import { DEMO_PERSONAS, findPersona, personaList } from './personas';

export const DEMO_COOKIE = 'ti_demo';
/** A demo login lasts a working day; signing in again starts a new one. */
export const DEMO_LOGIN_HOURS = 8;
/** Demo login tries per IP per minute. */
export const DEMO_SIGN_IN_PER_MINUTE = 10;

/** Better Auth routes a persona still needs: who am I, and sign out (back to the picker). */
const AUTH_ALLOWED = new Set(['/api/auth/get-session', '/api/auth/sign-out']);
const PERSONA_IDS = new Set<string>(DEMO_PERSONAS.map((p) => p.user.id));

/** What a persona's session may not do: delete the account, or any other Better Auth route. */
export const refusedForPersona = (method: string, path: string) =>
  (path.startsWith('/api/auth/') && !AUTH_ALLOWED.has(path)) ||
  (method === 'DELETE' && path === '/me');

/**
 * Mail to a sample person is dropped (logged by subject only). Their addresses can't receive
 * mail anyway (`.invalid`); this keeps staging's SMTP provider from even trying.
 */
export const dropDemoMail = (mailer: Mailer, log: FastifyBaseLogger): Mailer => ({
  send: async (message) => {
    if (isDemoAccount(message.to)) {
      log.info({ subject: message.subject }, 'Email to a demo account dropped');
      return;
    }
    await mailer.send(message);
  },
});

/**
 * Refuses what a persona's session may not do (`refusedForPersona`), and the plugin's endpoint to
 * everyone over HTTP. Added before the auth routes (app.ts), so it covers Better Auth's too.
 */
export const addPersonaGuard = (app: FastifyInstance, authenticate: Authenticate) => {
  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0]!;
    // Never over HTTP: only the demo routes call the persona endpoint (./plugin.ts).
    if (path.startsWith('/api/auth/demo/')) {
      return reply.status(404).send(apiError('not_found', 'Not found'));
    }
    if (!request.headers.cookie || !refusedForPersona(request.method, path)) return;
    const user = await authenticate(request);
    if (user && PERSONA_IDS.has(user.id)) {
      return reply.status(403).send(apiError('demo_mode', 'That isn’t available in the demo.'));
    }
  });
};

export interface DemoOptions {
  db: Db;
  auth: Auth;
  accounts: DemoAccounts;
  /** Whether cookies need https (production). */
  secure: boolean;
}

/** The demo login's cookie value: `email|expiry ms`, signed with the session secret. */
const loginOf = (request: FastifyRequest, accounts: DemoAccounts): string | null => {
  const raw = request.cookies[DEMO_COOKIE];
  if (!raw) return null;
  const unsigned = request.unsignCookie(raw);
  if (!unsigned.valid || !unsigned.value) return null;
  const bar = unsigned.value.lastIndexOf('|');
  const email = unsigned.value.slice(0, bar);
  const expires = Number(unsigned.value.slice(bar + 1));
  // A removed login (DEMO_ACCOUNTS edited and redeployed) stops working at once.
  if (!(expires > Date.now()) || !accounts.has(email)) return null;
  return email;
};

const requireLogin = (request: FastifyRequest, accounts: DemoAccounts) => {
  const login = loginOf(request, accounts);
  if (!login) throw httpError(401, 'Sign in with your demo login first.', 'demo_login_required');
  return login;
};

/** Calls the plugin's server-only endpoint and passes its cookie on to the browser. */
const signInAs = async (
  auth: Auth,
  request: FastifyRequest,
  reply: FastifyReply,
  userId: string,
) => {
  const api = auth.api as unknown as {
    demoSignInAs: (input: {
      body: { userId: string };
      headers: Headers;
      returnHeaders: true;
    }) => Promise<{ headers: Headers; response: { userId: string } }>;
  };
  const headers = new Headers();
  if (request.headers.cookie) headers.set('cookie', request.headers.cookie);
  const { headers: out } = await api.demoSignInAs({
    body: { userId },
    headers,
    returnHeaders: true,
  });
  const cookies = out.getSetCookie();
  if (cookies.length) reply.header('set-cookie', cookies);
};

/** In-memory, per API instance, like Better Auth's own limits (one instance on App Platform). */
const perMinuteLimit = (max: number) => {
  const hits = new Map<string, number[]>();
  return (key: string) => {
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 10_000) hits.clear();
    return recent.length <= max;
  };
};

export const registerDemoRoutes = (app: ZodApp, options: DemoOptions) => {
  const { db, auth, accounts, secure } = options;
  const allow = perMinuteLimit(DEMO_SIGN_IN_PER_MINUTE);

  app.post('/demo/sign-in', { schema: { body: DemoSignInRequest } }, async (request, reply) => {
    if (!allow(request.ip)) throw httpError(429, 'Too many tries. Wait a minute and try again.');
    const email = await checkDemoLogin(accounts, request.body.email, request.body.password);
    // One answer for an unknown email and a wrong password.
    if (!email) throw httpError(401, 'That demo email and password don’t match.');
    const expires = Date.now() + DEMO_LOGIN_HOURS * 60 * 60 * 1000;
    reply.setCookie(DEMO_COOKIE, `${email}|${expires}`, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure,
      signed: true,
      maxAge: DEMO_LOGIN_HOURS * 60 * 60,
    });
    request.log.info({ demoLogin: email }, 'Demo sign-in');
    return reply.status(204).send();
  });

  /** Ends the demo login and the persona's session. */
  app.post('/demo/sign-out', async (request, reply) => {
    await auth.api.signOut({ headers: new Headers({ cookie: request.headers.cookie ?? '' }) });
    reply.clearCookie(DEMO_COOKIE, { path: '/' });
    reply.clearCookie('ti.session_token', { path: '/' });
    reply.clearCookie('__Secure-ti.session_token', { path: '/', secure: true });
    return reply.status(204).send();
  });

  app.get(
    '/demo/personas',
    { schema: { response: { 200: DemoPersonasResponse } } },
    async (request) => ({ login: requireLogin(request, accounts), personas: personaList() }),
  );

  app.post(
    '/demo/personas/:id',
    { schema: { params: z.object({ id: z.string() }) } },
    async (request, reply) => {
      const login = requireLogin(request, accounts);
      const persona = findPersona(request.params.id);
      if (!persona) throw httpError(404, 'No such persona.');
      // Only a sample person loaded by the demo seed (@demo.invalid), never a real account.
      const [row] = await db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, persona.user.id));
      if (!row || !isDemoAccount(row.email)) {
        throw httpError(404, 'The demo data isn’t loaded on this server.');
      }
      await signInAs(auth, request, reply, persona.user.id);
      request.log.info({ demoLogin: login, persona: persona.id }, 'Demo persona');
      return { client: persona.client };
    },
  );
};
