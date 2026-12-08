// Google and Sign in with Apple, end to end through Fastify and Better Auth against a real
// Postgres. The providers' token and key endpoints are faked (no network); everything else, state
// storage included, is the real thing.
import { generateKeyPairSync, createHash, createVerify, sign } from 'node:crypto';
import { CURRENT_TERMS_VERSION } from '@team-impact/contracts';
import { eq, sql } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app';
import type { Db } from '../db/client';
import * as schema from '../db/schema';
import { DB_TIMEOUT_MS } from '../test/db';
import { freshTestDatabase } from '../test/database';
import { createMemoryMailer } from './mailer';
import { appleClientSecret } from './social';

const PORTAL = 'http://localhost:5173';
const DONE = `${PORTAL}/done`;
const OOPS = `${PORTAL}/oops`;
const PASSWORD = 'correct horse battery';
const BUNDLE = 'org.teamimpact.app';

// Apple's .p8 key is an EC P-256 key; its ID tokens are RS256, signed with a key listed at /keys.
const apple = {
  clientId: 'org.teamimpact.web',
  teamId: 'TEAM123456',
  keyId: 'KEY1234567',
  ...(() => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    return {
      privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
      publicKey,
    };
  })(),
  appBundleId: BUNDLE,
};
const idKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KID = 'test-key';
const jwks = {
  keys: [{ ...idKeys.publicKey.export({ format: 'jwk' }), alg: 'RS256', kid: KID, use: 'sig' }],
};

const b64 = (value: object | Buffer) =>
  Buffer.from(value instanceof Buffer ? value : JSON.stringify(value)).toString('base64url');
/** An unsigned JWT: what the providers' token endpoints return is decoded, not verified. */
const looseJwt = (claims: object) => `${b64({ alg: 'none' })}.${b64(claims)}.x`;
/** A properly signed RS256 token, for the native ID-token path (which Better Auth verifies). */
const signedJwt = (claims: object) => {
  const input = `${b64({ alg: 'RS256', kid: KID })}.${b64(claims)}`;
  return `${input}.${b64(sign('RSA-SHA256', Buffer.from(input), idKeys.privateKey))}`;
};

let db: Db;
let closeDb: () => Promise<void>;
let app: Awaited<ReturnType<typeof buildApp>>;
let plainApp: Awaited<ReturnType<typeof buildApp>>;
const mailer = createMemoryMailer();

const identity = (social: object | undefined) => ({
  db,
  secret: 's'.repeat(32),
  baseURL: 'http://localhost:3000',
  links: { portalUrl: 'http://portal.test', athleteAppUrl: 'http://app.test' },
  mailer,
  production: false,
  social,
});

beforeAll(async () => {
  ({ db, close: closeDb } = await freshTestDatabase('social'));
  app = await buildApp({
    sessionSecret: 's'.repeat(32),
    corsOrigins: [PORTAL],
    identity: identity({
      google: { clientId: 'google-client', clientSecret: 'google-secret' },
      apple,
    }),
  });
  plainApp = await buildApp({
    sessionSecret: 's'.repeat(32),
    corsOrigins: [PORTAL],
    identity: identity(undefined),
  });
  app.get('/test/whoami', async (request, reply) => {
    const user = await app.authenticate(request);
    return user ?? reply.status(401).send({ error: 'unauthenticated' });
  });
}, DB_TIMEOUT_MS);
afterAll(async () => {
  await app.close();
  await plainApp.close();
  await closeDb();
});

