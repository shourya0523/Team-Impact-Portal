import argon2 from 'argon2';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { loadEnv } from '../env';
import { createMemoryMailer } from '../identity/mailer';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { demoEmail } from '@team-impact/contracts';
import { eq } from 'drizzle-orm';
import { authAccounts, cards, coachInvites, orgDomains, posts, users } from '../db/schema';
import { loadRows } from '../db/seed/load';
import { id, USERS } from '../mock/fixtures';
import { createMemoryStorage } from '../storage/memory';
import { agentFor } from '../test/agents';
import { reseed } from '../test/backends';
import { createTestDb, DB_TIMEOUT_MS, type TestDb } from '../test/db';
import { type DemoAccounts, parseDemoAccounts } from './accounts';
import { DEMO_PERSONAS } from './personas';
import { DEMO_SIGN_IN_PER_MINUTE, dropDemoMail } from './routes';
import { stagingDemoRows } from './staging-rows';

const SECRET = 's'.repeat(32);
const LOGIN = { email: 'prospect@example.test', password: 'correct horse battery' };
const SEED_PASSWORD = 'team-impact-dev';

/** Staging's production settings (`.do/app.yaml`). */
const STAGING_ENV = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://db.test/defaultdb',
  SESSION_SECRET: SECRET,
  API_URL: 'https://staging.test/api',
  PORTAL_URL: 'https://staging.test',
  ATHLETE_APP_URL: 'https://staging.test',
  TRUST_PROXY: '1',
  SMTP_URL: 'smtp://mail.test',
  S3_ENDPOINT: 'https://nyc3.digitaloceanspaces.test',
  S3_BUCKET: 'uploads',
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
};

let accountsValue: string;
let accounts: DemoAccounts;
beforeAll(async () => {
  accountsValue = `${LOGIN.email}:${await argon2.hash(LOGIN.password, { type: argon2.argon2id })}`;
  accounts = parseDemoAccounts(accountsValue);
});

describe('demo env', () => {
  it('turns on beside staging’s normal settings, with demo logins required', () => {
    const env = loadEnv({ ...STAGING_ENV, DEMO_MODE: '1', DEMO_ACCOUNTS: accountsValue });
    expect(env.DEMO_MODE).toBe(true);
    expect(env.demoAccounts?.has(LOGIN.email)).toBe(true);
    expect(loadEnv(STAGING_ENV).demoAccounts).toBeUndefined();

    const on = { ...STAGING_ENV, DEMO_MODE: '1' };
    expect(() => loadEnv(on)).toThrow(/DEMO_ACCOUNTS/);
    expect(() => loadEnv({ ...on, DEMO_ACCOUNTS: 'someone@example.test:plaintext' })).toThrow(
      /no argon2 hash/,
    );
    expect(() => loadEnv({ ...on, DEMO_ACCOUNTS: accountsValue, MOCK_API: '1' })).toThrow(
      /Not with MOCK_API/,
    );
  });
});

