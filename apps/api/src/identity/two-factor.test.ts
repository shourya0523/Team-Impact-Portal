// Two-factor sign-in for recruiters (./two-factor.ts), on a seeded database (PGlite) with real
// Better Auth sessions: every recruiter sign-in asks for a code emailed to their own address, or
// one from an authenticator app if they set one up. Nobody else is asked for anything.
import { eq, like, sql } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import * as schema from '../db/schema';
import { id, SIGN_IN_AS, USERS } from '../mock/fixtures';
import { type Agent, agentFor, type Res } from '../test/agents';
import {
  backendHarness,
  type BackendApp,
  describeBackends,
  DEV_PASSWORD,
  setUpTwoFactor,
} from '../test/backends';
import { DB_TIMEOUT_MS } from '../test/db';
import { totpCode, totpKeyOf } from '../test/totp';
import { CODE_ATTEMPTS, CODES_PER_HOUR, RESEND_AFTER_SECONDS } from './two-factor';

const h = backendHarness('real');
afterEach(h.closeAll);
afterAll(h.dispose, DB_TIMEOUT_MS);

const PORTAL = 'http://localhost:5173';
const ELENA = USERS.elena; // recruiter at Northbeam
const FALL_INTERNS = id(901); // Elena's company's list

/** Every recruiter-only route, and one route recruiters share with others (an athlete's card). */
const RECRUITER_ROUTES = [
  '/search/athletes',
  '/lists',
  `/lists/${FALL_INTERNS}`,
  `/cards/${USERS.jordan.id}`,
];

/** A fresh browser that signs in with the password only, and stops at whatever comes back. */
const passwordSignIn = async (app: BackendApp, email: string) => {
  const agent = agentFor(app.app, { origin: PORTAL });
  const res = await agent.post('/api/auth/sign-in/email', { email, password: DEV_PASSWORD });
  return { agent, res };
};

const hasSession = (agent: Agent) => agent.get('/me').then((r) => r.status === 200);

/** The sign-in code emails sent so far. */
const codeMails = (app: BackendApp) =>
  app.mailer!.sent.filter((m) => /sign-in code/.test(m.subject));

/** Asks for a code and returns it, read from the newest email. */
const emailCode = async (app: BackendApp, agent: Agent) => {
  const res = await agent.post('/api/auth/two-factor/send-otp', {});
  expect(res.status, 'send-otp').toBe(200);
  const mail = codeMails(app).at(-1)!;
  return /\b(\d{6})\b/.exec(mail.text)![1]!;
};

/** Moves the record of every code sent for this account back in time, past the resend wait. */
const backdateSends = (app: BackendApp, seconds: number) =>
  app.db!.db.execute(
    sql`update auth_verifications set created_at = created_at - make_interval(secs => ${seconds})
        where identifier = ${`ti-sign-in-code:${ELENA.id}`}`,
  );

const wrongCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

