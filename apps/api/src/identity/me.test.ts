// What the clients load right after sign-in, on the real API: GET /me and the terms status
// (TI-101 follow-up, TI-107), plus sign-in and sign-out as the portal does them, and staff
// accounts made by the server (staff.ts). Against a real Postgres, like auth.test.ts.
import { CURRENT_TERMS_VERSION, Me, TermsStatus } from '@team-impact/contracts';
import { eq, sql } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import type { Db } from '../db/client';
import * as schema from '../db/schema';
import { freshTestDatabase } from '../test/database';
import { createMemoryMailer } from './mailer';
import { upsertStaff } from './staff';

const PORTAL = 'http://localhost:5173';
const PASSWORD = 'correct horse battery';

let db: Db;
let closeDb: () => Promise<void>;
let app: Awaited<ReturnType<typeof buildApp>>;
const mailer = createMemoryMailer();

beforeAll(async () => {
  ({ db, close: closeDb } = await freshTestDatabase('me'));
  app = await buildApp({
    sessionSecret: 's'.repeat(32),
    corsOrigins: [PORTAL],
    db,
    identity: {
      db,
      secret: 's'.repeat(32),
      baseURL: 'http://localhost:3000',
      links: { portalUrl: 'http://portal.test', athleteAppUrl: 'http://app.test' },
      mailer,
      production: false,
    },
  });
});
afterAll(async () => {
  await app.close();
  await closeDb();
});
beforeEach(async () => {
  await db.execute(sql`truncate table users, orgs, colleges restart identity cascade`);
  mailer.sent.length = 0;
});

// Helpers ---------------------------------------------------------------------------------------

const post = (url: string, payload?: object, cookie?: string) =>
  app.inject({
    method: 'POST',
    url,
    payload,
    headers: { origin: PORTAL, ...(cookie ? { cookie } : {}) },
  });

const get = (url: string, cookie?: string) =>
  app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });

const cookieOf = (res: LightMyRequestResponse) =>
  res.cookies.map((c) => `${c.name}=${c.value}`).join('; ');

const signUp = (email: string, overrides: Record<string, unknown> = {}) =>
  post('/api/auth/sign-up/email', {
    email,
    password: PASSWORD,
    name: 'Maya',
    lastName: 'Okafor',
    accountType: 'athlete',
    birthDate: '2004-03-14',
    acceptTerms: true,
    ...overrides,
  });

const signIn = (email: string, password = PASSWORD) =>
  post('/api/auth/sign-in/email', { email, password });

const verify = async (email: string) => {
  const link = new URL(
    mailer.sent.findLast((m) => m.to === email)!.text.match(/https?:\/\/\S+/)![0],
  );
  expect((await get(link.pathname + link.search)).statusCode).toBe(302);
};

/** Signs up, verifies and signs in: the session cookie. */
const member = async (email = 'maya@tufts.edu', overrides: Record<string, unknown> = {}) => {
  expect((await signUp(email, overrides)).statusCode).toBe(200);
  await verify(email);
  const res = await signIn(email);
  expect(res.statusCode).toBe(200);
  return cookieOf(res);
};

/**
 * A recruiter: signs up, verifies, signs in with the password and then the emailed code (every
 * recruiter has two-factor sign-in, two-factor.ts). The session cookie.
 */
const recruiter = async (email: string) => {
  expect((await signUp(email, { accountType: 'recruiter', birthDate: undefined })).statusCode).toBe(
    200,
  );
  await verify(email);
  const first = await signIn(email);
  expect(first.json()).toMatchObject({ twoFactorRedirect: true });
  const challenge = cookieOf(first);
  expect((await post('/api/auth/two-factor/send-otp', {}, challenge)).statusCode).toBe(200);
  const mail = mailer.sent.findLast((m) => m.to === email && /sign-in code/.test(m.subject))!;
  const code = /\b(\d{6})\b/.exec(mail.text)![1]!;
  const done = await post('/api/auth/two-factor/verify-otp', { code }, challenge);
  expect(done.statusCode).toBe(200);
  return cookieOf(done);
};

const userId = async (email: string) =>
  (await db.select().from(schema.users).where(eq(schema.users.email, email)))[0]!.id;

const addTeam = async (memberId: string) => {
  const [college] = await db.insert(schema.colleges).values({ name: 'Tufts' }).returning();
  const [team] = await db
    .insert(schema.teams)
    .values({ collegeId: college!.id, sport: 'Soccer', gender: 'women', displayName: 'Tufts WS' })
    .returning();
  const [community] = await db
    .insert(schema.communities)
    .values({ kind: 'team', name: 'Tufts WS', teamId: team!.id, status: 'approved' })
    .returning();
  await db
    .insert(schema.memberships)
    .values({ userId: memberId, communityId: community!.id, source: 'join_request' });
  return team!.id;
};