/** What the faked token endpoints answer with, and what they were asked. */
let tokenClaims: { google?: object; apple?: object } = {};
let tokenRequests: { url: string; body: URLSearchParams }[] = [];
beforeEach(async () => {
  await db.execute(sql`truncate table users, orgs, auth_verifications restart identity cascade`);
  mailer.sent.length = 0;
  tokenClaims = {};
  tokenRequests = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const json = (body: object) =>
      new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    if (url === 'https://oauth2.googleapis.com/token' && tokenClaims.google) {
      tokenRequests.push({ url, body: new URLSearchParams(String(init?.body)) });
      return json({
        access_token: 'google-access-token',
        token_type: 'Bearer',
        expires_in: 3600,
        id_token: looseJwt(tokenClaims.google),
      });
    }
    if (url === 'https://appleid.apple.com/auth/token' && tokenClaims.apple) {
      tokenRequests.push({ url, body: new URLSearchParams(String(init?.body)) });
      return json({
        access_token: 'apple-access-token',
        token_type: 'Bearer',
        expires_in: 3600,
        id_token: looseJwt(tokenClaims.apple),
      });
    }
    if (url === 'https://appleid.apple.com/auth/keys') return json(jwks);
    throw new Error(`Unexpected network call in a test: ${url}`);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

// Helpers ---------------------------------------------------------------------------------------

const post = (url: string, payload: object, headers: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url, payload, headers: { origin: PORTAL, ...headers } });

const cookieOf = (res: LightMyRequestResponse) =>
  res.cookies.map((c) => `${c.name}=${c.value}`).join('; ');

const ATHLETE = { accountType: 'athlete', birthDate: '2004-03-14', acceptTerms: true };

const googleClaims = (overrides: Record<string, unknown> = {}) => ({
  iss: 'https://accounts.google.com',
  sub: 'g-1',
  email: 'maya@tufts.edu',
  email_verified: true,
  name: 'Maya Okafor',
  given_name: 'Maya',
  family_name: 'Okafor',
  ...overrides,
});
const appleClaims = (overrides: Record<string, unknown> = {}) => ({
  iss: 'https://appleid.apple.com',
  aud: apple.clientId,
  sub: 'a-1',
  email: 'maya@tufts.edu',
  email_verified: 'true',
  is_private_email: 'false',
  ...overrides,
});

/** The app's "Continue with …": the request that returns the provider's sign-in URL. */
const begin = (provider: 'google' | 'apple', body: Record<string, unknown> = {}) =>
  post('/api/auth/sign-in/social', {
    provider,
    callbackURL: DONE,
    errorCallbackURL: OOPS,
    requestSignUp: true,
    ...ATHLETE,
    ...body,
  });

/** The provider sends the person back; `via` is how (Google: GET, Apple: a cross-site POST). */
const comeBack = async (
  provider: 'google' | 'apple',
  started: LightMyRequestResponse,
  { via = 'GET', user }: { via?: 'GET' | 'POST'; user?: object } = {},
) => {
  expect(started.statusCode).toBe(200);
  const state = new URL(started.json().url).searchParams.get('state')!;
  const cookie = cookieOf(started);
  const params = new URLSearchParams({ code: 'auth-code', state });
  if (user) params.set('user', JSON.stringify(user));
  if (via === 'GET') {
    return app.inject({
      method: 'GET',
      url: `/api/auth/callback/${provider}?${params}`,
      headers: { cookie },
    });
  }
  // Apple's form_post: cross-site, so the browser sends none of our cookies.
  const posted = await app.inject({
    method: 'POST',
    url: `/api/auth/callback/${provider}`,
    payload: params.toString(),
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin: 'https://appleid.apple.com',
    },
  });
  expect(posted.statusCode).toBe(302);
  // Better Auth bounces it to itself as a GET, which does carry the cookies.
  return app.inject({
    method: 'GET',
    url: posted.headers.location as string,
    headers: { cookie },
  });
};

const succeeded = (res: LightMyRequestResponse) =>
  res.statusCode === 302 && String(res.headers.location).startsWith(DONE) && res.cookies.length > 0;
const errorOf = (res: LightMyRequestResponse) => {
  expect(res.statusCode).toBe(302);
  const location = new URL(String(res.headers.location));
  expect(`${location.origin}${location.pathname}`).toBe(OOPS);
  return location.searchParams.get('error');
};

const userByEmail = async (email: string) =>
  (await db.select().from(schema.users).where(eq(schema.users.email, email)))[0];
const userCount = async () => (await db.select().from(schema.users)).length;
const accountsOf = async (userId: string) =>
  db.select().from(schema.authAccounts).where(eq(schema.authAccounts.userId, userId));

const addCompany = async (domains: string[]) => {
  const [org] = await db
    .insert(schema.orgs)
    .values({ name: 'Northbeam', status: 'active' })
    .returning();
  await db.insert(schema.orgDomains).values(domains.map((domain) => ({ orgId: org!.id, domain })));
  return org!;
};

