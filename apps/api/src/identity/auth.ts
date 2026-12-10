// =============================================================================================
// Better Auth, configured for Team Impact (TI-101).
//
// What Better Auth does for us: sign-up and sign-in with email and password, email verification,
// password reset, sessions (HttpOnly cookie in browsers, device keychain in the Expo app), sign-out,
// and rate limiting on its endpoints. It serves them under /api/auth/* (see routes.ts).
//
// What we add, in its hooks, because they are our product rules (PRD §2, §3, §9):
//   - the age gate and allowed account types (signup-rules.ts), on every sign-up
//   - recruiters only on a domain staff registered for an active company, linked to that company
//   - consent records for the terms (and a teen's "a parent agreed") in consent_records
//   - suspended or deleted accounts, and recruiters of a suspended company, can't sign in
//   - recruiters always have two-factor sign-in, an emailed code by default (two-factor.ts), so
//     they sign up and sign in with email and password only: never Google or Apple
//
// Data: Better Auth uses our own `users` table as its user table, plus auth_sessions,
// auth_accounts, auth_verifications and auth_two_factors (db/schema/auth.ts). Everything stays in
// our Postgres.
// =============================================================================================
import { expo } from '@better-auth/expo';
import { canBeTeamImpactAlum, CURRENT_TERMS_VERSION } from '@team-impact/contracts';
import argon2 from 'argon2';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import {
  addOAuthServerContext,
  APIError,
  createAuthMiddleware,
  getOAuthState,
  getSessionFromCtx,
} from 'better-auth/api';
import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/client';
import * as schema from '../db/schema';
import { demoPlugin } from '../demo/plugin';
import { signInCodeEmail } from '../emails/sign-in-code';
import { accountExistsEmail, passwordResetEmail, verificationEmail } from './emails';
import type { Mailer, MailMessage } from './mailer';
import { type AccountType, checkSelfSignup, domainCandidates } from './signup-rules';
import { buildSocialProviders, pickAnswers, type SocialConfig, SignupContext } from './social';
import { CODE_MINUTES, limitCodeSends, requiresTwoFactor, twoFactorPlugin } from './two-factor';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * The legal bundle a sign-up accepts (TI-107), as the seed data records it. Bumped in contracts'
 * `legal.ts` when the text changes; consent records keep the version accepted.
 */
export const TERMS_VERSION = CURRENT_TERMS_VERSION;

/** argon2id, 64 MiB / 3 passes / 4 lanes: what CLAUDE.md specifies and the seed's hashes use. */
const ARGON2 = { type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 4 } as const;

/** Password rules Better Auth enforces below; the staff script (staff.ts) applies the same. */
export const PASSWORD_LENGTH = { min: 12, max: 128 } as const;

/** How every password is stored, whether it comes through sign-up or the staff script. */
export const hashPassword = (password: string) => argon2.hash(password, ARGON2);

export interface AuthConfig {
  db: Db;
  /** Signs cookies and tokens. At least 32 random characters (SESSION_SECRET). */
  secret: string;
  /** Where the API is reached, e.g. https://api.teamimpact.org. Emailed links point here first. */
  baseURL: string;
  /** Browser origins allowed to call auth: the portal and the athlete app on web. */
  trustedOrigins: string[];
  /** Where a link lands once the API has handled it: recruiters and staff on the portal. */
  links: { portalUrl: string; athleteAppUrl: string };
  mailer: Mailer;
  /** Logs a failed email send; the user can always ask for the link again. */
  onMailError: (error: unknown, message: MailMessage) => void;
  production: boolean;
  /** Rate limiting is on in production; tests turn it on to check it. */
  rateLimit?: boolean;
  /** Google and Sign in with Apple. A provider that isn't given isn't served at all. */
  social?: SocialConfig;
  /** Demo mode (src/demo): adds the server-only persona sign-in. Never set outside the demo app. */
  demo?: boolean;
}