// GET /me ---------------------------------------------------------------------------------------

describe('GET /me', () => {
  it('answers 401 when signed out', async () => {
    const res = await get('/me');
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: { code: 'unauthenticated' } });
  });

  it('returns the signed-in account as the contract describes, without the birth date', async () => {
    const cookie = await member();
    const teamId = await addTeam(await userId('maya@tufts.edu'));

    const res = await get('/me', cookie);
    expect(res.statusCode).toBe(200);
    const me = Me.parse(res.json());
    expect(me).toMatchObject({
      firstName: 'Maya',
      lastName: 'Okafor',
      role: 'athlete',
      email: 'maya@tufts.edu',
      avatarUrl: null,
      teamIds: [teamId],
      notificationPrefs: { approvals: true, emailDigest: false },
    });
    expect(res.body).not.toContain('2004-03-14');
    expect(res.json()).not.toHaveProperty('dob');
  });

  it('refuses a suspended account on its next request', async () => {
    const cookie = await member();
    await db
      .update(schema.users)
      .set({ status: 'suspended' })
      .where(eq(schema.users.email, 'maya@tufts.edu'));
    // The mock's refusal, word for word (routes/context.ts).
    const res = await get('/me', cookie);
    expect(res.statusCode).toBe(403);
    expect(res.json().error.message).toMatch(/account is suspended/);
  });

  it('refuses a recruiter once their company is suspended', async () => {
    const [org] = await db.insert(schema.orgs).values({ name: 'Northbeam' }).returning();
    await db.insert(schema.orgDomains).values({ orgId: org!.id, domain: 'northbeam.com' });
    const cookie = await recruiter('elena@northbeam.com');
    expect((await get('/me', cookie)).json()).toMatchObject({
      role: 'recruiter',
      twoFactorEnabled: true,
      twoFactorRequired: true,
    });

    await db.update(schema.orgs).set({ status: 'suspended' }).where(eq(schema.orgs.id, org!.id));
    const res = await get('/me', cookie);
    expect(res.statusCode).toBe(403);
    expect(res.json().error.message).toMatch(/company’s access is suspended/);
  });
});

// Sign-in and sign-out, as the portal does them --------------------------------------------------

describe('sign-in and sign-out', () => {
  it('signs in with email and password, then loads /me with the cookie', async () => {
    const cookie = await member();
    expect(cookie).toContain('ti.session_token=');
    expect((await get('/me', cookie)).json()).toMatchObject({ email: 'maya@tufts.edu' });
  });

  it('answers a wrong password and an unknown email the same way', async () => {
    await member();
    const wrong = await signIn('maya@tufts.edu', 'not the password at all');
    const unknown = await signIn('nobody@tufts.edu');
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json().code).toBe('INVALID_EMAIL_OR_PASSWORD');
    expect(unknown.json()).toEqual(wrong.json());
  });

  it('ends the session on sign-out', async () => {
    const cookie = await member();
    const out = await post('/api/auth/sign-out', {}, cookie);
    expect(out.statusCode).toBe(200);
    expect((await get('/me', cookie)).statusCode).toBe(401);
  });

  it('has no passwordless dev sign-in, and says so in the flags', async () => {
    expect((await post('/auth/dev-sign-in', { role: 'staff' })).statusCode).toBe(404);
    expect((await get('/config/flags')).json()).toMatchObject({ devSignIn: false });
  });
});

// Terms (TI-107) -----------------------------------------------------------------------------------