describe('the sample data for staging', () => {
  const rows = new Map(
    stagingDemoRows().map(([table, r]) => [table, r as Record<string, unknown>[]]),
  );
  const all = (table: object) => rows.get(table as never) ?? [];

  it('has no address that can receive mail, no LinkedIn links and no passwords', () => {
    const real = JSON.stringify([...rows.values()]).match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? [];
    expect(real.filter((a) => !a.endsWith('@demo.invalid'))).toEqual([]);
    expect(all(users).every((u) => u.linkedinUrl === null)).toBe(true);
    expect(all(authAccounts)).toEqual([]);
    expect(all(orgDomains).every((d) => String(d.domain).endsWith('.demo.invalid'))).toBe(true);
    expect(all(coachInvites).length).toBeGreaterThan(0);
  });

  it('gives every card a photo and every photo a file in the portal’s demo-media', () => {
    const base = 'https://staging.test';
    const withMedia = new Map(
      stagingDemoRows({ mediaBase: base }).map(([t, r]) => [t, r as Record<string, unknown>[]]),
    );
    const media = fileURLToPath(new URL('../../../portal/public', import.meta.url));
    const urls = [
      ...(withMedia.get(cards as never) ?? []).map(
        (c) => (c.payload as { photoUrl: string }).photoUrl,
      ),
      ...(withMedia.get(posts as never) ?? [])
        .map((p) => (p.payload as { imageUrl: string | null }).imageUrl)
        .filter(Boolean),
    ] as string[];
    expect(urls.length).toBeGreaterThan(20);
    for (const url of urls) {
      expect(url, 'photo').toMatch(/^https:\/\/staging\.test\/demo-media\//);
      expect(existsSync(media + url.slice(base.length)), url).toBe(true);
    }
  });
});

describe('dropDemoMail', () => {
  it('sends to everyone but sample people', async () => {
    const inner = createMemoryMailer();
    const log = { info: () => {} } as never;
    const mailer = dropDemoMail(inner, log);
    await mailer.send({ to: 'Jordan.Lee@DEMO.invalid', subject: 'Reset', text: 'x' });
    await mailer.send({ to: 'teammate@teamimpact.test', subject: 'Reset', text: 'x' });
    expect(inner.sent.map((m) => m.to)).toEqual(['teammate@teamimpact.test']);
  });
});

describe('demo mode on staging', () => {
  let testDb: TestDb;
  const apps: { close: () => Promise<unknown> }[] = [];

  beforeAll(async () => {
    testDb = await createTestDb();
  }, DB_TIMEOUT_MS);
  afterAll(async () => testDb?.close());
  afterEach(async () => {
    await Promise.all(apps.splice(0).map((a) => a.close()));
  });

  /** `sample: false` loads the plain fixtures, standing in for real staging accounts. */
  const start = async ({ demo = true, sample = true } = {}) => {
    if (sample) await loadRows(testDb.db, stagingDemoRows());
    else await reseed(testDb);
    const mailer = createMemoryMailer();
    const app = await buildApp({
      sessionSecret: SECRET,
      corsOrigins: ['http://portal.test'],
      db: testDb.db,
      identity: {
        db: testDb.db,
        secret: SECRET,
        baseURL: 'http://api.test/api',
        links: { portalUrl: 'http://portal.test', athleteAppUrl: 'http://app.test' },
        mailer,
        production: false,
      },
      storage: createMemoryStorage().storage,
      ...(demo ? { demo: { accounts } } : {}),
    });
    apps.push(app);
    return { app, mailer };
  };

  const signedIn = async () => {
    const { app, mailer } = await start();
    const agent = agentFor(app);
    expect((await agent.post('/demo/sign-in', LOGIN)).status).toBe(204);
    return { app, mailer, agent };
  };

  it('leaves the rest of staging as it is', async () => {
    const { app } = await start({ sample: false });
    const anyone = agentFor(app);
    expect((await anyone.get('/config/flags')).body).toMatchObject({ demo: true });
    // Normal sign-in still works for real accounts (the plain fixtures have passwords).
    const res = await anyone.post('/api/auth/sign-in/email', {
      email: USERS.staff.email,
      password: SEED_PASSWORD,
    });
    expect(res.status).toBe(200);
    expect((await anyone.get('/me')).body.role).toBe('staff');
    expect((await anyone.get('/demo/personas')).status).toBe(401);
  });

  it('gives one answer for an unknown email and a wrong password', async () => {
    const { app } = await start();
    const anyone = agentFor(app);
    const unknown = await anyone.post('/demo/sign-in', { ...LOGIN, email: 'nobody@example.test' });
    const wrong = await anyone.post('/demo/sign-in', { ...LOGIN, password: 'not it' });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
    const picker = await anyone.get('/demo/personas');
    expect(picker.status).toBe(401);
    expect(picker.body.error.code).toBe('demo_login_required');
  });

  it('limits demo login tries per caller', async () => {
    const { app } = await start();
    const anyone = agentFor(app);
    for (let i = 0; i < DEMO_SIGN_IN_PER_MINUTE; i++) {
      await anyone.post('/demo/sign-in', { ...LOGIN, password: 'guess' });
    }
    expect((await anyone.post('/demo/sign-in', LOGIN)).status).toBe(429);
  });

  it('signs in as every persona, recruiters without the emailed code', async () => {
    const { agent, mailer } = await signedIn();
    const list = await agent.get('/demo/personas');
    expect(list.status).toBe(200);
    expect(list.body.login).toBe(LOGIN.email);
    expect(list.body.personas.map((p: { id: string }) => p.id)).toEqual(
      DEMO_PERSONAS.map((p) => p.id),
    );
    for (const persona of DEMO_PERSONAS) {
      const res = await agent.post(`/demo/personas/${persona.id}`);
      expect(res.status, persona.id).toBe(200);
      expect(res.body.client).toBe(persona.client);
      const me = await agent.get('/me');
      expect(me.status, persona.id).toBe(200);
      expect(me.body.role, persona.id).toBe(persona.user.role);
      expect(me.body.email, persona.id).toBe(demoEmail(persona.user.email));
    }
    expect((await agent.post('/demo/personas/nobody')).status).toBe(404);
    expect(mailer.sent).toEqual([]);
  });

  it('fills recruiter search, but never with someone not open to recruiting', async () => {
    const { agent } = await signedIn();
    await agent.post('/demo/personas/recruiter');
    const res = await agent.get('/search/athletes?limit=50');
    expect(res.status).toBe(200);
    const ids = (res.body.items as { athleteId: string }[]).map((c) => c.athleteId);
    expect(ids.length).toBeGreaterThanOrEqual(12);
    expect(ids).toContain(id(122)); // Imani Okafor
    expect(ids).not.toContain(id(128)); // Owen Murphy: not open to recruiting
    const feed = await agent.get('/communities');
    expect(feed.status).toBe(200);
  });

  it('never signs into a real account, even one with a persona’s id', async () => {
    const { app } = await start();
    const agent = agentFor(app);
    await agent.post('/demo/sign-in', LOGIN);
    await testDb.db
      .update(users)
      .set({ email: 'someone@real.test' })
      .where(eq(users.id, USERS.staff.id));
    const res = await agent.post('/demo/personas/staff');
    expect(res.status).toBe(404);
    expect((await agent.get('/me')).status).toBe(401);
  });

  it('keeps a persona from breaking the sample person for everyone', async () => {
    const { agent, mailer } = await signedIn();
    await agent.post('/demo/personas/athlete');
    for (const path of [
      '/api/auth/change-password',
      '/api/auth/change-email',
      '/api/auth/two-factor/enable',
      '/api/auth/delete-user',
    ]) {
      const res = await agent.post(path, {});
      expect(res.status, path).toBe(403);
      expect(res.body.error.code, path).toBe('demo_mode');
    }
    expect((await agent.delete('/me')).status).toBe(403);
    expect((await agent.get('/me')).body.role).toBe('athlete');
    // Sample people have no password: password sign-in can't become one.
    const password = await agentFor(apps[0] as never).post('/api/auth/sign-in/email', {
      email: demoEmail(USERS.staff.email),
      password: SEED_PASSWORD,
    });
    expect(password.status).toBeGreaterThanOrEqual(400);
    // The persona endpoint is only ever called by the demo routes.
    const direct = await agent.post('/api/auth/demo/sign-in-as', { userId: USERS.staff.id });
    expect(direct.status).toBe(404);
    expect(mailer.sent).toEqual([]);
  });

  it('drops mail to sample people', async () => {
    const { app, mailer } = await start();
    const res = await agentFor(app).post('/api/auth/request-password-reset', {
      email: demoEmail(USERS.staff.email),
      redirectTo: 'http://portal.test/reset-password',
    });
    expect(res.status).toBeLessThan(500);
    expect(mailer.sent).toEqual([]);
  });

  it('signs a persona out back to the picker, keeping the demo login', async () => {
    const { agent } = await signedIn();
    await agent.post('/demo/personas/staff');
    expect((await agent.post('/api/auth/sign-out', {})).status).toBe(200);
    expect((await agent.get('/me')).status).toBe(401);
    expect((await agent.get('/demo/personas')).status).toBe(200);

    await agent.post('/demo/personas/staff');
    expect((await agent.post('/demo/sign-out')).status).toBe(204);
    expect((await agent.get('/demo/personas')).status).toBe(401);
  });

  it("isn't there at all outside demo mode", async () => {
    const { app } = await start({ demo: false });
    const anyone = agentFor(app);
    expect((await anyone.get('/config/flags')).body.demo).toBeUndefined();
    expect((await anyone.get('/demo/personas')).status).toBe(404);
    expect((await anyone.post('/demo/sign-in', LOGIN)).status).toBe(404);
    expect(
      (await anyone.post('/api/auth/demo/sign-in-as', { userId: USERS.staff.id })).status,
    ).toBe(404);
  });
});
