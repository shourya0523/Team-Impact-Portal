// Two-factor sign-in for recruiters (./two-factor.ts), on a seeded database (PGlite) with real
// Better Auth sessions: recruiters are refused everywhere but GET /me until they set up an
// authenticator app; from then on, password sign-in asks for a code (or a backup code).
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import * as schema from '../db/schema';
import { id, USERS } from '../mock/fixtures';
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

const expectTwoFactorRequired = (res: Res) => {
  expect(res.status).toBe(403);
  expect(res.body.error.code).toBe('two_factor_required');
};

/** A fresh browser that signs in with the password only, and stops at whatever comes back. */
const passwordSignIn = async (app: BackendApp, email: string) => {
  const agent = agentFor(app.app, { origin: PORTAL });
  const res = await agent.post('/api/auth/sign-in/email', { email, password: DEV_PASSWORD });
  return { agent, res };
};

const hasSession = (agent: Agent) => agent.get('/me').then((r) => r.status === 200);

describe('two-factor sign-in for recruiters', { timeout: DB_TIMEOUT_MS }, () => {
  it('keeps a recruiter who hasn’t set it up off every route but GET /me', async () => {
    const app = await h.start();
    const elena = await app.signInAs(ELENA, { twoFactor: false });

    const me = await elena.get('/me');
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({
      role: 'recruiter',
      twoFactorEnabled: false,
      twoFactorRequired: true,
    });

    for (const url of RECRUITER_ROUTES) expectTwoFactorRequired(await elena.get(url));
    expectTwoFactorRequired(await elena.delete(`/lists/${FALL_INTERNS}`));
    expectTwoFactorRequired(await elena.get('/me/terms'));
    expectTwoFactorRequired(await elena.post(`/uploads/${id(1)}/complete`));
  });

  it('sets up an authenticator app: QR link and backup codes, confirmed with a code', async () => {
    const app = await h.start();
    const elena = await app.signInAs(ELENA, { twoFactor: false });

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

    // Not on until a code from the app is confirmed: still refused, and sign-in asks no code yet.
    expectTwoFactorRequired(await elena.get('/lists'));
    expect((await elena.get('/me')).body.twoFactorEnabled).toBe(false);
    expect((await passwordSignIn(app, ELENA.email)).res.body.twoFactorRedirect).toBeUndefined();

    const key = totpKeyOf(uri.toString());
    expect((await elena.post('/api/auth/two-factor/verify-totp', { code: '000000' })).status).toBe(
      401,
    );
    const confirmed = await elena.post('/api/auth/two-factor/verify-totp', { code: totpCode(key) });
    expect(confirmed.status).toBe(200);
    expect(confirmed.text).not.toContain('"token"');

    expect((await elena.get('/me')).body.twoFactorEnabled).toBe(true);
    for (const url of RECRUITER_ROUTES) expect((await elena.get(url)).status, url).toBe(200);

    // Stored encrypted: neither the key nor a backup code is in the row as plain text.
    const [row] = await app.db!.db.select().from(schema.authTwoFactors);
    expect(row).toMatchObject({ verified: true });
    expect(row!.secret).not.toContain(uri.searchParams.get('secret')!);
    expect(row!.backupCodes).not.toContain(enabled.body.backupCodes[0]);
  });

  it('asks for the code at every password sign-in once it is on', async () => {
    const app = await h.start();
    const key = await setUpTwoFactor(await app.signInAs(ELENA, { twoFactor: false }), DEV_PASSWORD);

    const { agent, res } = await passwordSignIn(app, ELENA.email);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
    // No session yet: the password alone gets nowhere.
    expect(await hasSession(agent)).toBe(false);
    expect((await agent.get('/lists')).status).toBe(401);

    expect((await agent.post('/api/auth/two-factor/verify-totp', { code: '123456' })).status).toBe(
      401,
    );
    expect(await hasSession(agent)).toBe(false);

    const ok = await agent.post('/api/auth/two-factor/verify-totp', { code: totpCode(key) });
    expect(ok.status).toBe(200);
    expect(ok.text).not.toContain('"token"');
    expect((await agent.get('/me')).body).toMatchObject({ id: ELENA.id, twoFactorEnabled: true });
    expect((await agent.get('/lists')).status).toBe(200);
  });

  it('refuses a code step without the password step first', async () => {
    const app = await h.start();
    const key = await setUpTwoFactor(await app.signInAs(ELENA, { twoFactor: false }), DEV_PASSWORD);
    const stranger = agentFor(app.app, { origin: PORTAL });
    const res = await stranger.post('/api/auth/two-factor/verify-totp', { code: totpCode(key) });
    expect(res.status).toBe(401);
    expect(await hasSession(stranger)).toBe(false);
  });

  it('lets a backup code stand in for the app, once', async () => {
    const app = await h.start();
    const elena = await app.signInAs(ELENA, { twoFactor: false });
    const enabled = await elena.post('/api/auth/two-factor/enable', { password: DEV_PASSWORD });
    const backup = enabled.body.backupCodes[0] as string;
    const key = totpKeyOf(enabled.body.totpURI as string);
    await elena.post('/api/auth/two-factor/verify-totp', { code: totpCode(key) });

    const first = await passwordSignIn(app, ELENA.email);
    expect(first.res.body.twoFactorRedirect).toBe(true);
    const used = await first.agent.post('/api/auth/two-factor/verify-backup-code', {
      code: backup,
    });
    expect(used.status).toBe(200);
    expect(used.text).not.toContain('"token"');
    expect((await first.agent.get('/lists')).status).toBe(200);

    const again = await passwordSignIn(app, ELENA.email);
    const reused = await again.agent.post('/api/auth/two-factor/verify-backup-code', {
      code: backup,
    });
    expect(reused.status).toBe(401);
    expect(await hasSession(again.agent)).toBe(false);
  });

  it('still refuses a suspended recruiter before the code step', async () => {
    const app = await h.start();
    await setUpTwoFactor(await app.signInAs(ELENA, { twoFactor: false }), DEV_PASSWORD);
    await app
      .db!.db.update(schema.users)
      .set({ status: 'suspended' })
      .where(eq(schema.users.id, ELENA.id));
    const { res } = await passwordSignIn(app, ELENA.email);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('leaves everyone else as they were: no code, nothing to set up', async () => {
    const app = await h.start();
    for (const who of ['athlete', 'coach', 'parent', 'staff'] as const) {
      const agent = await app.signInAs(who);
      const me = await agent.get('/me');
      expect(me.status, who).toBe(200);
      expect(me.body, who).toMatchObject({ twoFactorEnabled: false, twoFactorRequired: false });
      expect((await agent.get('/me/terms')).status, who).toBe(200);
    }
    expect((await (await app.signInAs('staff')).get('/staff/teams')).status).toBe(200);
  });
});

// GET /me says the same on both: the mock has no second factor and counts its recruiters as set up;
// on the database, `signInAs` sets it up for a recruiter the way the portal does.
describeBackends(['session', 'recruiter'], 'two-factor in GET /me', (b) => {
  it('is required and on for a signed-in recruiter, who reaches the recruiter routes', async () => {
    const elena = await b.signInAs('recruiter');
    expect((await elena.get('/me')).body).toMatchObject({
      twoFactorRequired: true,
      twoFactorEnabled: true,
    });
    expect((await elena.get('/lists')).status).toBe(200);
  });

  it('is neither for anyone else', async () => {
    for (const who of ['athlete', 'staff'] as const) {
      const me = await (await b.signInAs(who)).get('/me');
      expect(me.body, who).toMatchObject({ twoFactorRequired: false, twoFactorEnabled: false });
    }
  });
});