describe('/me/terms', () => {
  it('answers 401 when signed out', async () => {
    expect((await get('/me/terms')).statusCode).toBe(401);
    expect(
      (
        await post('/me/terms', {
          acceptTerms: true,
          termsVersion: CURRENT_TERMS_VERSION,
        })
      ).statusCode,
    ).toBe(401);
  });

  it('reads the version accepted at sign-up', async () => {
    const cookie = await member();
    expect(TermsStatus.parse((await get('/me/terms', cookie)).json())).toEqual({
      current: CURRENT_TERMS_VERSION,
      accepted: CURRENT_TERMS_VERSION,
      mustAccept: false,
    });
  });

  it('asks again when the latest acceptance is an older text, and records the new one', async () => {
    const cookie = await member();
    const id = await userId('maya@tufts.edu');
    await db
      .update(schema.consentRecords)
      .set({ termsVersion: '2026-10-draft.0' })
      .where(eq(schema.consentRecords.userId, id));
    expect((await get('/me/terms', cookie)).json()).toMatchObject({
      accepted: '2026-10-draft.0',
      mustAccept: true,
    });

    const res = await post(
      '/me/terms',
      { acceptTerms: true, termsVersion: CURRENT_TERMS_VERSION },
      cookie,
    );
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ accepted: CURRENT_TERMS_VERSION, mustAccept: false });
    const rows = await db
      .select()
      .from(schema.consentRecords)
      .where(eq(schema.consentRecords.userId, id));
    expect(rows.map((r) => [r.flag, r.termsVersion])).toContainEqual([
      'terms',
      CURRENT_TERMS_VERSION,
    ]);
  });

  it('refuses a stale version', async () => {
    const cookie = await member();
    const res = await post(
      '/me/terms',
      { acceptTerms: true, termsVersion: '2026-10-draft.0' },
      cookie,
    );
    expect(res.statusCode).toBe(400);
  });

  it('has a teen confirm again that a parent agreed', async () => {
    const cookie = await member('noah@tufts.edu', {
      accountType: 'teen',
      birthDate: '2011-06-01',
      parentAgreed: true,
    });
    const body = { acceptTerms: true, termsVersion: CURRENT_TERMS_VERSION };
    expect((await post('/me/terms', body, cookie)).statusCode).toBe(400);

    expect((await post('/me/terms', { ...body, parentAgreed: true }, cookie)).statusCode).toBe(200);
    const flags = await db
      .select({ flag: schema.consentRecords.flag })
      .from(schema.consentRecords)
      .where(eq(schema.consentRecords.userId, await userId('noah@tufts.edu')));
    expect(flags.filter((f) => f.flag === 'parent_agreed')).toHaveLength(2);
  });
});

// Staff accounts (staff.ts) ------------------------------------------------------------------------

describe('staff accounts', () => {
  const staff = {
    email: 'Maya.Chen@TeamImpact.org',
    firstName: 'Maya',
    lastName: 'Chen',
    birthDate: '1990-05-01',
    password: 'a staff password!',
  };

  it('creates a verified staff account that signs in with its password', async () => {
    const result = await upsertStaff(db, staff);
    expect(result).toMatchObject({ outcome: 'created', passwordSet: true });

    const res = await signIn('maya.chen@teamimpact.org', staff.password);
    expect(res.statusCode).toBe(200);
    expect((await get('/me', cookieOf(res))).json()).toMatchObject({
      role: 'staff',
      firstName: 'Maya',
      email: 'maya.chen@teamimpact.org',
    });
    expect(mailer.sent).toHaveLength(0);
  });

  it('refuses a new account without its details or under 18', async () => {
    expect(await upsertStaff(db, { email: staff.email })).toMatchObject({ outcome: 'refused' });
    expect(await upsertStaff(db, { ...staff, birthDate: '2010-01-01' })).toMatchObject({
      outcome: 'refused',
    });
    expect(await db.select().from(schema.users)).toHaveLength(0);
  });

  it('promotes a verified account, keeps its password and ends its sessions', async () => {
    const cookie = await member('dana@tufts.edu');
    const result = await upsertStaff(db, { email: 'dana@tufts.edu' });
    expect(result).toMatchObject({ outcome: 'promoted', passwordSet: false });

    expect((await get('/me', cookie)).statusCode).toBe(401);
    const again = await signIn('dana@tufts.edu');
    expect(again.statusCode).toBe(200);
    expect((await get('/me', cookieOf(again))).json()).toMatchObject({ role: 'staff' });
  });

  it('drops a promoted recruiter’s two-factor sign-in, which staff don’t use yet', async () => {
    const [org] = await db.insert(schema.orgs).values({ name: 'Northbeam' }).returning();
    await db.insert(schema.orgDomains).values({ orgId: org!.id, domain: 'northbeam.com' });
    await recruiter('elena@northbeam.com');
    expect(await upsertStaff(db, { email: 'elena@northbeam.com' })).toMatchObject({
      outcome: 'promoted',
    });

    const res = await signIn('elena@northbeam.com');
    expect(res.json()).not.toHaveProperty('twoFactorRedirect');
    expect((await get('/me', cookieOf(res))).json()).toMatchObject({
      role: 'staff',
      twoFactorEnabled: false,
      twoFactorRequired: false,
    });
  });

  it('only takes over an unverified address with a new password', async () => {
    // Someone signed up with the address but never verified it: it may not be theirs.
    expect((await signUp('ops@teamimpact.org')).statusCode).toBe(200);
    expect(await upsertStaff(db, { email: 'ops@teamimpact.org' })).toMatchObject({
      outcome: 'refused',
    });

    const result = await upsertStaff(db, { email: 'ops@teamimpact.org', password: staff.password });
    expect(result).toMatchObject({ outcome: 'promoted', passwordSet: true });
    expect((await signIn('ops@teamimpact.org')).statusCode).toBe(401); // the old password is gone
    expect((await signIn('ops@teamimpact.org', staff.password)).statusCode).toBe(200);
  });
});