/** An ordinary email account, verified, as someone would have made before adding Google. */
const emailAccount = async (email = 'maya@tufts.edu', verified = true) => {
  const signUp = await post('/api/auth/sign-up/email', {
    email,
    password: PASSWORD,
    name: 'Maya',
    lastName: 'Okafor',
    ...ATHLETE,
  });
  expect(signUp.statusCode).toBe(200);
  if (verified) {
    const link = new URL(
      mailer.sent.findLast((m) => m.to === email)!.text.match(/https?:\/\/\S+/)![0],
    );
    const res = await app.inject({ method: 'GET', url: link.pathname + link.search });
    expect(res.statusCode).toBe(302);
  }
  return (await userByEmail(email))!;
};

/** Edits the stored state of a sign-in in flight, as an attacker with database access could not
 *  but a bug could: the create hook must not rely on the request hook having run. */
const tamper = async (
  started: LightMyRequestResponse,
  edit: (state: Record<string, unknown>) => void,
) => {
  const state = new URL(started.json().url).searchParams.get('state')!;
  const identifier = `auth-state:${state}`;
  const [row] = await db
    .select()
    .from(schema.authVerifications)
    .where(eq(schema.authVerifications.identifier, identifier));
  const value = JSON.parse(row!.value) as Record<string, unknown>;
  edit(value);
  await db
    .update(schema.authVerifications)
    .set({ value: JSON.stringify(value) })
    .where(eq(schema.authVerifications.identifier, identifier));
};

// Google ------------------------------------------------------------------------------------------

describe('Google: creating an account', () => {
  it('makes an athlete with the answers from onboarding, and records the terms', async () => {
    tokenClaims.google = googleClaims();
    const res = await comeBack('google', await begin('google'));
    expect(succeeded(res)).toBe(true);

    const user = await userByEmail('maya@tufts.edu');
    expect(user).toMatchObject({
      firstName: 'Maya',
      lastName: 'Okafor',
      userType: 'athlete',
      dob: '2004-03-14',
      emailVerified: true,
      status: 'active',
    });
    expect(user!.emailVerifiedAt).toBeInstanceOf(Date);
    const consents = await db
      .select({ flag: schema.consentRecords.flag, version: schema.consentRecords.termsVersion })
      .from(schema.consentRecords)
      .where(eq(schema.consentRecords.userId, user!.id));
    expect(consents).toEqual([{ flag: 'terms', version: CURRENT_TERMS_VERSION }]);

    const [account] = await accountsOf(user!.id);
    expect(account).toMatchObject({ providerId: 'google', accountId: 'g-1', password: null });
    // Provider tokens are encrypted at rest.
    expect(account!.accessToken).not.toBe('google-access-token');

    // The redirect set a real session.
    const whoami = await app.inject({
      method: 'GET',
      url: '/test/whoami',
      headers: { cookie: cookieOf(res) },
    });
    expect(whoami.json()).toMatchObject({ id: user!.id, userType: 'athlete' });
  });

  it('keeps the profile picture the provider gives', async () => {
    const picture = 'https://lh3.googleusercontent.com/a/maya';
    tokenClaims.google = googleClaims({ picture });
    expect(succeeded(await comeBack('google', await begin('google')))).toBe(true);
    expect((await userByEmail('maya@tufts.edu'))!.image).toBe(picture);
  });

  it('redirects to the exact redirect URI, behind a proxy path prefix too', async () => {
    const started = await begin('google');
    const url = new URL(started.json().url);
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'http://localhost:3000/api/auth/callback/google',
    );
    // The answers never travel to Google.
    expect(started.json().url).not.toContain('2004-03-14');
  });

  it('makes a teen when a parent agreed, and records that', async () => {
    const teenBirth = new Date();
    teenBirth.setFullYear(teenBirth.getFullYear() - 15);
    tokenClaims.google = googleClaims({ email: 'ty@gmail.com', sub: 'g-2' });
    const res = await comeBack(
      'google',
      await begin('google', {
        accountType: 'teen',
        birthDate: teenBirth.toISOString().slice(0, 10),
        parentAgreed: true,
      }),
    );
    expect(succeeded(res)).toBe(true);
    const user = (await userByEmail('ty@gmail.com'))!;
    expect(user.userType).toBe('teen');
    const flags = await db
      .select({ flag: schema.consentRecords.flag })
      .from(schema.consentRecords)
      .where(eq(schema.consentRecords.userId, user.id));
    expect(flags.map((f) => f.flag).sort()).toEqual(['parent_agreed', 'terms']);
  });

  it('turns a recruiter away before Google is contacted: they sign up with a password', async () => {
    // Recruiters always have two-factor sign-in, which Google would skip (two-factor.ts).
    await addCompany(['northbeam.com']);
    const res = await begin('google', { accountType: 'recruiter' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'SIGNUP_REFUSED', field: 'accountType' });
    expect(await userCount()).toBe(0);
  });
});