/**
 * The answers of a native ID-token sign-up, by request. Better Auth validates that endpoint's body
 * against a schema that drops unknown fields before the user is created, so the create hook can't
 * read them from `ctx.body`; the request hook (which sees the raw body) leaves them here.
 */
const nativeAnswers = new WeakMap<object, Record<string, unknown>>();

/** Whether a request path is a social sign-in: the app's request, or the provider's callback. */
const socialPath = (path: unknown) =>
  path === '/sign-in/social'
    ? 'request'
    : typeof path === 'string' && path.startsWith('/callback/')
      ? 'callback'
      : null;

/** First and last name from a provider that gives one full name (Apple, first sign-in only). */
const namesFrom = (user: { name?: string | null; email: string; lastName?: unknown }) => {
  const [first = '', ...rest] = (user.name ?? '').trim().split(/\s+/);
  return {
    name: first || user.email.split('@')[0] || 'Member',
    lastName: typeof user.lastName === 'string' ? user.lastName : rest.join(' '),
  };
};

/**
 * Recruiters and staff work in the portal; everyone else in the athlete app. Better Auth's email
 * callbacks type `user` without our extra fields, but the record they pass carries them.
 */
const appUrlFor = (links: AuthConfig['links'], user: object) => {
  const { userType } = user as { userType?: unknown };
  return userType === 'recruiter' || userType === 'staff' ? links.portalUrl : links.athleteAppUrl;
};

const refuse = (field: string, message: string) =>
  new APIError('BAD_REQUEST', { code: 'SIGNUP_REFUSED', field, message });

/** The plugin's sign-in challenge cookie (`two_factor`, with our `ti` prefix). */
const TWO_FACTOR_COOKIE = 'two_factor';

/**
 * Recruiters always have two-factor sign-in, and Better Auth asks for the second step only after a
 * password sign-in: so recruiters never use Google or Apple (two-factor.ts).
 */
const RECRUITERS_USE_PASSWORD =
  'Recruiters sign up and sign in with their work email and a password, then a code we email them.';

