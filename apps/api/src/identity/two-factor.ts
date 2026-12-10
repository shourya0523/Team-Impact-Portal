// =============================================================================================
// Two-factor sign-in for recruiters (docs/auth.md, "Two-factor sign-in (recruiters)").
//
// A recruiter on a partner company's domain is let in as soon as their email is verified, with no
// staff approval. That is acceptable only because every sign-in also needs a second step:
//
//   - by default, a 6-digit code emailed to the account's own (work) address. Nothing to set up:
//     two-factor is on from the moment a recruiter account is made (auth.ts, the user create
//     hook), and migration 0015 turned it on for recruiters made before. The database refuses a
//     recruiter without it (users_recruiter_two_factor_check).
//   - optionally, an authenticator app (TOTP), which also gives ten single-use backup codes.
//     Removing it falls back to emailed codes; two-factor itself can't be turned off.
//
// Better Auth's `twoFactor` plugin does the codes and the sign-in step:
//   - POST /api/auth/sign-in/email (password) → `{ twoFactorRedirect, twoFactorMethods }` and no
//     session: `['otp']`, or `['totp', 'otp']` with an authenticator app
//   - POST /api/auth/two-factor/send-otp → emails a code (the portal asks at once, and on Resend)
//   - POST /api/auth/two-factor/verify-otp | verify-totp | verify-backup-code → the session
//   - POST /api/auth/two-factor/enable (password) → `totpURI` and backup codes; confirmed with
//     verify-totp. POST /api/auth/two-factor/disable (password) removes the app (auth.ts keeps
//     two-factor itself on for recruiters).
//
// What we add (auth.ts): codes are only sent during a sign-in, and not too often
// (`limitCodeSends`); only recruiters can set two-factor up; a recruiter's Google or Apple sign-in
// is refused, because the plugin only asks for the second step after a password sign-in. If a
// recruiter is ever found with two-factor off, every route but `GET /me` refuses them with 403
// `two_factor_required` (routes/context.ts), as a safety net.
//
// Trade-off: whoever can read a recruiter's inbox can reset their password and receive the code.
// Their work inbox is guarded by their employer; the authenticator app is there for anyone who
// wants a second step that doesn't depend on it.
// =============================================================================================
import { and, eq, gt } from 'drizzle-orm';
import { APIError } from 'better-auth/api';
import { twoFactor } from 'better-auth/plugins/two-factor';
import type { Db } from '../db/client';
import { authVerifications } from '../db/schema';

/** Who needs it: `TWO_FACTOR_ROLES` in contracts (recruiters; staff aren't required yet). */
export { requiresTwoFactor, TWO_FACTOR_ROLES } from '@team-impact/contracts';

/** The name authenticator apps show next to the code. */
export const TWO_FACTOR_ISSUER = 'Team Impact';

/** How long an emailed code works. */
export const CODE_MINUTES = 10;
/** Wrong tries on one emailed code before a new one is needed. */
export const CODE_ATTEMPTS = 5;
/** The wait before another code can be emailed for the same sign-in. */
export const RESEND_AFTER_SECONDS = 30;
/** Emailed codes per account per hour, across sign-ins. */
export const CODES_PER_HOUR = 10;

const HOUR_MS = 60 * 60 * 1000;

export interface SignInCode {
  to: string;
  firstName: string;
  code: string;
}

export const twoFactorPlugin = ({ sendCode }: { sendCode: (message: SignInCode) => void }) =>
  twoFactor({
    issuer: TWO_FACTOR_ISSUER,
    // Its table, `twoFactor`, is mapped to `auth_two_factors` in auth.ts (db/schema/auth.ts).
    // Emailed codes: six digits, stored hashed, ten minutes, five tries each. Always to the
    // account's own address (the plugin passes the user it found from the sign-in challenge).
    otpOptions: {
      digits: 6,
      period: CODE_MINUTES,
      allowedAttempts: CODE_ATTEMPTS,
      storeOTP: 'hashed',
      sendOTP: ({ user, otp }) => {
        sendCode({ to: user.email, firstName: user.name, code: otp });
      },
    },
    // Ten single-use backup codes, stored encrypted, for authenticator-app users.
    backupCodeOptions: { amount: 10, length: 10, storeBackupCodes: 'encrypted' },
    // No "trust this device for 30 days": every sign-in asks for a code.
    trustDeviceMaxAge: 0,
    // Ten minutes to finish the second step after the password.
    twoFactorCookieMaxAge: 10 * 60,
    // Ten wrong authenticator or backup codes in a row lock the second step for 15 minutes (the
    // plugin's default). Emailed codes are capped by CODE_ATTEMPTS and CODES_PER_HOUR instead.
    accountLockout: { enabled: true, maxFailedAttempts: 10, durationSeconds: 15 * 60 },
  });

const tooMany = (code: string, message: string, retryAfterSeconds: number) =>
  new APIError('TOO_MANY_REQUESTS', { code, message, retryAfterSeconds });

/**
 * Called before each emailed code, for `userId`'s sign-in `challenge` (the plugin's two-factor
 * cookie). Refuses a resend within RESEND_AFTER_SECONDS of the last code for that sign-in, and a
 * code past CODES_PER_HOUR for the account; otherwise records the send. With five tries per code,
 * that is at most 50 guesses an hour at a 6-digit code, each sign-in needing the password first.
 * Records sit in `auth_verifications` and expire after the hour (Better Auth clears them).
 */
export const limitCodeSends = async (db: Db, userId: string, challenge: string) => {
  const identifier = `ti-sign-in-code:${userId}`;
  const now = Date.now();
  const sent = await db
    .select({ value: authVerifications.value, createdAt: authVerifications.createdAt })
    .from(authVerifications)
    .where(
      and(
        eq(authVerifications.identifier, identifier),
        gt(authVerifications.expiresAt, new Date()),
      ),
    );
  if (sent.length >= CODES_PER_HOUR) {
    const oldest = Math.min(...sent.map((s) => s.createdAt.getTime()));
    throw tooMany(
      'TOO_MANY_CODES',
      'Too many codes asked for. Wait a while, then sign in again.',
      Math.max(1, Math.ceil((oldest + HOUR_MS - now) / 1000)),
    );
  }
  const last = Math.max(
    0,
    ...sent.filter((s) => s.value === challenge).map((s) => s.createdAt.getTime()),
  );
  const wait = Math.ceil((last + RESEND_AFTER_SECONDS * 1000 - now) / 1000);
  if (wait > 0) {
    throw tooMany(
      'CODE_RESEND_TOO_SOON',
      `Wait ${wait} seconds before asking for another code.`,
      wait,
    );
  }
  await db.insert(authVerifications).values({
    identifier,
    value: challenge,
    createdAt: new Date(now),
    expiresAt: new Date(now + HOUR_MS),
  });
};