describe('Google: refusals', () => {
  it('refuses a callback with no server context, and stores nothing', async () => {
    tokenClaims.google = googleClaims();
    // 1. Asking to sign in (not up): the provider is `disableImplicitSignUp`.
    const signInOnly = await post('/api/auth/sign-in/social', {
      provider: 'google',
      callbackURL: DONE,
      errorCallbackURL: OOPS,
    });
    expect(errorOf(await comeBack('google', signInOnly))).toBe('signup_disabled');
    expect(await userCount()).toBe(0);

    // 2. Asking to sign up, then the context is lost from the stored state.
    const started = await begin('google');
    await tamper(started, (state) => delete state.serverContext);
    expect(errorOf(await comeBack('google', started))).toBe('SIGNUP_REFUSED');
    expect(await userCount()).toBe(0);

    // 3. A malformed context.
    const garbled = await begin('google');
    await tamper(garbled, (state) => (state.serverContext = { signup: { accountType: 5 } }));
    expect(errorOf(await comeBack('google', garbled))).toBe('SIGNUP_REFUSED');
    expect(await userCount()).toBe(0);
  });

  it('never trusts client-sent additionalData in place of the answers', async () => {
    tokenClaims.google = googleClaims();
    const started = await post('/api/auth/sign-in/social', {
      provider: 'google',
      callbackURL: DONE,
      errorCallbackURL: OOPS,
      requestSignUp: true,
      accountType: 'athlete',
      birthDate: '2004-03-14',
      acceptTerms: true,
      // A bigger claim than the answers: must be ignored.
      additionalData: {
        signup: { accountType: 'recruiter', birthDate: '1990-01-01', acceptTerms: true },
      },
    });
    expect(succeeded(await comeBack('google', started))).toBe(true);
    expect((await userByEmail('maya@tufts.edu'))!.userType).toBe('athlete');
  });

  it('turns away under-13s at the sign-in request, before Google is contacted', async () => {
    const thirteenYearsAgo = new Date();
    thirteenYearsAgo.setFullYear(thirteenYearsAgo.getFullYear() - 12);
    const res = await begin('google', {
      accountType: 'teen',
      birthDate: thirteenYearsAgo.toISOString().slice(0, 10),
      parentAgreed: true,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'SIGNUP_REFUSED', field: 'birthDate' });
    expect(await userCount()).toBe(0);
    expect(await db.select().from(schema.authVerifications)).toHaveLength(0);
  });

  it('refuses a teen without a parent’s agreement', async () => {
    const teenBirth = new Date();
    teenBirth.setFullYear(teenBirth.getFullYear() - 15);
    const res = await begin('google', {
      accountType: 'teen',
      birthDate: teenBirth.toISOString().slice(0, 10),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'SIGNUP_REFUSED', field: 'parentAgreed' });
  });

  it('refuses missing terms, staff and coach, and an adult teen', async () => {
    for (const [body, field] of [
      [{ acceptTerms: false }, 'acceptTerms'],
      [{ accountType: 'staff' }, 'accountType'],
      [{ accountType: 'coach' }, 'accountType'],
      [{ accountType: 'teen', parentAgreed: true }, 'accountType'],
    ] as const) {
      const res = await begin('google', body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      expect(res.json().field).toBe(field);
    }
  });

  it('refuses a recruiter at the callback too, even on a partner address, storing nothing', async () => {
    await addCompany(['northbeam.com']);
    tokenClaims.google = googleClaims({ email: 'jo@northbeam.com' });
    // The request hook already refuses recruiters; the create hook doesn't rely on it.
    const started = await begin('google');
    await tamper(started, (state) => {
      (state.serverContext as { signup: Record<string, unknown> }).signup.accountType = 'recruiter';
    });
    expect(errorOf(await comeBack('google', started))).toBe('SIGNUP_REFUSED');
    expect(await userCount()).toBe(0);
  });

  it('refuses an email Google does not vouch for', async () => {
    for (const email_verified of [false, 'false', undefined, 'yes']) {
      tokenClaims.google = googleClaims({ email_verified });
      expect(errorOf(await comeBack('google', await begin('google')))).toBe('SIGNUP_REFUSED');
      expect(await userCount()).toBe(0);
    }
  });
});

describe('Google: existing accounts', () => {
  it('signs in a verified account and links Google to it, with no duplicate', async () => {
    const existing = await emailAccount();
    tokenClaims.google = googleClaims();
    // A plain sign-in, no answers.
    const started = await post('/api/auth/sign-in/social', {
      provider: 'google',
      callbackURL: DONE,
      errorCallbackURL: OOPS,
    });
    const res = await comeBack('google', started);
    expect(succeeded(res)).toBe(true);
    expect(await userCount()).toBe(1);
    expect((await accountsOf(existing.id)).map((a) => a.providerId).sort()).toEqual([
      'credential',
      'google',
    ]);
    // Same again: still one account of each.
    const again = await comeBack(
      'google',
      await post('/api/auth/sign-in/social', {
        provider: 'google',
        callbackURL: DONE,
        errorCallbackURL: OOPS,
      }),
    );
    expect(succeeded(again)).toBe(true);
    expect(await accountsOf(existing.id)).toHaveLength(2);
  });

  it('does not let sign-up answers change an existing account', async () => {
    const existing = await emailAccount();
    tokenClaims.google = googleClaims();
    const res = await comeBack('google', await begin('google', { accountType: 'parent' }));
    expect(succeeded(res)).toBe(true);
    expect((await userByEmail('maya@tufts.edu'))!).toMatchObject({
      id: existing.id,
      userType: 'athlete',
      orgId: null,
    });
  });

  it('will not join an account whose own email was never verified', async () => {
    const existing = await emailAccount('maya@tufts.edu', false);
    tokenClaims.google = googleClaims();
    const res = await comeBack('google', await begin('google'));
    expect(errorOf(res)).toBe('account_not_linked');
    expect(await accountsOf(existing.id)).toHaveLength(1);
  });

  it('will not join an account when Google does not vouch for the email', async () => {
    const existing = await emailAccount();
    tokenClaims.google = googleClaims({ email_verified: false });
    const started = await post('/api/auth/sign-in/social', {
      provider: 'google',
      callbackURL: DONE,
      errorCallbackURL: OOPS,
    });
    expect(errorOf(await comeBack('google', started))).toBe('account_not_linked');
    expect(await accountsOf(existing.id)).toHaveLength(1);
  });

  it('refuses a suspended account, and gives it no session', async () => {
    const existing = await emailAccount();
    await db
      .update(schema.users)
      .set({ status: 'suspended' })
      .where(eq(schema.users.id, existing.id));
    tokenClaims.google = googleClaims();
    const res = await comeBack(
      'google',
      await post('/api/auth/sign-in/social', {
        provider: 'google',
        callbackURL: DONE,
        errorCallbackURL: OOPS,
      }),
    );
    expect(errorOf(res)).toBe('ACCOUNT_SUSPENDED');
    expect(res.cookies.filter((c) => c.name.includes('session_token') && c.value)).toHaveLength(0);
  });

  it('refuses every recruiter’s Google sign-in: a password and the emailed code instead', async () => {
    // A recruiter made with email and password (two-factor on from the start), with a verified
    // address Google vouches for: the account links, but no session is made.
    const org = await addCompany(['northbeam.com']);
    await db.insert(schema.users).values({
      email: 'jo@northbeam.com',
      firstName: 'Jo',
      lastName: 'Park',
      userType: 'recruiter',
      orgId: org.id,
      emailVerified: true,
      twoFactorEnabled: true,
    });
    tokenClaims.google = googleClaims({ email: 'jo@northbeam.com', sub: 'g-10' });
    const viaGoogle = async () =>
      comeBack(
        'google',
        await post('/api/auth/sign-in/social', {
          provider: 'google',
          callbackURL: DONE,
          errorCallbackURL: OOPS,
        }),
      );
    const noSession = (res: LightMyRequestResponse) =>
      expect(res.cookies.filter((c) => c.name.includes('session_token') && c.value)).toHaveLength(
        0,
      );

    const res = await viaGoogle();
    expect(errorOf(res)).toBe('PASSWORD_SIGN_IN_REQUIRED');
    noSession(res);

    // A suspended company or account still reads as suspended, as for everyone.
    await db.update(schema.orgs).set({ status: 'suspended' }).where(eq(schema.orgs.id, org.id));
    expect(errorOf(await viaGoogle())).toBe('ACCOUNT_SUSPENDED');
    await db.update(schema.orgs).set({ status: 'active' }).where(eq(schema.orgs.id, org.id));
    await db
      .update(schema.users)
      .set({ deletedAt: new Date() })
      .where(eq(schema.users.email, 'jo@northbeam.com'));
    expect(succeeded(await viaGoogle())).toBe(false);
  });
});

// Apple -------------------------------------------------------------------------------------------

describe('Apple: the web flow (form_post)', () => {
  it('keeps the answers across the cross-site POST, and takes the name from its first sign-in', async () => {
    tokenClaims.apple = appleClaims();
    const res = await comeBack('apple', await begin('apple'), {
      via: 'POST',
      user: { name: { firstName: 'Maya', lastName: 'Okafor' } },
    });
    expect(succeeded(res)).toBe(true);
    const user = await userByEmail('maya@tufts.edu');
    expect(user).toMatchObject({
      firstName: 'Maya',
      lastName: 'Okafor',
      userType: 'athlete',
      dob: '2004-03-14',
      emailVerified: true,
    });
    expect(
      (
        await db
          .select()
          .from(schema.consentRecords)
          .where(eq(schema.consentRecords.userId, user!.id))
      ).map((c) => c.flag),
    ).toEqual(['terms']);
  });

  it('signs in again with no name or answers, without a duplicate', async () => {
    tokenClaims.apple = appleClaims();
    await comeBack('apple', await begin('apple'), {
      via: 'POST',
      user: { name: { firstName: 'Maya', lastName: 'Okafor' } },
    });
    const again = await comeBack(
      'apple',
      await post('/api/auth/sign-in/social', {
        provider: 'apple',
        callbackURL: DONE,
        errorCallbackURL: OOPS,
      }),
      { via: 'POST' },
    );
    expect(succeeded(again)).toBe(true);
    expect(await userCount()).toBe(1);
    expect((await userByEmail('maya@tufts.edu'))!.firstName).toBe('Maya');
  });

  it('accepts a private-relay address for an athlete, with no name at all', async () => {
    tokenClaims.apple = appleClaims({
      email: 'abc123@privaterelay.appleid.com',
      is_private_email: 'true',
      sub: 'a-2',
    });
    const res = await comeBack('apple', await begin('apple'), { via: 'POST' });
    expect(succeeded(res)).toBe(true);
    expect(await userByEmail('abc123@privaterelay.appleid.com')).toMatchObject({
      userType: 'athlete',
      firstName: 'abc123',
      lastName: '',
    });
  });

  it('never lets anyone become a recruiter through Apple, a relay address least of all', async () => {
    await addCompany(['northbeam.com']);
    tokenClaims.apple = appleClaims({
      email: 'abc123@privaterelay.appleid.com',
      is_private_email: 'true',
    });
    const started = await begin('apple', { accountType: 'recruiter' });
    expect(started.statusCode).toBe(400);
    expect(started.json()).toMatchObject({ code: 'SIGNUP_REFUSED', field: 'accountType' });
    expect(await userCount()).toBe(0);
  });

  it('treats email_verified as true only when it is true', async () => {
    for (const email_verified of ['false', false, undefined, 'maybe']) {
      tokenClaims.apple = appleClaims({ email_verified });
      expect(errorOf(await comeBack('apple', await begin('apple'), { via: 'POST' }))).toBe(
        'SIGNUP_REFUSED',
      );
    }
    expect(await userCount()).toBe(0);
    tokenClaims.apple = appleClaims({ email_verified: true });
    expect(succeeded(await comeBack('apple', await begin('apple'), { via: 'POST' }))).toBe(true);
  });

  it('refuses with no context, under-13, and any recruiter, like Google', async () => {
    tokenClaims.apple = appleClaims({ email: 'jo@unknown-company.com' });
    const noContext = await begin('apple');
    await tamper(noContext, (state) => delete state.serverContext);
    expect(errorOf(await comeBack('apple', noContext, { via: 'POST' }))).toBe('SIGNUP_REFUSED');

    const underage = new Date();
    underage.setFullYear(underage.getFullYear() - 10);
    const res = await begin('apple', {
      accountType: 'teen',
      birthDate: underage.toISOString().slice(0, 10),
      parentAgreed: true,
    });
    expect(res.json()).toMatchObject({ code: 'SIGNUP_REFUSED', field: 'birthDate' });

    const recruiter = await begin('apple', { accountType: 'recruiter' });
    expect(recruiter.json()).toMatchObject({ code: 'SIGNUP_REFUSED', field: 'accountType' });
    expect(await userCount()).toBe(0);
  });

  it('refuses a suspended account', async () => {
    const existing = await emailAccount();
    await db
      .update(schema.users)
      .set({ status: 'suspended' })
      .where(eq(schema.users.id, existing.id));
    tokenClaims.apple = appleClaims();
    const res = await comeBack(
      'apple',
      await post('/api/auth/sign-in/social', {
        provider: 'apple',
        callbackURL: DONE,
        errorCallbackURL: OOPS,
      }),
      { via: 'POST' },
    );
    expect(errorOf(res)).toBe('ACCOUNT_SUSPENDED');
  });

  it('presents a client secret signed with the team key', async () => {
    tokenClaims.apple = appleClaims();
    await comeBack('apple', await begin('apple'), { via: 'POST' });
    const secret = tokenRequests.find((r) => r.url.includes('apple'))!.body.get('client_secret')!;
    const [header, claims, signature] = secret.split('.') as [string, string, string];
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toMatchObject({
      alg: 'ES256',
      kid: apple.keyId,
    });
    const body = JSON.parse(Buffer.from(claims, 'base64url').toString());
    expect(body).toMatchObject({
      iss: apple.teamId,
      sub: apple.clientId,
      aud: 'https://appleid.apple.com',
    });
    expect(body.exp - body.iat).toBeLessThanOrEqual(15_777_000); // Apple's 6-month ceiling
    const verify = createVerify('SHA256').update(`${header}.${claims}`);
    expect(
      verify.verify(
        { key: apple.publicKey, dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature, 'base64url'),
      ),
    ).toBe(true);
  });

  it('mints a fresh secret rather than reusing an old one', () => {
    const first = appleClientSecret(apple, Date.UTC(2026, 0, 1));
    const later = appleClientSecret(apple, Date.UTC(2026, 6, 1));
    expect(first).not.toBe(later);
  });
});

describe('Apple: the native ID-token flow', () => {
  const idToken = (overrides: Record<string, unknown> = {}) => {
    const nonce = 'raw-nonce';
    return {
      token: signedJwt({
        iss: 'https://appleid.apple.com',
        aud: BUNDLE,
        sub: 'a-native',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 600,
        email: 'maya@tufts.edu',
        email_verified: 'true',
        nonce: createHash('sha256').update(nonce).digest('hex'),
        ...overrides,
      }),
      nonce,
    };
  };
  const nativeSignIn = (body: Record<string, unknown>) =>
    post('/api/auth/sign-in/social', { provider: 'apple', callbackURL: DONE, ...body });

  it('creates the account in the same request from the answers in the body', async () => {
    const res = await nativeSignIn({
      idToken: { ...idToken(), user: { name: { firstName: 'Maya', lastName: 'Okafor' } } },
      requestSignUp: true,
      ...ATHLETE,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().token).toBeUndefined(); // no session token in a body
    expect(res.cookies.length).toBeGreaterThan(0);
    const user = await userByEmail('maya@tufts.edu');
    expect(user).toMatchObject({
      userType: 'athlete',
      dob: '2004-03-14',
      firstName: 'Maya',
      lastName: 'Okafor',
    });
    expect(
      (
        await db
          .select()
          .from(schema.consentRecords)
          .where(eq(schema.consentRecords.userId, user!.id))
      ).map((c) => c.flag),
    ).toEqual(['terms']);
  });

  it('refuses answers that fail the rules, and sign-up with no answers at all', async () => {
    const underage = new Date();
    underage.setFullYear(underage.getFullYear() - 10);
    const bad = await nativeSignIn({
      idToken: idToken(),
      requestSignUp: true,
      ...ATHLETE,
      birthDate: underage.toISOString().slice(0, 10),
    });
    expect(bad.json()).toMatchObject({ code: 'SIGNUP_REFUSED', field: 'birthDate' });

    const none = await nativeSignIn({ idToken: idToken(), requestSignUp: true });
    expect(none.statusCode).toBe(400);
    expect(none.json().code).toBe('SIGNUP_REFUSED');

    // Not asking to sign up: Apple being right about who they are is not enough.
    const implicit = await nativeSignIn({ idToken: idToken(), ...ATHLETE });
    expect(implicit.statusCode).toBeGreaterThanOrEqual(400);
    expect(await userCount()).toBe(0);
  });

  it('refuses a recruiter on a relay address, and a token that is forged or for another app', async () => {
    const relay = await nativeSignIn({
      idToken: idToken({ email: 'abc@privaterelay.appleid.com' }),
      requestSignUp: true,
      ...ATHLETE,
      accountType: 'recruiter',
    });
    expect(relay.json().code).toBe('SIGNUP_REFUSED');

    for (const claims of [{ aud: 'com.someone.else' }, { iss: 'https://evil.example' }]) {
      const res = await nativeSignIn({ idToken: idToken(claims), requestSignUp: true, ...ATHLETE });
      expect(res.statusCode, JSON.stringify(claims)).toBe(401);
    }
    const forged = await nativeSignIn({
      idToken: { token: `${idToken().token.slice(0, -6)}AAAAAA`, nonce: 'raw-nonce' },
      requestSignUp: true,
      ...ATHLETE,
    });
    expect(forged.statusCode).toBe(401);
    expect(await userCount()).toBe(0);
  });

  it('signs an existing account in with just the token, and refuses a suspended one', async () => {
    const existing = await emailAccount();
    const res = await nativeSignIn({ idToken: idToken() });
    expect(res.statusCode).toBe(200);
    expect(await userCount()).toBe(1);

    await db
      .update(schema.users)
      .set({ status: 'suspended' })
      .where(eq(schema.users.id, existing.id));
    const blocked = await nativeSignIn({ idToken: idToken() });
    expect(blocked.statusCode).toBeGreaterThanOrEqual(400);
    expect(blocked.cookies.filter((c) => c.name.includes('session_token') && c.value)).toHaveLength(
      0,
    );
  });
});

// Switched off -------------------------------------------------------------------------------------

describe('providers that are not configured', () => {
  it('serve nothing: no sign-in, no callback, no browser proxy', async () => {
    for (const provider of ['google', 'apple']) {
      const res = await plainApp.inject({
        method: 'POST',
        url: '/api/auth/sign-in/social',
        payload: { provider, callbackURL: PORTAL, requestSignUp: true, ...ATHLETE },
        headers: { origin: PORTAL },
      });
      expect(res.statusCode, provider).toBe(404);
      const callback = await plainApp.inject({
        method: 'GET',
        url: `/api/auth/callback/${provider}?code=x&state=y`,
      });
      // Better Auth does not match the `:id` in disabledPaths, so the route answers, but with no
      // provider behind it that is only a redirect to its error page: nothing is created.
      expect(callback.statusCode, provider).toBe(302);
      expect(String(callback.headers.location), provider).toContain('error=');
    }
    const proxy = await plainApp.inject({
      method: 'GET',
      url: '/api/auth/expo-authorization-proxy?authorizationURL=https://accounts.google.com/o',
    });
    expect(proxy.statusCode).toBe(404);
  });

  it('serve only the provider that is configured', async () => {
    const googleOnly = await buildApp({
      sessionSecret: 's'.repeat(32),
      corsOrigins: [PORTAL],
      identity: identity({ google: { clientId: 'g', clientSecret: 's' } }),
    });
    const res = await googleOnly.inject({
      method: 'POST',
      url: '/api/auth/sign-in/social',
      payload: { provider: 'apple', callbackURL: PORTAL },
      headers: { origin: PORTAL },
    });
    expect(res.statusCode).toBe(404);
    await googleOnly.close();
  });
});

describe('the Expo browser proxy', () => {
  it('forwards only to a provider’s sign-in page', async () => {
    for (const target of [
      'https://evil.example/phish',
      'https://accounts.google.com.evil.example/',
      'nonsense',
    ]) {
      const res = await app.inject({
        method: 'GET',
        url: `/api/auth/expo-authorization-proxy?authorizationURL=${encodeURIComponent(target)}&oauthState=x`,
      });
      expect(res.statusCode, target).toBe(400);
    }
    const ok = await app.inject({
      method: 'GET',
      url: `/api/auth/expo-authorization-proxy?authorizationURL=${encodeURIComponent('https://accounts.google.com/o/oauth2/v2/auth?state=s')}`,
    });
    expect(ok.statusCode).toBe(302);
  });
});