export const createAuth = (config: AuthConfig) => {
  const { db, mailer, links } = config;
  const social = config.social ?? {};
  const socialOn = Boolean(social.google || social.apple);

  /**
   * Better Auth advises not to await email sends inside a request, so response time doesn't reveal
   * whether an email went out (and so whether an account exists). A failed send is logged.
   */
  const deliver = (message: MailMessage) => {
    mailer.send(message).catch((error: unknown) => config.onMailError(error, message));
  };

  /** The most specific registered domain of an active company the email is on, if any. */
  const companyFor = async (email: string) => {
    const matches = await db
      .select({ orgId: schema.orgDomains.orgId, domain: schema.orgDomains.domain })
      .from(schema.orgDomains)
      .innerJoin(schema.orgs, eq(schema.orgs.id, schema.orgDomains.orgId))
      .where(
        and(
          eq(schema.orgs.status, 'active'),
          inArray(schema.orgDomains.domain, domainCandidates(email)),
        ),
      );
    return matches.sort((a, b) => b.domain.length - a.domain.length)[0]?.orgId ?? null;
  };

  return betterAuth({
    appName: 'Team Impact',
    secret: config.secret,
    // Only the origin: behind a path prefix the proxy strips (API_URL https://host/api on App
    // Platform), Better Auth would read that path as its own base path and answer 404 to every
    // route. Emailed links below still use the full public URL.
    baseURL: new URL(config.baseURL).origin,
    basePath: '/api/auth',
    trustedOrigins: [
      ...config.trustedOrigins,
      // The Expo app's deep-link scheme (apps/athlete/app.json).
      'teamimpact://',
      // Expo Go during development only: it serves the app from exp:// on a local IP.
      ...(config.production ? [] : ['exp://']),
      // Apple's web flow comes back as a cross-site form POST from here.
      ...(social.apple ? ['https://appleid.apple.com'] : []),
    ],
    telemetry: { enabled: false },
    // Per-IP limits on every auth endpoint, stricter on sign-in and sign-up (Better Auth's
    // defaults). In memory, so per API instance: move to Valkey when there is more than one.
    rateLimit: {
      enabled: config.rateLimit ?? config.production,
      customRules: {
        // A whole team may sign up together on one campus Wi-Fi (one IP). 20 a minute allows that
        // burst while keeping password guessing near Better Auth's default daily rate (3 per 10s).
        '/sign-in/email': { window: MINUTE, max: 20 },
        '/sign-up/email': { window: MINUTE, max: 20 },
        '/sign-in/social': { window: MINUTE, max: 20 },
        // Both send an email to whatever address is typed: keep them from flooding an inbox.
        '/send-verification-email': { window: 5 * MINUTE, max: 3 },
        '/request-password-reset': { window: 5 * MINUTE, max: 3 },
      },
    },
    // Only the endpoints we use are served. The rest would let a signed-in user edit or delete
    // their account outside our rules (profile edits and account deletion are our own routes),
    // or link other accounts. Social sign-in is served only when a provider is configured.
    disabledPaths: [
      '/update-user',
      '/change-email',
      '/delete-user',
      '/delete-user/callback',
      '/update-session',
      ...(socialOn ? [] : ['/sign-in/social', '/callback/:id']),
      '/link-social',
      '/unlink-account',
      '/get-access-token',
      '/refresh-token',
      '/account-info',
      '/list-accounts',
      // The Expo app's browser sign-in needs it (it plants the state cookie in the in-app
      // browser); routes.ts only lets it forward to Google's and Apple's sign-in pages.
      ...(socialOn ? [] : ['/expo-authorization-proxy']),
      // Revokes one session by its token, which responses no longer carry (routes.ts). Sign-out,
      // "sign out everywhere" and "sign out other devices" still work.
      '/revoke-session',
    ],

    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: schema.users,
        session: schema.authSessions,
        account: schema.authAccounts,
        verification: schema.authVerifications,
        twoFactor: schema.authTwoFactors,
      },
    }),
    socialProviders: buildSocialProviders(social, config.baseURL),
    account: {
      // A provider's sign-in joins an existing account only when the provider vouches for the
      // email AND the account's email is verified. `trustedProviders` is left empty on purpose:
      // it would link even when the provider doesn't vouch.
      accountLinking: { enabled: true },
      // Provider tokens at rest are encrypted with the session secret.
      encryptOAuthTokens: true,
    },
    advanced: {
      // Postgres makes the ids (uuid, gen_random_uuid()), like every other table.
      database: { generateId: false },
      cookiePrefix: 'ti',
    },

    user: {
      // Better Auth's `name` is our first name; the rest of the profile is ours.
      fields: { name: 'firstName' },
      additionalFields: {
        lastName: { type: 'string', required: true },
        // Server-owned (`input: false`): no request can write them directly, at sign-up or after.
        // Sign-up sends `accountType` and `birthDate`, which the create hook validates and copies
        // in; nothing can change them later. The database's NOT NULL still backs this up.
        userType: { type: [...schema.userType.enumValues], required: false, input: false },
        // Birth date is collected only for the age gate, and never sent back to anyone.
        dob: { type: 'string', required: false, input: false, returned: false },
        status: { type: ['active', 'suspended'], required: false, input: false },
        orgId: { type: 'string', required: false, input: false },
        // Self-declared at sign-up (contracts `SignupRequest.teamImpactAlum`): the body may carry
        // it, but Better Auth never writes it directly (with a default, a server-owned field sent
        // in the body is replaced rather than refused); the create hook reads the answer and sets
        // it, per `canBeTeamImpactAlum`. Changed later through `PATCH /me`.
        teamImpactAlum: { type: 'boolean', required: false, input: false, defaultValue: false },
      },
    },

    emailAndPassword: {
      enabled: true,
      // Length is the only password rule (NIST SP 800-63B); the cap stops huge inputs.
      minPasswordLength: PASSWORD_LENGTH.min,
      maxPasswordLength: PASSWORD_LENGTH.max,
      requireEmailVerification: true,
      // Signing up never signs you in: the email has to be verified first.
      autoSignIn: false,
      password: {
        hash: hashPassword,
        // A hash argon2 can't read (bad data) counts as a wrong password, never a crash.
        verify: ({ hash, password }) => argon2.verify(hash, password).catch(() => false),
      },
      resetPasswordTokenExpiresIn: 30 * MINUTE,
      // Whoever had the old password loses access everywhere.
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        const landing = `${appUrlFor(links, user)}/reset-password`;
        const url = `${config.baseURL}/api/auth/reset-password/${token}?callbackURL=${encodeURIComponent(landing)}`;
        deliver(passwordResetEmail(user.email, user.name, url));
      },
      // Someone signed up with a taken address: tell the real owner, reveal nothing to the caller.
      onExistingUserSignUp: async ({ user }) => {
        deliver(accountExistsEmail(user.email, user.name));
      },
    },

    emailVerification: {
      sendOnSignUp: true,
      // Signing in unverified sends a fresh link (and is refused with 403).
      sendOnSignIn: true,
      autoSignInAfterVerification: false,
      expiresIn: DAY,
      sendVerificationEmail: async ({ user, token }) => {
        // The link goes to the API, which verifies it and then opens the app or portal.
        const landing = `${appUrlFor(links, user)}/verified`;
        const url = `${config.baseURL}/api/auth/verify-email?token=${token}&callbackURL=${encodeURIComponent(landing)}`;
        deliver(verificationEmail(user.email, user.name, url));
      },
      // Keep TI-14's verification timestamp alongside Better Auth's flag.
      afterEmailVerification: async (user) => {
        await db
          .update(schema.users)
          .set({ emailVerifiedAt: new Date() })
          .where(eq(schema.users.id, user.id));
      },
    },

    session: {
      // A session ends after 14 days unused; each day of use pushes that forward.
      expiresIn: 14 * DAY,
      updateAge: DAY,
      // Off: every request reads the session from the database, so signing out, a password reset
      // or a suspension takes effect at once instead of after a cache window.
      cookieCache: { enabled: false },
    },

    hooks: {
      /**
       * Social sign-up, part one. A request that asks to create an account (`requestSignUp`)
       * carries the onboarding answers; they are checked now, before the person is sent to the
       * provider, so under-13s and the like never get that far and nothing is stored. The email
       * isn't known yet, so its rules run when the account is created (below). The answers are
       * then attached as server context, which rides the OAuth state and can't be forged by the
       * client (unlike `additionalData`, which is deliberately never read).
       */
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === '/two-factor/send-otp') {
          // A code is emailed only for a sign-in in progress (its challenge cookie), to that
          // account, and not too often (two-factor.ts).
          const cookie = ctx.context.createAuthCookie(TWO_FACTOR_COOKIE);
          const challenge = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
          const pending = challenge
            ? await ctx.context.internalAdapter.findVerificationValue(challenge)
            : null;
          if (!challenge || !pending || pending.expiresAt < new Date()) {
            throw new APIError('UNAUTHORIZED', {
              code: 'INVALID_TWO_FACTOR_COOKIE',
              message: 'Sign in again.',
            });
          }
          await limitCodeSends(db, pending.value, challenge);
          return;
        }
        if (ctx.path === '/two-factor/enable') {
          // Only accounts that need two-factor can set it up: anyone else would lock themselves
          // out of the athlete app, which has no screens for it.
          const session = await getSessionFromCtx(ctx);
          const userType = (session?.user as { userType?: AccountType } | undefined)?.userType;
          if (session && !(userType && requiresTwoFactor(userType))) {
            throw new APIError('FORBIDDEN', {
              code: 'TWO_FACTOR_NOT_AVAILABLE',
              message: 'Two-factor sign-in is for recruiter accounts.',
            });
          }
          return;
        }
        if (ctx.path !== '/sign-in/social') return;
        const body = (ctx.body ?? {}) as Record<string, unknown>;
        if (body.requestSignUp !== true) return;
        const answers = pickAnswers(body);
        const refusal = checkSelfSignup(answers);
        if (refusal) throw refuse(refusal.field, refusal.message);
        if (answers.accountType === 'recruiter')
          throw refuse('accountType', RECRUITERS_USE_PASSWORD);
        await addOAuthServerContext({ signup: answers });
        if (body.idToken && ctx.request) nativeAnswers.set(ctx.request, answers);
      }),
    },

    databaseHooks: {
      user: {
        create: {
          /**
           * Every sign-up made over HTTP passes the age and role rules; nothing can skip them by
           * calling Better Auth's endpoint directly. Accounts made by the server itself (staff
           * by script, coaches by invite) have no request and are trusted.
           */
          before: async (user, ctx) => {
            if (!ctx?.request) return;
            const viaSocial = socialPath(ctx.path);
            let answers: Record<string, unknown> = pickAnswers(ctx.body);
            if (viaSocial) {
              // Only a provider that vouches for the address may create an account.
              if (user.emailVerified !== true) {
                throw refuse('email', 'The email on that account isn’t verified by the provider.');
              }
              if (viaSocial === 'callback') {
                // The provider's redirect carries no body: the answers come from the server
                // context the request hook attached. None (or malformed) means this wasn't made
                // from the sign-up flow, so no account is created.
                const stored = SignupContext.safeParse(
                  ((await getOAuthState())?.serverContext as { signup?: unknown } | undefined)
                    ?.signup,
                );
                if (!stored.success) {
                  throw refuse('accountType', 'Create your account from the sign-up screen first.');
                }
                answers = stored.data;
              }
              if (viaSocial === 'request') {
                // A native ID token creates the account in the same request: the answers are the
                // ones the request hook checked and set aside. They're checked in full just below.
                const own = ctx.request && nativeAnswers.get(ctx.request);
                if (!own) {
                  throw refuse('accountType', 'Create your account from the sign-up screen first.');
                }
                answers = own;
              }
            }
            const refusal = checkSelfSignup({ ...answers, email: user.email } as Parameters<
              typeof checkSelfSignup
            >[0]);
            if (refusal) throw refuse(refusal.field, refusal.message);
            // Checked above: a self-sign-up type and a real ISO date.
            const userType = answers.accountType as AccountType;
            // Recruiters give no birth date (adults by role); everyone else's was checked above.
            const dob = userType === 'recruiter' ? null : (answers.birthDate as string);
            const profile = viaSocial ? namesFrom(user) : {};
            // A profile picture comes only from the provider's account. Email sign-up would take
            // any string the request sends, served to teens as an unscreened image (or worse).
            const image = viaSocial ? (user.image ?? null) : null;
            // Never needs a team (open community §2); the alum badge is the person's own say.
            const teamImpactAlum = answers.teamImpactAlum === true && canBeTeamImpactAlum(userType);

            if (userType !== 'recruiter') {
              return { data: { ...user, ...profile, image, userType, dob, teamImpactAlum } };
            }
            // Belt and braces: the request hook already turns recruiters away from social sign-up.
            if (viaSocial) throw refuse('accountType', RECRUITERS_USE_PASSWORD);

            const orgId = await companyFor(user.email);
            if (!orgId) {
              throw refuse(
                'email',
                'Your company isn’t a registered Team Impact partner yet. Ask your Team Impact contact to add it.',
              );
            }
            // Two-factor sign-in from the start: an emailed code at every sign-in (two-factor.ts).
            return {
              data: {
                ...user,
                ...profile,
                image,
                userType,
                dob,
                orgId,
                teamImpactAlum,
                twoFactorEnabled: true,
              },
            };
          },
          /** What a self-sign-up agreed to, kept as consent history (PRD §6). */
          after: async (user, ctx) => {
            if (!ctx?.request) return;
            // A provider-verified email counts as verified from the start (TI-14's timestamp).
            if (socialPath(ctx.path) && user.emailVerified) {
              await db
                .update(schema.users)
                .set({ emailVerifiedAt: new Date() })
                .where(eq(schema.users.id, user.id));
            }
            const flags = user.userType === 'teen' ? ['terms', 'parent_agreed'] : ['terms'];
            await db.insert(schema.consentRecords).values(
              flags.map((flag) => ({
                userId: user.id,
                flag,
                value: true,
                termsVersion: TERMS_VERSION,
              })),
            );
          },
        },
        update: {
          /**
           * Recruiters can't turn two-factor sign-in off. The plugin's `/two-factor/disable` (with
           * the password) still removes their authenticator app; they fall back to emailed codes.
           * The database refuses it anyway (users_recruiter_two_factor_check).
           */
          before: async (data, ctx) => {
            if (data.twoFactorEnabled !== false) return;
            const userId = ctx?.context.session?.user.id;
            if (!userId) return;
            const [row] = await db
              .select({ userType: schema.users.userType })
              .from(schema.users)
              .where(eq(schema.users.id, userId));
            if (row && requiresTwoFactor(row.userType)) {
              return { data: { ...data, twoFactorEnabled: true } };
            }
          },
        },
      },
      session: {
        create: {
          /**
           * Runs only after the password checked out, so these answers reveal nothing to a
           * guesser. A deleted account reads as "no such account".
           */
          before: async (session, ctx) => {
            const [row] = await db
              .select({
                status: schema.users.status,
                deletedAt: schema.users.deletedAt,
                userType: schema.users.userType,
                orgStatus: schema.orgs.status,
                twoFactorEnabled: schema.users.twoFactorEnabled,
              })
              .from(schema.users)
              .leftJoin(schema.orgs, eq(schema.orgs.id, schema.users.orgId))
              .where(eq(schema.users.id, session.userId));
            const block = signInBlock(row);
            if (block === 'deleted') {
              throw new APIError('UNAUTHORIZED', {
                code: 'INVALID_EMAIL_OR_PASSWORD',
                message: 'Invalid email or password',
              });
            }
            if (block === 'suspended') {
              throw new APIError('FORBIDDEN', {
                code: 'ACCOUNT_SUSPENDED',
                message:
                  'This account is suspended. Contact appdev@teamimpact.org if you think that’s a mistake.',
              });
            }
            // The two-factor plugin only asks for the second step after a password sign-in, so a
            // Google or Apple sign-in would skip it: recruiters sign in with their password
            // (two-factor.ts). One who has none yet sets one with "Forgot your password?".
            if (row && requiresTwoFactor(row.userType) && socialPath(ctx?.path)) {
              throw new APIError('FORBIDDEN', {
                code: 'PASSWORD_SIGN_IN_REQUIRED',
                message: `${RECRUITERS_USE_PASSWORD} No password yet? Use “Forgot your password?” to set one.`,
              });
            }
          },
        },
      },
    },

    // Two-factor sign-in, always on for recruiters: emailed codes, or an authenticator app and
    // backup codes (./two-factor.ts).
    plugins: [
      expo(),
      twoFactorPlugin({
        sendCode: (code) => deliver(signInCodeEmail({ ...code, minutes: CODE_MINUTES })),
      }),
      ...(config.demo ? [demoPlugin()] : []),
    ],
  });
};

export type Auth = ReturnType<typeof createAuth>;

export interface SignInState {
  status: 'active' | 'suspended';
  deletedAt: Date | null;
  userType: AccountType;
  orgStatus: 'active' | 'suspended' | null;
}

/**
 * Why an account can't hold a session, or null if it can. Used when signing in and on every
 * request (session.ts), so a suspension or deletion takes effect immediately.
 */
export const signInBlock = (row: SignInState | undefined): 'deleted' | 'suspended' | null => {
  if (!row || row.deletedAt) return 'deleted';
  if (row.status !== 'active') return 'suspended';
  // A recruiter's access comes from their company (PRD §3): no active company, no access.
  if (row.userType === 'recruiter' && row.orgStatus !== 'active') return 'suspended';
  return null;
};