describe('two-factor sign-in for recruiters', { timeout: DB_TIMEOUT_MS }, () => {
  it('emails a code to the account’s own address at sign-in, and signs in with it', async () => {
    const app = await h.start();
    const { agent, res } = await passwordSignIn(app, ELENA.email);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['otp'] });
    // The password alone gets nowhere.
    expect(await hasSession(agent)).toBe(false);
    expect((await agent.get('/lists')).status).toBe(401);

    // Whatever the body says, the code goes to the account's own address.
    const sent = await agent.post('/api/auth/two-factor/send-otp', { email: 'evil@example.com' });
    expect(sent.status).toBe(200);
    const mails = codeMails(app);
    expect(mails.map((m) => m.to)).toEqual([ELENA.email]);
    const code = /\b(\d{6})\b/.exec(mails[0]!.text)![1]!;
    expect(mails[0]!.subject).toContain(code);
    expect(mails[0]!.text).toContain('10 minutes');
    expect(mails[0]!.text).not.toMatch(/https?:\/\//);
    // Stored hashed: the code isn't in the database as typed.
    const rows = await app.db!.db.select().from(schema.authVerifications);
    expect(rows.some((r) => r.value.includes(code))).toBe(false);

    const wrong = await agent.post('/api/auth/two-factor/verify-otp', { code: wrongCode(code) });
    expect(wrong.status).toBe(401);
    expect(wrong.body.code).toBe('INVALID_CODE');
    expect(await hasSession(agent)).toBe(false);

    const ok = await agent.post('/api/auth/two-factor/verify-otp', { code });
    expect(ok.status).toBe(200);
    expect(ok.text).not.toContain('"token"');
    expect((await agent.get('/me')).body).toMatchObject({
      id: ELENA.id,
      twoFactorEnabled: true,
      twoFactorRequired: true,
      authenticatorEnabled: false,
    });
    for (const url of RECRUITER_ROUTES) expect((await agent.get(url)).status, url).toBe(200);

    // A code works once.
    const again = await passwordSignIn(app, ELENA.email);
    expect(
      (await again.agent.post('/api/auth/two-factor/verify-otp', { code })).status,
    ).toBeGreaterThanOrEqual(400);
    expect(await hasSession(again.agent)).toBe(false);
  });

  it('sends no code and signs no one in without the password step first', async () => {
    const app = await h.start();
    const stranger = agentFor(app.app, { origin: PORTAL });
    expect((await stranger.post('/api/auth/two-factor/send-otp', {})).status).toBe(401);
    expect(
      (await stranger.post('/api/auth/two-factor/verify-otp', { code: '123456' })).status,
    ).toBe(401);
    expect(codeMails(app)).toHaveLength(0);
    // Nor for a signed-in session: codes are only for signing in.
    const elena = await app.signInAs(ELENA);
    const before = codeMails(app).length;
    expect((await elena.post('/api/auth/two-factor/send-otp', {})).status).toBe(401);
    expect(codeMails(app)).toHaveLength(before);
  });

  it('refuses an expired code', async () => {
    const app = await h.start();
    const { agent } = await passwordSignIn(app, ELENA.email);
    const code = await emailCode(app, agent);
    await app
      .db!.db.update(schema.authVerifications)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(like(schema.authVerifications.identifier, '2fa-otp-%'));
    const res = await agent.post('/api/auth/two-factor/verify-otp', { code });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('OTP_HAS_EXPIRED');
    expect(await hasSession(agent)).toBe(false);
  });

  it(`allows ${CODE_ATTEMPTS} tries at a code, then needs a new one`, async () => {
    const app = await h.start();
    const { agent } = await passwordSignIn(app, ELENA.email);
    const code = await emailCode(app, agent);
    for (let i = 0; i < CODE_ATTEMPTS; i++) {
      const res = await agent.post('/api/auth/two-factor/verify-otp', { code: wrongCode(code) });
      expect(res.status, `try ${i + 1}`).toBe(401);
    }
    // Even the right code is refused now.
    const spent = await agent.post('/api/auth/two-factor/verify-otp', { code });
    expect(spent.status).toBe(400);
    expect(spent.body.code).toBe('TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE');
    expect(await hasSession(agent)).toBe(false);

    await backdateSends(app, RESEND_AFTER_SECONDS + 1);
    const fresh = await emailCode(app, agent);
    expect((await agent.post('/api/auth/two-factor/verify-otp', { code: fresh })).status).toBe(200);
  });

  it('limits resends: a wait between codes, and a cap per hour', async () => {
    const app = await h.start();
    const { agent } = await passwordSignIn(app, ELENA.email);
    const first = await emailCode(app, agent);

    const soon = await agent.post('/api/auth/two-factor/send-otp', {});
    expect(soon.status).toBe(429);
    expect(soon.body.code).toBe('CODE_RESEND_TOO_SOON');
    expect(soon.body.retryAfterSeconds).toBeGreaterThan(0);
    expect(soon.body.retryAfterSeconds).toBeLessThanOrEqual(RESEND_AFTER_SECONDS);
    expect(codeMails(app)).toHaveLength(1);

    // After the wait, a new code replaces the old one.
    await backdateSends(app, RESEND_AFTER_SECONDS + 1);
    const second = await emailCode(app, agent);
    expect(codeMails(app)).toHaveLength(2);
    if (second !== first) {
      expect((await agent.post('/api/auth/two-factor/verify-otp', { code: first })).status).toBe(
        401,
      );
    }

    // Across sign-ins too: no more than CODES_PER_HOUR an hour for the account.
    for (let n = 2; n < CODES_PER_HOUR; n++) {
      await backdateSends(app, RESEND_AFTER_SECONDS + 1);
      await emailCode(app, (await passwordSignIn(app, ELENA.email)).agent);
    }
    const capped = await (
      await passwordSignIn(app, ELENA.email)
    ).agent.post('/api/auth/two-factor/send-otp', {});
    expect(capped.status).toBe(429);
    expect(capped.body.code).toBe('TOO_MANY_CODES');
    expect(codeMails(app)).toHaveLength(CODES_PER_HOUR);
  });

  it('can’t be turned off by a recruiter, nor in the database', async () => {
    const app = await h.start();
    const elena = await app.signInAs(ELENA);
    expect(
      (await elena.post('/api/auth/two-factor/disable', { password: 'wrong-password-1' })).status,
    ).toBe(400);
    expect(
      (await elena.post('/api/auth/two-factor/disable', { password: DEV_PASSWORD })).status,
    ).toBe(200);
    expect((await elena.get('/me')).body.twoFactorEnabled).toBe(true);
    expect((await passwordSignIn(app, ELENA.email)).res.body).toEqual({
      twoFactorRedirect: true,
      twoFactorMethods: ['otp'],
    });

    await expect(
      app
        .db!.db.update(schema.users)
        .set({ twoFactorEnabled: false })
        .where(eq(schema.users.id, ELENA.id)),
    ).rejects.toThrow();
  });

  it('takes an optional authenticator app, with backup codes, and falls back to email without it', async () => {
    const app = await h.start();
    const elena = await app.signInAs(ELENA);

    // The password is asked for again before anything is set up.
    expect(
      (await elena.post('/api/auth/two-factor/enable', { password: 'wrong-password-1' })).status,
    ).toBe(400);
    const enabled = await elena.post('/api/auth/two-factor/enable', { password: DEV_PASSWORD });
    expect(enabled.status).toBe(200);
    const uri = new URL(enabled.body.totpURI as string);
    expect(uri.protocol).toBe('otpauth:');
    expect(uri.searchParams.get('issuer')).toBe('Team Impact');
    expect(decodeURIComponent(uri.pathname)).toContain(ELENA.email);
    expect(enabled.body.backupCodes).toHaveLength(10);
    const backup = enabled.body.backupCodes[0] as string;

    // Not in use until a code from the app confirms it.
    expect((await elena.get('/me')).body.authenticatorEnabled).toBe(false);
    expect((await passwordSignIn(app, ELENA.email)).res.body.twoFactorMethods).toEqual(['otp']);
    const key = totpKeyOf(uri.toString());
    expect((await elena.post('/api/auth/two-factor/verify-totp', { code: '000000' })).status).toBe(
      401,
    );
    expect(
      (await elena.post('/api/auth/two-factor/verify-totp', { code: totpCode(key) })).status,
    ).toBe(200);
    expect((await elena.get('/me')).body).toMatchObject({
      twoFactorEnabled: true,
      authenticatorEnabled: true,
    });
    // Stored encrypted: neither the key nor a backup code is in the row as plain text.
    const [row] = await app.db!.db.select().from(schema.authTwoFactors);
    expect(row!.secret).not.toContain(uri.searchParams.get('secret')!);
    expect(row!.backupCodes).not.toContain(backup);

    // Sign-in offers the app as well as the emailed code.
    const viaApp = await passwordSignIn(app, ELENA.email);
    expect(viaApp.res.body).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp', 'otp'] });
    expect(
      (await viaApp.agent.post('/api/auth/two-factor/verify-totp', { code: totpCode(key) })).status,
    ).toBe(200);
    expect((await viaApp.agent.get('/lists')).status).toBe(200);

    // A backup code works once.
    const viaBackup = await passwordSignIn(app, ELENA.email);
    expect(
      (await viaBackup.agent.post('/api/auth/two-factor/verify-backup-code', { code: backup }))
        .status,
    ).toBe(200);
    const reused = await passwordSignIn(app, ELENA.email);
    expect(
      (await reused.agent.post('/api/auth/two-factor/verify-backup-code', { code: backup })).status,
    ).toBe(401);

    // Removing the app (with the password) leaves emailed codes, and no backup codes.
    const signedIn = (await passwordSignIn(app, ELENA.email)).agent;
    await signedIn.post('/api/auth/two-factor/verify-totp', { code: totpCode(key) });
    expect(
      (await signedIn.post('/api/auth/two-factor/disable', { password: DEV_PASSWORD })).status,
    ).toBe(200);
    expect((await signedIn.get('/me')).body).toMatchObject({
      twoFactorEnabled: true,
      authenticatorEnabled: false,
    });
    expect(await app.db!.db.select().from(schema.authTwoFactors)).toHaveLength(0);
    const after = await passwordSignIn(app, ELENA.email);
    expect(after.res.body.twoFactorMethods).toEqual(['otp']);
    const other = enabled.body.backupCodes[1] as string;
    expect(
      (await after.agent.post('/api/auth/two-factor/verify-backup-code', { code: other })).status,
    ).toBeGreaterThanOrEqual(400);
    const code = await emailCode(app, after.agent);
    expect((await after.agent.post('/api/auth/two-factor/verify-otp', { code })).status).toBe(200);
  });

  it('still refuses a suspended recruiter before the code step', async () => {
    const app = await h.start();
    await app
      .db!.db.update(schema.users)
      .set({ status: 'suspended' })
      .where(eq(schema.users.id, ELENA.id));
    const { res } = await passwordSignIn(app, ELENA.email);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
    expect(codeMails(app)).toHaveLength(0);
  });

  it('leaves everyone else as they were: no code, and nothing to set up', async () => {
    const app = await h.start();
    for (const who of ['athlete', 'coach', 'parent', 'staff'] as const) {
      const { res } = await passwordSignIn(app, SIGN_IN_AS[who].email);
      expect(res.body.twoFactorRedirect, who).toBeUndefined();
      const agent = await app.signInAs(who);
      const me = await agent.get('/me');
      expect(me.status, who).toBe(200);
      expect(me.body, who).toMatchObject({
        twoFactorEnabled: false,
        twoFactorRequired: false,
        authenticatorEnabled: false,
      });
      expect((await agent.get('/me/terms')).status, who).toBe(200);
      // Setting it up would lock them out of the athlete app, which has no screens for it.
      const enable = await agent.post('/api/auth/two-factor/enable', { password: DEV_PASSWORD });
      expect(enable.status, who).toBe(403);
      expect(enable.body.code, who).toBe('TWO_FACTOR_NOT_AVAILABLE');
    }
    expect(codeMails(app)).toHaveLength(0);
    expect((await (await app.signInAs('staff')).get('/staff/teams')).status).toBe(200);
  });

  it('keeps a recruiter found with two-factor off on GET /me only (the safety net)', async () => {
    const app = await h.start();
    const elena = await app.signInAs(ELENA);
    const db = app.db!.db;
    // Only possible with the database rule out of the way.
    await db.execute(sql`alter table users drop constraint users_recruiter_two_factor_check`);
    try {
      await db
        .update(schema.users)
        .set({ twoFactorEnabled: false })
        .where(eq(schema.users.id, ELENA.id));
      const me = await elena.get('/me');
      expect(me.status).toBe(200);
      expect(me.body).toMatchObject({ twoFactorEnabled: false, twoFactorRequired: true });
      const refused = (res: Res) => {
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('two_factor_required');
      };
      for (const url of RECRUITER_ROUTES) refused(await elena.get(url));
      refused(await elena.delete(`/lists/${FALL_INTERNS}`));
      refused(await elena.get('/me/terms'));
      refused(await elena.post(`/uploads/${id(1)}/complete`));
    } finally {
      await db
        .update(schema.users)
        .set({ twoFactorEnabled: true })
        .where(eq(schema.users.userType, 'recruiter'));
      await db.execute(
        sql`alter table users add constraint users_recruiter_two_factor_check check (user_type <> 'recruiter' or two_factor_enabled)`,
      );
    }
  });
});

