import type { FeatureFlags } from '@team-impact/contracts';
import type { Db } from '../db/client';
import type { Mailer } from '../identity/mailer';
import type { PushWorker } from '../push/outbox';
import type { Authenticate } from '../identity/session';
import type { Screen } from '../moderation';
import type { ResumeReaderConfig } from '../resume';
import type { Storage } from '../storage';
import type { ZodApp } from '../zod';
import type { Guards } from './context';

/**
 * Everything an area's real routes get from the registry (`routes/index.ts`). Area modules read
 * what they need from here and never from `app.ts`, so porting an area touches only its own file.
 */
export interface RealRouteDeps {
  db: Db;
  /** The raw session check. Prefer `guards`, which add the mock's refusals and the user row. */
  authenticate: Authenticate;
  /** `viewer` / `requireRole` (routes/context.ts). */
  guards: Guards;
  /** The feature flags `/config/flags` serves (identity search, medical communities). */
  flags: FeatureFlags;
  /** Screens new posts, comments, events and communities (`src/moderation.ts`). */
  screen: Screen;
  /** How uploaded resumes are read (OCR sidecar, optional LLM). */
  resume: ResumeReaderConfig;
  /** The private uploads bucket, when configured. */
  storage?: Storage;
  /**
   * Sends email (the one the identity layer uses: SMTP in production, the log in development). A
   * failed send is logged and never thrown, so a route answers the same either way and the error
   * text, which can name the recipient, never reaches a client.
   */
  mailer: Mailer;
  /**
   * The push outbox worker (src/push/outbox.ts) and its sender: Expo in production, a logging
   * no-op in development, a fake in tests. Routes never send a push themselves: `notify` stores
   * the row and the worker pushes it after the transaction commits. `drain()` runs a pass now.
   */
  push: PushWorker;
  /**
   * Public base URLs (the identity config's `baseURL` and `links`): `apiUrl` is `API_URL`, with
   * the `/api` prefix the proxy strips on App Platform, so links to this API (media) work from
   * outside; `athleteAppUrl` is where emailed app links (coach invites) open.
   */
  links: { apiUrl: string; portalUrl: string; athleteAppUrl: string };
}

/** One area's routes. Register on `app` directly (no plugin), like the mock does. */
export type RegisterArea = (app: ZodApp, deps: RealRouteDeps) => void | Promise<void>;
