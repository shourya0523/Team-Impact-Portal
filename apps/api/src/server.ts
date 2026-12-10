import { buildApp } from './app';
import { createDb } from './db/client';
import { loadEnv } from './env';
import { scheduleAccountErasure } from './account-deletion';
import { scheduleEventsLogRetention } from './events-log';
import { createSmtpMailer } from './identity/mailer';
import { openAiScreen } from './moderation';
import { resumeConfigFromEnv } from './resume';
import { createExpoPushSender } from './push/sender';
import { createS3Storage } from './storage';

const env = loadEnv();
// env.ts requires DATABASE_URL unless MOCK_API is on. The real API runs on the database with real
// sign-in; the mock API runs on fixtures and keeps its dev sign-in. One pool serves both.
const database = env.MOCK_API || !env.DATABASE_URL ? null : createDb(env.DATABASE_URL);
const db = database?.db;
// The private uploads bucket. env.ts requires its settings unless MOCK_API is on.
const storage = database
  ? createS3Storage({
      endpoint: env.S3_ENDPOINT!,
      region: env.S3_REGION,
      bucket: env.S3_BUCKET!,
      accessKeyId: env.S3_ACCESS_KEY_ID!,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
    })
  : undefined;
const screen = env.OPENAI_API_KEY
  ? openAiScreen({
      apiKey: env.OPENAI_API_KEY,
      thresholds: { holdAt: env.MODERATION_HOLD_AT, blockAt: env.MODERATION_BLOCK_AT },
      onError: (err) => app.log.warn({ err }, 'Moderation screen failed; holding for staff'),
    })
  : undefined;
const app = await buildApp({
  sessionSecret: env.SESSION_SECRET,
  corsOrigins: env.CORS_ORIGINS,
  db,
  logger: true,
  trustProxy: env.TRUST_PROXY,
  mock: env.MOCK_API,
  devOutbox: env.DEV_OUTBOX,
  // Demo logins and the persona picker, beside normal sign-in (staging only; docs/deploy-demo.md).
  demo: env.demoAccounts ? { accounts: env.demoAccounts } : undefined,
  identity: database
    ? {
        db: database.db,
        secret: env.SESSION_SECRET,
        baseURL: env.API_URL,
        links: { portalUrl: env.PORTAL_URL, athleteAppUrl: env.ATHLETE_APP_URL },
        // Without SMTP_URL (development only; env.ts requires it in production) emails are logged.
        mailer: env.SMTP_URL ? createSmtpMailer(env.SMTP_URL, env.MAIL_FROM) : undefined,
        production: env.NODE_ENV === 'production',
        social: {
          google:
            env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
              ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
              : undefined,
          apple:
            env.APPLE_CLIENT_ID && env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY
              ? {
                  clientId: env.APPLE_CLIENT_ID,
                  teamId: env.APPLE_TEAM_ID,
                  keyId: env.APPLE_KEY_ID,
                  privateKey: env.APPLE_PRIVATE_KEY,
                  appBundleId: env.APPLE_APP_BUNDLE_ID,
                }
              : undefined,
        },
      }
    : undefined,
  storage,
  screen,
  flags: { identitySearch: env.FLAG_IDENTITY_SEARCH },
  resume: resumeConfigFromEnv(env, (err) =>
    app.log.warn({ err }, 'Resume LLM pass failed; using the layout reader alone'),
  ),
  // Without PUSH_SENDER=expo (the production default) the app's log sender stands in.
  push: {
    sender:
      env.PUSH_SENDER === 'expo'
        ? createExpoPushSender({ accessToken: env.EXPO_ACCESS_TOKEN })
        : undefined,
    intervalMs: 3_000,
  },
});

if (env.DEMO_MODE) app.log.warn('DEMO_MODE is on: demo logins can sign in as the sample people');
if (env.MOCK_API) app.log.warn('MOCK_API is on: serving fixture data, not the database');
if (env.MOCK_API && env.DEV_OUTBOX)
  app.log.warn('DEV_OUTBOX is on: /dev/outbox serves invite links');
if (!screen) app.log.warn('OPENAI_API_KEY is not set: all new content waits for staff review');
if (db && env.PUSH_SENDER === 'log')
  app.log.warn('PUSH_SENDER is log: pushes are logged, not sent');
if (db) scheduleEventsLogRetention(db, { days: env.EVENTS_LOG_RETENTION_DAYS, log: app.log });
// Accounts deleted 30 days ago are erased daily, and the files they owned go from the bucket.
if (db) {
  scheduleAccountErasure(db, {
    log: app.log,
    deleteFiles: storage
      ? async (keys) => {
          for (const key of keys) await storage.delete(key);
        }
      : undefined,
  });
}

// App Platform sends SIGTERM before replacing an instance: finish requests, then close the pool.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    await app.close();
    await database?.close();
    process.exit(0);
  });
}

await app.listen({ port: env.PORT, host: '0.0.0.0' });