describe('setting up an authenticator with signInAs', { timeout: DB_TIMEOUT_MS }, () => {
  it('answers later sign-ins with the app’s code once its key is known', async () => {
    const app = await h.start();
    app.totpKeys!.set(ELENA.email, await setUpTwoFactor(await app.signInAs(ELENA), DEV_PASSWORD));
    const before = codeMails(app).length;
    expect((await (await app.signInAs(ELENA)).get('/lists')).status).toBe(200);
    expect(codeMails(app)).toHaveLength(before);
  });
});

// GET /me says the same on both: the mock's recruiters have two-factor on (with no second step on
// its dev sign-in); on the database, `signInAs` answers the emailed code as the portal does.
describeBackends(['session', 'recruiter'], 'two-factor in GET /me', (b) => {
  it('is required and on for a signed-in recruiter, who reaches the recruiter routes', async () => {
    const elena = await b.signInAs('recruiter');
    expect((await elena.get('/me')).body).toMatchObject({
      twoFactorRequired: true,
      twoFactorEnabled: true,
      authenticatorEnabled: false,
    });
    expect((await elena.get('/lists')).status).toBe(200);
  });

  it('is neither for anyone else', async () => {
    for (const who of ['athlete', 'staff'] as const) {
      const me = await (await b.signInAs(who)).get('/me');
      expect(me.body, who).toMatchObject({
        twoFactorRequired: false,
        twoFactorEnabled: false,
        authenticatorEnabled: false,
      });
    }
  });
});
