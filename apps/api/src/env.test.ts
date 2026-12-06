import { describe, expect, it } from 'vitest';
import { loadEnv } from './env';

/** The uploads bucket, required on the real API. */
const BUCKET = {
  S3_ENDPOINT: 'https://nyc3.digitaloceanspaces.test',
  S3_BUCKET: 'uploads',
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
};

describe('env', () => {
  it('runs on mocks without a database or session secret in development', () => {
    const env = loadEnv({ MOCK_API: '1' });
    expect(env.MOCK_API).toBe(true);
    expect(env.SESSION_SECRET.length).toBeGreaterThanOrEqual(32);
  });

  it('needs a database, a bucket and a session secret otherwise', () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
    expect(() => loadEnv({})).toThrow(/S3_BUCKET/);
    for (const key of Object.keys(BUCKET)) {
      const env = { ...BUCKET, DATABASE_URL: 'postgres://db.test/app', [key]: undefined };
      expect(() => loadEnv(env)).toThrow(new RegExp(key));
    }
    expect(() => loadEnv({ MOCK_API: '1', NODE_ENV: 'production' })).toThrow(/SESSION_SECRET/);
  });

  it('serves the dev outbox only when asked for, and never in production', () => {
    expect(loadEnv({ MOCK_API: '1' }).DEV_OUTBOX).toBe(false);
    expect(
      loadEnv({ MOCK_API: '1', NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(32) }),
    ).toMatchObject({ DEV_OUTBOX: false });
    expect(loadEnv({ MOCK_API: '1', DEV_OUTBOX: '1' }).DEV_OUTBOX).toBe(true);
    expect(() =>
      loadEnv({
        MOCK_API: '1',
        DEV_OUTBOX: '1',
        NODE_ENV: 'production',
        SESSION_SECRET: 'x'.repeat(32),
      }),
    ).toThrow(/DEV_OUTBOX/);
  });

  it('requires SMTP and every emailed-link URL on the real API in production', () => {
    const prod = {
      ...BUCKET,
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://db.test/app',
      SESSION_SECRET: 's'.repeat(32),
      SMTP_URL: 'smtp://mail.test',
      API_URL: 'https://api.teamimpact.org',
      PORTAL_URL: 'https://portal.teamimpact.org',
      ATHLETE_APP_URL: 'https://app.teamimpact.org',
      TRUST_PROXY: '1',
    };
    expect(loadEnv(prod).PORTAL_URL).toBe('https://portal.teamimpact.org');
    for (const key of ['SMTP_URL', 'API_URL', 'PORTAL_URL', 'ATHLETE_APP_URL'] as const) {
      expect(() => loadEnv({ ...prod, [key]: undefined })).toThrow(new RegExp(key));
    }
  });

  it('refuses to start in production unless the proxy in front is trusted', () => {
    const prod = {
      ...BUCKET,
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://db.test/app',
      SESSION_SECRET: 's'.repeat(32),
      SMTP_URL: 'smtp://mail.test',
      API_URL: 'https://api.teamimpact.org',
      PORTAL_URL: 'https://portal.teamimpact.org',
      ATHLETE_APP_URL: 'https://app.teamimpact.org',
    };
    // Unset or 0 would rate-limit every caller as the proxy's one IP.
    expect(() => loadEnv(prod)).toThrow(/TRUST_PROXY/);
    expect(() => loadEnv({ ...prod, TRUST_PROXY: '0' })).toThrow(/TRUST_PROXY/);
    expect(loadEnv({ ...prod, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
  });

  it('trusts no proxy by default in development', () => {
    const env = loadEnv({
      ...BUCKET,
      DATABASE_URL: 'postgres://db.test/app',
      SESSION_SECRET: 's'.repeat(32),
    });
    expect(env.TRUST_PROXY).toBe(0);
  });

  it('points emailed links at localhost in development', () => {
    const env = loadEnv({
      ...BUCKET,
      DATABASE_URL: 'postgres://db.test/app',
      SESSION_SECRET: 's'.repeat(32),
    });
    expect([env.API_URL, env.PORTAL_URL, env.ATHLETE_APP_URL]).toEqual([
      'http://localhost:3000',
      'http://localhost:5173',
      'http://localhost:8081',
    ]);
  });

  it('sends pushes through Expo in production and only logs them elsewhere, unless told', () => {
    const prod = { MOCK_API: '1', NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(32) };
    expect(loadEnv({ MOCK_API: '1' }).PUSH_SENDER).toBe('log');
    expect(loadEnv(prod).PUSH_SENDER).toBe('expo');
    expect(loadEnv({ ...prod, PUSH_SENDER: 'log' }).PUSH_SENDER).toBe('log');
    expect(loadEnv({ MOCK_API: '1', PUSH_SENDER: 'expo' }).PUSH_SENDER).toBe('expo');
    expect(loadEnv({ MOCK_API: '1' }).EXPO_ACCESS_TOKEN).toBeUndefined();
  });

  it('turns the flags off from the environment', () => {
    expect(loadEnv({ MOCK_API: '1', FLAG_IDENTITY_SEARCH: 'false' }).FLAG_IDENTITY_SEARCH).toBe(
      false,
    );
    expect(loadEnv({ MOCK_API: '1' }).FLAG_IDENTITY_SEARCH).toBe(true);
  });

  it('screens only with an OpenAI key, and keeps the hold threshold at or under the block one', () => {
    const env = loadEnv({ MOCK_API: '1' });
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.MODERATION_HOLD_AT).toBeLessThan(env.MODERATION_BLOCK_AT);
    expect(() =>
      loadEnv({ MOCK_API: '1', MODERATION_HOLD_AT: '0.9', MODERATION_BLOCK_AT: '0.5' }),
    ).toThrow(/MODERATION_HOLD_AT/);
  });

  it('serves Google and Apple only when each is fully set', () => {
    const env = loadEnv({ MOCK_API: '1' });
    expect(env.GOOGLE_CLIENT_ID).toBeUndefined();
    expect(env.APPLE_CLIENT_ID).toBeUndefined();
    expect(() => loadEnv({ MOCK_API: '1', GOOGLE_CLIENT_ID: 'id' })).toThrow(
      /GOOGLE_CLIENT_SECRET/,
    );
    expect(() => loadEnv({ MOCK_API: '1', APPLE_CLIENT_ID: 'id', APPLE_TEAM_ID: 't' })).toThrow(
      /APPLE_KEY_ID/,
    );
    expect(
      loadEnv({ MOCK_API: '1', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' })
        .GOOGLE_CLIENT_SECRET,
    ).toBe('secret');
  });
});
