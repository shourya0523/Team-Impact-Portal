import { z } from 'zod';
import { parseDemoAccounts } from './demo/accounts';
import { DEFAULT_THRESHOLDS } from './moderation';

/** Only for local mock runs, where nothing real is signed. */
const DEV_SESSION_SECRET = 'mock-api-session-secret-not-for-real-use';

/** Where emailed links point in development. In production each must be set (see below). */
export const DEV_URLS = {
  API_URL: 'http://localhost:3000',
  PORTAL_URL: 'http://localhost:5173',
  ATHLETE_APP_URL: 'http://localhost:8081',
};

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    /** Serves fixture data from `src/mock` instead of the database, so clients can run without one. */
    MOCK_API: z.stringbool().default(false),
    DATABASE_URL: z.url().optional(),
    /**
     * Staging only (docs/deploy-demo.md): demo logins that can sign in as the sample people loaded
     * by `dist/reseed.js`, beside normal sign-in. Never on production.
     */
    DEMO_MODE: z.stringbool().default(false),
    /** Demo logins, `email:argon2hash;…` (src/demo/accounts.ts). Required with DEMO_MODE. */
    DEMO_ACCOUNTS: z.string().optional(),
    SESSION_SECRET: z.string().min(32).optional(),
    /** How long product events are kept in events_log before the daily prune deletes them. */
    EVENTS_LOG_RETENTION_DAYS: z.coerce.number().int().positive().default(365),
    CORS_ORIGINS: z
      .string()
      // The portal (Vite) and the athlete app on web (Expo).
      .default('http://localhost:5173,http://localhost:8081')
      .transform((value) => value.split(',').map((origin) => origin.trim())),
    /**
     * Mock only: serve `GET /dev/outbox` and print sent email, invite links included, so they can
     * be opened locally. Off unless asked for (`pnpm dev:mock` sets it), and refused in production.
     */
    DEV_OUTBOX: z.stringbool().default(false),
    // Auth (TI-101). Where the API is reached: emailed links point here first.
    API_URL: z.url().optional(),
    // Where those links land afterwards: recruiters and staff on the portal, everyone else the app.
    PORTAL_URL: z.url().optional(),
    ATHLETE_APP_URL: z.url().optional(),
    // Unset in development: emails are printed to the API log instead of sent.
    SMTP_URL: z.url().optional(),
    MAIL_FROM: z.string().min(3).default('Team Impact <no-reply@localhost>'),
    // Proxies in front of the API (1 on DigitalOcean App Platform). Rate limits key on the caller's
    // IP, so it must come from our proxy, not from a header anyone can send. 0 when reached directly.
    // Required in production (see below).
    TRUST_PROXY: z.coerce.number().int().min(0).optional(),
    // Google sign-in (OAuth client from Google Cloud). Served only when both are set.
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    // Sign in with Apple. Served only when the four are set. The Services ID is the web client; the
    // bundle id (optional) is the audience of the iOS app's own ID tokens. The client secret Apple
    // wants is a JWT the API signs with the .p8 key itself, so there is nothing to rotate.
    APPLE_CLIENT_ID: z.string().min(1).optional(),
    APPLE_TEAM_ID: z.string().min(1).optional(),
    APPLE_KEY_ID: z.string().min(1).optional(),
    APPLE_PRIVATE_KEY: z.string().min(1).optional(),
    APPLE_APP_BUNDLE_ID: z.string().min(1).optional(),
    FLAG_IDENTITY_SEARCH: z.stringbool().default(true),
    // Private bucket for uploads (TI-111): DigitalOcean Spaces in staging and production.
    S3_ENDPOINT: z.url().optional(),
    S3_REGION: z.string().default('us-east-1'),
    S3_BUCKET: z.string().min(1).optional(),
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    /**
     * OpenAI key. Its presence turns on moderation screening of new content (without it, everything
     * waits for staff). Resumes only go to OpenAI when `RESUME_LLM=openai` too.
     */
    OPENAI_API_KEY: z.string().min(1).optional(),
    /**
     * OpenAI category scores (0 to 1). Content OpenAI flags, or scoring `MODERATION_HOLD_AT` or
     * more, is held for staff; flagged content scoring `MODERATION_BLOCK_AT` or more is blocked.
     */
    MODERATION_HOLD_AT: z.coerce.number().min(0).max(1).default(DEFAULT_THRESHOLDS.holdAt),
    MODERATION_BLOCK_AT: z.coerce.number().min(0).max(1).default(DEFAULT_THRESHOLDS.blockAt),
    /**
     * Resume reading (TI-113). The open-source layout reader always runs. `openai` adds a grounded
     * LLM pass, which sends resume text (contacts stripped) to OpenAI: off unless Team Impact opts in.
     */
    RESUME_LLM: z.enum(['off', 'openai']).default('off'),
    RESUME_LLM_MODEL: z.string().min(1).optional(),
    OPENAI_BASE_URL: z.url().optional(),
    /** docling-serve sidecar for photos and scans; without it they fall back to typing the card in. */
    DOCLING_URL: z.url().optional(),
    DOCLING_API_KEY: z.string().min(1).optional(),
    /**
     * Push notifications (src/push). `expo` sends through Expo's push service; `log` only logs
     * (nothing leaves the machine). Defaults to `expo` in production and `log` everywhere else.
     */
    PUSH_SENDER: z.enum(['expo', 'log']).optional(),
    /** Only needed when the Expo project turns on enhanced push security. */
    EXPO_ACCESS_TOKEN: z.string().min(1).optional(),
  })
  .superRefine((env, ctx) => {
    if (!env.MOCK_API && !env.DATABASE_URL) {
      ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'Required unless MOCK_API' });
    }
    for (const key of [
      'S3_ENDPOINT',
      'S3_BUCKET',
      'S3_ACCESS_KEY_ID',
      'S3_SECRET_ACCESS_KEY',
    ] as const) {
      if (!env.MOCK_API && !env[key]) {
        ctx.addIssue({ code: 'custom', path: [key], message: 'Required unless MOCK_API' });
      }
    }
    if (env.RESUME_LLM === 'openai' && !env.OPENAI_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['OPENAI_API_KEY'],
        message: 'Required when RESUME_LLM=openai',
      });
    }
    if (!env.SESSION_SECRET && (!env.MOCK_API || env.NODE_ENV === 'production')) {
      ctx.addIssue({ code: 'custom', path: ['SESSION_SECRET'], message: 'Required' });
    }
    // Half a provider's settings is a mistake worth failing on, not a provider quietly left off.
    for (const group of [
      ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
      ['APPLE_CLIENT_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY'],
    ] as const) {
      if (group.some((key) => env[key]) && !group.every((key) => env[key])) {
        for (const key of group) {
          if (!env[key]) {
            ctx.addIssue({
              code: 'custom',
              path: [key],
              message: `Required when any of ${group.join(', ')} is set`,
            });
          }
        }
      }
    }
    if (env.MODERATION_HOLD_AT > env.MODERATION_BLOCK_AT) {
      ctx.addIssue({
        code: 'custom',
        path: ['MODERATION_HOLD_AT'],
        message: 'Must not be above MODERATION_BLOCK_AT',
      });
    }
    if (env.DEV_OUTBOX && env.NODE_ENV === 'production') {
      ctx.addIssue({ code: 'custom', path: ['DEV_OUTBOX'], message: 'Never in production' });
    }
    if (env.DEMO_MODE) {
      if (env.MOCK_API) {
        ctx.addIssue({ code: 'custom', path: ['DEMO_MODE'], message: 'Not with MOCK_API' });
      }
      try {
        parseDemoAccounts(env.DEMO_ACCOUNTS ?? '');
      } catch (error) {
        ctx.addIssue({
          code: 'custom',
          path: ['DEMO_ACCOUNTS'],
          message: `Required with DEMO_MODE: ${(error as Error).message}`,
        });
      }
    }
    // Verification and reset emails must really go out; the log mailer is for development.
    if (env.NODE_ENV === 'production' && !env.MOCK_API && !env.SMTP_URL) {
      ctx.addIssue({ code: 'custom', path: ['SMTP_URL'], message: 'Required in production' });
    }
    // A forgotten one would send real users verification and reset links to localhost.
    if (env.NODE_ENV === 'production' && !env.MOCK_API) {
      for (const key of Object.keys(DEV_URLS) as (keyof typeof DEV_URLS)[]) {
        if (!env[key])
          ctx.addIssue({ code: 'custom', path: [key], message: 'Required in production' });
      }
      // Behind App Platform's proxy every request arrives from the proxy's address. Trusting no
      // hops would put every caller on one IP, and the sign-in limit would lock out everyone.
      if (!env.TRUST_PROXY) {
        ctx.addIssue({
          code: 'custom',
          path: ['TRUST_PROXY'],
          message:
            'Required in production: the number of proxies in front of the API (1 on App Platform)',
        });
      }
    }
  })
  .transform((env) => ({
    ...env,
    SESSION_SECRET: env.SESSION_SECRET ?? DEV_SESSION_SECRET,
    API_URL: env.API_URL ?? DEV_URLS.API_URL,
    PORTAL_URL: env.PORTAL_URL ?? DEV_URLS.PORTAL_URL,
    ATHLETE_APP_URL: env.ATHLETE_APP_URL ?? DEV_URLS.ATHLETE_APP_URL,
    TRUST_PROXY: env.TRUST_PROXY ?? 0,
    PUSH_SENDER: env.PUSH_SENDER ?? (env.NODE_ENV === 'production' ? 'expo' : 'log'),
    demoAccounts: env.DEMO_MODE ? parseDemoAccounts(env.DEMO_ACCOUNTS ?? '') : undefined,
  }));

export type Env = z.infer<typeof EnvSchema>;

/** Reads and validates the environment once at startup, failing fast on anything missing. */
export const loadEnv = (source: NodeJS.ProcessEnv = process.env): Env => EnvSchema.parse(source);
